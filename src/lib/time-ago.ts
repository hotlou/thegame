export function formatTimeAgo(date: Date | string | null | undefined, now: Date = new Date()): string {
  if (!date) return "never";
  const then = typeof date === "string" ? new Date(date) : date;
  const diffMs = now.getTime() - then.getTime();
  const diffSec = Math.max(0, Math.round(diffMs / 1000));
  if (diffSec < 45) return "just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHour = Math.round(diffMin / 60);
  if (diffHour < 24) return `${diffHour} hr ago`;
  const diffDay = Math.round(diffHour / 24);
  return `${diffDay} day${diffDay === 1 ? "" : "s"} ago`;
}

export function isLive(date: Date | string | null | undefined, now: Date = new Date(), thresholdMinutes = 15): boolean {
  if (!date) return false;
  const then = typeof date === "string" ? new Date(date) : date;
  return now.getTime() - then.getTime() < thresholdMinutes * 60 * 1000;
}
