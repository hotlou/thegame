import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { Card, ButtonLink, PageShell, Pill } from "@/components/ui";
import { SiteNav } from "@/components/site-nav";
import { AdRail, InlineTableAd, TextAd, textAdForIndex } from "@/components/ad-slot";
import { LiveStatus } from "@/components/live-status";
import { getPrisma } from "@/lib/prisma";
import { entryIsLocked, picksAreVisible } from "@/lib/events";
import { bucketLabel, bucketName } from "@/lib/rules";
import { pointsByStage } from "@/lib/scoring";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPrisma().event.findUnique({
    where: { slug },
    select: { name: true, isLocked: true, entryLockAt: true },
  });
  if (!event) return { title: "Event not found" };
  const locked = event.isLocked || (event.entryLockAt ? new Date(event.entryLockAt) <= new Date() : false);
  const description = locked
    ? `${event.name} entries are locked. Track the leaderboard on TheGame, Ultiworld's free pick'em.`
    : `Pick four regular teams plus one bonus team for ${event.name}. Free pick'em from Ultiworld.`;
  const url = `/events/${slug}`;
  return {
    title: event.name,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: `${event.name} · TheGame`,
      description,
      url,
      type: "article",
    },
    twitter: {
      title: `${event.name} · TheGame`,
      description,
    },
  };
}

export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ team?: string }>;
}) {
  const [{ slug }, query, session] = await Promise.all([params, searchParams, auth()]);
  const event = await getPrisma().event.findUnique({
    where: { slug },
    include: {
      divisions: { orderBy: { sortOrder: "asc" } },
      teams: {
        include: { division: true, scores: true },
        orderBy: [{ division: { sortOrder: "asc" } }, { seed: "asc" }],
      },
      games: {
        include: { division: true, team1: true, team2: true },
        orderBy: [{ division: { sortOrder: "asc" } }, { sortOrder: "asc" }, { startsAt: "asc" }],
      },
      bonusQuestions: { where: { isActive: true }, include: { options: true }, orderBy: { sortOrder: "asc" } },
      bingoGame: { select: { id: true, cardsLockedAt: true } },
    },
  });
  if (!event) notFound();

  const locked = entryIsLocked(event);
  const visible = picksAreVisible(event);
  const dateMeta = event.startsAt ? formatDate(event.startsAt) : null;
  const selectedTeam = event.teams.find((team) => team.id === query.team) ?? event.teams[0] ?? null;

  const [latestImport, myEntry, pickCounts] = await Promise.all([
    getPrisma().importSource.aggregate({
      where: { eventId: event.id, isActive: true },
      _max: { lastImportedAt: true },
    }),
    session?.user?.id
      ? getPrisma().entry.findUnique({
          where: { eventId_userId: { eventId: event.id, userId: session.user.id } },
          select: { id: true },
        })
      : Promise.resolve(null),
    getPrisma().entryPick.groupBy({
      by: ["teamId"],
      where: { entry: { eventId: event.id } },
      _count: { _all: true },
    }),
  ]);
  const totalEntries = await getPrisma().entry.count({ where: { eventId: event.id } });
  const pickCountByTeam = new Map(pickCounts.map((row) => [row.teamId, row._count._all]));

  const primaryCtaHref = !session?.user
    ? `/sign-in?callbackUrl=${encodeURIComponent(`/events/${event.slug}/entry`)}`
    : `/events/${event.slug}/entry`;
  const primaryCtaLabel = !session?.user
    ? locked
      ? "Sign in to view your entry"
      : "Sign in to make picks"
    : myEntry
      ? locked
        ? "View my entry"
        : "Edit my entry"
      : locked
        ? "Entries closed"
        : "Make my picks";

  return (
    <PageShell>
      <SiteNav eventSlug={slug} />

      <div className="tg-eyebrow">
        <h2>The Headline Event</h2>
        {dateMeta && <span className="meta">{dateMeta}</span>}
      </div>

      <div className="tg-grid tg-grid--hero">
        <section>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Pill tone={locked ? "red" : "accent"}>{locked ? "Entries locked" : "Entries open"}</Pill>
            <Pill>{visible ? "Picks visible" : "Picks hidden until lock"}</Pill>
          </div>
          <h1 className="tg-h-hero" style={{ marginTop: 14 }}>
            {event.name}
          </h1>
          <p className="tg-byline">
            By <strong>Ultiworld Staff</strong>
            {event.updatedAt ? <> · Updated {formatDate(event.updatedAt)}</> : null}
          </p>
          <p className="tg-body" style={{ marginTop: 14, maxWidth: 580 }}>
            Pick four regular teams by seed tier, then designate one extra bonus team. Your five teams must
            include at least two men&apos;s teams and two women&apos;s teams.
          </p>
          <div style={{ marginTop: 22, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <ButtonLink href={primaryCtaHref}>{primaryCtaLabel}</ButtonLink>
            <ButtonLink href={`/events/${event.slug}/leaderboard`} variant="alt">
              Leaderboard
            </ButtonLink>
            {event.bingoGame && (
              <ButtonLink href={`/events/${event.slug}/bingo`} variant="alt">
                {event.bingoGame.cardsLockedAt ? "Stream bingo" : "Get a bingo card"}
              </ButtonLink>
            )}
            <LiveStatus lastImportedAt={latestImport._max.lastImportedAt} />
          </div>
        </section>

        <Card>
          <h2 className="tg-h4">Scoring</h2>
          <dl className="tg-dl">
            <dt>Pool win</dt>
            <dd>10</dd>
            <dt>Pool winner</dt>
            <dd>10</dd>
            <dt>Prequarter</dt>
            <dd>10</dd>
            <dt>Quarter</dt>
            <dd>15</dd>
            <dt>Semi</dt>
            <dd>20</dd>
            <dt>Final</dt>
            <dd>25</dd>
          </dl>
        </Card>
      </div>

      <TextAd partner="combat" />

      <div className="tg-eyebrow">
        <h2>Results</h2>
        <span className="meta">{event.games.filter((game) => game.status === "FINAL").length} finals</span>
      </div>
      {event.games.length === 0 ? (
        <Card>
          <p className="tg-body-sm tg-muted">Results will appear here after the USAU schedule import is saved.</p>
        </Card>
      ) : (
        <section className="results-layout">
          <div className="division-results">
            {event.divisions.map((division) => {
              const teams = event.teams.filter((team) => team.divisionId === division.id);
              const games = event.games.filter((game) => game.divisionId === division.id);
              const leader = [...teams].sort(compareResultTeams)[0];
              return (
                <Card key={division.id}>
                  <div className="result-card__header">
                    <div>
                      <h3 className="tg-h4">{division.name}</h3>
                      <p className="tg-body-sm tg-muted" style={{ marginTop: 4 }}>
                        {games.filter((game) => game.status === "FINAL").length} final results
                      </p>
                    </div>
                    {leader && (
                      <span className="tg-pill tg-pill--accent">
                        Leader: {leader.name}
                      </span>
                    )}
                  </div>
                  <div className="tg-results__desktop" style={{ overflowX: "auto" }}>
                    <table className="tg-table results-table">
                      <thead>
                        <tr>
                          <th>Seed</th>
                          <th>Team</th>
                          <th>Record</th>
                          <th>Pool</th>
                          <th>Bracket</th>
                          <th>Picked</th>
                          <th>Pts</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...teams].sort(compareResultTeams).flatMap((team, teamIndex, sortedTeams) => {
                          const score = team.scores[0] ?? blankTeamScore();
                          const picked = pickCountByTeam.get(team.id) ?? 0;
                          const pct = visible && totalEntries > 0 ? Math.round((picked / totalEntries) * 100) : null;
                          const row = (
                            <tr key={team.id}>
                              <td className="rank-cell">{team.seed}</td>
                              <td>
                                <Link className="tg-inline-link" href={`/events/${event.slug}?team=${team.id}#team-journey`}>
                                  {team.name}
                                </Link>
                              </td>
                              <td>{teamRecord(team.id, games)}</td>
                              <td className="tg-muted">
                                {score.poolWins}-{poolLosses(team.id, games)}
                                {score.poolWinner ? " W" : ""}
                              </td>
                              <td className="tg-muted">{bracketSummary(score)}</td>
                              <td className="tg-muted" title={pct != null ? `Picked by ${picked} of ${totalEntries} entries` : "Hidden until lock"}>
                                {pct != null ? `${pct}%` : "—"}
                              </td>
                              <td className="tg-strong">{formatScore(score.basePoints)}</td>
                            </tr>
                          );
                          const isFifth = (teamIndex + 1) % 5 === 0;
                          const hasMore = teamIndex < sortedTeams.length - 1;
                          if (!isFifth || !hasMore) return [row];
                          const adIndex = Math.floor((teamIndex + 1) / 5) - 1;
                          return [row, <InlineTableAd key={`ad-${teamIndex}`} index={adIndex} colSpan={7} />];
                        })}
                        {teams.length === 0 && (
                          <tr>
                            <td colSpan={7} className="tg-muted" style={{ textAlign: "center", padding: 18 }}>
                              No teams imported yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <ul className="tg-results__mobile">
                    {[...teams].sort(compareResultTeams).flatMap((team, teamIndex, sortedTeams) => {
                      const score = team.scores[0] ?? blankTeamScore();
                      const picked = pickCountByTeam.get(team.id) ?? 0;
                      const pct = visible && totalEntries > 0 ? Math.round((picked / totalEntries) * 100) : null;
                      const items = [
                        <li key={team.id} className="tg-result-card">
                          <div className="tg-result-card__top">
                            <span className="tg-result-card__seed">#{team.seed}</span>
                            <Link className="tg-result-card__name tg-inline-link" href={`/events/${event.slug}?team=${team.id}#team-journey`}>
                              {team.name}
                            </Link>
                            <span className="tg-result-card__pts">{formatScore(score.basePoints)}<span className="tg-result-card__pts-label"> pts</span></span>
                          </div>
                          <div className="tg-result-card__meta">
                            <span>{teamRecord(team.id, games)} record</span>
                            <span>{score.poolWins}-{poolLosses(team.id, games)} pool{score.poolWinner ? " · W" : ""}</span>
                            <span>{bracketSummary(score)}</span>
                            {pct != null && <span>Picked {pct}%</span>}
                          </div>
                        </li>,
                      ];
                      const isFifth = (teamIndex + 1) % 5 === 0;
                      const hasMore = teamIndex < sortedTeams.length - 1;
                      if (isFifth && hasMore) {
                        const adIndex = Math.floor((teamIndex + 1) / 5) - 1;
                        items.push(
                          <li key={`ad-${teamIndex}`} className="tg-result-card-ad">
                            <TextAd partner={textAdForIndex(adIndex)} />
                          </li>,
                        );
                      }
                      return items;
                    })}
                    {teams.length === 0 && (
                      <li className="tg-muted" style={{ textAlign: "center", padding: 18 }}>
                        No teams imported yet.
                      </li>
                    )}
                  </ul>
                </Card>
              );
            })}
          </div>

          {selectedTeam && (
            <Card>
              <div id="team-journey" className="team-journey">
                <div className="result-card__header">
                  <div>
                    <h3 className="tg-h4">{selectedTeam.name} results</h3>
                    <p className="tg-body-sm tg-muted" style={{ marginTop: 4 }}>
                      {selectedTeam.division.name} · seed {selectedTeam.seed} · {bucketLabel(selectedTeam.bucket)}
                    </p>
                  </div>
                </div>
                <ol className="journey-list">
                  {teamResultRows(
                    selectedTeam,
                    event.games.filter((game) => game.team1Id === selectedTeam.id || game.team2Id === selectedTeam.id),
                  ).map((row) => (
                    <li key={row.id}>
                      <span className="journey-list__stage">{row.stage}</span>
                      <span>
                        <strong>{row.result}</strong>
                        <span className="tg-muted"> {row.detail}</span>
                      </span>
                      <span className={row.score === "TBD" ? "tg-muted" : "journey-list__score"}>
                        {row.score}
                      </span>
                      <span className={row.points > 0 ? "journey-list__points" : "tg-muted"}>
                        {formatPointDelta(row.points)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </Card>
          )}
        </section>
      )}

      <div className="tg-eyebrow">
        <h2>The Tiers</h2>
        <span className="meta">Pick rules</span>
      </div>
      <section className="tg-grid tg-grid--3">
        <Card>
          <h2 className="tg-h4">Favorites</h2>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 6 }}>
            Seeds 1–5. Pick one regular team.
          </p>
        </Card>
        <Card>
          <h2 className="tg-h4">Contenders</h2>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 6 }}>
            Seeds 6–12. Pick two regular teams.
          </p>
        </Card>
        <Card>
          <h2 className="tg-h4">Underdogs</h2>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 6 }}>
            Seeds 13–20. Pick one regular team.
          </p>
        </Card>
      </section>

      <TextAd partner="unbench" />

      <div className="tg-eyebrow">
        <h2>Field of Play</h2>
        <span className="meta">{event.teams.length} teams</span>
      </div>
      {event.divisions.length === 0 ? (
        <Card>
          <p className="tg-body-sm tg-muted">Teams will appear here after the USAU schedule import is saved.</p>
        </Card>
      ) : (
        <div className="tg-grid tg-grid--2">
          {event.divisions.map((division) => {
            const teams = event.teams.filter((team) => team.divisionId === division.id);
            return (
              <div key={division.id}>
                <h3 className="tg-h4" style={{ marginBottom: 8, color: "var(--secondary)" }}>
                  {division.name}
                </h3>
                <ol className="tg-team-list">
                  {teams.map((team) => {
                    const picked = pickCountByTeam.get(team.id) ?? 0;
                    const pct = visible && totalEntries > 0 ? Math.round((picked / totalEntries) * 100) : null;
                    return (
                      <li key={team.id}>
                        <span className="rank">{team.seed}</span>
                        <Link className="name" href={`/events/${event.slug}?team=${team.id}#team-journey`}>
                          {team.name}
                        </Link>
                        <span className="bucket">{bucketName(team.bucket)}</span>
                        {pct != null && (
                          <span className="tg-team-list__consensus" title={`Picked by ${picked} of ${totalEntries} entries`}>
                            {pct}%
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {teams.length === 0 && <p className="tg-body-sm tg-muted">No teams imported yet.</p>}
              </div>
            );
          })}
        </div>
      )}

      {event.bonusQuestions.length > 0 && (
        <p className="tg-body-sm tg-muted" style={{ marginTop: 16 }}>
          Bonus props are included on the{" "}
          <Link className="tg-inline-link" href={`/events/${event.slug}/entry`}>
            entry form
          </Link>
          .
        </p>
      )}

      <AdRail />
    </PageShell>
  );
}

function formatDate(value: Date | string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

type ResultTeam = {
  id: string;
  name: string;
  seed: number;
  bucket: number;
  pool: string | null;
  poolRank: number | null;
  division: { name: string };
  scores: Array<{
    poolWins: number;
    poolWinner: boolean;
    prequarterWins: number;
    quarterWins: number;
    semiWins: number;
    finalWins: number;
    basePoints: number;
  }>;
};

type ResultGame = {
  id: string;
  stage: string;
  status: string;
  championshipPath: boolean;
  startsAt: Date | null;
  sortOrder: number;
  team1Id: string | null;
  team2Id: string | null;
  team1Score: number | null;
  team2Score: number | null;
  team1: { name: string } | null;
  team2: { name: string } | null;
};

function blankTeamScore() {
  return {
    poolWins: 0,
    poolWinner: false,
    prequarterWins: 0,
    quarterWins: 0,
    semiWins: 0,
    finalWins: 0,
    basePoints: 0,
  };
}

function compareResultTeams(a: ResultTeam, b: ResultTeam) {
  const scoreA = a.scores[0]?.basePoints ?? 0;
  const scoreB = b.scores[0]?.basePoints ?? 0;
  return scoreB - scoreA || a.seed - b.seed || a.name.localeCompare(b.name);
}

function teamRecord(teamId: string, games: ResultGame[]) {
  let wins = 0;
  let losses = 0;
  for (const game of games) {
    const winnerId = winningTeamId(game);
    if (!winnerId || (game.team1Id !== teamId && game.team2Id !== teamId)) continue;
    if (winnerId === teamId) wins += 1;
    else losses += 1;
  }
  return `${wins}-${losses}`;
}

function poolLosses(teamId: string, games: ResultGame[]) {
  return games.filter((game) => game.stage === "POOL" && losingTeamId(game) === teamId).length;
}

function teamResultRows(team: ResultTeam, games: ResultGame[]) {
  const score = team.scores[0] ?? blankTeamScore();
  const poolGames = games.filter((game) => game.stage === "POOL");
  const bracketGames = games.filter((game) => game.stage !== "POOL");
  const rows = [
    ...poolGames.sort(compareJourneyGames).map((game) => gameResultRow(game, team.id)),
    poolGames.length > 0 ? poolPlacementRow(team, score, poolGames) : null,
    ...bracketGames.sort(compareJourneyGames).map((game) => gameResultRow(game, team.id)),
  ];

  return rows.filter((row): row is NonNullable<typeof row> => Boolean(row));
}

function gameResultRow(game: ResultGame, teamId: string) {
  const points = gamePoints(game, teamId);
  return {
    id: game.id,
    stage: stageLabel(game.stage),
    result: gameResultLabel(game, teamId),
    detail: opponentLabel(game, teamId),
    score: gameScoreLabel(game, teamId),
    points,
  };
}

function poolPlacementRow(team: ResultTeam, score: ReturnType<typeof blankTeamScore>, poolGames: ResultGame[]) {
  const losses = poolLosses(team.id, poolGames);
  return {
    id: `${team.id}-pool-placement`,
    stage: "Pool place",
    result: score.poolWinner ? "Pool winner" : poolPlacementLabel(team),
    detail: team.pool ? `in Pool ${team.pool}` : `after pool play (${score.poolWins}-${losses})`,
    score: `${score.poolWins}-${losses}`,
    points: score.poolWinner ? pointsByStage.POOL : 0,
  };
}

function poolPlacementLabel(team: ResultTeam) {
  if (team.poolRank) return ordinal(team.poolRank);
  return "Not pool winner";
}

function compareJourneyGames(a: ResultGame, b: ResultGame) {
  const stageDiff = stageRank(a.stage) - stageRank(b.stage);
  if (stageDiff !== 0) return stageDiff;
  const aTime = a.startsAt?.getTime() ?? Number.POSITIVE_INFINITY;
  const bTime = b.startsAt?.getTime() ?? Number.POSITIVE_INFINITY;
  if (aTime !== bTime) return aTime - bTime;
  return a.sortOrder - b.sortOrder;
}

function stageRank(stage: string) {
  if (stage === "POOL") return 0;
  if (stage === "PREQUARTER") return 1;
  if (stage === "QUARTER") return 2;
  if (stage === "SEMI") return 3;
  if (stage === "FINAL") return 4;
  return 5;
}

function bracketSummary(score: ReturnType<typeof blankTeamScore>) {
  const wins =
    score.prequarterWins + score.quarterWins + score.semiWins + score.finalWins;
  if (wins === 0) return "No bracket wins";
  const latest =
    score.finalWins > 0
      ? "Champion"
      : score.semiWins > 0
        ? "Won semi"
        : score.quarterWins > 0
          ? "Won quarter"
          : "Won prequarter";
  return `${latest} (${wins})`;
}

function stageLabel(stage: string) {
  if (stage === "PREQUARTER") return "Prequarter";
  if (stage === "QUARTER") return "Quarter";
  if (stage === "SEMI") return "Semi";
  if (stage === "FINAL") return "Final";
  if (stage === "POOL") return "Pool";
  return "Other";
}

function winningTeamId(game: ResultGame) {
  if (
    game.status !== "FINAL" ||
    !game.team1Id ||
    !game.team2Id ||
    game.team1Score == null ||
    game.team2Score == null ||
    game.team1Score === game.team2Score
  ) {
    return null;
  }
  return game.team1Score > game.team2Score ? game.team1Id : game.team2Id;
}

function losingTeamId(game: ResultGame) {
  const winnerId = winningTeamId(game);
  if (!winnerId) return null;
  return winnerId === game.team1Id ? game.team2Id : game.team1Id;
}

function gameResultLabel(game: ResultGame, teamId: string) {
  const winnerId = winningTeamId(game);
  if (!winnerId) return game.status === "FINAL" ? "Final" : "Scheduled";
  return winnerId === teamId ? "Win" : "Loss";
}

function opponentLabel(game: ResultGame, teamId: string) {
  const opponent =
    game.team1Id === teamId ? game.team2?.name : game.team2Id === teamId ? game.team1?.name : null;
  return opponent ? `vs. ${opponent}` : "opponent TBD";
}

function gameScoreLabel(game: ResultGame, teamId: string) {
  if (game.status !== "FINAL" || game.team1Score == null || game.team2Score == null) {
    return "TBD";
  }
  return game.team1Id === teamId
    ? `${game.team1Score}-${game.team2Score}`
    : `${game.team2Score}-${game.team1Score}`;
}

function gamePoints(game: ResultGame, teamId: string) {
  if (!game.championshipPath || winningTeamId(game) !== teamId) return 0;
  if (game.stage === "POOL") return pointsByStage.POOL;
  if (game.stage === "PREQUARTER") return pointsByStage.PREQUARTER;
  if (game.stage === "QUARTER") return pointsByStage.QUARTER;
  if (game.stage === "SEMI") return pointsByStage.SEMI;
  if (game.stage === "FINAL") return pointsByStage.FINAL;
  return 0;
}

function ordinal(value: number) {
  const suffix = value === 1 ? "st" : value === 2 ? "nd" : value === 3 ? "rd" : "th";
  return `${value}${suffix}`;
}

function formatPointDelta(points: number) {
  return points > 0 ? `+${formatScore(points)}` : "+0";
}

function formatScore(score: number) {
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}
