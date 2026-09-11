import { describe, expect, it } from "vitest";
import { BINGO_SQUARE_COUNT, findCompletedBingoLines, generateBingoLayout } from "@/lib/bingo";

const items = Array.from({ length: 30 }, (_, index) => ({
  id: `item-${index + 1}`,
  rarity: (index % 3) + 1,
}));

describe("bingo cards", () => {
  it("creates a 25-square layout within the configured rarity range", () => {
    const layout = generateBingoLayout(items, 45, 55, () => 0.42);

    expect(layout.itemIds).toHaveLength(BINGO_SQUARE_COUNT);
    expect(new Set(layout.itemIds)).toHaveLength(BINGO_SQUARE_COUNT);
    expect(layout.totalRarity).toBeGreaterThanOrEqual(45);
    expect(layout.totalRarity).toBeLessThanOrEqual(55);
    expect(layout.signature.split(",")).toEqual(layout.itemIds);
  });

  it("rejects an impossible card configuration", () => {
    expect(() => generateBingoLayout(items.slice(0, 24), 20, 80)).toThrow("Add at least 25 active bingo items");
    expect(() => generateBingoLayout(items, 200, 220)).toThrow("No 25-item card fits this rarity range");
  });

  it("finds complete rows, columns, and diagonals", () => {
    const row = Array.from({ length: 5 }, (_, position) => ({ position, occurredAt: new Date() }));
    const diagonal = [6, 12, 18, 24].map((position) => ({ position, occurredAt: new Date() }));
    const lines = findCompletedBingoLines([...row, ...diagonal]);

    expect(lines.map((line) => line.name)).toEqual([
      "Row 1",
      "Diagonal top-left to bottom-right",
    ]);
  });
});
