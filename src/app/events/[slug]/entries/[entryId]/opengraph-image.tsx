import { notFound } from "next/navigation";
import { renderTheGameOg } from "@/app/opengraph-image";
import { getPrisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const alt = "TheGame entry";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function EntryOpengraphImage({
  params,
}: {
  params: Promise<{ slug: string; entryId: string }>;
}) {
  const { slug, entryId } = await params;
  const prisma = getPrisma();

  const event = await prisma.event.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!event) notFound();

  const entry = await prisma.entry.findFirst({
    where: { id: entryId, eventId: event.id },
    select: { displayName: true, score: { select: { totalPoints: true } } },
  });
  if (!entry) notFound();

  const totalPoints = entry.score?.totalPoints ?? 0;
  const entries = await prisma.entry.findMany({
    where: { eventId: event.id },
    select: { id: true, score: { select: { totalPoints: true } } },
  });
  const ranked = [...entries].sort(
    (a, b) => (b.score?.totalPoints ?? 0) - (a.score?.totalPoints ?? 0),
  );
  const rank = ranked.findIndex((row) => row.id === entryId) + 1;

  const totalLabel = Number.isInteger(totalPoints) ? String(totalPoints) : totalPoints.toFixed(1);
  const rankLabel = rank > 0 ? `#${rank} of ${ranked.length}` : `${ranked.length} entries`;

  return renderTheGameOg({
    eyebrow: event.name,
    headline: entry.displayName,
    subhead: `${rankLabel} · ${totalLabel} points`,
  });
}
