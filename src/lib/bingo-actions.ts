"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { findCompletedBingoLines, generateBingoLayout } from "@/lib/bingo";
import { requireAdmin, requireUser } from "@/lib/authz";
import { getPrisma } from "@/lib/prisma";

const gameSchema = z.object({
  eventId: z.string().min(1),
  targetRarityMin: z.coerce.number().int().min(1).max(2500),
  targetRarityMax: z.coerce.number().int().min(1).max(2500),
});

const itemSchema = z.object({
  eventId: z.string().min(1),
  gameId: z.string().min(1),
  label: z.string().trim().min(2).max(160),
  rarity: z.coerce.number().int().min(1).max(100),
});

export async function createBingoGameAction(formData: FormData) {
  await requireAdmin();
  const input = gameSchema.parse(Object.fromEntries(formData));
  if (input.targetRarityMin > input.targetRarityMax) {
    throw new Error("Minimum rarity cannot exceed maximum rarity.");
  }

  const game = await getPrisma().bingoGame.create({
    data: input,
    include: { event: { select: { slug: true } } },
  });
  revalidateBingo(game.event.slug);
}

export async function updateBingoGameAction(formData: FormData) {
  await requireAdmin();
  const input = gameSchema.extend({ gameId: z.string().min(1) }).parse(Object.fromEntries(formData));
  if (input.targetRarityMin > input.targetRarityMax) {
    throw new Error("Minimum rarity cannot exceed maximum rarity.");
  }

  const game = await getPrisma().bingoGame.findFirstOrThrow({
    where: { id: input.gameId, eventId: input.eventId },
    include: { event: { select: { slug: true } } },
  });
  requireBingoSetupUnlocked(game.cardsLockedAt);
  await getPrisma().bingoGame.update({
    where: { id: game.id },
    data: { targetRarityMin: input.targetRarityMin, targetRarityMax: input.targetRarityMax },
  });
  revalidateBingo(game.event.slug);
}

export async function createBingoItemAction(formData: FormData) {
  await requireAdmin();
  const input = itemSchema.parse(Object.fromEntries(formData));
  const prisma = getPrisma();
  const game = await prisma.bingoGame.findFirstOrThrow({
    where: { id: input.gameId, eventId: input.eventId },
    include: { event: { select: { slug: true } } },
  });
  requireBingoSetupUnlocked(game.cardsLockedAt);
  const lastItem = await prisma.bingoItem.aggregate({ where: { gameId: game.id }, _max: { sortOrder: true } });
  await prisma.bingoItem.create({
    data: { gameId: game.id, label: input.label, rarity: input.rarity, sortOrder: (lastItem._max.sortOrder ?? -1) + 1 },
  });
  revalidateBingo(game.event.slug);
}

export async function updateBingoItemAction(formData: FormData) {
  await requireAdmin();
  const input = itemSchema.extend({ itemId: z.string().min(1) }).parse(Object.fromEntries(formData));
  const item = await getPrisma().bingoItem.findFirstOrThrow({
    where: { id: input.itemId, gameId: input.gameId, game: { eventId: input.eventId } },
    include: { game: { include: { event: { select: { slug: true } } } } },
  });
  requireBingoSetupUnlocked(item.game.cardsLockedAt);
  await getPrisma().bingoItem.update({
    where: { id: item.id },
    data: { label: input.label, rarity: input.rarity },
  });
  revalidateBingo(item.game.event.slug);
}

export async function toggleBingoItemActiveAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const gameId = String(formData.get("gameId") ?? "");
  const itemId = String(formData.get("itemId") ?? "");
  const isActive = String(formData.get("isActive") ?? "") === "true";
  const item = await getPrisma().bingoItem.findFirstOrThrow({
    where: { id: itemId, gameId, game: { eventId } },
    include: { game: { include: { event: { select: { slug: true } } } } },
  });
  requireBingoSetupUnlocked(item.game.cardsLockedAt);
  await getPrisma().bingoItem.update({ where: { id: item.id }, data: { isActive } });
  revalidateBingo(item.game.event.slug);
}

export async function deleteBingoItemAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const gameId = String(formData.get("gameId") ?? "");
  const itemId = String(formData.get("itemId") ?? "");
  const confirmed = String(formData.get("confirmDelete") ?? "") === "on";
  if (!confirmed) throw new Error("Check confirm delete before deleting a bingo item.");

  const item = await getPrisma().bingoItem.findFirstOrThrow({
    where: { id: itemId, gameId, game: { eventId } },
    include: { game: { include: { event: { select: { slug: true } } } } },
  });
  requireBingoSetupUnlocked(item.game.cardsLockedAt);
  await getPrisma().bingoItem.delete({ where: { id: item.id } });
  revalidateBingo(item.game.event.slug);
}

export async function markBingoItemOccurredAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const gameId = String(formData.get("gameId") ?? "");
  const itemId = String(formData.get("itemId") ?? "");
  const occurred = String(formData.get("occurred") ?? "") === "true";
  const item = await getPrisma().bingoItem.findFirstOrThrow({
    where: { id: itemId, gameId, game: { eventId } },
    include: { game: { include: { event: { select: { slug: true } } } } },
  });
  await getPrisma().bingoItem.update({ where: { id: item.id }, data: { occurredAt: occurred ? new Date() : null } });
  revalidateBingo(item.game.event.slug);
}

export async function lockBingoCardsAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const gameId = String(formData.get("gameId") ?? "");
  const game = await getPrisma().bingoGame.findFirstOrThrow({
    where: { id: gameId, eventId },
    include: { event: { select: { slug: true } }, items: { where: { isActive: true }, select: { id: true, rarity: true } } },
  });
  if (game.cardsLockedAt) return;

  generateBingoLayout(game.items, game.targetRarityMin, game.targetRarityMax);
  await getPrisma().bingoGame.update({ where: { id: game.id }, data: { cardsLockedAt: new Date() } });
  revalidateBingo(game.event.slug);
}

export async function assignBingoCardAction(slug: string) {
  const session = await requireUser();
  const prisma = getPrisma();
  const game = await prisma.bingoGame.findFirst({
    where: { event: { slug } },
    include: { items: { where: { isActive: true }, select: { id: true, rarity: true } } },
  });
  if (!game) redirect(`/events/${slug}/bingo?card=unavailable`);

  const existingCard = await prisma.bingoCard.findUnique({
    where: { gameId_userId: { gameId: game.id, userId: session.user.id } },
    select: { id: true },
  });
  if (existingCard) redirect(`/events/${slug}/bingo`);
  if (game.cardsLockedAt) redirect(`/events/${slug}/bingo?card=locked`);

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const layout = generateBingoLayout(game.items, game.targetRarityMin, game.targetRarityMax);
    try {
      await prisma.bingoCard.create({
        data: {
          gameId: game.id,
          userId: session.user.id,
          layoutSignature: layout.signature,
          squares: { create: layout.itemIds.map((itemId, position) => ({ itemId, position })) },
        },
      });
      revalidatePath(`/events/${slug}/bingo`);
      redirect(`/events/${slug}/bingo?card=assigned`);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      const cardCreatedByAnotherRequest = await prisma.bingoCard.findUnique({
        where: { gameId_userId: { gameId: game.id, userId: session.user.id } },
        select: { id: true },
      });
      if (cardCreatedByAnotherRequest) redirect(`/events/${slug}/bingo`);
    }
  }

  redirect(`/events/${slug}/bingo?card=full`);
}

export async function claimBingoAction(slug: string) {
  const session = await requireUser();
  const prisma = getPrisma();
  const card = await prisma.bingoCard.findFirst({
    where: { userId: session.user.id, game: { event: { slug } } },
    include: {
      game: { select: { cardsLockedAt: true } },
      squares: { include: { item: { select: { occurredAt: true } } }, orderBy: { position: "asc" } },
      claim: true,
    },
  });
  if (!card) redirect(`/events/${slug}/bingo?claim=no-card`);
  if (!card.game.cardsLockedAt) redirect(`/events/${slug}/bingo?claim=not-live`);
  if (card.claim) redirect(`/events/${slug}/bingo?claim=already-submitted`);

  const winningLine = findCompletedBingoLines(
    card.squares.map((square) => ({ position: square.position, occurredAt: square.item.occurredAt })),
  )[0];
  if (!winningLine) redirect(`/events/${slug}/bingo?claim=no-line`);

  await prisma.bingoClaim.create({ data: { cardId: card.id, line: winningLine.name } });
  revalidatePath(`/events/${slug}/bingo`);
  revalidatePath("/admin/bingo");
  redirect(`/events/${slug}/bingo?claim=submitted`);
}

export async function reviewBingoClaimAction(formData: FormData) {
  await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");
  const claimId = String(formData.get("claimId") ?? "");
  const status = z.enum(["APPROVED", "REJECTED"]).parse(String(formData.get("status") ?? ""));
  const reviewNote = String(formData.get("reviewNote") ?? "").trim().slice(0, 500) || null;
  const claim = await getPrisma().bingoClaim.findFirstOrThrow({
    where: { id: claimId, card: { game: { eventId } } },
    include: { card: { include: { game: { include: { event: { select: { slug: true } } } } } } },
  });
  await getPrisma().bingoClaim.update({
    where: { id: claim.id },
    data: { status, reviewNote, reviewedAt: new Date() },
  });
  revalidateBingo(claim.card.game.event.slug);
}

function requireBingoSetupUnlocked(cardsLockedAt: Date | null) {
  if (cardsLockedAt) throw new Error("Cards are locked. Item setup cannot change during a live bingo game.");
}

function revalidateBingo(eventSlug: string) {
  revalidatePath("/admin/bingo");
  revalidatePath(`/events/${eventSlug}`);
  revalidatePath(`/events/${eventSlug}/bingo`);
}
