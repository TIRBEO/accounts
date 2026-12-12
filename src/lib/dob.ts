/**
 * Date-of-birth helpers shared by the signup fields and the details popup.
 * The stored value is always the ISO `YYYY-MM-DD` string the form submits.
 */

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const CURRENT_YEAR = new Date().getFullYear();
// Mirrors `validateDob` (min age 13), so a selectable date is always a valid one.
export const MAX_AGE_YEAR = CURRENT_YEAR - 13;
const MIN_AGE_YEAR = CURRENT_YEAR - 100;

export const YEARS = Array.from(
  { length: MAX_AGE_YEAR - MIN_AGE_YEAR + 1 },
  (_, i) => MAX_AGE_YEAR - i,
);

export function parseDob(v: string) {
  if (!v) return { year: 0, month: -1, day: 0 };
  const p = v.split('-').map(Number);
  return {
    year: p[0] || 0,
    month: p.length > 1 && p[1] ? p[1] - 1 : -1,
    day: p.length > 2 ? p[2] || 0 : 0,
  };
}

export function formatDate(y: number, m: number, d: number) {
  if (y <= 0 || m < 0 || m > 11 || d <= 0) return '';
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(y: number, m: number) {
  return new Date(y, m + 1, 0).getDate();
}

/** How many days to offer for a month — Feb depends on the chosen year, so fall
 *  back to 29 (the leap-day bound) until a year is picked. */
export function daysFor(m: number, y: number) {
  if (m < 0) return 31;
  if (m === 1) return y > 0 ? daysInMonth(y, 1) : 29;
  return daysInMonth(2000, m);
}

/** The value a trigger shows: `March 12, 2001`, or an empty string. */
export function formatDobLabel(v: string) {
  const { year, month, day } = parseDob(v);
  if (year <= 0 || month < 0 || day <= 0) return '';
  return `${MONTHS[month]} ${day}, ${year}`;
}
