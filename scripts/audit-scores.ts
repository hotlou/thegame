import { PrismaClient } from "@prisma/client";
import { buildScoreAudit } from "../src/lib/score-audit";
import { recalculateEventScores } from "../src/lib/score-service";
import type { PoolWinnerMethod } from "../src/lib/scoring";

const prisma = new PrismaClient();

type Options = {
  slug?: string;
  fix: boolean;
};

function parseArgs(argv: string[]): Options {
  const options: Options = { fix: false };
  for (const arg of argv) {
    if (arg === "--fix") options.fix = true;
    else if (arg.startsWith("--slug=")) options.slug = arg.slice("--slug=".length);
    else if (!arg.startsWith("--")) options.slug = arg;
    else throw new Error(`Unknown argument: ${arg}. Usage: audit-scores [--slug=<event-slug>] [--fix]`);
  }
  return options;
}

const methodLabels: Record<PoolWinnerMethod, string> = {
  EXPLICIT_RANK: "set manually via pool rank",
  OUTRIGHT: "best record outright",
  HEAD_TO_HEAD: "head-to-head tiebreak",
  HEAD_TO_HEAD_POINT_DIFF: "head-to-head point diff tiebreak",
  POOL_POINT_DIFF: "pool point diff tiebreak",
};

function formatPoints(points: number) {
  return Number.isInteger(points) ? `${points}` : points.toFixed(1);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  const event = options.slug
    ? await prisma.event.findUnique({ where: { slug: options.slug } })
    : await prisma.event.findFirst({ orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }] });
  if (!event) {
    throw new Error(options.slug ? `No event with slug "${options.slug}".` : "No events in the database.");
  }

  const [teams, games, questions, entries, storedTeamScores] = await Promise.all([
    prisma.team.findMany({ where: { eventId: event.id }, include: { division: true } }),
    prisma.game.findMany({ where: { eventId: event.id } }),
    prisma.bonusQuestion.findMany({
      where: { eventId: event.id },
      include: { options: { orderBy: { sortOrder: "asc" } } },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.entry.findMany({
      where: { eventId: event.id },
      include: { picks: { include: { team: true } }, bonusAnswers: true, score: true },
    }),
    prisma.teamScore.findMany({ where: { eventId: event.id } }),
  ]);

  const audit = buildScoreAudit({
    teams,
    games,
    questions,
    entries: entries.map((entry) => ({
      id: entry.id,
      displayName: entry.displayName,
      picks: entry.picks.map((pick) => ({
        teamId: pick.teamId,
        kind: pick.kind,
        teamBucket: pick.team.bucket,
      })),
      bonusAnswers: entry.bonusAnswers,
      storedScore: entry.score,
    })),
  });

  const teamById = new Map(teams.map((team) => [team.id, team]));
  const storedWinnerIds = new Set(
    storedTeamScores.filter((score) => score.poolWinner).map((score) => score.teamId),
  );

  console.log(`\n=== Score audit: ${event.name} (${event.slug}) ===`);
  console.log(`${teams.length} teams · ${games.length} games · ${entries.length} entries · ${questions.length} bonus props`);

  console.log(`\n--- Pool winners (+10 bonus) ---`);
  const problems: string[] = [];
  for (const report of audit.poolReports) {
    const division = teamById.get(report.records[0]?.teamId)?.division;
    const divisionName = division ? `${division.gender === "MENS" ? "Men's" : division.gender === "WOMENS" ? "Women's" : ""} ${division.name}`.trim() : report.divisionId;
    const standings = [...report.records]
      .sort((a, b) => b.wins - a.wins || b.pointDiff - a.pointDiff)
      .map((record) => {
        const name = teamById.get(record.teamId)?.name ?? record.teamId;
        return `${name} ${record.wins}-${record.losses} (${record.pointDiff >= 0 ? "+" : ""}${record.pointDiff})`;
      })
      .join(", ");

    console.log(`\n${divisionName} · Pool ${report.pool} — ${report.completedGameCount}/${report.expectedGameCount} games final`);
    console.log(`  ${standings}`);

    if (!report.isComplete) {
      console.log(`  ⚠ Pool incomplete — no winner can be awarded yet.`);
      problems.push(`${divisionName} Pool ${report.pool}: only ${report.completedGameCount}/${report.expectedGameCount} games are FINAL. Check the Results page for missing scores.`);
      continue;
    }
    if (!report.winnerTeamId) {
      const tied = report.unresolvedTieTeamIds.map((id) => teamById.get(id)?.name ?? id).join(", ");
      console.log(`  ⚠ No winner — unresolved tie between: ${tied || "(none)"}`);
      problems.push(`${divisionName} Pool ${report.pool}: tie cannot be broken from scores. Set poolRank=1 on the real winner via Admin → Teams.`);
      continue;
    }
    const winnerName = teamById.get(report.winnerTeamId)?.name ?? report.winnerTeamId;
    const stored = storedWinnerIds.has(report.winnerTeamId) ? "stored ✓" : "NOT yet stored — needs recalc";
    console.log(`  Winner: ${winnerName} (${methodLabels[report.method!]}) [${stored}]`);
    if (!storedWinnerIds.has(report.winnerTeamId)) {
      problems.push(`${divisionName} Pool ${report.pool}: ${winnerName} should have the pool winner bonus but the stored scores predate it. Run with --fix or press "Recalculate all scores" in Admin → Stats.`);
    }
  }
  if (audit.poolReports.length === 0) console.log("  (no pools found)");

  console.log(`\n--- Bonus props ---`);
  for (const questionAudit of audit.bonusQuestionAudits) {
    const status = questionAudit.issue
      ? `⚠ ${questionAudit.issue}`
      : `scoring ✓ — correct: "${questionAudit.correctOptionLabel}", ${questionAudit.correctAnswerCount}/${questionAudit.answerCount} entries earned +${questionAudit.points}`;
    console.log(`  [${questionAudit.isActive ? "visible" : "hidden"}] ${questionAudit.prompt} (${questionAudit.points} pts): ${status}`);
    if (questionAudit.issue) {
      problems.push(`Bonus prop "${questionAudit.prompt}": ${questionAudit.issue}`);
    }
  }
  if (audit.bonusQuestionAudits.length === 0) console.log("  (none)");

  console.log(`\n--- Entry score drift ---`);
  if (audit.drifts.length === 0) {
    console.log("  All stored entry scores match what the current rules would award. ✓");
  } else {
    for (const drift of audit.drifts) {
      const stored = drift.stored
        ? `${formatPoints(drift.stored.totalPoints)} (team ${formatPoints(drift.stored.teamPoints)} + bonus ${formatPoints(drift.stored.bonusQuestionPoints)})`
        : "missing";
      const expected = `${formatPoints(drift.expected.totalPoints)} (team ${formatPoints(drift.expected.teamPoints)} + bonus ${formatPoints(drift.expected.bonusQuestionPoints)})`;
      console.log(`  ${drift.displayName}: stored ${stored} → expected ${expected}`);
    }
    problems.push(`${audit.drifts.length} entries have stale stored scores. Run with --fix or press "Recalculate all scores" in Admin → Stats.`);
  }

  console.log(`\n--- Summary ---`);
  if (problems.length === 0) {
    console.log("  No problems found. ✓");
  } else {
    problems.forEach((problem, index) => console.log(`  ${index + 1}. ${problem}`));
  }

  if (options.fix) {
    console.log(`\nRecalculating scores for ${event.slug}...`);
    await recalculateEventScores(event.id);
    console.log("Done. Re-run the audit to confirm.");
  } else if (problems.length > 0) {
    console.log(`\nRun again with --fix to recalculate and store scores under the current rules.`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
