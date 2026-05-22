import { getPrisma } from "@/lib/prisma";

const SNAPSHOT_STALE_AFTER_MIN = 12 * 60; // 12 hours; deltas read as "movement since earlier today"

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
    if (isMissingSnapshotTable(error)) {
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

function isMissingSnapshotTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const maybe = error as { code?: string; message?: string };
  if (maybe.code === "P2021") return true;
  return typeof maybe.message === "string" && /entryscoresnapshot.* does not exist/i.test(maybe.message);
}
