export const BINGO_CARD_SIZE = 5;
export const BINGO_SQUARE_COUNT = BINGO_CARD_SIZE * BINGO_CARD_SIZE;

export type BingoCandidateItem = {
  id: string;
  rarity: number;
};

export type BingoSquareState = {
  position: number;
  occurredAt: Date | null;
};

export type BingoLayout = {
  itemIds: string[];
  signature: string;
  totalRarity: number;
};

export function generateBingoLayout(
  items: BingoCandidateItem[],
  targetRarityMin: number,
  targetRarityMax: number,
  random: () => number = Math.random,
): BingoLayout {
  if (!Number.isInteger(targetRarityMin) || !Number.isInteger(targetRarityMax) || targetRarityMin > targetRarityMax) {
    throw new Error("Set a valid minimum and maximum total rarity.");
  }
  if (items.length < BINGO_SQUARE_COUNT) {
    throw new Error(`Add at least ${BINGO_SQUARE_COUNT} active bingo items before assigning cards.`);
  }
  if (items.some((item) => !Number.isInteger(item.rarity) || item.rarity < 1)) {
    throw new Error("Every active bingo item needs a whole-number rarity of at least 1.");
  }

  const shuffledItems = shuffle(items, random);
  const selections = Array.from({ length: BINGO_SQUARE_COUNT + 1 }, () => new Map<number, string[]>());
  selections[0].set(0, []);

  for (const item of shuffledItems) {
    for (let count = BINGO_SQUARE_COUNT - 1; count >= 0; count -= 1) {
      for (const [total, itemIds] of selections[count]) {
        const nextTotal = total + item.rarity;
        if (nextTotal > targetRarityMax || selections[count + 1].has(nextTotal)) continue;
        selections[count + 1].set(nextTotal, [...itemIds, item.id]);
      }
    }
  }

  const validTotals = [...selections[BINGO_SQUARE_COUNT].keys()].filter(
    (total) => total >= targetRarityMin && total <= targetRarityMax,
  );
  if (validTotals.length === 0) {
    throw new Error("No 25-item card fits this rarity range. Adjust the range or item rarities.");
  }

  const totalRarity = validTotals[Math.floor(random() * validTotals.length)];
  const itemIds = shuffle(selections[BINGO_SQUARE_COUNT].get(totalRarity)!, random);
  return { itemIds, signature: itemIds.join(","), totalRarity };
}

export function findCompletedBingoLines(squares: BingoSquareState[]) {
  const completedPositions = new Set(
    squares.filter((square) => square.occurredAt).map((square) => square.position),
  );
  const lines: Array<{ name: string; positions: number[] }> = [];

  for (let index = 0; index < BINGO_CARD_SIZE; index += 1) {
    lines.push({
      name: `Row ${index + 1}`,
      positions: Array.from({ length: BINGO_CARD_SIZE }, (_, column) => index * BINGO_CARD_SIZE + column),
    });
    lines.push({
      name: `Column ${index + 1}`,
      positions: Array.from({ length: BINGO_CARD_SIZE }, (_, row) => row * BINGO_CARD_SIZE + index),
    });
  }

  lines.push({ name: "Diagonal top-left to bottom-right", positions: [0, 6, 12, 18, 24] });
  lines.push({ name: "Diagonal top-right to bottom-left", positions: [4, 8, 12, 16, 20] });

  return lines.filter((line) => line.positions.every((position) => completedPositions.has(position)));
}

function shuffle<T>(items: T[], random: () => number) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}
