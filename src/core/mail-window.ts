const HOUR_MS = 3_600_000;
export const MAIL_LOOKBACK_HOURS = 7 * 24;

export function mailWindow(now: Date, hours = MAIL_LOOKBACK_HOURS) {
  const end = now.getTime() + 1;
  const start = now.getTime() - hours * HOUR_MS;
  const split = Math.max(start, now.getTime() - 48 * HOUR_MS);
  return { start, split, end };
}

/** Leave part of a capped inbox visible for earlier messages, with spillover in either direction. */
export function selectWeeklyMail<T extends { id: string }>(recent: T[], earlier: T[], limit: number): T[] {
  const latest = new Map(recent.map((mail) => [mail.id, mail]));
  const backlog = new Map(earlier.filter((mail) => !latest.has(mail.id)).map((mail) => [mail.id, mail]));
  const reserved = Math.min(backlog.size, Math.floor(limit / 2));
  return [...[...latest.values()].slice(0, limit - reserved), ...backlog.values()].slice(0, limit);
}
