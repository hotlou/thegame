import type { NextGameInfo } from "@/components/entry-score-card";

type GameRow = {
  status: string;
  startsAt: Date | null;
  label?: string | null;
  team1Id: string | null;
  team2Id: string | null;
  team1Score: number | null;
  team2Score: number | null;
  team1: { id: string; name: string } | null;
  team2: { id: string; name: string } | null;
};

export function buildNextGameMap(teamIds: Iterable<string>, games: GameRow[]): Map<string, NextGameInfo> {
  const ids = new Set(teamIds);
  const result = new Map<string, NextGameInfo>();

  const byTeam = new Map<string, GameRow[]>();
  for (const game of games) {
    if (game.team1Id && ids.has(game.team1Id)) {
      byTeam.set(game.team1Id, [...(byTeam.get(game.team1Id) ?? []), game]);
    }
    if (game.team2Id && ids.has(game.team2Id)) {
      byTeam.set(game.team2Id, [...(byTeam.get(game.team2Id) ?? []), game]);
    }
  }

  for (const teamId of ids) {
    const teamGames = byTeam.get(teamId) ?? [];
    const upcoming = teamGames
      .filter((g) => g.status === "SCHEDULED")
      .sort((a, b) => (a.startsAt?.getTime() ?? Infinity) - (b.startsAt?.getTime() ?? Infinity));
    const pick = upcoming[0]
      ?? teamGames
        .filter((g) => g.status === "FINAL")
        .sort((a, b) => (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0))[0];
    if (!pick) continue;
    const teamIsHome = pick.team1Id === teamId;
    const opponent = teamIsHome ? pick.team2 : pick.team1;
    if (!opponent) continue;
    result.set(teamId, {
      status: pick.status as "SCHEDULED" | "FINAL",
      startsAt: pick.startsAt,
      opponentName: opponent.name,
      label: pick.label ?? null,
      team1Score: pick.team1Score,
      team2Score: pick.team2Score,
      teamIsHome,
    });
  }

  return result;
}
