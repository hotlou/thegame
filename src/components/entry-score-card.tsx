import Link from "next/link";
import { bonusMultiplierForBucket } from "@/lib/rules";
import { pointsByStage } from "@/lib/scoring";

type EntryScore = {
  teamPoints: number;
  bonusQuestionPoints: number;
  totalPoints: number;
};

type PickTeamScore = {
  poolWins: number;
  poolWinner: boolean;
  prequarterWins: number;
  quarterWins: number;
  semiWins: number;
  finalWins: number;
  basePoints: number;
};

type EntryPick = {
  id: string;
  kind: "REGULAR" | "BONUS";
  slot: string;
  team: {
    id: string;
    name: string;
    seed: number;
    bucket: number;
    division: { name: string; gender: string };
    scores: PickTeamScore[];
  };
};

type BonusAnswer = {
  id: string;
  question: { prompt: string; points: number };
  option: { label: string; isCorrect: boolean };
};

type Entry = {
  displayName: string;
  score: EntryScore | null;
  picks: EntryPick[];
  bonusAnswers: BonusAnswer[];
};

export function EntryScoreCard({
  entry,
  eventSlug,
  showTeamLinks = true,
}: {
  entry: Entry;
  eventSlug: string;
  showTeamLinks?: boolean;
}) {
  const picks = [...entry.picks].sort((a, b) => slotRank(a.slot) - slotRank(b.slot));

  return (
    <section className="entry-score">
      <div className="entry-score__header">
        <div>
          <h2 className="tg-h3">Scoring detail</h2>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 4 }}>
            Regular teams score their base points. The designated bonus team scores base points times
            its bucket multiplier.
          </p>
        </div>
        <div className="entry-score__total">
          <span>Total</span>
          <strong>{formatScore(entry.score?.totalPoints ?? 0)}</strong>
        </div>
      </div>

      <div className="score-rules">
        <ScoreRule label="Pool win" value={pointsByStage.POOL} />
        <ScoreRule label="Pool winner" value={pointsByStage.POOL} />
        <ScoreRule label="Prequarter win" value={pointsByStage.PREQUARTER} />
        <ScoreRule label="Quarter win" value={pointsByStage.QUARTER} />
        <ScoreRule label="Semi win" value={pointsByStage.SEMI} />
        <ScoreRule label="Final win" value={pointsByStage.FINAL} />
      </div>

      <div style={{ overflowX: "auto" }}>
        <table className="tg-table entry-score__table">
          <thead>
            <tr>
              <th>Pick</th>
              <th>Team</th>
              <th>Path</th>
              <th>Base</th>
              <th>Mult.</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {picks.map((pick) => {
              const score = pick.team.scores[0] ?? blankScore();
              const multiplier = pick.kind === "BONUS" ? bonusMultiplierForBucket(pick.team.bucket) : 1;
              const total = score.basePoints * multiplier;
              return (
                <tr key={pick.id}>
                  <td className="tg-strong">{pickLabel(pick.slot, pick.kind)}</td>
                  <td>
                    {showTeamLinks ? (
                      <Link className="tg-inline-link" href={`/events/${eventSlug}?team=${pick.team.id}#team-journey`}>
                        {formatTeam(pick.team)}
                      </Link>
                    ) : (
                      formatTeam(pick.team)
                    )}
                    <div className="tg-muted" style={{ marginTop: 2, fontSize: 12 }}>
                      Seed {pick.team.seed}, {bucketLabel(pick.team.bucket)}
                    </div>
                  </td>
                  <td className="tg-muted">{pathSummary(score)}</td>
                  <td>{formatScore(score.basePoints)}</td>
                  <td>{multiplier === 1 ? "1x" : `${multiplier}x`}</td>
                  <td className="tg-strong">{formatScore(total)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {entry.bonusAnswers.length > 0 && (
        <div className="bonus-breakdown">
          <h3 className="tg-h4">Bonus props</h3>
          <dl className="bonus-breakdown__list">
            {entry.bonusAnswers.map((answer) => (
              <div key={answer.id}>
                <dt>{answer.question.prompt}</dt>
                <dd>
                  {answer.option.label}
                  <span className={answer.option.isCorrect ? "bonus-breakdown__hit" : "tg-muted"}>
                    {answer.option.isCorrect ? ` +${answer.question.points}` : " +0"}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="entry-score__footer">
        <span>Team picks: {formatScore(entry.score?.teamPoints ?? 0)}</span>
        <span>Bonus props: {formatScore(entry.score?.bonusQuestionPoints ?? 0)}</span>
      </div>
    </section>
  );
}

function ScoreRule({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function blankScore(): PickTeamScore {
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

function pathSummary(score: PickTeamScore) {
  const parts = [
    score.poolWins > 0 ? `${score.poolWins} pool win${score.poolWins === 1 ? "" : "s"}` : null,
    score.poolWinner ? "pool winner" : null,
    score.prequarterWins > 0 ? `${score.prequarterWins} prequarter` : null,
    score.quarterWins > 0 ? `${score.quarterWins} quarter` : null,
    score.semiWins > 0 ? `${score.semiWins} semi` : null,
    score.finalWins > 0 ? `${score.finalWins} final` : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : "No scoring results yet";
}

function pickLabel(slot: string, kind: "REGULAR" | "BONUS") {
  if (kind === "BONUS") return "Bonus team";
  if (slot === "B1") return "Bucket 1 pick";
  if (slot === "B2A") return "Bucket 2 pick A";
  if (slot === "B2B") return "Bucket 2 pick B";
  if (slot === "B3") return "Bucket 3 pick";
  return "Regular pick";
}

function slotRank(slot: string) {
  return ["B1", "B2A", "B2B", "B3", "BONUS"].indexOf(slot);
}

function formatTeam(team: EntryPick["team"]) {
  const gender = team.division.gender === "MENS" ? "Men's" : team.division.gender === "WOMENS" ? "Women's" : team.division.name;
  return `${gender} ${team.name}`;
}

function bucketLabel(bucket: number) {
  if (bucket === 1) return "Bucket 1 (seeds 1-5)";
  if (bucket === 2) return "Bucket 2 (seeds 6-12)";
  if (bucket === 3) return "Bucket 3 (seeds 13-20)";
  return `Bucket ${bucket}`;
}

function formatScore(score: number) {
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}
