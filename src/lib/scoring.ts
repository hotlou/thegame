import { bonusMultiplierForBucket } from "@/lib/rules";

export type ScoringStage = "POOL" | "PREQUARTER" | "QUARTER" | "SEMI" | "FINAL" | "OTHER";

export type ScoringTeam = {
  id: string;
  name: string;
  bucket: number;
  divisionId: string;
  pool?: string | null;
  poolRank?: number | null;
};

export type ScoringGame = {
  id: string;
  stage: ScoringStage;
  divisionId: string;
  pool?: string | null;
  championshipPath: boolean;
  team1Id?: string | null;
  team2Id?: string | null;
  team1Score?: number | null;
  team2Score?: number | null;
  status: "SCHEDULED" | "FINAL";
};

export type TeamScoreSummary = {
  teamId: string;
  poolWins: number;
  poolWinner: boolean;
  prequarterWins: number;
  quarterWins: number;
  semiWins: number;
  finalWins: number;
  basePoints: number;
};

export type EntryPickScore = {
  teamId: string;
  kind: "REGULAR" | "BONUS";
  teamBucket: number;
  basePoints: number;
  scoredPoints: number;
};

export const pointsByStage: Record<Exclude<ScoringStage, "OTHER">, number> = {
  POOL: 10,
  PREQUARTER: 10,
  QUARTER: 15,
  SEMI: 20,
  FINAL: 25,
};

function winningTeamId(game: ScoringGame) {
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

function blankTeamScore(teamId: string): TeamScoreSummary {
  return {
    teamId,
    poolWins: 0,
    poolWinner: false,
    prequarterWins: 0,
    quarterWins: 0,
    semiWins: 0,
    finalWins: 0,
    basePoints: 0,
  };
}

export type PoolTeamRecord = {
  teamId: string;
  wins: number;
  losses: number;
  pointDiff: number;
};

export type PoolWinnerMethod =
  | "EXPLICIT_RANK"
  | "OUTRIGHT"
  | "HEAD_TO_HEAD"
  | "HEAD_TO_HEAD_POINT_DIFF"
  | "POOL_POINT_DIFF";

export type PoolReport = {
  divisionId: string;
  pool: string;
  records: PoolTeamRecord[];
  expectedGameCount: number;
  completedGameCount: number;
  isComplete: boolean;
  winnerTeamId: string | null;
  method: PoolWinnerMethod | null;
  unresolvedTieTeamIds: string[];
};

function poolGamesWithinGroup(poolGames: ScoringGame[], group: string[]) {
  const groupSet = new Set(group);
  return poolGames.filter(
    (game) => game.team1Id && game.team2Id && groupSet.has(game.team1Id) && groupSet.has(game.team2Id),
  );
}

function winsWithinGroup(teamId: string, poolGames: ScoringGame[], group: string[]) {
  return poolGamesWithinGroup(poolGames, group).filter((game) => winningTeamId(game) === teamId).length;
}

function pointDiffWithinGroup(teamId: string, poolGames: ScoringGame[], group: string[]) {
  return poolGamesWithinGroup(poolGames, group).reduce((diff, game) => {
    if (game.team1Score == null || game.team2Score == null) return diff;
    if (game.team1Id === teamId) return diff + game.team1Score - game.team2Score;
    if (game.team2Id === teamId) return diff + game.team2Score - game.team1Score;
    return diff;
  }, 0);
}

function breakPoolTie(
  tiedIds: string[],
  poolGames: ScoringGame[],
  records: Map<string, PoolTeamRecord>,
): { winnerId: string | null; method: PoolWinnerMethod | null; remainingIds: string[] } {
  const criteria: Array<{
    method: PoolWinnerMethod;
    metric: (teamId: string, group: string[]) => number;
  }> = [
    { method: "HEAD_TO_HEAD", metric: (teamId, group) => winsWithinGroup(teamId, poolGames, group) },
    {
      method: "HEAD_TO_HEAD_POINT_DIFF",
      metric: (teamId, group) => pointDiffWithinGroup(teamId, poolGames, group),
    },
    { method: "POOL_POINT_DIFF", metric: (teamId) => records.get(teamId)?.pointDiff ?? 0 },
  ];

  let group = [...tiedIds];
  // Whenever a criterion narrows the tied group, restart from head-to-head on the smaller group.
  for (let guard = 0; guard < tiedIds.length * criteria.length; guard++) {
    let narrowed = false;
    for (const { method, metric } of criteria) {
      const values = new Map(group.map((teamId) => [teamId, metric(teamId, group)]));
      const max = Math.max(...values.values());
      const leaders = group.filter((teamId) => values.get(teamId) === max);
      if (leaders.length === 1) return { winnerId: leaders[0], method, remainingIds: [] };
      if (leaders.length < group.length) {
        group = leaders;
        narrowed = true;
        break;
      }
    }
    if (!narrowed) break;
  }
  return { winnerId: null, method: null, remainingIds: group };
}

export function analyzePools(teams: ScoringTeam[], games: ScoringGame[]): PoolReport[] {
  const pools = new Map<string, { divisionId: string; pool: string }>();
  for (const team of teams) {
    if (!team.pool) continue;
    pools.set(`${team.divisionId}:${team.pool}`, { divisionId: team.divisionId, pool: team.pool });
  }

  const reports: PoolReport[] = [];
  for (const { divisionId, pool } of pools.values()) {
    const poolTeams = teams.filter((team) => team.divisionId === divisionId && team.pool === pool);
    const poolGames = games.filter(
      (game) =>
        game.stage === "POOL" &&
        game.divisionId === divisionId &&
        game.pool === pool &&
        game.championshipPath &&
        game.status === "FINAL",
    );

    const records = new Map<string, PoolTeamRecord>(
      poolTeams.map((team) => [team.id, { teamId: team.id, wins: 0, losses: 0, pointDiff: 0 }]),
    );
    for (const game of poolGames) {
      const winnerId = winningTeamId(game);
      if (winnerId) {
        const loserId = winnerId === game.team1Id ? game.team2Id : game.team1Id;
        const winner = records.get(winnerId);
        if (winner) winner.wins += 1;
        const loser = loserId ? records.get(loserId) : undefined;
        if (loser) loser.losses += 1;
      }
      if (game.team1Id && game.team2Id && game.team1Score != null && game.team2Score != null) {
        const diff = game.team1Score - game.team2Score;
        const record1 = records.get(game.team1Id);
        if (record1) record1.pointDiff += diff;
        const record2 = records.get(game.team2Id);
        if (record2) record2.pointDiff -= diff;
      }
    }

    const expectedGameCount = (poolTeams.length * (poolTeams.length - 1)) / 2;
    const completedGameCount = poolGames.length;
    const isComplete = expectedGameCount > 0 && completedGameCount >= expectedGameCount;

    let winnerTeamId: string | null = null;
    let method: PoolWinnerMethod | null = null;
    let unresolvedTieTeamIds: string[] = [];

    const explicitWinner = poolTeams.find((team) => team.poolRank === 1);
    if (explicitWinner) {
      winnerTeamId = explicitWinner.id;
      method = "EXPLICIT_RANK";
    } else if (isComplete) {
      const candidates = poolTeams.filter((team) => team.poolRank == null);
      const maxWins = Math.max(0, ...candidates.map((team) => records.get(team.id)?.wins ?? 0));
      const tied = candidates.filter((team) => (records.get(team.id)?.wins ?? 0) === maxWins);
      if (maxWins > 0 && tied.length === 1) {
        winnerTeamId = tied[0].id;
        method = "OUTRIGHT";
      } else if (maxWins > 0 && tied.length > 1) {
        const broken = breakPoolTie(
          tied.map((team) => team.id),
          poolGames,
          records,
        );
        winnerTeamId = broken.winnerId;
        method = broken.method;
        unresolvedTieTeamIds = broken.remainingIds;
      }
    }

    reports.push({
      divisionId,
      pool,
      records: [...records.values()],
      expectedGameCount,
      completedGameCount,
      isComplete,
      winnerTeamId,
      method,
      unresolvedTieTeamIds,
    });
  }

  return reports.sort(
    (a, b) => a.divisionId.localeCompare(b.divisionId) || a.pool.localeCompare(b.pool),
  );
}

export function calculateTeamScores(teams: ScoringTeam[], games: ScoringGame[]) {
  const scores = new Map(teams.map((team) => [team.id, blankTeamScore(team.id)]));
  const teamById = new Map(teams.map((team) => [team.id, team]));

  for (const game of games) {
    if (!game.championshipPath) continue;
    const winnerId = winningTeamId(game);
    if (!winnerId) continue;
    const score = scores.get(winnerId);
    if (!score) continue;

    if (game.stage === "POOL") score.poolWins += 1;
    if (game.stage === "PREQUARTER") score.prequarterWins += 1;
    if (game.stage === "QUARTER") score.quarterWins += 1;
    if (game.stage === "SEMI") score.semiWins += 1;
    if (game.stage === "FINAL") score.finalWins += 1;
  }

  const explicitPoolWinners = teams.filter((team) => team.poolRank === 1);
  for (const team of explicitPoolWinners) {
    scores.get(team.id)!.poolWinner = true;
  }

  for (const report of analyzePools(teams, games)) {
    if (!report.winnerTeamId) continue;
    const score = scores.get(report.winnerTeamId);
    if (score) score.poolWinner = true;
  }

  for (const score of scores.values()) {
    score.basePoints =
      score.poolWins * pointsByStage.POOL +
      (score.poolWinner ? pointsByStage.POOL : 0) +
      score.prequarterWins * pointsByStage.PREQUARTER +
      score.quarterWins * pointsByStage.QUARTER +
      score.semiWins * pointsByStage.SEMI +
      score.finalWins * pointsByStage.FINAL;
  }

  return [...scores.values()].sort((a, b) => {
    const teamA = teamById.get(a.teamId)?.name ?? "";
    const teamB = teamById.get(b.teamId)?.name ?? "";
    return teamA.localeCompare(teamB);
  });
}

export function calculateEntryTeamPoints(
  picks: Array<{ teamId: string; kind: "REGULAR" | "BONUS"; teamBucket: number }>,
  teamScores: Map<string, TeamScoreSummary>,
) {
  const pickScores: EntryPickScore[] = picks.map((pick) => {
    const basePoints = teamScores.get(pick.teamId)?.basePoints ?? 0;
    const scoredPoints =
      pick.kind === "BONUS" ? basePoints * bonusMultiplierForBucket(pick.teamBucket) : basePoints;
    return { ...pick, basePoints, scoredPoints };
  });

  return {
    pickScores,
    total: pickScores.reduce((sum, pick) => sum + pick.scoredPoints, 0),
  };
}
