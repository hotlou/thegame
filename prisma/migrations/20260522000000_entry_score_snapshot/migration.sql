-- CreateTable
CREATE TABLE "EntryScoreSnapshot" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "totalPoints" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntryScoreSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EntryScoreSnapshot_entryId_key" ON "EntryScoreSnapshot"("entryId");

-- CreateIndex
CREATE INDEX "EntryScoreSnapshot_eventId_idx" ON "EntryScoreSnapshot"("eventId");
