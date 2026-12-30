/** Events have no timezone of their own. Turnout sells in Sri Lanka, so buyers read times in Colombo. */
const EVENT_TIMEZONE = 'Asia/Colombo';

function parts(iso: string, options: Intl.DateTimeFormatOptions): Record<string, string> | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: EVENT_TIMEZONE, ...options })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
}

/** "Fri, 22 Jan 2027 · 4:30 PM", or the raw text when it is not a date. */
export function formatEventWhen(iso: string): string {
  const p = parts(iso, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  });
  return p ? `${p.weekday}, ${p.day} ${p.month} ${p.year} · ${p.hour}:${p.minute} ${p.dayPeriod}` : iso;
}

/** "Friday, January 22nd, 2027 4:30 PM", or the raw text when it is not a date. */
export function formatEventWhenLong(iso: string): string {
  const p = parts(iso, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  });
  if (!p) return iso;
  const suffix = { one: 'st', two: 'nd', few: 'rd' }[
    new Intl.PluralRules('en', { type: 'ordinal' }).select(Number(p.day)) as 'one' | 'two' | 'few'
  ] ?? 'th';
  return `${p.weekday}, ${p.month} ${p.day}${suffix}, ${p.year} ${p.hour}:${p.minute} ${p.dayPeriod}`;
}
