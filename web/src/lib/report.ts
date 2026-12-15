// Lab-report rules for days of supply.
// Reference interval: 5 days or more, a common blood-bank stock target
// (an assumption of this project, stated on screen). Below 5 = L (low),
// below 2 = LL (critical, the only thing drawn in red).
export const REF_DAYS = 5;
export const CRIT_DAYS = 2;
export const SCALE_DAYS = 20; // width of the range bar
export const MAX_SHOWN = 60;  // above this, print ">60" like a result above the measuring range

export type FlagLevel = 'LL' | 'L' | null;

export function flagOf(days: number | null): FlagLevel {
  if (days === null) return null;
  if (days < CRIT_DAYS) return 'LL';
  if (days < REF_DAYS) return 'L';
  return null;
}

export const fmtDays = (d: number) => (d > MAX_SHOWN ? `>${MAX_SHOWN}` : d.toFixed(1));

/** Sort key: no demand last, then fewest days first. */
export const byDays = (a: { days_of_supply: number | null }, b: { days_of_supply: number | null }) =>
  (a.days_of_supply ?? Infinity) - (b.days_of_supply ?? Infinity);
