import Link from "next/link";
import { auth } from "@/auth";
import { getPrisma } from "@/lib/prisma";

export async function MyEntryBar({ eventSlug }: { eventSlug?: string }) {
  if (!eventSlug) return null;
  const session = await safeAuth();
  if (!session?.user?.id) return null;

  const event = await getPrisma().event.findUnique({
    where: { slug: eventSlug },
    select: { id: true, slug: true, name: true },
  });
  if (!event) return null;

  const [entries, myEntryRow] = await Promise.all([
    getPrisma().entry.findMany({
      where: { eventId: event.id },
      select: { id: true, score: { select: { totalPoints: true } } },
    }),
    getPrisma().entry.findFirst({
      where: { eventId: event.id, userId: session.user.id },
      select: { id: true, displayName: true, score: { select: { totalPoints: true } } },
    }),
  ]);
  if (!myEntryRow) return null;

  const ranked = [...entries].sort(
    (a, b) => (b.score?.totalPoints ?? 0) - (a.score?.totalPoints ?? 0),
  );
  const myRank = ranked.findIndex((row) => row.id === myEntryRow.id) + 1;
  const myTotal = myEntryRow.score?.totalPoints ?? 0;

  const snapshot = await safeFindMySnapshot(myEntryRow.id);
  const rankDelta = snapshot ? snapshot.rank - myRank : null;

  return (
    <Link href={`/events/${event.slug}/entries/${myEntryRow.id}`} className="tg-my-entry-bar">
      <span className="tg-my-entry-bar__rank">
        <span className="tg-my-entry-bar__label">Your entry</span>
        <span className="tg-my-entry-bar__rank-value">#{myRank}</span>
        {rankDelta != null && rankDelta !== 0 && (
          <span className={rankDelta > 0 ? "tg-delta tg-delta--up" : "tg-delta tg-delta--down"}>
            {rankDelta > 0 ? `▲${rankDelta}` : `▼${-rankDelta}`}
          </span>
        )}
      </span>
      <span className="tg-my-entry-bar__total">
        <span className="tg-my-entry-bar__label">Points</span>
        <span className="tg-my-entry-bar__total-value">{formatPoints(myTotal)}</span>
      </span>
      <span className="tg-my-entry-bar__name">
        {myEntryRow.displayName}
        <span className="tg-my-entry-bar__cta"> · view →</span>
      </span>
    </Link>
  );
}

function formatPoints(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

async function safeAuth() {
  try {
    return await auth();
  } catch {
    return null;
  }
}

async function safeFindMySnapshot(entryId: string) {
  try {
    return await getPrisma().entryScoreSnapshot.findUnique({ where: { entryId } });
  } catch (error) {
    if (isMissingSnapshotTable(error)) return null;
    throw error;
  }
}

function isMissingSnapshotTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const maybe = error as { code?: string; message?: string };
  if (maybe.code === "P2021") return true;
  return typeof maybe.message === "string" && /entryscoresnapshot.* does not exist/i.test(maybe.message);
}
