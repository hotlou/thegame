import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { BingoCard } from "@/components/bingo-card";
import { Card, PageShell, SubmitButton } from "@/components/ui";
import { SiteNav } from "@/components/site-nav";
import { claimBingoAction, assignBingoCardAction } from "@/lib/bingo-actions";
import { findCompletedBingoLines } from "@/lib/bingo";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPrisma().event.findUnique({ where: { slug }, select: { name: true } });
  return event
    ? { title: `${event.name} bingo`, robots: { index: false, follow: false } }
    : { title: "Bingo" };
}

export default async function BingoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ card?: string; claim?: string }>;
}) {
  const [{ slug }, query, session] = await Promise.all([params, searchParams, auth()]);
  const event = await getPrisma().event.findUnique({
    where: { slug },
    include: {
      bingoGame: {
        include: {
          items: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        },
      },
    },
  });
  if (!event) notFound();

  const game = event.bingoGame;
  const card = game && session?.user?.id
    ? await getPrisma().bingoCard.findUnique({
        where: { gameId_userId: { gameId: game.id, userId: session.user.id } },
        include: {
          squares: { include: { item: true }, orderBy: { position: "asc" } },
          claim: true,
        },
      })
    : null;
  const completedLines = card
    ? findCompletedBingoLines(card.squares.map((square) => ({ position: square.position, occurredAt: square.item.occurredAt })))
    : [];
  const totalRarity = card?.squares.reduce((total, square) => total + square.item.rarity, 0) ?? 0;

  return (
    <PageShell>
      <SiteNav eventSlug={slug} />

      <div className="tg-eyebrow">
        <h2>Live stream game</h2>
        <span className="meta">{event.name}</span>
      </div>

      {!game ? (
        <Card>
          <h1 className="tg-h2">Bingo is not open yet</h1>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 8 }}>
            Check back when the stream bingo card is ready.
          </p>
        </Card>
      ) : (
        <div className="tg-grid tg-grid--entry">
          <Card>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <span className={game.cardsLockedAt ? "tg-pill tg-pill--red" : "tg-pill tg-pill--accent"}>
                {game.cardsLockedAt ? "Cards locked" : "Card registration open"}
              </span>
              <span className="tg-pill">Target rarity {game.targetRarityMin}–{game.targetRarityMax}</span>
            </div>
            <h1 className="tg-h1" style={{ marginTop: 14 }}>Stream bingo</h1>
            <p className="tg-body tg-muted" style={{ marginTop: 8 }}>
              Your card is permanently assigned to your account. Marked squares update as the stream unfolds;
              complete a row, column, or diagonal to submit a claim.
            </p>

            {!session?.user && (
              <div style={{ marginTop: 20 }}>
                <a className="tg-btn" href={`/sign-in?callbackUrl=${encodeURIComponent(`/events/${slug}/bingo`)}`}>
                  Sign in for a card
                </a>
              </div>
            )}

            {session?.user && !card && !game.cardsLockedAt && (
              <form action={assignBingoCardAction.bind(null, slug)} style={{ marginTop: 20 }}>
                <SubmitButton>Get my bingo card</SubmitButton>
              </form>
            )}

            {session?.user && !card && game.cardsLockedAt && (
              <p className="tg-body-sm" style={{ color: "var(--danger)", fontWeight: 700, marginTop: 20 }}>
                Card registration is closed for this event.
              </p>
            )}

            {query.card && <BingoFeedback value={query.card} />}
            {query.claim && <BingoFeedback value={query.claim} />}
          </Card>

          <Card>
            <h2 className="tg-h4">How it works</h2>
            <ol className="tg-bingo-steps">
              <li>Claim one card before the host locks registration.</li>
              <li>Watch for the host to mark stream moments as they happen.</li>
              <li>Submit a claim after a completed row, column, or diagonal.</li>
            </ol>
          </Card>

          {card && (
            <Card style={{ gridColumn: "1 / -1" }}>
              <div className="tg-bingo-card-title">
                <div>
                  <h2 className="tg-h2">Your card</h2>
                  <p className="tg-body-sm tg-muted" style={{ marginTop: 4 }}>
                    Total rarity {totalRarity}. {completedLines.length > 0 ? `${completedLines.length} winning line${completedLines.length === 1 ? "" : "s"} available.` : "Keep watching for a line."}
                  </p>
                </div>
                {card.claim && (
                  <span className={`tg-pill ${card.claim.status === "APPROVED" ? "tg-pill--accent" : card.claim.status === "REJECTED" ? "tg-pill--red" : ""}`}>
                    Claim {card.claim.status.toLowerCase()}
                  </span>
                )}
              </div>
              <BingoCard squares={card.squares} />
              {!card.claim && game.cardsLockedAt && completedLines.length > 0 && (
                <form action={claimBingoAction.bind(null, slug)} style={{ marginTop: 18 }}>
                  <SubmitButton>Claim bingo</SubmitButton>
                </form>
              )}
            </Card>
          )}
        </div>
      )}
    </PageShell>
  );
}

function BingoFeedback({ value }: { value: string }) {
  const messages: Record<string, string> = {
    assigned: "Your bingo card is assigned and ready.",
    locked: "Card registration is closed for this event.",
    full: "No unique cards remain in the configured rarity range.",
    unavailable: "Bingo is not available for this event.",
    submitted: "Your bingo claim is in for review.",
    "no-card": "Get a bingo card before submitting a claim.",
    "not-live": "Claims open once the host locks cards for the stream.",
    "already-submitted": "You already have a bingo claim under review.",
    "no-line": "A completed row, column, or diagonal is required to claim bingo.",
  };
  const message = messages[value];
  if (!message) return null;
  const error = ["locked", "full", "unavailable", "no-card", "not-live", "already-submitted", "no-line"].includes(value);
  return (
    <p className="tg-body-sm" role="status" style={{ marginTop: 14, color: error ? "var(--danger)" : "var(--accent-ink)", fontWeight: 700 }}>
      {message}
    </p>
  );
}
