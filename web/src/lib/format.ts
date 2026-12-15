const TZ = 'Africa/Algiers';

export const fmtInt = (n: number) => new Intl.NumberFormat('en-GB').format(n);

export const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: TZ }).format(new Date(iso));

export const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(
    new Date(iso),
  );

/** "in 3 days", "in 14 h", "today" — for expiry. */
export function fmtUntil(iso: string, now = Date.now()) {
  const h = (new Date(iso).getTime() - now) / 36e5;
  if (h < 0) return 'expired';
  if (h < 24) return `in ${Math.max(1, Math.round(h))} h`;
  return `in ${Math.round(h / 24)} d`;
}

export function fmtAgo(iso: string, now = Date.now()) {
  const d = Math.floor((now - new Date(iso).getTime()) / 864e5);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${d} days ago`;
}

/** Blood groups use a true minus sign (−), not a hyphen, everywhere on screen. */
export const group = (g: string) => g.replace('-', '−');
