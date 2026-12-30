/**
 * Calendar dates in the reader's own time zone.
 *
 * Do not use toISOString() for today's date, or new Date('2026-01-31') to show one: both work in
 * UTC. In Utah that is tomorrow's date every evening, and the day before when shown.
 */

/** Today as YYYY-MM-DD, by this computer's clock. */
export function today(now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** 2026-01-31 as 31/01/2026. Anything that is not a date is returned as it is. */
export function dayMonthYear(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value || '');
}
