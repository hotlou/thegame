import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { Card, PageShell, Pill } from "@/components/ui";
import { SiteNav } from "@/components/site-nav";
import { AdRail, InlineTableAd, TextAd, textAdForIndex } from "@/components/ad-slot";
import { LiveStatus } from "@/components/live-status";
import { getPrisma } from "@/lib/prisma";
import { picksAreVisible } from "@/lib/events";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPrisma().event.findUnique({
    where: { slug },
    select: { name: true },
  });
  if (!event) return { title: "Leaderboard" };
  const url = `/events/${slug}/leaderboard`;
  const description = `Live leaderboard for ${event.name} on TheGame, Ultiworld's free pick'em.`;
  return {
    title: `${event.name} leaderboard`,
    description,
    alternates: { canonical: url },
    openGraph: { title: `${event.name} leaderboard · TheGame`, description, url, type: "article" },
    twitter: { title: `${event.name} leaderboard · TheGame`, description },
  };
}

export default async function LeaderboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const session = await auth();
  const event = await getPrisma().event.findUnique({
    where: { slug },
    include: {
      entries: {
        include: {
          score: true,
          picks: { include: { team: { include: { division: true } } }, orderBy: { slot: "asc" } },
          bonusAnswers: { include: { question: true, option: true } },
        },
      },
    },
  });
  if (!event) notFound();

  const visible = picksAreVisible(event);
  const entries = [...event.entries].sort((a, b) => (b.score?.totalPoints ?? 0) - (a.score?.totalPoints ?? 0));
  const myEntryId = session?.user?.id
    ? entries.find((entry) => entry.userId === session.user!.id)?.id
    : undefined;

  const latestImport = await getPrisma().importSource.aggregate({
    where: { eventId: event.id, isActive: true },
    _max: { lastImportedAt: true },
  });

  const previousSnapshots = await safeFindSnapshots(event.id);
  const previousRankByEntry = new Map(previousSnapshots.map((snap) => [snap.entryId, snap.rank]));

  return (
    <PageShell>
      <SiteNav eventSlug={slug} />

      <div className="tg-eyebrow">
        <h2>The Standings</h2>
        <span className="meta">{event.name}</span>
      </div>

      <div
        style={{
          marginBottom: 20,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1 className="tg-h1">Leaderboard</h1>
          <p className="tg-body tg-muted" style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
            <span>{entries.length} {entries.length === 1 ? "entry" : "entries"}</span>
            <LiveStatus lastImportedAt={latestImport._max.lastImportedAt} />
          </p>
        </div>
        <Pill tone={visible ? "accent" : "default"}>
          {visible ? "Picks visible" : "Picks hidden until lock"}
        </Pill>
      </div>

      <Card>
        {entries.length === 0 ? (
          <p className="tg-muted" style={{ textAlign: "center", padding: 24 }}>No entries yet.</p>
        ) : (
          <>
            <div className="tg-leaderboard__desktop" style={{ overflowX: "auto" }}>
              <table className="tg-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th></th>
                    <th>Entry</th>
                    <th>Team pts</th>
                    <th>Bonus pts</th>
                    <th>Total</th>
                    <th>Picks</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.flatMap((entry, index) => {
                    const currentRank = index + 1;
                    const previousRank = previousRankByEntry.get(entry.id);
                    const isMe = myEntryId === entry.id;
                    const row = (
                      <tr key={entry.id} className={isMe ? "tg-leaderboard-row tg-leaderboard-row--me" : "tg-leaderboard-row"}>
                        <td className="rank-cell">{currentRank}</td>
                        <td className="rank-cell" style={{ paddingLeft: 0 }}><RankDelta current={currentRank} previous={previousRank} /></td>
                        <td>
                          {visible ? (
                            <Link className="tg-inline-link leaderboard-entry-link" href={`/events/${slug}/entries/${entry.id}`}>
                              {entry.displayName}
                            </Link>
                          ) : (
                            entry.displayName
                          )}
                          {isMe && <span className="tg-you-tag">you</span>}
                        </td>
                        <td>{formatScore(entry.score?.teamPoints ?? 0)}</td>
                        <td>{formatScore(entry.score?.bonusQuestionPoints ?? 0)}</td>
                        <td className="tg-strong">{formatScore(entry.score?.totalPoints ?? 0)}</td>
                        <td className="tg-muted">
                          {visible
                            ? entry.picks
                                .map(
                                  (pick) =>
                                    `${pick.slot === "BONUS" ? "Bonus: " : ""}${formatPickTeam(pick.team)}`,
                                )
                                .join(", ")
                            : "Hidden until lock"}
                        </td>
                      </tr>
                    );
                    const isFifth = (index + 1) % 5 === 0;
                    const hasMore = index < entries.length - 1;
                    if (!isFifth || !hasMore) return [row];
                    const adIndex = Math.floor((index + 1) / 5) - 1;
                    return [row, <InlineTableAd key={`ad-${index}`} index={adIndex} colSpan={7} />];
                  })}
                </tbody>
              </table>
            </div>

            <ul className="tg-leaderboard__mobile">
              {entries.flatMap((entry, index) => {
                const currentRank = index + 1;
                const previousRank = previousRankByEntry.get(entry.id);
                const isMe = myEntryId === entry.id;
                const items = [
                  <li key={entry.id} className={isMe ? "tg-leaderboard-card tg-leaderboard-card--me" : "tg-leaderboard-card"}>
                    <div className="tg-leaderboard-card__top">
                      <span className="tg-leaderboard-card__rank">#{currentRank}</span>
                      <RankDelta current={currentRank} previous={previousRank} />
                      <span className="tg-leaderboard-card__total">{formatScore(entry.score?.totalPoints ?? 0)}<span className="tg-leaderboard-card__total-label"> pts</span></span>
                    </div>
                    <div className="tg-leaderboard-card__name">
                      {visible ? (
                        <Link className="tg-inline-link leaderboard-entry-link" href={`/events/${slug}/entries/${entry.id}`}>
                          {entry.displayName}
                        </Link>
                      ) : (
                        entry.displayName
                      )}
                      {isMe && <span className="tg-you-tag">you</span>}
                    </div>
                    <div className="tg-leaderboard-card__breakdown">
                      Team {formatScore(entry.score?.teamPoints ?? 0)} · Bonus {formatScore(entry.score?.bonusQuestionPoints ?? 0)}
                    </div>
                    <div className="tg-leaderboard-card__picks">
                      {visible
                        ? entry.picks
                            .map(
                              (pick) =>
                                `${pick.slot === "BONUS" ? "★ " : ""}${formatPickTeam(pick.team)}`,
                            )
                            .join(" · ")
                        : "Picks hidden until lock"}
                    </div>
                  </li>,
                ];
                const isFifth = (index + 1) % 5 === 0;
                const hasMore = index < entries.length - 1;
                if (isFifth && hasMore) {
                  const adIndex = Math.floor((index + 1) / 5) - 1;
                  items.push(
                    <li key={`ad-${index}`} className="tg-leaderboard-card-ad">
                      <InlineMobileAd index={adIndex} />
                    </li>,
                  );
                }
                return items;
              })}
            </ul>
          </>
        )}
      </Card>

      <AdRail />
    </PageShell>
  );
}

function formatScore(score: number) {
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

function InlineMobileAd({ index }: { index: number }) {
  return <TextAd partner={textAdForIndex(index)} />;
}

async function safeFindSnapshots(eventId: string) {
  try {
    return await getPrisma().entryScoreSnapshot.findMany({ where: { eventId } });
  } catch (error) {
    if (isMissingSnapshotTable(error)) return [];
    throw error;
  }
}

function isMissingSnapshotTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const maybe = error as { code?: string; message?: string };
  if (maybe.code === "P2021") return true;
  return typeof maybe.message === "string" && /entryscoresnapshot.* does not exist/i.test(maybe.message);
}

function RankDelta({ current, previous }: { current: number; previous: number | undefined }) {
  if (previous == null) return <span className="tg-delta tg-delta--new">new</span>;
  const change = previous - current;
  if (change === 0) return <span className="tg-delta tg-delta--flat" aria-label="no change">—</span>;
  if (change > 0) return <span className="tg-delta tg-delta--up" aria-label={`up ${change}`}>▲{change}</span>;
  return <span className="tg-delta tg-delta--down" aria-label={`down ${-change}`}>▼{-change}</span>;
}

function formatPickTeam(team: { name: string; division: { gender: string } }) {
  return `${team.division.gender === "MENS" ? "Men's" : "Women's"} ${team.name}`;
}
