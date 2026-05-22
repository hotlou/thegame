import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, PageShell, Pill } from "@/components/ui";
import { EntryScoreCard } from "@/components/entry-score-card";
import { SiteNav } from "@/components/site-nav";
import { AdRail, TextAd, textAdForIndex } from "@/components/ad-slot";
import { getPrisma } from "@/lib/prisma";
import { picksAreVisible } from "@/lib/events";
import { buildNextGameMap } from "@/lib/next-game";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; entryId: string }>;
}): Promise<Metadata> {
  const { slug, entryId } = await params;
  const entry = await getPrisma().entry.findFirst({
    where: { id: entryId, event: { slug } },
    select: { displayName: true, event: { select: { name: true } } },
  });
  if (!entry) return { title: "Entry" };
  return {
    title: `${entry.displayName} entry - ${entry.event.name}`,
    description: `View ${entry.displayName}'s picks and scoring breakdown for ${entry.event.name}.`,
    alternates: { canonical: `/events/${slug}/entries/${entryId}` },
  };
}

export default async function PublicEntryPage({
  params,
}: {
  params: Promise<{ slug: string; entryId: string }>;
}) {
  const { slug, entryId } = await params;
  const event = await getPrisma().event.findUnique({
    where: { slug },
    select: { id: true, name: true, isLocked: true, picksVisibleAt: true, timeZone: true },
  });
  if (!event) notFound();

  const visible = picksAreVisible(event);
  if (!visible) notFound();

  const entry = await getPrisma().entry.findFirst({
    where: { id: entryId, eventId: event.id },
    include: {
      score: true,
      picks: {
        include: {
          team: {
            include: {
              division: true,
              scores: { where: { eventId: event.id } },
            },
          },
        },
        orderBy: { slot: "asc" },
      },
      bonusAnswers: { include: { question: true, option: true } },
    },
  });
  if (!entry) notFound();

  const teamIds = entry.picks.map((pick) => pick.team.id);
  const games = await getPrisma().game.findMany({
    where: { eventId: event.id, OR: [{ team1Id: { in: teamIds } }, { team2Id: { in: teamIds } }] },
    include: { team1: true, team2: true },
  });
  const nextGameByTeamId = buildNextGameMap(teamIds, games);

  return (
    <PageShell>
      <SiteNav eventSlug={slug} />

      <div className="tg-eyebrow">
        <h2>Participant Entry</h2>
        <span className="meta">{event.name}</span>
      </div>

      <div className="page-title-row">
        <div>
          <h1 className="tg-h1">{entry.displayName}</h1>
          <p className="tg-body tg-muted" style={{ marginTop: 8 }}>
            Picks are visible for this event.
          </p>
        </div>
        <Pill tone="accent">Picks visible</Pill>
      </div>

      <TextAd partner={textAdForIndex(adSeed(entry.id))} />

      <Card>
        <EntryScoreCard entry={entry} eventSlug={slug} nextGameByTeamId={nextGameByTeamId} timeZone={event.timeZone} />
      </Card>

      <TextAd partner={textAdForIndex(adSeed(entry.id) + 1)} />

      <AdRail />
    </PageShell>
  );
}

function adSeed(entryId: string) {
  let hash = 0;
  for (let i = 0; i < entryId.length; i++) {
    hash = (hash * 31 + entryId.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}
