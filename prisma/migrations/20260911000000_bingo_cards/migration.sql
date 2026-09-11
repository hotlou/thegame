CREATE TYPE "BingoClaimStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "BingoGame" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "targetRarityMin" INTEGER NOT NULL,
    "targetRarityMax" INTEGER NOT NULL,
    "cardsLockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BingoGame_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BingoItem" (
    "id" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "rarity" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "occurredAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BingoItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BingoCard" (
    "id" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "layoutSignature" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BingoCard_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BingoCardSquare" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    CONSTRAINT "BingoCardSquare_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BingoClaim" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "status" "BingoClaimStatus" NOT NULL DEFAULT 'PENDING',
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    CONSTRAINT "BingoClaim_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BingoGame_eventId_key" ON "BingoGame"("eventId");
CREATE INDEX "BingoItem_gameId_isActive_idx" ON "BingoItem"("gameId", "isActive");
CREATE UNIQUE INDEX "BingoCard_gameId_userId_key" ON "BingoCard"("gameId", "userId");
CREATE UNIQUE INDEX "BingoCard_gameId_layoutSignature_key" ON "BingoCard"("gameId", "layoutSignature");
CREATE INDEX "BingoCard_gameId_idx" ON "BingoCard"("gameId");
CREATE UNIQUE INDEX "BingoCardSquare_cardId_position_key" ON "BingoCardSquare"("cardId", "position");
CREATE UNIQUE INDEX "BingoCardSquare_cardId_itemId_key" ON "BingoCardSquare"("cardId", "itemId");
CREATE INDEX "BingoCardSquare_itemId_idx" ON "BingoCardSquare"("itemId");
CREATE UNIQUE INDEX "BingoClaim_cardId_key" ON "BingoClaim"("cardId");

ALTER TABLE "BingoGame" ADD CONSTRAINT "BingoGame_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BingoItem" ADD CONSTRAINT "BingoItem_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "BingoGame"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BingoCard" ADD CONSTRAINT "BingoCard_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "BingoGame"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BingoCard" ADD CONSTRAINT "BingoCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BingoCardSquare" ADD CONSTRAINT "BingoCardSquare_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "BingoCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BingoCardSquare" ADD CONSTRAINT "BingoCardSquare_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "BingoItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BingoClaim" ADD CONSTRAINT "BingoClaim_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "BingoCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
