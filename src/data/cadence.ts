/**
 * How often you want to be in touch with someone, and which day that lands on.
 * Pure (no RN / expo) — part of the trust core, tested in __tests__/cadence.test.ts.
 *
 * TWO SHAPES. The presets (weekly, monthly…) are just a number of days, stored as
 * `Person.cadenceDays`. Anything built with "Custom" also carries a
 * `CadenceRule`: every N days / weeks / months / years, optionally pinned to
 * weekdays ("every Sunday") or a day of the month ("the 15th"). `cadenceDays` is
 * always filled in as well, as the rule's approximate length, so an older
 * version of the app reading the same record still has a sensible cadence.
 *
 * THE CLOCK RESTARTS when you log being in touch. A pinned rule then asks for
 * the next matching day after that, the way a calendar repeat would.
 */

import { DAY, atHour, startOfDay } from './reminderPlan';

export type CadenceUnit = 'day' | 'week' | 'month' | 'year';

export interface CadenceRule {
  /** Every how many units. 1 or more. */
  every: number;
  unit: CadenceUnit;
  /** Weeks only: 0 (Sunday) to 6. Empty or absent = not pinned to a weekday. */
  weekdays?: number[];
  /** Months only: 1 to 31. A short month uses its last day. */
  monthDay?: number;
}

export const CADENCE_UNITS: readonly CadenceUnit[] = ['day', 'week', 'month', 'year'];
export const UNIT_DAYS: Record<CadenceUnit, number> = { day: 1, week: 7, month: 30, year: 365 };
export const MAX_EVERY = 99;

/** Cadence presets offered in the UI, in days. null = no reminder. */
export const CADENCE_PRESETS: ReadonlyArray<{ key: string; days: number | null }> = [
  { key: 'none', days: null },
  { key: 'weekly', days: 7 },
  { key: 'biweekly', days: 14 },
  { key: 'monthly', days: 30 },
  { key: 'quarterly', days: 90 },
];

export function isPinned(rule: CadenceRule): boolean {
  return (rule.weekdays?.length ?? 0) > 0 || rule.monthDay != null;
}

/** The rule's length in days — exact for days/weeks, approximate past that. */
export function approxDays(rule: CadenceRule): number {
  return rule.every * UNIT_DAYS[rule.unit];
}

/**
 * Coerce anything (a half-filled form, an imported file) into a rule the date
 * maths can trust, or null. Pins that don't belong to the unit are dropped.
 */
export function cleanRule(raw: unknown): CadenceRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!CADENCE_UNITS.includes(r.unit as CadenceUnit)) return null;
  if (typeof r.every !== 'number' || !Number.isFinite(r.every) || r.every < 1) return null;
  const rule: CadenceRule = {
    every: Math.min(MAX_EVERY, Math.round(r.every)),
    unit: r.unit as CadenceUnit,
  };
  if (rule.unit === 'week' && Array.isArray(r.weekdays)) {
    const days = [...new Set(r.weekdays as unknown[])]
      .filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)
      .sort((a, b) => a - b);
    if (days.length > 0) rule.weekdays = days;
  }
  if (rule.unit === 'month' && Number.isInteger(r.monthDay)) {
    const d = r.monthDay as number;
    if (d >= 1 && d <= 31) rule.monthDay = d;
  }
  return rule;
}

/**
 * What to store for a custom choice. "Every 1 week" with nothing pinned IS the
 * Weekly preset, so it collapses to it and the picker shows one answer, not two.
 */
export function toCadence(rule: CadenceRule): { days: number; rule?: CadenceRule } {
  const days = approxDays(rule);
  if (!isPinned(rule) && CADENCE_PRESETS.some((p) => p.days === days)) return { days };
  return { days, rule };
}

// ---------- Calendar maths (local days, never UTC) ----------

/** Noon on the calendar day `n` days after the one containing `ts`. Noon keeps
 *  the day stable across a daylight-saving change. */
function noonAfter(ts: number, n: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12).getTime();
}

/** Noon on `day` of the month `n` months after `ts`'s, clamped to its last day. */
function noonInMonth(ts: number, n: number, day: number): number {
  const d = new Date(ts);
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(day, last), 12).getTime();
}

function firstWeekdayFrom(ts: number, weekdays: number[]): number {
  for (let i = 0; i < 7; i++) {
    const day = noonAfter(ts, i);
    if (weekdays.includes(new Date(day).getDay())) return day;
  }
  return ts; // unreachable: cleanRule never leaves an empty pin list
}

/** When you're next due, given the last time you were in touch. */
export function dueAfter(base: number, days: number, rule?: CadenceRule): number {
  if (!rule) return base + days * DAY;
  const { every, unit, weekdays, monthDay } = rule;
  if (unit === 'week' && weekdays?.length) {
    return firstWeekdayFrom(noonAfter(base, 1 + (every - 1) * 7), weekdays);
  }
  if (unit === 'month' && monthDay != null) {
    // The Nth time that day of the month comes round after `base`.
    const thisMonth = noonInMonth(base, 0, monthDay);
    return noonInMonth(base, thisMonth >= noonAfter(base, 1) ? every - 1 : every, monthDay);
  }
  const dayOfMonth = new Date(base).getDate();
  if (unit === 'month') return noonInMonth(base, every, dayOfMonth);
  if (unit === 'year') return noonInMonth(base, every * 12, dayOfMonth);
  return base + approxDays(rule) * DAY;
}

/** The scheduled day after `due` when nothing has been logged since. */
export function nextScheduled(due: number, days: number, rule?: CadenceRule): number {
  if (rule?.unit === 'week' && rule.weekdays?.length) {
    // The rest of this week's picked days first, then skip ahead `every` weeks.
    // Weeks start on Monday.
    const weekday = (new Date(due).getDay() + 6) % 7;
    const laterThisWeek = rule.weekdays
      .map((d) => (d + 6) % 7)
      .filter((d) => d > weekday)
      .sort((a, b) => a - b)[0];
    if (laterThisWeek != null) return noonAfter(due, laterThisWeek - weekday);
    return firstWeekdayFrom(noonAfter(due, rule.every * 7 - weekday), rule.weekdays);
  }
  return dueAfter(due, days, rule);
}

/**
 * The next `count` scheduled days from today on, following on from `due`. These
 * are what keep "every Sunday" arriving every Sunday, whether or not the last one
 * was logged. Today counts: its reminder may still be to come this evening.
 */
export function upcomingAfterDue(
  due: number,
  now: number,
  count: number,
  days: number,
  rule?: CadenceRule
): number[] {
  const out: number[] = [];
  let at = due;
  // Bounded: a daily cadence ignored for over a decade is the worst case.
  for (let i = 0; i < 5000 && out.length < count; i++) {
    at = nextScheduled(at, days, rule);
    if (at >= startOfDay(now)) out.push(at);
  }
  return out;
}

/** The next reminder that will actually arrive, at the notification hour. Never
 *  in the past, and always on a day the schedule allows. */
export function nextReminderAt(
  base: number,
  now: number,
  hour: number,
  days: number,
  rule?: CadenceRule
): number {
  const due = dueAfter(base, days, rule);
  const ahead = [due, ...upcomingAfterDue(due, now, 2, days, rule)].map((day) => atHour(day, hour));
  return ahead.find((at) => at > now) ?? ahead[ahead.length - 1];
}
