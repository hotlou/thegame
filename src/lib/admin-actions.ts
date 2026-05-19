"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/authz";
import { getPrisma } from "@/lib/prisma";
import { importDraftSchema, makeSourceGameKey, parseUsauScheduleHtml } from "@/lib/usau-import";
import { bucketForSeed } from "@/lib/rules";
import { recalculateEventScores } from "@/lib/score-service";
import { mapTeamsByName, normalizeName } from "@/lib/result-import";
import { slugify, uniqueSlug } from "@/lib/slug";
import { dateFromLocalDateTime, normalizeTimeZone } from "@/lib/time-zone";

const divisionGenderSchema = z.enum(["MENS", "WOMENS", "MIXED", "OTHER"]);

const eventSettingsSchema = z.object({
  eventId: z.string().min(1),
  name: z.string().trim().min(1),
  slug: z.string().trim().min(1).regex(/^[a-z0-9-]+$/),
  timeZone: z.string().trim().optional(),
  entryLockAt: z.string().optional(),
  picksVisibleAt: z.string().optional(),
  isLocked: z.coerce.boolean().optional(),
});

const createEventSchema = z.object({
  name: z.string().trim().min(1),
  slug: z.string().trim().min(1).regex(/^[a-z0-9-]+$/),
  timeZone: z.string().trim().optional(),
  startsAt: z.string().optional(),
  entryLockAt: z.string().optional(),
  picksVisibleAt: z.string().optional(),
});

const importTargetSchema = z.object({
  targetMode: z.enum(["existing", "new"]),
  eventId: z.string().optional(),
  eventName: z.string().trim().optional(),
  eventSlug: z.string().trim().optional(),
  eventTimeZone: z.string().trim().optional(),
  eventStartsAt: z.string().optional(),
  eventEntryLockAt: z.string().optional(),
  eventPicksVisibleAt: z.string().optional(),
  divisionMode: z.enum(["existing", "new"]),
  divisionId: z.string().optional(),
  divisionName: z.string().trim().optional(),
  divisionSlug: z.string().trim().optional(),
  divisionGender: divisionGenderSchema.optional(),
});

const replaceDivisionSchema = z.object({
  eventId: z.string().min(1),
  divisionId: z.string().min(1),
  clearAffectedEntries: z.coerce.boolean().optional(),
});

export async function updateEventSettingsAction(formData: FormData) {
  await requireAdmin();
  const input = eventSettingsSchema.parse(Object.fromEntries(formData));
  const timeZone = normalizeTimeZone(input.timeZone);
  await getPrisma().event.update({
    where: { id: input.eventId },
    data: {
      name: input.name,
      slug: input.slug,
      timeZone,
      entryLockAt: dateFromLocalDateTime(input.entryLockAt, timeZone),
      picksVisibleAt: dateFromLocalDateTime(input.picksVisibleAt, timeZone),
      isLocked: input.isLocked ?? false,
    },
  });
  revalidatePath("/");
  revalidatePath("/admin/settings");
}

export async function createEventAction(formData: FormData) {
  await requireAdmin();
  const input = createEventSchema.parse(Object.fromEntries(formData));
  const timeZone = normalizeTimeZone(input.timeZone);
  const startsAt = dateFromLocalDateTime(input.startsAt, timeZone);
  const entryLockAt = dateFromLocalDateTime(input.entryLockAt, timeZone) ?? startsAt;

  await getPrisma().event.create({
    data: {
      name: input.name,
      slug: input.slug,
      timeZone,
      startsAt,
      entryLockAt,
      picksVisibleAt: dateFromLocalDateTime(input.picksVisibleAt, timeZone),
    },
  });

  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/admin/settings");
}

type ImportTarget = z.infer<typeof importTargetSchema>;

async function createImportEvent(target: ImportTarget, fallbackName: string) {
  const input = createEventSchema.parse({
    name: target.eventName || fallbackName,
    slug: target.eventSlug,
    timeZone: target.eventTimeZone,
    startsAt: target.eventStartsAt,
    entryLockAt: target.eventEntryLockAt,
    picksVisibleAt: target.eventPicksVisibleAt,
  });
  const timeZone = normalizeTimeZone(input.timeZone);
  const startsAt = dateFromLocalDateTime(input.startsAt, timeZone);
  return getPrisma().event.create({
    data: {
      name: input.name,
      slug: input.slug,
      timeZone,
      startsAt,
      entryLockAt: dateFromLocalDateTime(input.entryLockAt, timeZone) ?? startsAt,
      picksVisibleAt: dateFromLocalDateTime(input.picksVisibleAt, timeZone),
    },
  });
}

async function createImportDivision(eventId: string, target: ImportTarget, draft: z.infer<typeof importDraftSchema>) {
  const prisma = getPrisma();
  const [existingDivisions, maxSort] = await Promise.all([
    prisma.division.findMany({ where: { eventId }, select: { slug: true } }),
    prisma.division.aggregate({ where: { eventId }, _max: { sortOrder: true } }),
  ]);
  const name = target.divisionName || draft.divisionName;
  const requestedSlug = target.divisionSlug ? slugify(target.divisionSlug) : name;
  const slug = uniqueSlug(requestedSlug, existingDivisions.map((division) => division.slug));

  return prisma.division.create({
    data: {
      eventId,
      name,
      slug,
      gender: target.divisionGender ?? draft.gender,
      usauUrl: draft.sourceUrl,
      sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
    },
  });
}

function requireValue(value: string | undefined, message: string) {
  if (!value) throw new Error(message);
  return value;
}

export async function saveImportDraftAction(formData: FormData) {
  await requireAdmin();
  const rawDraft = String(formData.get("draft") ?? "");
  const draft = importDraftSchema.parse(JSON.parse(rawDraft));
  const target = importTargetSchema.parse(Object.fromEntries(formData));
  const prisma = getPrisma();

  const event =
    target.targetMode === "new"
      ? await createImportEvent(target, draft.divisionName)
      : await prisma.event.findUniqueOrThrow({ where: { id: requireValue(target.eventId, "Choose an event.") } });
  const division =
    target.targetMode === "new" || target.divisionMode === "new"
      ? await createImportDivision(event.id, target, draft)
      : await prisma.division.findFirstOrThrow({
          where: { id: requireValue(target.divisionId, "Choose a division."), eventId: event.id },
        });

  if (target.divisionMode === "existing") {
    await prisma.division.update({
      where: { id: division.id },
      data: {
        usauUrl: draft.sourceUrl,
      },
    });
  }

  const teamByName = new Map<string, string>();
  for (const team of draft.teams) {
    const saved = await prisma.team.upsert({
      where: { eventId_divisionId_seed: { eventId: event.id, divisionId: division.id, seed: team.seed } },
      create: {
        eventId: event.id,
        divisionId: division.id,
        name: team.name,
        seed: team.seed,
        bucket: team.bucket,
        pool: team.pool,
      },
      update: {
        name: team.name,
        bucket: team.bucket,
        pool: team.pool,
      },
    });
    teamByName.set(team.name, saved.id);
  }

  const existingGames = await prisma.game.findMany({
    where: { eventId: event.id, divisionId: division.id },
    include: { team1: true, team2: true },
  });
  const existingByKey = indexExistingGames(existingGames);

  for (const game of draft.games) {
    const importedData = {
      eventId: event.id,
      divisionId: division.id,
      stage: game.stage,
      label: game.label,
      pool: game.pool,
      championshipPath: game.championshipPath,
      sourceUrl: draft.sourceUrl,
      sourceGameKey: game.sourceGameKey,
      lastImportedAt: new Date(),
      resultSource: "IMPORTED" as const,
      manualOverride: false,
      team1Id: game.team1Name ? teamByName.get(game.team1Name) : undefined,
      team2Id: game.team2Name ? teamByName.get(game.team2Name) : undefined,
      team1Score: game.team1Score,
      team2Score: game.team2Score,
      status: game.status,
    };
    const fallbackSourceGameKey = makeSourceGameKey({
      stage: game.stage,
      pool: game.pool,
      team1Name: game.team1Name,
      team2Name: game.team2Name,
      sortOrder: game.sortOrder,
    });
    const existing = existingByKey.get(game.sourceGameKey) ?? existingByKey.get(fallbackSourceGameKey);
    if (existing?.manualOverride) continue;

    if (existing) {
      await prisma.game.update({
        where: { id: existing.id },
        data: importedData,
      });
    } else {
      await prisma.game.create({
        data: {
          ...importedData,
          sortOrder: game.sortOrder,
        },
      });
    }
  }

  if (draft.sourceUrl) {
    await prisma.importSource.upsert({
      where: { eventId_sourceUrl: { eventId: event.id, sourceUrl: draft.sourceUrl } },
      create: {
        eventId: event.id,
        divisionId: division.id,
        provider: "USAU",
        sourceUrl: draft.sourceUrl,
        sourceTitle: draft.divisionName,
        lastImportedAt: new Date(),
      },
      update: {
        divisionId: division.id,
        sourceTitle: draft.divisionName,
        isActive: true,
        lastImportedAt: new Date(),
      },
    });
  }

  await recalculateEventScores(event.id);
  revalidatePath("/admin/import");
  revalidatePath("/admin/teams");
  revalidatePath("/admin/games");
  revalidatePath("/admin/settings");
  revalidatePath(`/events/${event.slug}`);

  return {
    ok: true,
    eventName: event.name,
    eventSlug: event.slug,
    divisionName: division.name,
    teamCount: draft.teams.length,
    gameCount: draft.games.length,
    sourceUrl: draft.sourceUrl ?? null,
  };
}

const teamSchema = z.object({
  eventId: z.string().min(1),
  divisionId: z.string().min(1),
  name: z.string().trim().min(1),
  seed: z.coerce.number().int().min(1).max(99),
  pool: z.string().trim().optional(),
  poolRank: z.coerce.number().int().min(1).max(20).optional().or(z.literal("").transform(() => undefined)),
});

export async function upsertTeamAction(formData: FormData) {
  await requireAdmin();
  const teamId = String(formData.get("teamId") ?? "");
  const input = teamSchema.parse(Object.fromEntries(formData));
  const data = {
    eventId: input.eventId,
    divisionId: input.divisionId,
    name: input.name,
    seed: input.seed,
    bucket: bucketForSeed(input.seed),
    pool: input.pool || null,
    poolRank: input.poolRank ?? null,
  };
  const prisma = getPrisma();
  if (teamId) {
    await prisma.team.update({ where: { id: teamId }, data });
  } else {
    await prisma.team.create({ data });
  }
  await recalculateEventScores(input.eventId);
  revalidatePath("/admin/teams");
}

export async function saveGameResultAction(formData: FormData) {
  await requireAdmin();
  const gameId = String(formData.get("gameId") ?? "");
  const eventId = String(formData.get("eventId") ?? "");
  const team1ScoreRaw = String(formData.get("team1Score") ?? "");
  const team2ScoreRaw = String(formData.get("team2Score") ?? "");
  const hasScore = team1ScoreRaw !== "" && team2ScoreRaw !== "";

  await getPrisma().game.update({
    where: { id: gameId },
    data: {
      team1Score: hasScore ? Number(team1ScoreRaw) : null,
      team2Score: hasScore ? Number(team2ScoreRaw) : null,
      status: hasScore ? "FINAL" : "SCHEDULED",
      resultSource: "MANUAL",
      manualOverride: true,
    },
  });

  await recalculateEventScores(eventId);
  revalidatePath("/admin/games");
  revalidatePath("/admin");
  revalidatePath("/");
}

export async function clearGameResultAction(formData: FormData) {
  await requireAdmin();
  const gameId = String(formData.get("gameId") ?? "");
  const eventId = String(formData.get("eventId") ?? "");

  await getPrisma().game.update({
    where: { id: gameId },
    data: {
      team1Score: null,
      team2Score: null,
      status: "SCHEDULED",
      resultSource: "MANUAL",
      manualOverride: true,
    },
  });

  await recalculateEventScores(eventId);
  revalidatePath("/admin/games");
  revalidatePath("/admin");
  revalidatePath("/");
}

const gameSchema = z.object({
  eventId: z.string().min(1),
  divisionId: z.string().min(1),
  stage: z.enum(["POOL", "PREQUARTER", "QUARTER", "SEMI", "FINAL", "OTHER"]),
  label: z.string().trim().optional(),
  pool: z.string().trim().optional(),
  team1Id: z.string().optional(),
  team2Id: z.string().optional(),
  championshipPath: z.coerce.boolean().optional(),
});

export async function createGameAction(formData: FormData) {
  await requireAdmin();
  const input = gameSchema.parse(Object.fromEntries(formData));
  const maxSort = await getPrisma().game.aggregate({
    where: { eventId: input.eventId, divisionId: input.divisionId },
    _max: { sortOrder: true },
  });

  await getPrisma().game.create({
    data: {
      eventId: input.eventId,
      divisionId: input.divisionId,
      stage: input.stage,
      label: input.label || null,
      pool: input.pool || null,
      team1Id: input.team1Id || null,
      team2Id: input.team2Id || null,
      championshipPath: input.championshipPath ?? false,
      resultSource: "MANUAL",
      manualOverride: true,
      sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
    },
  });

  revalidatePath("/admin/games");
}

export async function applyResultsImportAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const divisionId = String(formData.get("divisionId") ?? "");
  const rawDraft = String(formData.get("draft") ?? "");
  const overwriteManual = formData.get("overwriteManual") === "true";
  const draft = importDraftSchema.parse(JSON.parse(rawDraft));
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
  const summary = {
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

    const fallbackSourceGameKey = makeSourceGameKey({
      stage: game.stage,
      pool: game.pool,
      team1Name: game.team1Name,
      team2Name: game.team2Name,
      sortOrder: game.sortOrder,
    });
    const existing = existingByKey.get(game.sourceGameKey) ?? existingByKey.get(fallbackSourceGameKey);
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
        data: {
          eventId,
          divisionId,
          ...importedData,
          sortOrder: game.sortOrder,
        },
      });
      summary.created += 1;
      continue;
    }

    if (existing.manualOverride && !overwriteManual) {
      summary.skippedManual += 1;
      continue;
    }

    await prisma.game.update({
      where: { id: existing.id },
      data: importedData,
    });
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

  await recalculateEventScores(eventId);
  revalidatePath("/admin/games");
  revalidatePath("/admin");
  revalidatePath("/admin/settings");
  revalidatePath("/");

  return summary;
}

export async function replaceDivisionFromSourceAction(formData: FormData) {
  await requireAdmin();
  const input = replaceDivisionSchema.parse(Object.fromEntries(formData));
  const prisma = getPrisma();
  const division = await prisma.division.findFirstOrThrow({
    where: { id: input.divisionId, eventId: input.eventId },
    include: {
      event: true,
      importSources: { where: { isActive: true }, orderBy: { createdAt: "asc" } },
      teams: { include: { picks: true } },
      games: { include: { team1: true, team2: true } },
    },
  });
  const sourceUrl = division.importSources[0]?.sourceUrl ?? division.usauUrl;
  if (!sourceUrl) throw new Error("This division has no active source URL.");

  const response = await fetch(sourceUrl, { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not fetch source URL: ${response.status} ${response.statusText}`);

  const draft = parseUsauScheduleHtml(await response.text(), sourceUrl);
  const draftSeeds = new Set(draft.teams.map((team) => team.seed));
  const draftGameKeys = new Set(
    draft.games.flatMap((game) => [
      game.sourceGameKey,
      makeSourceGameKey({
        stage: game.stage,
        pool: game.pool,
        team1Name: game.team1Name,
        team2Name: game.team2Name,
        sortOrder: game.sortOrder,
      }),
    ]),
  );
  const staleTeams = division.teams.filter((team) => !draftSeeds.has(team.seed));
  const staleTeamIds = staleTeams.map((team) => team.id);
  const affectedEntryIds = [
    ...new Set(staleTeams.flatMap((team) => team.picks.map((pick) => pick.entryId))),
  ];

  if (affectedEntryIds.length > 0 && !input.clearAffectedEntries) {
    throw new Error(
      `${affectedEntryIds.length} entr${affectedEntryIds.length === 1 ? "y has" : "ies have"} picks on teams no longer in the source. Check the clear affected entries box and try again.`,
    );
  }

  const staleGameIds = division.games
    .filter((game) => {
      const fallbackKey = makeSourceGameKey({
        stage: game.stage,
        pool: game.pool ?? undefined,
        team1Name: game.team1?.name,
        team2Name: game.team2?.name,
      });
      return ![game.sourceGameKey, fallbackKey].some((key) => key && draftGameKeys.has(key));
    })
    .map((game) => game.id);

  await prisma.$transaction(async (tx) => {
    if (affectedEntryIds.length > 0) {
      await tx.entry.deleteMany({ where: { id: { in: affectedEntryIds } } });
    }
    if (staleGameIds.length > 0) {
      await tx.game.deleteMany({ where: { id: { in: staleGameIds } } });
    }
    if (staleTeamIds.length > 0) {
      await tx.team.deleteMany({ where: { id: { in: staleTeamIds } } });
    }

    const teamByName = new Map<string, string>();
    for (const team of draft.teams) {
      const saved = await tx.team.upsert({
        where: {
          eventId_divisionId_seed: {
            eventId: input.eventId,
            divisionId: input.divisionId,
            seed: team.seed,
          },
        },
        create: {
          eventId: input.eventId,
          divisionId: input.divisionId,
          name: team.name,
          seed: team.seed,
          bucket: team.bucket,
          pool: team.pool,
        },
        update: {
          name: team.name,
          bucket: team.bucket,
          pool: team.pool,
        },
      });
      teamByName.set(team.name, saved.id);
    }

    const remainingGames = await tx.game.findMany({
      where: { eventId: input.eventId, divisionId: input.divisionId },
      include: { team1: true, team2: true },
    });
    const existingByKey = indexExistingGames(remainingGames);
    for (const game of draft.games) {
      const fallbackSourceGameKey = makeSourceGameKey({
        stage: game.stage,
        pool: game.pool,
        team1Name: game.team1Name,
        team2Name: game.team2Name,
        sortOrder: game.sortOrder,
      });
      const existing = existingByKey.get(game.sourceGameKey) ?? existingByKey.get(fallbackSourceGameKey);
      const importedData = {
        eventId: input.eventId,
        divisionId: input.divisionId,
        stage: game.stage,
        label: game.label,
        pool: game.pool,
        championshipPath: game.championshipPath,
        sourceUrl: draft.sourceUrl,
        sourceGameKey: game.sourceGameKey,
        lastImportedAt: new Date(),
        resultSource: "IMPORTED" as const,
        manualOverride: false,
        team1Id: game.team1Name ? teamByName.get(game.team1Name) : undefined,
        team2Id: game.team2Name ? teamByName.get(game.team2Name) : undefined,
        team1Score: game.team1Score ?? null,
        team2Score: game.team2Score ?? null,
        status: game.status,
      };

      if (existing) {
        await tx.game.update({ where: { id: existing.id }, data: importedData });
      } else {
        await tx.game.create({ data: { ...importedData, sortOrder: game.sortOrder } });
      }
    }

    await tx.division.update({
      where: { id: input.divisionId },
      data: {
        name: draft.divisionName,
        gender: draft.gender,
        usauUrl: sourceUrl,
      },
    });
    await tx.importSource.upsert({
      where: { eventId_sourceUrl: { eventId: input.eventId, sourceUrl } },
      create: {
        eventId: input.eventId,
        divisionId: input.divisionId,
        provider: "USAU",
        sourceUrl,
        sourceTitle: draft.divisionName,
        lastImportedAt: new Date(),
      },
      update: {
        divisionId: input.divisionId,
        sourceTitle: draft.divisionName,
        isActive: true,
        lastImportedAt: new Date(),
      },
    });
  });

  await recalculateEventScores(input.eventId);
  revalidatePath("/admin/settings");
  revalidatePath("/admin/teams");
  revalidatePath("/admin/games");
  revalidatePath("/admin/entries");
  revalidatePath(`/events/${division.event.slug}`);
  revalidatePath(`/events/${division.event.slug}/leaderboard`);
}

export async function createBonusQuestionAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const prompt = String(formData.get("prompt") ?? "").trim();
  const points = Number(formData.get("points") ?? 0);
  const options = String(formData.get("options") ?? "")
    .split("\n")
    .map((option) => option.trim())
    .filter(Boolean);

  if (!prompt || !points || options.length < 2) {
    throw new Error("Bonus questions need a prompt, point value, and at least two options.");
  }

  await getPrisma().bonusQuestion.create({
    data: {
      eventId,
      prompt,
      points,
      sortOrder: 0,
      options: {
        create: options.map((label, index) => ({ label, sortOrder: index })),
      },
    },
  });
  revalidatePath("/admin/bonus");
}

export async function updateBonusQuestionAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const questionId = String(formData.get("questionId") ?? "");
  const prompt = String(formData.get("prompt") ?? "").trim();
  const points = Number(formData.get("points") ?? 0);
  const options = parseBonusOptions(String(formData.get("options") ?? ""));

  if (!eventId || !questionId || !prompt || !points || options.length < 2) {
    throw new Error("Bonus questions need a prompt, point value, and at least two options.");
  }

  const prisma = getPrisma();
  const existingQuestion = await prisma.bonusQuestion.findFirstOrThrow({
    where: { id: questionId, eventId },
    include: { event: { select: { slug: true } }, options: { orderBy: { sortOrder: "asc" } } },
  });

  await prisma.$transaction(async (tx) => {
    await tx.bonusQuestion.update({
      where: { id: questionId },
      data: { prompt, points },
    });

    await Promise.all(
      options.map((label, index) => {
        const existingOption = existingQuestion.options[index];
        if (existingOption) {
          return tx.bonusOption.update({
            where: { id: existingOption.id },
            data: { label, sortOrder: index },
          });
        }
        return tx.bonusOption.create({
          data: { questionId, label, sortOrder: index },
        });
      }),
    );

    const removedOptionIds = existingQuestion.options
      .slice(options.length)
      .map((option) => option.id);
    if (removedOptionIds.length) {
      await tx.bonusOption.deleteMany({ where: { id: { in: removedOptionIds } } });
    }
  });

  await recalculateEventScores(eventId);
  revalidateBonusAdmin(eventId, existingQuestion.event.slug);
}

export async function toggleBonusQuestionVisibilityAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const questionId = String(formData.get("questionId") ?? "");
  const isActive = String(formData.get("isActive") ?? "") === "true";
  const prisma = getPrisma();
  const question = await prisma.bonusQuestion.update({
    where: { id: questionId },
    data: { isActive },
    include: { event: { select: { slug: true } } },
  });

  await recalculateEventScores(eventId);
  revalidateBonusAdmin(eventId, question.event.slug);
}

export async function deleteBonusQuestionAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const questionId = String(formData.get("questionId") ?? "");
  const confirmed = String(formData.get("confirmDelete") ?? "") === "on";
  if (!confirmed) {
    throw new Error("Check confirm delete before deleting a bonus prop.");
  }

  const prisma = getPrisma();
  const question = await prisma.bonusQuestion.findFirstOrThrow({
    where: { id: questionId, eventId },
    include: { event: { select: { slug: true } } },
  });

  await prisma.bonusQuestion.delete({ where: { id: questionId } });
  await recalculateEventScores(eventId);
  revalidateBonusAdmin(eventId, question.event.slug);
}

export async function setCorrectBonusOptionAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const questionId = String(formData.get("questionId") ?? "");
  const optionId = String(formData.get("optionId") ?? "");
  const prisma = getPrisma();

  await prisma.bonusOption.updateMany({
    where: { questionId },
    data: { isCorrect: false },
  });
  await prisma.bonusOption.update({
    where: { id: optionId },
    data: { isCorrect: true },
  });

  await recalculateEventScores(eventId);
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { slug: true } });
  revalidateBonusAdmin(eventId, event?.slug);
}

function parseBonusOptions(value: string) {
  return value
    .split("\n")
    .map((option) => option.trim())
    .filter(Boolean);
}

function revalidateBonusAdmin(eventId: string, eventSlug?: string) {
  revalidatePath("/admin/bonus");
  revalidatePath("/admin/entries");
  revalidatePath("/admin/exports");
  revalidatePath("/");
  if (eventSlug) {
    revalidatePath(`/events/${eventSlug}`);
    revalidatePath(`/events/${eventSlug}/entry`);
    revalidatePath(`/events/${eventSlug}/leaderboard`);
  }
}

function indexExistingGames<
  T extends {
    sourceGameKey: string | null;
    stage: string;
    pool: string | null;
    team1?: { name: string } | null;
    team2?: { name: string } | null;
  },
>(games: T[]) {
  const buckets = new Map<string, T[]>();
  for (const game of games) {
    const fallbackKey = makeSourceGameKey({
      stage: game.stage,
      pool: game.pool ?? undefined,
      team1Name: game.team1?.name,
      team2Name: game.team2?.name,
    });
    for (const key of new Set([game.sourceGameKey, fallbackKey].filter(Boolean) as string[])) {
      buckets.set(key, [...(buckets.get(key) ?? []), game]);
    }
  }

  const index = new Map<string, T>();
  for (const [key, matches] of buckets) {
    if (matches.length === 1) index.set(key, matches[0]);
  }
  return index;
}
