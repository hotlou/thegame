import { describe, expect, it } from "vitest";
import { buildScoreAudit } from "@/lib/score-audit";

const teams = [
  { id: "a", name: "A", bucket: 1, divisionId: "men", pool: "A", poolRank: null },
  { id: "b", name: "B", bucket: 3, divisionId: "men", pool: "A", poolRank: null },
];

const games = [
  {
    id: "g1",
    stage: "POOL" as const,
    divisionId: "men",
    pool: "A",
    championshipPath: true,
    team1Id: "a",
    team2Id: "b",
    team1Score: 15,
    team2Score: 9,
    status: "FINAL" as const,
  },
];

const questions = [
  {
    id: "q1",
    prompt: "Scored prop",
    points: 5,
    isActive: true,
    options: [
      { id: "q1o1", label: "Yes", isCorrect: true },
      { id: "q1o2", label: "No", isCorrect: false },
    ],
  },
  {
    id: "q2",
    prompt: "Forgotten prop",
    points: 5,
    isActive: true,
    options: [
      { id: "q2o1", label: "Yes", isCorrect: false },
      { id: "q2o2", label: "No", isCorrect: false },
    ],
  },
];

describe("buildScoreAudit", () => {
  it("computes expected entry scores including bonus props and flags drift", () => {
    const audit = buildScoreAudit({
      teams,
      games,
      questions,
      entries: [
        {
          id: "e1",
          displayName: "Fresh",
          picks: [
            { teamId: "a", kind: "REGULAR", teamBucket: 1 },
            { teamId: "b", kind: "BONUS", teamBucket: 3 },
          ],
          bonusAnswers: [{ questionId: "q1", optionId: "q1o1" }],
          // a: pool win + pool winner = 20; b bonus pick: 0 * 2 = 0; bonus prop +5
          storedScore: { teamPoints: 20, bonusQuestionPoints: 5, totalPoints: 25 },
        },
        {
          id: "e2",
          displayName: "Stale",
          picks: [{ teamId: "a", kind: "REGULAR", teamBucket: 1 }],
          bonusAnswers: [],
          storedScore: { teamPoints: 10, bonusQuestionPoints: 0, totalPoints: 10 },
        },
      ],
    });

    expect(audit.expectedEntryScores.get("e1")).toEqual({
      teamPoints: 20,
      bonusQuestionPoints: 5,
      totalPoints: 25,
    });
    expect(audit.drifts.map((drift) => drift.entryId)).toEqual(["e2"]);
    expect(audit.drifts[0].expected.totalPoints).toBe(20);
  });

  it("flags bonus questions that cannot score", () => {
    const audit = buildScoreAudit({
      teams,
      games,
      questions,
      entries: [
        {
          id: "e1",
          displayName: "Entry",
          picks: [],
          bonusAnswers: [
            { questionId: "q1", optionId: "q1o2" },
            { questionId: "q2", optionId: "q2o1" },
          ],
          storedScore: { teamPoints: 0, bonusQuestionPoints: 0, totalPoints: 0 },
        },
      ],
    });

    const scored = audit.bonusQuestionAudits.find((questionAudit) => questionAudit.questionId === "q1")!;
    expect(scored.issue).toBeNull();
    expect(scored.answerCount).toBe(1);
    expect(scored.correctAnswerCount).toBe(0);

    const forgotten = audit.bonusQuestionAudits.find((questionAudit) => questionAudit.questionId === "q2")!;
    expect(forgotten.correctOptionLabel).toBeNull();
    expect(forgotten.issue).toMatch(/No correct answer/);
  });
});
