import { getPrisma } from "@/lib/prisma";

const SNAPSHOT_STALE_AFTER_MIN = 50;

export async function snapshotEntryRanksIfStale(eventId: string) {
  const prisma = getPrisma();
  const cutoff = new Date(Date.now() - SNAPSHOT_STALE_AFTER_MIN * 60 * 1000);
  const entries = await prisma.entry.findMany({
    where: { eventId },
    include: { score: true },
  });
  if (entries.length === 0) return { snapshotted: 0, skipped: 0 };

  const ranked = [...entries].sort(
    (a, b) => (b.score?.totalPoints ?? 0) - (a.score?.totalPoints ?? 0),
  );

  let existing;
  try {
    existing = await prisma.entryScoreSnapshot.findMany({ where: { eventId } });
  } catch (error) {
    if (error instanceof Error && /relation .* does not exist/i.test(error.message)) {
      return { snapshotted: 0, skipped: 0, skippedReason: "snapshot table not migrated yet" };
    }
    throw error;
  }
  const existingByEntry = new Map(existing.map((snap) => [snap.entryId, snap]));

  const now = new Date();
  let snapshotted = 0;
  let skipped = 0;

  for (let index = 0; index < ranked.length; index++) {
    const entry = ranked[index];
    const prev = existingByEntry.get(entry.id);
    if (prev && prev.takenAt > cutoff) {
      skipped += 1;
      continue;
    }
    const rank = index + 1;
    const totalPoints = entry.score?.totalPoints ?? 0;
    await prisma.entryScoreSnapshot.upsert({
      where: { entryId: entry.id },
      create: { entryId: entry.id, eventId, rank, totalPoints, takenAt: now },
      update: { rank, totalPoints, takenAt: now },
    });
    snapshotted += 1;
  }

  return { snapshotted, skipped };
}
