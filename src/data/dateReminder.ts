/**
 * When to be reminded about a birthday or other important date: a first
 * reminder some days ahead, then optionally again. The same first-then-again
 * shape as Home Upkeep's task reminders, with one difference that matters: a
 * date can't be "done", so follow-ups lead UP to the day and end on it, and
 * never run past it. Pure — tested in __tests__/dateReminder.test.ts.
 *
 * One rule lives in Settings and covers every date. Any single date can carry
 * its own instead (`ImportantDate.reminder`), or be switched off.
 */

export interface DateReminderRule {
  /** Days before the date that the first reminder arrives. 0 = on the day. */
  leadDays: number;
  /**
   * What happens between the first reminder and the day.
   * null = nothing, just the one. 0 = once more, on the day.
   * N = every N days, and always on the day itself.
   */
  repeatDays: number | null;
}

/** A single date's own choice. Absent = follow the app-wide rule. */
export type DateReminderChoice = DateReminderRule | 'off';

export const DEFAULT_DATE_REMINDER: DateReminderRule = { leadDays: 0, repeatDays: null };

/** "Remind again" options. What's offered depends on the lead (see below). */
export const DATE_REPEAT_PRESETS: ReadonlyArray<number | null> = [null, 0, 1, 3, 7];
export const MAX_LEAD_DAYS = 90;

/** Repeats that would land at least once before the day, plus never / on the day. */
export function repeatPresetsFor(leadDays: number): Array<number | null> {
  return DATE_REPEAT_PRESETS.filter((r) => r == null || r < leadDays);
}

/** Coerce untrusted input into a rule, or null if it isn't one. */
export function cleanDateReminder(raw: unknown): DateReminderRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.leadDays !== 'number' || !Number.isFinite(r.leadDays)) return null;
  const leadDays = Math.min(MAX_LEAD_DAYS, Math.max(0, Math.round(r.leadDays)));
  const repeat =
    typeof r.repeatDays === 'number' && Number.isFinite(r.repeatDays)
      ? Math.max(0, Math.round(r.repeatDays))
      : null;
  // A repeat as long as the lead never fires before the day: that's "on the day".
  // With no lead there is nothing to repeat.
  const repeatDays = leadDays === 0 || repeat == null ? null : repeat < leadDays ? repeat : 0;
  return { leadDays, repeatDays };
}

/** Same, for one date's own choice. undefined = follow the app-wide rule. */
export function cleanDateChoice(raw: unknown): DateReminderChoice | undefined {
  return raw === 'off' ? 'off' : cleanDateReminder(raw) ?? undefined;
}

/**
 * Every reminder for one date, as days before it, earliest first.
 * A week ahead then every 3 days → [7, 4, 1, 0].
 */
export function reminderOffsets({ leadDays, repeatDays }: DateReminderRule): number[] {
  if (repeatDays == null || leadDays === 0) return [leadDays];
  const out: number[] = [];
  if (repeatDays === 0) out.push(leadDays);
  else for (let d = leadDays; d > 0; d -= repeatDays) out.push(d);
  out.push(0);
  return out;
}
