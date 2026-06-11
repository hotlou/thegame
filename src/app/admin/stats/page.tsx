import { Card, Pill, SubmitButton } from "@/components/ui";
import { AdminEventSwitcher } from "@/components/admin-event-switcher";
import { getAdminEvent, getAllEvents } from "@/lib/events";
import { getPrisma } from "@/lib/prisma";
import { recalculateScoresAction } from "@/lib/admin-actions";
import { buildScoreAudit } from "@/lib/score-audit";
import { bucketName } from "@/lib/rules";
import type { PoolReport, PoolWinnerMethod } from "@/lib/scoring";

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  const [{ event: eventSlug }, events] = await Promise.all([searchParams, getAllEvents()]);
  const event = await getAdminEvent(eventSlug);
  if (!event)
    return (
      <Card>
        <p className="tg-body">No event found.</p>
      </Card>
    );

  const prisma = getPrisma();
  const [teams, games, questions, entries, storedTeamScores] = await Promise.all([
    prisma.team.findMany({
      where: { eventId: event.id },
      include: { division: true },
      orderBy: [{ divisionId: "asc" }, { seed: "asc" }],
    }),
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
    teams: teams.map((team) => ({
      id: team.id,
      name: team.name,
      bucket: team.bucket,
      divisionId: team.divisionId,
      pool: team.pool,
      poolRank: team.poolRank,
    })),
    games: games.map((game) => ({
      id: game.id,
      stage: game.stage,
      divisionId: game.divisionId,
      pool: game.pool,
      championshipPath: game.championshipPath,
      team1Id: game.team1Id,
      team2Id: game.team2Id,
      team1Score: game.team1Score,
      team2Score: game.team2Score,
      status: game.status,
    })),
    questions: questions.map((question) => ({
      id: question.id,
      prompt: question.prompt,
      points: question.points,
      isActive: question.isActive,
      options: question.options.map((option) => ({
        id: option.id,
        label: option.label,
        isCorrect: option.isCorrect,
      })),
    })),
    entries: entries.map((entry) => ({
      id: entry.id,
      displayName: entry.displayName,
      picks: entry.picks.map((pick) => ({
        teamId: pick.teamId,
        kind: pick.kind,
        teamBucket: pick.team.bucket,
      })),
      bonusAnswers: entry.bonusAnswers.map((answer) => ({
        questionId: answer.questionId,
        optionId: answer.optionId,
      })),
      storedScore: entry.score
        ? {
            teamPoints: entry.score.teamPoints,
            bonusQuestionPoints: entry.score.bonusQuestionPoints,
            totalPoints: entry.score.totalPoints,
          }
        : null,
    })),
  });

  const teamById = new Map(teams.map((team) => [team.id, team]));
  const storedWinnerIds = new Set(
    storedTeamScores.filter((score) => score.poolWinner).map((score) => score.teamId),
  );

  const pickCounts = new Map<string, { regular: number; bonus: number }>();
  for (const entry of entries) {
    for (const pick of entry.picks) {
      const counts = pickCounts.get(pick.teamId) ?? { regular: 0, bonus: 0 };
      if (pick.kind === "BONUS") counts.bonus += 1;
      else counts.regular += 1;
      pickCounts.set(pick.teamId, counts);
    }
  }
  const pickTotal = (teamId: string) => {
    const counts = pickCounts.get(teamId);
    return counts ? counts.regular + counts.bonus : 0;
  };

  const divisions = [...new Map(teams.map((team) => [team.divisionId, team.division])).values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );

  const mostPicked = [...teams].sort((a, b) => pickTotal(b.id) - pickTotal(a.id))[0];
  const topBonusPick = [...teams].sort(
    (a, b) => (pickCounts.get(b.id)?.bonus ?? 0) - (pickCounts.get(a.id)?.bonus ?? 0),
  )[0];
  const neverPicked = teams.filter((team) => pickTotal(team.id) === 0).length;

  const answerCounts = new Map<string, number>();
  for (const entry of entries) {
    for (const answer of entry.bonusAnswers) {
      answerCounts.set(answer.optionId, (answerCounts.get(answer.optionId) ?? 0) + 1);
    }
  }

  const poolProblems = audit.poolReports.filter((report) => !report.winnerTeamId);
  const recalcNeeded = audit.poolReports.filter(
    (report) => report.winnerTeamId && !storedWinnerIds.has(report.winnerTeamId),
  );
  const bonusProblems = audit.bonusQuestionAudits.filter((questionAudit) => questionAudit.issue);

  return (
    <>
      <AdminEventSwitcher events={events} currentSlug={event.slug} basePath="/admin/stats" />
      <div className="tg-eyebrow">
        <h2>Stats &amp; Audit</h2>
        <span className="meta">{event.name} · {entries.length} entries</span>
      </div>

      <div
        className="tg-grid"
        style={{ marginTop: 16, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}
      >
        <StatTile label="Entries" value={`${entries.length}`} />
        <StatTile
          label="Most picked team"
          value={mostPicked && pickTotal(mostPicked.id) > 0 ? mostPicked.name : "—"}
          detail={mostPicked && pickTotal(mostPicked.id) > 0 ? `${pickTotal(mostPicked.id)} picks` : undefined}
        />
        <StatTile
          label="Top bonus pick"
          value={topBonusPick && (pickCounts.get(topBonusPick.id)?.bonus ?? 0) > 0 ? topBonusPick.name : "—"}
          detail={
            topBonusPick && (pickCounts.get(topBonusPick.id)?.bonus ?? 0) > 0
              ? `${pickCounts.get(topBonusPick.id)!.bonus} entries`
              : undefined
          }
        />
        <StatTile label="Teams never picked" value={`${neverPicked}`} detail={`of ${teams.length} teams`} />
      </div>

      <Card style={{ marginTop: 20 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <h1 className="tg-h2">Scoring audit</h1>
          <span style={{ flex: 1 }} />
          <form action={recalculateScoresAction}>
            <input type="hidden" name="eventId" value={event.id} />
            <SubmitButton variant="alt">Recalculate all scores</SubmitButton>
          </form>
        </div>

        <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Pill tone={audit.drifts.length ? "red" : "accent"}>
            {audit.drifts.length
              ? `${audit.drifts.length} entr${audit.drifts.length === 1 ? "y" : "ies"} with stale scores`
              : "Entry scores match the current rules"}
          </Pill>
          <Pill tone={poolProblems.length ? "red" : "accent"}>
            {poolProblems.length
              ? `${poolProblems.length} pool${poolProblems.length === 1 ? "" : "s"} without a winner`
              : "Every pool has a winner"}
          </Pill>
          <Pill tone={bonusProblems.length ? "red" : "accent"}>
            {bonusProblems.length
              ? `${bonusProblems.length} bonus prop${bonusProblems.length === 1 ? "" : "s"} not scoring`
              : "Bonus props are scoring"}
          </Pill>
        </div>
        {(audit.drifts.length > 0 || recalcNeeded.length > 0) && (
          <p className="tg-body-sm tg-muted" style={{ marginTop: 8 }}>
            Stale scores mean the stored leaderboard does not match what the current rules would award (for
            example, pool winner bonuses resolved by tiebreakers). Hit <strong>Recalculate all scores</strong>{" "}
            to bring the leaderboard up to date.
          </p>
        )}

        <h2 className="tg-h4" style={{ marginTop: 20 }}>Pool winners</h2>
        <div style={{ marginTop: 8, overflowX: "auto" }}>
          <table className="tg-table" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th>Division</th>
                <th>Pool</th>
                <th>Games</th>
                <th>Standings</th>
                <th>Pool winner (+10)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {audit.poolReports.map((report) => {
                const division = teamById.get(report.records[0]?.teamId)?.division;
                const winner = report.winnerTeamId ? teamById.get(report.winnerTeamId) : null;
                return (
                  <tr key={`${report.divisionId}:${report.pool}`}>
                    <td>{division ? divisionLabel(division) : report.divisionId}</td>
                    <td className="tg-strong">{report.pool}</td>
                    <td className="tg-muted">
                      {report.completedGameCount}/{report.expectedGameCount} final
                    </td>
                    <td className="tg-muted">{standingsSummary(report, teamById)}</td>
                    <td className="tg-strong">
                      {winner ? winner.name : "—"}
                      {report.method && (
                        <span className="tg-muted" style={{ fontWeight: 400 }}>
                          {" "}· {methodLabel(report.method)}
                        </span>
                      )}
                    </td>
                    <td>{poolStatus(report, storedWinnerIds)}</td>
                  </tr>
                );
              })}
              {audit.poolReports.length === 0 && (
                <tr>
                  <td colSpan={6} className="tg-muted" style={{ textAlign: "center", padding: 24 }}>
                    No pools found. Assign teams to pools on the Teams page.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {poolProblems.some((report) => report.unresolvedTieTeamIds.length > 0) && (
          <p className="tg-body-sm tg-muted" style={{ marginTop: 8 }}>
            Unresolved ties cannot be broken from game scores alone. Set <strong>Pool rank = 1</strong> on the
            real winner from the Teams page and scores will update automatically.
          </p>
        )}

        <h2 className="tg-h4" style={{ marginTop: 24 }}>Bonus props</h2>
        <div style={{ marginTop: 8, overflowX: "auto" }}>
          <table className="tg-table" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th>Prompt</th>
                <th>Points</th>
                <th>Visible</th>
                <th>Correct answer</th>
                <th>Answers</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {audit.bonusQuestionAudits.map((questionAudit) => (
                <tr key={questionAudit.questionId}>
                  <td className="tg-strong">{questionAudit.prompt}</td>
                  <td className="rank-cell">{questionAudit.points}</td>
                  <td>{questionAudit.isActive ? "Yes" : "No"}</td>
                  <td>
                    {questionAudit.correctOptionLabel ?? <Pill tone="red">Not set</Pill>}
                  </td>
                  <td className="tg-muted">
                    {questionAudit.answerCount}
                    {questionAudit.correctOptionLabel ? ` (${questionAudit.correctAnswerCount} correct)` : ""}
                  </td>
                  <td>
                    {questionAudit.issue ? (
                      <span className="tg-body-sm" style={{ color: "var(--danger)" }}>{questionAudit.issue}</span>
                    ) : (
                      <Pill tone="accent">Scoring</Pill>
                    )}
                  </td>
                </tr>
              ))}
              {audit.bonusQuestionAudits.length === 0 && (
                <tr>
                  <td colSpan={6} className="tg-muted" style={{ textAlign: "center", padding: 24 }}>
                    No bonus props for this event.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {audit.drifts.length > 0 && (
          <>
            <h2 className="tg-h4" style={{ marginTop: 24 }}>Stale entry scores</h2>
            <div style={{ marginTop: 8, overflowX: "auto" }}>
              <table className="tg-table" style={{ minWidth: 560 }}>
                <thead>
                  <tr>
                    <th>Entry</th>
                    <th>Stored total</th>
                    <th>Expected total</th>
                    <th>Difference</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.drifts.map((drift) => (
                    <tr key={drift.entryId}>
                      <td className="tg-strong">{drift.displayName}</td>
                      <td className="rank-cell">{formatPoints(drift.stored?.totalPoints ?? 0)}</td>
                      <td className="rank-cell">{formatPoints(drift.expected.totalPoints)}</td>
                      <td className="rank-cell">
                        {formatSignedPoints(drift.expected.totalPoints - (drift.stored?.totalPoints ?? 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {divisions.map((division) => {
        const divisionTeams = teams
          .filter((team) => team.divisionId === division.id)
          .sort((a, b) => pickTotal(b.id) - pickTotal(a.id) || a.seed - b.seed);
        const maxPicks = Math.max(1, ...divisionTeams.map((team) => pickTotal(team.id)));
        return (
          <Card key={division.id} style={{ marginTop: 20 }}>
            <h1 className="tg-h2">Pick popularity · {divisionLabel(division)}</h1>
            <p className="tg-body-sm tg-muted" style={{ marginTop: 6 }}>
              How many of the {entries.length} entries picked each team. Bonus = picked in the multiplier slot.
            </p>
            <div style={{ marginTop: 12, overflowX: "auto" }}>
              <table className="tg-table" style={{ minWidth: 680 }}>
                <thead>
                  <tr>
                    <th>Seed</th>
                    <th>Team</th>
                    <th>Tier</th>
                    <th>Picks</th>
                    <th>Bonus</th>
                    <th style={{ width: "34%" }}>Share of entries</th>
                  </tr>
                </thead>
                <tbody>
                  {divisionTeams.map((team) => {
                    const counts = pickCounts.get(team.id) ?? { regular: 0, bonus: 0 };
                    const total = counts.regular + counts.bonus;
                    return (
                      <tr key={team.id}>
                        <td className="tg-muted">{team.seed}</td>
                        <td className="tg-strong">{team.name}</td>
                        <td className="tg-muted">{bucketName(team.bucket)}</td>
                        <td className="rank-cell">{total}</td>
                        <td className="rank-cell">{counts.bonus}</td>
                        <td>
                          <BarCell
                            count={total}
                            max={maxPicks}
                            label={entries.length ? `${Math.round((total / entries.length) * 100)}%` : "0%"}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}

      <Card style={{ marginTop: 20 }}>
        <h1 className="tg-h2">Bonus prop answers</h1>
        <p className="tg-body-sm tg-muted" style={{ marginTop: 6 }}>
          How entries answered each prop. The correct answer is highlighted.
        </p>
        <div style={{ marginTop: 16, display: "grid", gap: 22 }}>
          {questions.map((question) => {
            const totalAnswers = question.options.reduce(
              (sum, option) => sum + (answerCounts.get(option.id) ?? 0),
              0,
            );
            const maxAnswers = Math.max(1, ...question.options.map((option) => answerCounts.get(option.id) ?? 0));
            return (
              <section key={question.id}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <h2 className="tg-h4" style={{ textTransform: "none", letterSpacing: 0 }}>{question.prompt}</h2>
                  <Pill>{question.points} pts</Pill>
                  {!question.isActive && <Pill tone="red">Hidden</Pill>}
                  <span className="tg-body-sm tg-muted">{totalAnswers} answers</span>
                </div>
                <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
                  {question.options.map((option) => {
                    const count = answerCounts.get(option.id) ?? 0;
                    return (
                      <div
                        key={option.id}
                        style={{ display: "grid", gridTemplateColumns: "minmax(140px, 0.8fr) 1.2fr 72px", gap: 10, alignItems: "center" }}
                      >
                        <span className="tg-body-sm" style={{ fontWeight: option.isCorrect ? 700 : 400 }}>
                          {option.isCorrect ? "✓ " : ""}{option.label}
                        </span>
                        <BarCell count={count} max={maxAnswers} highlight={option.isCorrect} />
                        <span className="tg-body-sm tg-muted" style={{ textAlign: "right", fontFamily: "var(--font-mono)" }}>
                          {count}{totalAnswers ? ` · ${Math.round((count / totalAnswers) * 100)}%` : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {questions.length === 0 && <p className="tg-body-sm tg-muted">No bonus props for this event.</p>}
        </div>
      </Card>
    </>
  );
}

function StatTile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Card>
      <p
        style={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: "var(--muted)",
        }}
      >
        {label}
      </p>
      <p className="tg-h2" style={{ marginTop: 8, letterSpacing: "-0.01em" }}>{value}</p>
      {detail && <p className="tg-body-sm tg-muted" style={{ marginTop: 4 }}>{detail}</p>}
    </Card>
  );
}

function BarCell({
  count,
  max,
  label,
  highlight,
}: {
  count: number;
  max: number;
  label?: string;
  highlight?: boolean;
}) {
  const pct = max > 0 ? Math.round((count / max) * 100) : 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div
        style={{
          flex: 1,
          minWidth: 90,
          height: 12,
          borderRadius: 3,
          border: "1px solid var(--line)",
          background: "var(--panel-strong)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            background: highlight ? "var(--accent-strong)" : "var(--accent)",
            opacity: highlight ? 1 : 0.65,
          }}
        />
      </div>
      {label && (
        <span className="tg-body-sm tg-muted" style={{ fontFamily: "var(--font-mono)", minWidth: 38, textAlign: "right" }}>
          {label}
        </span>
      )}
    </div>
  );
}

function divisionLabel(division: { name: string; gender: string }) {
  if (division.gender === "MENS") return `Men's · ${division.name}`;
  if (division.gender === "WOMENS") return `Women's · ${division.name}`;
  return division.name;
}

function methodLabel(method: PoolWinnerMethod) {
  switch (method) {
    case "EXPLICIT_RANK":
      return "set manually";
    case "OUTRIGHT":
      return "best record";
    case "HEAD_TO_HEAD":
      return "head-to-head tiebreak";
    case "HEAD_TO_HEAD_POINT_DIFF":
      return "head-to-head point diff";
    case "POOL_POINT_DIFF":
      return "pool point diff";
  }
}

function standingsSummary(
  report: PoolReport,
  teamById: Map<string, { name: string }>,
) {
  return [...report.records]
    .sort((a, b) => b.wins - a.wins || b.pointDiff - a.pointDiff)
    .map((record) => `${teamById.get(record.teamId)?.name ?? "?"} ${record.wins}-${record.losses}`)
    .join(", ");
}

function poolStatus(report: PoolReport, storedWinnerIds: Set<string>) {
  if (!report.isComplete) {
    return <Pill tone="red">Incomplete</Pill>;
  }
  if (!report.winnerTeamId) {
    return <Pill tone="red">{report.unresolvedTieTeamIds.length ? "Unresolved tie" : "No winner"}</Pill>;
  }
  if (!storedWinnerIds.has(report.winnerTeamId)) {
    return <Pill tone="red">Needs recalc</Pill>;
  }
  return <Pill tone="accent">Awarded</Pill>;
}

function formatPoints(points: number) {
  return Number.isInteger(points) ? `${points}` : points.toFixed(1);
}

function formatSignedPoints(points: number) {
  const formatted = formatPoints(Math.abs(points));
  return points >= 0 ? `+${formatted}` : `-${formatted}`;
}
