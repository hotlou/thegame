import { describe, expect, it } from "vitest";
import { calculateEntryTeamPoints, calculateTeamScores } from "@/lib/scoring";

const teams = [
  { id: "a", name: "A", bucket: 1, divisionId: "men", pool: "A", poolRank: 1 },
  { id: "b", name: "B", bucket: 2, divisionId: "men", pool: "A", poolRank: 2 },
  { id: "c", name: "C", bucket: 3, divisionId: "women", pool: "B", poolRank: null },
  { id: "d", name: "D", bucket: 2, divisionId: "women", pool: "B", poolRank: null },
];

describe("scoring", () => {
  it("scores championship path games and pool winners", () => {
    const scores = calculateTeamScores(teams, [
      {
        id: "g1",
        stage: "POOL",
        divisionId: "men",
        pool: "A",
        championshipPath: true,
        team1Id: "a",
        team2Id: "b",
        team1Score: 15,
        team2Score: 10,
        status: "FINAL",
      },
      {
        id: "g2",
        stage: "QUARTER",
        divisionId: "men",
        championshipPath: true,
        team1Id: "a",
        team2Id: "b",
        team1Score: 13,
        team2Score: 15,
        status: "FINAL",
      },
      {
        id: "g3",
        stage: "SEMI",
        divisionId: "men",
        championshipPath: false,
        team1Id: "a",
        team2Id: "b",
        team1Score: 15,
        team2Score: 1,
        status: "FINAL",
      },
    ]);

    const a = scores.find((score) => score.teamId === "a")!;
    const b = scores.find((score) => score.teamId === "b")!;
    expect(a.basePoints).toBe(20);
    expect(a.poolWinner).toBe(true);
    expect(b.basePoints).toBe(15);
  });

  it("withholds pool winner until every pool game is FINAL", () => {
    const poolTeams = [
      { id: "p1", name: "P1", bucket: 1, divisionId: "men", pool: "P", poolRank: null },
      { id: "p2", name: "P2", bucket: 2, divisionId: "men", pool: "P", poolRank: null },
      { id: "p3", name: "P3", bucket: 2, divisionId: "men", pool: "P", poolRank: null },
      { id: "p4", name: "P4", bucket: 3, divisionId: "men", pool: "P", poolRank: null },
    ];
    const partial = calculateTeamScores(poolTeams, [
      {
        id: "pg1",
        stage: "POOL",
        divisionId: "men",
        pool: "P",
        championshipPath: true,
        team1Id: "p1",
        team2Id: "p4",
        team1Score: 15,
        team2Score: 5,
        status: "FINAL",
      },
      {
        id: "pg2",
        stage: "POOL",
        divisionId: "men",
        pool: "P",
        championshipPath: true,
        team1Id: "p1",
        team2Id: "p2",
        team1Score: 0,
        team2Score: 0,
        status: "SCHEDULED",
      },
    ]);
    const p1 = partial.find((score) => score.teamId === "p1")!;
    expect(p1.poolWins).toBe(1);
    expect(p1.poolWinner).toBe(false);
    expect(p1.basePoints).toBe(10);
  });

  it("awards pool winner once every pool game is FINAL", () => {
    const poolTeams = [
      { id: "q1", name: "Q1", bucket: 1, divisionId: "men", pool: "Q", poolRank: null },
      { id: "q2", name: "Q2", bucket: 2, divisionId: "men", pool: "Q", poolRank: null },
      { id: "q3", name: "Q3", bucket: 3, divisionId: "men", pool: "Q", poolRank: null },
    ];
    const final = (id: string, team1Id: string, team2Id: string, s1: number, s2: number) => ({
      id,
      stage: "POOL" as const,
      divisionId: "men",
      pool: "Q",
      championshipPath: true,
      team1Id,
      team2Id,
      team1Score: s1,
      team2Score: s2,
      status: "FINAL" as const,
    });
    const complete = calculateTeamScores(poolTeams, [
      final("qg1", "q1", "q2", 15, 10),
      final("qg2", "q1", "q3", 15, 8),
      final("qg3", "q2", "q3", 15, 12),
    ]);
    const q1 = complete.find((score) => score.teamId === "q1")!;
    expect(q1.poolWins).toBe(2);
    expect(q1.poolWinner).toBe(true);
    expect(q1.basePoints).toBe(30);
  });

  it("applies the bonus multiplier to the designated team's full score", () => {
    const scoreMap = new Map([
      ["a", { teamId: "a", poolWins: 0, poolWinner: false, prequarterWins: 0, quarterWins: 0, semiWins: 0, finalWins: 0, basePoints: 50 }],
      ["b", { teamId: "b", poolWins: 0, poolWinner: false, prequarterWins: 0, quarterWins: 0, semiWins: 0, finalWins: 0, basePoints: 30 }],
    ]);

    const result = calculateEntryTeamPoints(
      [
        { teamId: "a", kind: "REGULAR", teamBucket: 1 },
        { teamId: "b", kind: "BONUS", teamBucket: 2 },
      ],
      scoreMap,
    );

    expect(result.total).toBe(89);
  });
});
