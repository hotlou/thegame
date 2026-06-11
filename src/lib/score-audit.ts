import {
  analyzePools,
  calculateEntryTeamPoints,
  calculateTeamScores,
  type PoolReport,
  type ScoringGame,
  type ScoringTeam,
  type TeamScoreSummary,
} from "@/lib/scoring";

export type AuditBonusQuestion = {
  id: string;
  prompt: string;
  points: number;
  isActive: boolean;
  options: Array<{ id: string; label: string; isCorrect: boolean }>;
};

export type AuditEntry = {
  id: string;
  displayName: string;
  picks: Array<{ teamId: string; kind: "REGULAR" | "BONUS"; teamBucket: number }>;
  bonusAnswers: Array<{ questionId: string; optionId: string }>;
  storedScore: { teamPoints: number; bonusQuestionPoints: number; totalPoints: number } | null;
};

export type BonusQuestionAudit = {
  questionId: string;
  prompt: string;
  points: number;
  isActive: boolean;
  correctOptionLabel: string | null;
  answerCount: number;
  correctAnswerCount: number;
  issue: string | null;
};

export type EntryScorePoints = {
  teamPoints: number;
  bonusQuestionPoints: number;
  totalPoints: number;
};

export type EntryScoreDrift = {
  entryId: string;
  displayName: string;
  stored: EntryScorePoints | null;
  expected: EntryScorePoints;
};

export type ScoreAudit = {
  poolReports: PoolReport[];
  teamScores: TeamScoreSummary[];
  bonusQuestionAudits: BonusQuestionAudit[];
  expectedEntryScores: Map<string, EntryScorePoints>;
  drifts: EntryScoreDrift[];
};

const EPSILON = 0.001;

function pointsDiffer(a: EntryScorePoints | null, b: EntryScorePoints) {
  if (!a) return true;
  return (
    Math.abs(a.teamPoints - b.teamPoints) > EPSILON ||
    Math.abs(a.bonusQuestionPoints - b.bonusQuestionPoints) > EPSILON ||
    Math.abs(a.totalPoints - b.totalPoints) > EPSILON
  );
}

export function auditBonusQuestions(
  questions: AuditBonusQuestion[],
  entries: AuditEntry[],
): BonusQuestionAudit[] {
  return questions.map((question) => {
    const correctOption = question.options.find((option) => option.isCorrect) ?? null;
    const answers = entries.flatMap((entry) =>
      entry.bonusAnswers.filter((answer) => answer.questionId === question.id),
    );
    const correctAnswerCount = correctOption
      ? answers.filter((answer) => answer.optionId === correctOption.id).length
      : 0;

    let issue: string | null = null;
    if (!correctOption) {
      issue = "No correct answer marked — every entry scores 0 on this prop.";
    } else if (!question.isActive && answers.length > 0) {
      issue = "Hidden props score 0 even for entries that answered correctly.";
    }

    return {
      questionId: question.id,
      prompt: question.prompt,
      points: question.points,
      isActive: question.isActive,
      correctOptionLabel: correctOption?.label ?? null,
      answerCount: answers.length,
      correctAnswerCount,
      issue,
    };
  });
}

export function buildScoreAudit(input: {
  teams: ScoringTeam[];
  games: ScoringGame[];
  questions: AuditBonusQuestion[];
  entries: AuditEntry[];
}): ScoreAudit {
  const { teams, games, questions, entries } = input;

  const teamScores = calculateTeamScores(teams, games);
  const teamScoreMap = new Map(teamScores.map((score) => [score.teamId, score]));
  const poolReports = analyzePools(teams, games);

  const questionById = new Map(questions.map((question) => [question.id, question]));
  const optionById = new Map(
    questions.flatMap((question) => question.options.map((option) => [option.id, option] as const)),
  );

  const expectedEntryScores = new Map<string, EntryScorePoints>();
  const drifts: EntryScoreDrift[] = [];

  for (const entry of entries) {
    const teamPoints = calculateEntryTeamPoints(entry.picks, teamScoreMap).total;
    const bonusQuestionPoints = entry.bonusAnswers.reduce((sum, answer) => {
      const question = questionById.get(answer.questionId);
      const option = optionById.get(answer.optionId);
      if (!question || !option) return sum;
      return sum + (question.isActive && option.isCorrect ? question.points : 0);
    }, 0);

    const expected: EntryScorePoints = {
      teamPoints,
      bonusQuestionPoints,
      totalPoints: teamPoints + bonusQuestionPoints,
    };
    expectedEntryScores.set(entry.id, expected);

    if (pointsDiffer(entry.storedScore, expected)) {
      drifts.push({
        entryId: entry.id,
        displayName: entry.displayName,
        stored: entry.storedScore,
        expected,
      });
    }
  }

  return {
    poolReports,
    teamScores,
    bonusQuestionAudits: auditBonusQuestions(questions, entries),
    expectedEntryScores,
    drifts,
  };
}
