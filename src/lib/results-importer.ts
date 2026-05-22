import { getPrisma } from "@/lib/prisma";
import { mapTeamsByName, normalizeName } from "@/lib/result-import";
import { type ImportDraft, importDraftSchema, makeSourceGameKey, parseUsauScheduleHtml } from "@/lib/usau-import";

export type ApplyResultsSummary = {
  created: number;
  updated: number;
  skippedManual: number;
  skippedUnmatched: number;
  scheduledOnly: number;
};

export async function applyResultsImport({
  eventId,
  divisionId,
  draft,
  overwriteManual = false,
}: {
  eventId: string;
  divisionId: string;
  draft: ImportDraft;
  overwriteManual?: boolean;
}): Promise<ApplyResultsSummary> {
  const prisma = getPrisma();
  const [teams, existingGames] = await Promise.all([
    prisma.team.findMany({ where: { eventId, divisionId } }),
    prisma.game.findMany({
      where: { eventId, divisionId },
      include: { team1: true, team2: true },
    }),
  ]);
  const teamByName = mapTeamsByName(teams);
  const existingByKey = indexExistingGames(existingGames);
  const summary: ApplyResultsSummary = {
    created: 0,
    updated: 0,
    skippedManual: 0,
    skippedUnmatched: 0,
    scheduledOnly: 0,
  };

  for (const game of draft.games) {
    const team1 = game.team1Name ? teamByName.get(normalizeName(game.team1Name)) : null;
    const team2 = game.team2Name ? teamByName.get(normalizeName(game.team2Name)) : null;
    if (!team1 || !team2) {
      summary.skippedUnmatched += 1;
      continue;
    }
    if (game.status !== "FINAL") {
      summary.scheduledOnly += 1;
    }

    const fallbackKey = makeSourceGameKey({
      stage: game.stage,
      pool: game.pool,
      team1Name: game.team1Name,
      team2Name: game.team2Name,
      sortOrder: game.sortOrder,
    });
    const existing = existingByKey.get(game.sourceGameKey) ?? existingByKey.get(fallbackKey);
    const importedData = {
      stage: game.stage,
      label: game.label,
      pool: game.pool,
      championshipPath: game.championshipPath,
      team1Id: team1.id,
      team2Id: team2.id,
      team1Score: game.team1Score ?? null,
      team2Score: game.team2Score ?? null,
      status: game.status,
      sourceUrl: draft.sourceUrl,
      sourceGameKey: game.sourceGameKey,
      lastImportedAt: new Date(),
      resultSource: "IMPORTED" as const,
      manualOverride: false,
    };

    if (!existing) {
      await prisma.game.create({
        data: { eventId, divisionId, ...importedData, sortOrder: game.sortOrder },
      });
      summary.created += 1;
      continue;
    }

    if (existing.manualOverride && !overwriteManual) {
      summary.skippedManual += 1;
      continue;
    }

    await prisma.game.update({ where: { id: existing.id }, data: importedData });
    summary.updated += 1;
  }

  if (draft.sourceUrl) {
    const division = await prisma.division.findFirstOrThrow({ where: { id: divisionId, eventId } });
    await Promise.all([
      prisma.division.update({
        where: { id: divisionId },
        data: { usauUrl: draft.sourceUrl },
      }),
      prisma.importSource.upsert({
        where: { eventId_sourceUrl: { eventId, sourceUrl: draft.sourceUrl } },
        create: {
          eventId,
          divisionId,
          provider: "USAU",
          sourceUrl: draft.sourceUrl,
          sourceTitle: draft.divisionName || division.name,
          lastImportedAt: new Date(),
        },
        update: {
          divisionId,
          sourceTitle: draft.divisionName || division.name,
          isActive: true,
          lastImportedAt: new Date(),
        },
      }),
    ]);
  }

  return summary;
}

export async function importDivisionFromUrl({
  eventId,
  divisionId,
  url,
  overwriteManual = false,
}: {
  eventId: string;
  divisionId: string;
  url: string;
  overwriteManual?: boolean;
}): Promise<ApplyResultsSummary> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Fetch failed for ${url}: ${response.status} ${response.statusText}`);
  }
  const draft = importDraftSchema.parse(parseUsauScheduleHtml(await response.text(), url));
  return applyResultsImport({ eventId, divisionId, draft, overwriteManual });
}

type ExistingGame = {
  id: string;
  stage: string;
  label: string | null;
  pool: string | null;
  championshipPath: boolean;
  team1Id: string | null;
  team2Id: string | null;
  team1Score: number | null;
  team2Score: number | null;
  status: string;
  manualOverride: boolean;
  sourceGameKey: string | null;
  team1: { id: string; name: string } | null;
  team2: { id: string; name: string } | null;
};

function indexExistingGames(games: ExistingGame[]) {
  const buckets = new Map<string, ExistingGame[]>();
  for (const game of games) {
    const fallback = makeSourceGameKey({
      stage: game.stage,
      pool: game.pool ?? undefined,
      team1Name: game.team1?.name,
      team2Name: game.team2?.name,
    });
    for (const key of new Set([game.sourceGameKey, fallback].filter(Boolean) as string[])) {
      buckets.set(key, [...(buckets.get(key) ?? []), game]);
    }
  }
  const index = new Map<string, ExistingGame>();
  for (const [key, matches] of buckets) {
    if (matches.length === 1) index.set(key, matches[0]);
  }
  return index;
}
