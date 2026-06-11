import { describe, expect, it } from "vitest";
import { analyzePools, calculateEntryTeamPoints, calculateTeamScores } from "@/lib/scoring";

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

  it("breaks a two-way pool tie on head-to-head", () => {
    const poolTeams = [
      { id: "r1", name: "R1", bucket: 1, divisionId: "men", pool: "R", poolRank: null },
      { id: "r2", name: "R2", bucket: 2, divisionId: "men", pool: "R", poolRank: null },
      { id: "r3", name: "R3", bucket: 2, divisionId: "men", pool: "R", poolRank: null },
      { id: "r4", name: "R4", bucket: 3, divisionId: "men", pool: "R", poolRank: null },
    ];
    const final = (id: string, team1Id: string, team2Id: string, s1: number, s2: number) => ({
      id,
      stage: "POOL" as const,
      divisionId: "men",
      pool: "R",
      championshipPath: true,
      team1Id,
      team2Id,
      team1Score: s1,
      team2Score: s2,
      status: "FINAL" as const,
    });
    // r1 and r2 both finish 2-1; r2 beat r1 head-to-head.
    const games = [
      final("rg1", "r1", "r2", 10, 15),
      final("rg2", "r1", "r3", 15, 8),
      final("rg3", "r1", "r4", 15, 5),
      final("rg4", "r2", "r3", 11, 15),
      final("rg5", "r2", "r4", 15, 9),
      final("rg6", "r3", "r4", 10, 15),
    ];

    const scores = calculateTeamScores(poolTeams, games);
    expect(scores.find((score) => score.teamId === "r2")!.poolWinner).toBe(true);
    expect(scores.find((score) => score.teamId === "r1")!.poolWinner).toBe(false);

    const [report] = analyzePools(poolTeams, games);
    expect(report.winnerTeamId).toBe("r2");
    expect(report.method).toBe("HEAD_TO_HEAD");
  });

  it("breaks a circular three-way tie on point differential", () => {
    const poolTeams = [
      { id: "s1", name: "S1", bucket: 1, divisionId: "men", pool: "S", poolRank: null },
      { id: "s2", name: "S2", bucket: 2, divisionId: "men", pool: "S", poolRank: null },
      { id: "s3", name: "S3", bucket: 3, divisionId: "men", pool: "S", poolRank: null },
    ];
    const final = (id: string, team1Id: string, team2Id: string, s1: number, s2: number) => ({
      id,
      stage: "POOL" as const,
      divisionId: "men",
      pool: "S",
      championshipPath: true,
      team1Id,
      team2Id,
      team1Score: s1,
      team2Score: s2,
      status: "FINAL" as const,
    });
    // Circular: s1 > s2, s2 > s3, s3 > s1. s1 has the best point diff (+10 - 2 = +8).
    const games = [
      final("sg1", "s1", "s2", 15, 5),
      final("sg2", "s2", "s3", 15, 10),
      final("sg3", "s3", "s1", 15, 13),
    ];

    const [report] = analyzePools(poolTeams, games);
    expect(report.winnerTeamId).toBe("s1");
    expect(report.method).toBe("HEAD_TO_HEAD_POINT_DIFF");
    const scores = calculateTeamScores(poolTeams, games);
    expect(scores.find((score) => score.teamId === "s1")!.poolWinner).toBe(true);
  });

  it("reports an unresolved tie when no tiebreaker separates the teams", () => {
    const poolTeams = [
      { id: "t1", name: "T1", bucket: 1, divisionId: "men", pool: "T", poolRank: null },
      { id: "t2", name: "T2", bucket: 2, divisionId: "men", pool: "T", poolRank: null },
      { id: "t3", name: "T3", bucket: 3, divisionId: "men", pool: "T", poolRank: null },
    ];
    const final = (id: string, team1Id: string, team2Id: string, s1: number, s2: number) => ({
      id,
      stage: "POOL" as const,
      divisionId: "men",
      pool: "T",
      championshipPath: true,
      team1Id,
      team2Id,
      team1Score: s1,
      team2Score: s2,
      status: "FINAL" as const,
    });
    // Perfectly symmetric circle: identical records and point diffs all around.
    const games = [
      final("tg1", "t1", "t2", 15, 10),
      final("tg2", "t2", "t3", 15, 10),
      final("tg3", "t3", "t1", 15, 10),
    ];

    const [report] = analyzePools(poolTeams, games);
    expect(report.winnerTeamId).toBeNull();
    expect(report.unresolvedTieTeamIds.sort()).toEqual(["t1", "t2", "t3"]);
    const scores = calculateTeamScores(poolTeams, games);
    expect(scores.every((score) => !score.poolWinner)).toBe(true);
  });

  it("reports incomplete pools without awarding a winner", () => {
    const poolTeams = [
      { id: "u1", name: "U1", bucket: 1, divisionId: "men", pool: "U", poolRank: null },
      { id: "u2", name: "U2", bucket: 2, divisionId: "men", pool: "U", poolRank: null },
      { id: "u3", name: "U3", bucket: 3, divisionId: "men", pool: "U", poolRank: null },
    ];
    const [report] = analyzePools(poolTeams, [
      {
        id: "ug1",
        stage: "POOL",
        divisionId: "men",
        pool: "U",
        championshipPath: true,
        team1Id: "u1",
        team2Id: "u2",
        team1Score: 15,
        team2Score: 7,
        status: "FINAL",
      },
    ]);
    expect(report.isComplete).toBe(false);
    expect(report.expectedGameCount).toBe(3);
    expect(report.completedGameCount).toBe(1);
    expect(report.winnerTeamId).toBeNull();
  });

  it("honors an explicit poolRank winner in pool reports", () => {
    const poolTeams = [
      { id: "v1", name: "V1", bucket: 1, divisionId: "men", pool: "V", poolRank: 1 },
      { id: "v2", name: "V2", bucket: 2, divisionId: "men", pool: "V", poolRank: 2 },
    ];
    const [report] = analyzePools(poolTeams, []);
    expect(report.winnerTeamId).toBe("v1");
    expect(report.method).toBe("EXPLICIT_RANK");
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
