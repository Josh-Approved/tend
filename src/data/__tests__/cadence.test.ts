/**
 * Trust-core tests for the custom cadence: which day a person is next due, and
 * which days follow it. Wrong here means a reminder on the wrong day, silently.
 */

import { describe, it, expect } from '@jest/globals';
import {
  approxDays,
  cleanRule,
  dueAfter,
  nextReminderAt,
  toCadence,
  upcomingAfterDue,
  type CadenceRule,
} from '../cadence';

const at = (y: number, m: number, d: number, h = 18) => new Date(y, m - 1, d, h).getTime();
const day = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const due = (base: number, rule: CadenceRule) => day(dueAfter(base, approxDays(rule), rule));
const after = (from: number, now: number, n: number, rule: CadenceRule) =>
  upcomingAfterDue(from, now, n, approxDays(rule), rule).map(day);

// 2026-12-09 is a Wednesday; 13 and 20 December are Sundays.
const WED = at(2026, 12, 9);
const SUN = at(2026, 12, 13);

describe('dueAfter', () => {
  it('a preset is a plain number of days from the last contact', () => {
    expect(dueAfter(WED, 7)).toBe(WED + 7 * 24 * 60 * 60 * 1000);
  });

  it('counts days and weeks', () => {
    expect(due(WED, { every: 10, unit: 'day' })).toBe('2026-12-19');
    expect(due(WED, { every: 3, unit: 'week' })).toBe('2026-12-30');
  });

  it('months and years keep the day of the month, using a short month’s last day', () => {
    expect(due(at(2026, 6, 12), { every: 6, unit: 'month' })).toBe('2026-12-12');
    expect(due(at(2027, 1, 31), { every: 1, unit: 'month' })).toBe('2027-2-28');
    expect(due(at(2028, 2, 29), { every: 1, unit: 'year' })).toBe('2029-2-28');
    // Across a leap day, a year is 366 days: counting 365 would drift to the 11th.
    expect(due(at(2027, 6, 12), { every: 1, unit: 'year' })).toBe('2028-6-12');
  });

  it('every Sunday means the next Sunday after you were last in touch', () => {
    const sundays: CadenceRule = { every: 1, unit: 'week', weekdays: [0] };
    expect(due(WED, sundays)).toBe('2026-12-13');
    expect(due(SUN, sundays)).toBe('2026-12-20'); // never the same day again
  });

  it('every 2 weeks on Sunday skips one', () => {
    const rule: CadenceRule = { every: 2, unit: 'week', weekdays: [0] };
    expect(due(WED, rule)).toBe('2026-12-20');
    expect(due(SUN, rule)).toBe('2026-12-27');
  });

  it('with several weekdays, takes whichever comes first', () => {
    const rule: CadenceRule = { every: 1, unit: 'week', weekdays: [1, 4] }; // Mon, Thu
    expect(due(WED, rule)).toBe('2026-12-10');
    expect(due(at(2026, 12, 10), rule)).toBe('2026-12-14');
  });

  it('a set day of the month is this month if it is still ahead, else the next', () => {
    const rule: CadenceRule = { every: 1, unit: 'month', monthDay: 15 };
    expect(due(at(2026, 12, 9), rule)).toBe('2026-12-15');
    expect(due(at(2026, 12, 14), rule)).toBe('2026-12-15'); // tomorrow counts
    expect(due(at(2026, 12, 15), rule)).toBe('2027-1-15');
    expect(due(at(2026, 12, 20), rule)).toBe('2027-1-15');
    expect(due(at(2027, 1, 31), { every: 1, unit: 'month', monthDay: 31 })).toBe('2027-2-28');
    expect(due(at(2026, 12, 9), { every: 3, unit: 'month', monthDay: 15 })).toBe('2027-2-15');
  });
});

describe('upcomingAfterDue — a repeat keeps arriving when nothing is logged', () => {
  it('every Sunday arrives every Sunday', () => {
    expect(after(SUN, SUN, 3, { every: 1, unit: 'week', weekdays: [0] })).toEqual([
      '2026-12-20',
      '2026-12-27',
      '2027-1-3',
    ]);
  });

  it('Monday and Thursday every other week', () => {
    const mon = at(2026, 12, 14, 12);
    expect(after(mon, mon, 3, { every: 2, unit: 'week', weekdays: [1, 4] })).toEqual([
      '2026-12-17',
      '2026-12-28',
      '2026-12-31',
    ]);
  });

  it('picked days that start midweek stay on those days', () => {
    const tue = at(2026, 12, 15, 12);
    expect(after(tue, tue, 3, { every: 1, unit: 'week', weekdays: [5, 2] })).toEqual([
      '2026-12-18',
      '2026-12-22',
      '2026-12-25',
    ]);
  });

  it('skips everything already past, however long it was ignored', () => {
    const now = at(2026, 12, 9);
    const days = upcomingAfterDue(at(2026, 1, 4), now, 2, 7);
    expect(days).toHaveLength(2);
    expect(days[0]).toBeGreaterThan(now);
    expect(days[0] - now).toBeLessThanOrEqual(7 * 24 * 60 * 60 * 1000);
  });
});

describe('nextReminderAt — what the picker promises', () => {
  const sundays: CadenceRule = { every: 1, unit: 'week', weekdays: [0] };
  const next = (base: number, now: number, hour: number) => new Date(nextReminderAt(base, now, hour, 7, sundays));

  it('is always a day the schedule allows, even when long overdue', () => {
    const sat = at(2026, 12, 12, 18); // a Saturday evening
    expect(next(at(2026, 7, 10), sat, 9)).toEqual(new Date(2026, 11, 13, 9));
  });

  it('is never in the past: a Sunday morning reminder already gone means next Sunday', () => {
    expect(next(at(2026, 7, 10), at(2026, 12, 13, 10), 9)).toEqual(new Date(2026, 11, 20, 9));
  });

  it('still counts today when its hour is to come', () => {
    expect(next(at(2026, 7, 10), at(2026, 12, 13, 14), 18)).toEqual(new Date(2026, 11, 13, 18));
  });
});

describe('toCadence', () => {
  it('a custom choice that is really a preset becomes the preset', () => {
    expect(toCadence({ every: 1, unit: 'week' })).toEqual({ days: 7 });
    expect(toCadence({ every: 3, unit: 'month' })).toEqual({ days: 90 });
  });
  it('"every 5 weeks" is nobody’s preset, so it keeps saying 5 weeks', () => {
    const rule: CadenceRule = { every: 5, unit: 'week' };
    expect(toCadence(rule)).toEqual({ days: 35, rule });
  });
  it('a set day of the month is not the Monthly preset', () => {
    const rule: CadenceRule = { every: 1, unit: 'month', monthDay: 15 };
    expect(toCadence(rule)).toEqual({ days: 30, rule });
  });
  it('pinning a day keeps the rule', () => {
    const rule: CadenceRule = { every: 1, unit: 'week', weekdays: [0] };
    expect(toCadence(rule)).toEqual({ days: 7, rule });
  });
});

describe('cleanRule', () => {
  it('refuses nonsense', () => {
    for (const bad of [null, 'weekly', {}, { every: 0, unit: 'week' }, { every: 2, unit: 'fortnight' }]) {
      expect(cleanRule(bad)).toBeNull();
    }
  });
  it('drops pins that do not belong to the unit, and bad ones', () => {
    expect(cleanRule({ every: 2, unit: 'month', weekdays: [1], monthDay: 15 })).toEqual({ every: 2, unit: 'month', monthDay: 15 });
    expect(cleanRule({ every: 1, unit: 'week', weekdays: [9, 3, 3, 'x', 0] })).toEqual({ every: 1, unit: 'week', weekdays: [0, 3] });
    expect(cleanRule({ every: 1, unit: 'month', monthDay: 40 })).toEqual({ every: 1, unit: 'month' });
    expect(cleanRule({ every: 1, unit: 'month', monthDay: 0 })).toEqual({ every: 1, unit: 'month' });
    expect(cleanRule({ every: 1, unit: 'week', weekdays: [-1, 1.5] })).toEqual({ every: 1, unit: 'week' });
    expect(cleanRule({ every: 1, unit: 'week', monthDay: 3 })).toEqual({ every: 1, unit: 'week' });
  });
  it('keeps both ends of every range, and refuses text and endless numbers', () => {
    expect(cleanRule({ every: 1, unit: 'month', monthDay: 1 })?.monthDay).toBe(1);
    expect(cleanRule({ every: 1, unit: 'month', monthDay: 31 })?.monthDay).toBe(31);
    expect(cleanRule({ every: 1, unit: 'week', weekdays: [6, 0] })?.weekdays).toEqual([0, 6]);
    expect(cleanRule({ every: '2', unit: 'week' })).toBeNull();
    expect(cleanRule({ every: Infinity, unit: 'week' })).toBeNull();
  });
});
