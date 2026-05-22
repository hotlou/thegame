import { formatTimeAgo, isLive } from "@/lib/time-ago";

export function LiveStatus({ lastImportedAt }: { lastImportedAt: Date | string | null | undefined }) {
  if (!lastImportedAt) return null;
  const live = isLive(lastImportedAt);
  return (
    <span className="tg-live" data-live={live ? "true" : "false"} title={`Scores last refreshed ${formatTimeAgo(lastImportedAt)}`}>
      <span className="tg-live__dot" aria-hidden="true" />
      <span className="tg-live__label">{live ? "Live" : "Idle"}</span>
      <span className="tg-live__time">· updated {formatTimeAgo(lastImportedAt)}</span>
    </span>
  );
}
