// Which clients are due a scan.
const DAY = 24 * 60 * 60 * 1000;
export const SCHEDULES = { off: null, weekly: 7, monthly: 30 };

/** When the next scan should run, or null when scans only run by hand. */
export function nextRun(client, lastFinishedAt) {
  const days = SCHEDULES[client.schedule];
  if (!days) return null;
  if (!lastFinishedAt) return new Date(client.createdAt ?? 0);
  // An hour early is fine, so a weekly scan doesn't creep later every week.
  return new Date(new Date(lastFinishedAt).getTime() + days * DAY - 60 * 60 * 1000);
}

export function isDue(client, lastFinishedAt, now = new Date()) {
  const next = nextRun(client, lastFinishedAt);
  return Boolean(next) && next.getTime() <= now.getTime();
}
