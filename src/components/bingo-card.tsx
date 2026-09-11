import { BINGO_CARD_SIZE } from "@/lib/bingo";

type BingoCardSquare = {
  position: number;
  item: {
    label: string;
    rarity: number;
    occurredAt: Date | null;
  };
};

export function BingoCard({ squares }: { squares: BingoCardSquare[] }) {
  const squareByPosition = new Map(squares.map((square) => [square.position, square]));

  return (
    <section className="tg-bingo-card" aria-label="Your bingo card">
      <div className="tg-bingo-card__header">
        <span>B</span>
        <span>I</span>
        <span>N</span>
        <span>G</span>
        <span>O</span>
      </div>
      <div className="tg-bingo-card__grid">
        {Array.from({ length: BINGO_CARD_SIZE * BINGO_CARD_SIZE }, (_, position) => {
          const square = squareByPosition.get(position);
          if (!square) return <div key={position} className="tg-bingo-card__square" />;
          const occurred = Boolean(square.item.occurredAt);
          return (
            <div key={position} className={`tg-bingo-card__square${occurred ? " tg-bingo-card__square--hit" : ""}`}>
              <span className="tg-bingo-card__item">{square.item.label}</span>
              <span className="tg-bingo-card__rarity">{square.item.rarity}</span>
              {occurred && <span className="tg-bingo-card__hit">Hit</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
