import { Card, SubmitButton, TextInput } from "@/components/ui";
import { AdminEventSwitcher } from "@/components/admin-event-switcher";
import {
  createBingoGameAction,
  createBingoItemAction,
  deleteBingoItemAction,
  lockBingoCardsAction,
  markBingoItemOccurredAction,
  reviewBingoClaimAction,
  toggleBingoItemActiveAction,
  updateBingoGameAction,
  updateBingoItemAction,
} from "@/lib/bingo-actions";
import { BINGO_SQUARE_COUNT } from "@/lib/bingo";
import { getAdminEvent, getAllEvents } from "@/lib/events";
import { getPrisma } from "@/lib/prisma";

export default async function BingoAdminPage({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  const [{ event: eventSlug }, events] = await Promise.all([searchParams, getAllEvents()]);
  const event = await getAdminEvent(eventSlug);
  if (!event) {
    return <Card><p className="tg-body">No event found.</p></Card>;
  }

  const game = await getPrisma().bingoGame.findUnique({
    where: { eventId: event.id },
    include: {
      items: { orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }] },
      cards: {
        include: { user: { select: { email: true, name: true } }, claim: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  return (
    <>
      <AdminEventSwitcher events={events} currentSlug={event.slug} basePath="/admin/bingo" />
      <div className="tg-eyebrow">
        <h2>Stream Bingo</h2>
        <span className="meta">{event.name}</span>
      </div>

      {!game ? (
        <Card style={{ maxWidth: 620 }}>
          <h1 className="tg-h2">Create stream bingo</h1>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 8 }}>
            Set the total rarity range for each 25-square card, then add the moments that can be marked live.
          </p>
          <form action={createBingoGameAction} style={{ display: "grid", gap: 14, marginTop: 18 }}>
            <input type="hidden" name="eventId" value={event.id} />
            <label className="tg-label">
              Minimum total rarity
              <TextInput name="targetRarityMin" type="number" min={1} max={2500} required defaultValue={60} style={{ marginTop: 6 }} />
            </label>
            <label className="tg-label">
              Maximum total rarity
              <TextInput name="targetRarityMax" type="number" min={1} max={2500} required defaultValue={90} style={{ marginTop: 6 }} />
            </label>
            <div><SubmitButton>Create bingo game</SubmitButton></div>
          </form>
        </Card>
      ) : (
        <BingoAdmin eventId={event.id} eventSlug={event.slug} game={game} />
      )}
    </>
  );
}

function BingoAdmin({
  eventId,
  eventSlug,
  game,
}: {
  eventId: string;
  eventSlug: string;
  game: Awaited<ReturnType<typeof getPrisma>> extends never ? never : {
    id: string;
    targetRarityMin: number;
    targetRarityMax: number;
    cardsLockedAt: Date | null;
    items: Array<{ id: string; label: string; rarity: number; isActive: boolean; occurredAt: Date | null }>;
    cards: Array<{
      id: string;
      createdAt: Date;
      user: { email: string | null; name: string | null };
      claim: { id: string; line: string; status: "PENDING" | "APPROVED" | "REJECTED"; claimedAt: Date; reviewNote: string | null } | null;
    }>;
  };
}) {
  const activeItems = game.items.filter((item) => item.isActive);
  const completedItems = game.items.filter((item) => item.occurredAt).length;
  const locked = Boolean(game.cardsLockedAt);
  const pendingClaims = game.cards.filter((card) => card.claim?.status === "PENDING");

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <Card>
        <div className="tg-bingo-admin__header">
          <div>
            <h1 className="tg-h2">Game control</h1>
            <p className="tg-body-sm tg-muted" style={{ marginTop: 6 }}>
              {locked
                ? `Cards locked ${game.cardsLockedAt!.toLocaleString()}. Existing players keep their assigned layouts.`
                : "Registration is open. Players receive one permanent card when they claim it."}
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <span className={locked ? "tg-pill tg-pill--red" : "tg-pill tg-pill--accent"}>{locked ? "Cards locked" : "Registration open"}</span>
            <span className="tg-pill">{game.cards.length} assigned</span>
            <span className="tg-pill">{completedItems} marked</span>
          </div>
        </div>

        {!locked ? (
          <div className="tg-bingo-admin__controls">
            <form action={updateBingoGameAction} className="tg-bingo-admin__range-form">
              <input type="hidden" name="eventId" value={eventId} />
              <input type="hidden" name="gameId" value={game.id} />
              <label className="tg-label">Min rarity<TextInput name="targetRarityMin" type="number" min={1} max={2500} defaultValue={game.targetRarityMin} required style={{ marginTop: 6 }} /></label>
              <label className="tg-label">Max rarity<TextInput name="targetRarityMax" type="number" min={1} max={2500} defaultValue={game.targetRarityMax} required style={{ marginTop: 6 }} /></label>
              <button type="submit" className="tg-btn tg-btn--sm tg-btn--alt">Save range</button>
            </form>
            <form action={lockBingoCardsAction}>
              <input type="hidden" name="eventId" value={eventId} />
              <input type="hidden" name="gameId" value={game.id} />
              <button type="submit" className="tg-btn" disabled={activeItems.length < BINGO_SQUARE_COUNT}>
                Lock cards for stream
              </button>
            </form>
          </div>
        ) : (
          <p className="tg-body-sm" style={{ color: "var(--danger)", fontWeight: 700, marginTop: 16 }}>
            Item setup and rarity range are frozen. You can still mark stream moments and review claims.
          </p>
        )}
        {!locked && activeItems.length < BINGO_SQUARE_COUNT && (
          <p className="tg-body-sm" style={{ color: "var(--danger)", fontWeight: 700, marginTop: 12 }}>
            Add {BINGO_SQUARE_COUNT - activeItems.length} more active item{BINGO_SQUARE_COUNT - activeItems.length === 1 ? "" : "s"} before locking cards.
          </p>
        )}
        <p className="tg-body-sm tg-muted" style={{ marginTop: 12 }}>
          Public page: <a className="tg-inline-link" href={`/events/${eventSlug}/bingo`}>/events/{eventSlug}/bingo</a>
        </p>
      </Card>

      <div className="tg-grid tg-grid--entry">
        {!locked && (
          <Card>
            <h2 className="tg-h2">Add a bingo item</h2>
            <p className="tg-body-sm tg-muted" style={{ marginTop: 8 }}>
              Lower numbers should represent common moments; higher numbers represent rarer moments.
            </p>
            <form action={createBingoItemAction} style={{ display: "grid", gap: 12, marginTop: 16 }}>
              <input type="hidden" name="eventId" value={eventId} />
              <input type="hidden" name="gameId" value={game.id} />
              <label className="tg-label">Moment<TextInput name="label" required maxLength={160} style={{ marginTop: 6 }} /></label>
              <label className="tg-label">Rarity<TextInput name="rarity" type="number" min={1} max={100} required defaultValue={1} style={{ marginTop: 6 }} /></label>
              <div><SubmitButton>Add item</SubmitButton></div>
            </form>
          </Card>
        )}

        <Card style={locked ? { gridColumn: "1 / -1" } : undefined}>
          <h2 className="tg-h2">Stream moments</h2>
          <p className="tg-body-sm tg-muted" style={{ marginTop: 8 }}>
            Toggle an item as it occurs. Every assigned card updates immediately.
          </p>
          <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
            {game.items.map((item) => (
              <section key={item.id} className="tg-bingo-item-admin">
                {!locked ? (
                  <form action={updateBingoItemAction} className="tg-bingo-item-admin__edit">
                    <input type="hidden" name="eventId" value={eventId} />
                    <input type="hidden" name="gameId" value={game.id} />
                    <input type="hidden" name="itemId" value={item.id} />
                    <TextInput name="label" defaultValue={item.label} required maxLength={160} />
                    <TextInput name="rarity" type="number" min={1} max={100} defaultValue={item.rarity} required />
                    <button type="submit" className="tg-btn tg-btn--sm tg-btn--alt">Save</button>
                  </form>
                ) : (
                  <div className="tg-bingo-item-admin__label"><strong>{item.label}</strong><span className="tg-pill">Rarity {item.rarity}</span></div>
                )}
                <div className="tg-bingo-item-admin__actions">
                  <form action={markBingoItemOccurredAction}>
                    <input type="hidden" name="eventId" value={eventId} />
                    <input type="hidden" name="gameId" value={game.id} />
                    <input type="hidden" name="itemId" value={item.id} />
                    <input type="hidden" name="occurred" value={item.occurredAt ? "false" : "true"} />
                    <button type="submit" className={`tg-btn tg-btn--sm${item.occurredAt ? " tg-btn--alt" : ""}`}>
                      {item.occurredAt ? "Unmark" : "Mark happened"}
                    </button>
                  </form>
                  {!locked && (
                    <>
                      <form action={toggleBingoItemActiveAction}>
                        <input type="hidden" name="eventId" value={eventId} />
                        <input type="hidden" name="gameId" value={game.id} />
                        <input type="hidden" name="itemId" value={item.id} />
                        <input type="hidden" name="isActive" value={item.isActive ? "false" : "true"} />
                        <button type="submit" className="tg-btn tg-btn--sm tg-btn--alt">{item.isActive ? "Hide" : "Show"}</button>
                      </form>
                      <form action={deleteBingoItemAction} className="tg-bingo-item-admin__delete">
                        <input type="hidden" name="eventId" value={eventId} />
                        <input type="hidden" name="gameId" value={game.id} />
                        <input type="hidden" name="itemId" value={item.id} />
                        <label className="tg-body-sm tg-muted"><input type="checkbox" name="confirmDelete" required /> Delete</label>
                        <button type="submit" className="tg-btn tg-btn--sm" style={{ background: "var(--danger)" }}>Remove</button>
                      </form>
                    </>
                  )}
                  {!item.isActive && <span className="tg-pill tg-pill--red">Hidden</span>}
                  {item.occurredAt && <span className="tg-pill tg-pill--accent">Occurred</span>}
                </div>
              </section>
            ))}
            {game.items.length === 0 && <p className="tg-body-sm tg-muted">No bingo items yet.</p>}
          </div>
        </Card>
      </div>

      <Card>
        <h2 className="tg-h2">Card assignments</h2>
        <div style={{ marginTop: 16, overflowX: "auto" }}>
          <table className="tg-table" style={{ minWidth: 720 }}>
            <thead><tr><th>Player</th><th>Assigned</th><th>Claim</th><th>Line</th></tr></thead>
            <tbody>
              {game.cards.map((card) => (
                <tr key={card.id}>
                  <td>{card.user.name || card.user.email || "Unknown player"}</td>
                  <td>{card.createdAt.toLocaleString()}</td>
                  <td>{card.claim?.status ?? "—"}</td>
                  <td>{card.claim?.line ?? "—"}</td>
                </tr>
              ))}
              {game.cards.length === 0 && <tr><td colSpan={4} className="tg-muted" style={{ textAlign: "center", padding: 18 }}>No cards assigned yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <h2 className="tg-h2">Claim review</h2>
        {pendingClaims.length === 0 ? <p className="tg-body-sm tg-muted" style={{ marginTop: 12 }}>No pending bingo claims.</p> : (
          <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
            {pendingClaims.map((card) => (
              <section key={card.claim!.id} className="tg-bingo-claim">
                <div><strong>{card.user.name || card.user.email || "Unknown player"}</strong><p className="tg-body-sm tg-muted" style={{ marginTop: 4 }}>{card.claim!.line} · claimed {card.claim!.claimedAt.toLocaleString()}</p></div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <form action={reviewBingoClaimAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="claimId" value={card.claim!.id} /><input type="hidden" name="status" value="APPROVED" /><button type="submit" className="tg-btn tg-btn--sm tg-btn--alt">Approve</button></form>
                  <form action={reviewBingoClaimAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="claimId" value={card.claim!.id} /><input type="hidden" name="status" value="REJECTED" /><button type="submit" className="tg-btn tg-btn--sm" style={{ background: "var(--danger)" }}>Reject</button></form>
                </div>
              </section>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
