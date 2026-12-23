// Positive synthetic quotes must remain selectable independently of the wall-clock date.
// The live selection guard defines "today" as UTC+03:00 (Minsk).
export function qaQuoteValidity(now = Date.now()) {
  if (!Number.isFinite(now)) throw new TypeError('Invalid QA fixture clock');
  const day = 24 * 60 * 60 * 1000;
  const iso = new Date(now + 3 * 60 * 60 * 1000 + 30 * day).toISOString().slice(0, 10);
  return {iso, csv: iso.split('-').reverse().join('.')};
}
