import { afterEach, describe, expect, it } from 'vitest';
import { formatEventWhen, formatEventWhenLong } from '../src/utils/eventTime';

const original = process.env.TZ;

describe('event time on the confirmation page and PDF', () => {
  afterEach(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  it.each(['UTC', 'America/New_York', 'Asia/Colombo'])('shows Colombo time to a buyer in %s', (tz) => {
    process.env.TZ = tz;
    expect(formatEventWhen('2027-01-22T11:00:00+00:00')).toBe('Fri, 22 Jan 2027 · 4:30 PM');
    expect(formatEventWhenLong('2027-01-22T11:00:00+00:00')).toBe('Friday, January 22nd, 2027 4:30 PM');
  });

  it.each([
    ['2027-01-01', '1st'], ['2027-01-03', '3rd'], ['2027-01-11', '11th'], ['2027-01-21', '21st'],
  ])('writes %s as %s', (day, ordinal) => {
    expect(formatEventWhenLong(`${day}T06:00:00Z`)).toContain(`January ${ordinal}, 2027 11:30 AM`);
  });

  it('keeps text that is not a date', () => {
    expect(formatEventWhen('soon')).toBe('soon');
    expect(formatEventWhenLong('')).toBe('');
  });
});
