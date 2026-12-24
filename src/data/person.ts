/**
 * Domain model for Relationships: a person you want to keep up with, the practical memory
 * you keep about them, and the history of your catch-ups. THIS IS THE APP'S OWN
 * CODE (the trust core) — kept pure (no expo / RN imports) so jest-expo tests it
 * directly (src/data/__tests__/person.test.ts). `sanitizeImportedPerson` reads a
 * person out of a backup file; `readSavedPerson` reads one off this phone.
 *
 * The load-bearing logic is `dueStatus` ("who should I reach out to, and how does
 * that read?") and `upcomingDates` (birthdays/anniversaries coming up). Both pure
 * and heavily tested.
 *
 * Reminder scheduling is NOT here. It lives in the canonical factory module —
 * the pure planner `data/reminderPlan.ts` decides what to arm, `lib/reminderScheduler.ts`
 * arms it, and `lib/reminderAdapter.ts` maps a Person's cadence and dates onto
 * the planner's neutral item shape.
 */

import { makeId } from '../lib/id';
import { approxDays, cleanRule, dueAfter, type CadenceRule } from './cadence';
import { cleanDateChoice, type DateReminderChoice } from './dateReminder';

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Within this many days of due, a person reads as "soon" rather than "ok". */
export const SOON_WINDOW_DAYS = 2;
/** How far ahead the home "Coming up" section looks for important dates. */
export const UPCOMING_WINDOW_DAYS = 30;

export type PreferenceKind = 'like' | 'dislike' | 'gift';

export interface Preference {
  id: string;
  kind: PreferenceKind;
  text: string;
}

export interface ImportantDate {
  id: string;
  /** "Birthday", "Anniversary", or a custom label. */
  label: string;
  month: number; // 1-12
  day: number; // 1-31
  year?: number; // optional
  /** This date's own reminder timing. Absent = the app-wide one in Settings. */
  reminder?: DateReminderChoice;
}

export type InteractionKind = 'call' | 'text' | 'inPerson' | 'other';

export interface Interaction {
  id: string;
  at: number; // ms epoch
  kind: InteractionKind;
  note?: string;
}

/**
 * Personality frameworks we support. Both are open (no trademark): the app
 * records the type in ~2 taps and supplies its OWN plain "how to relate to this
 * person" guidance (no trademarked text). MBTI® and the "Love Languages" are
 * deliberately excluded — their names/text are protected (canon: clone the
 * function, not the expression). The per-type labels + guidance live in i18n
 * under `personality.<framework>.<value>.{short,label,relate}`; the value
 * catalog + key helpers live in ./personality.
 */
export type PersonalityFramework = 'enneagram' | 'attachment';

export const PERSONALITY_FRAMEWORKS: readonly PersonalityFramework[] = ['enneagram', 'attachment'];

export interface PersonalityType {
  framework: PersonalityFramework;
  /** Framework-specific value key, e.g. '5' (enneagram) or 'secure' (attachment). */
  value: string;
}

export interface Person {
  id: string;
  name: string;
  /** Days between intended check-ins. null = no reminder cadence. */
  cadenceDays: number | null;
  /** The exact schedule, when it's a custom one (see ./cadence). Absent = a preset. */
  cadenceRule?: CadenceRule;
  /** When that reminder was last set, ms epoch. See `clockStart`. */
  cadenceSince?: number;
  /** When you were last in touch, ms epoch. null = never. */
  lastContactedAt: number | null;
  notes: string;
  /** How you met / where it started. */
  howWeMet?: string;
  importantDates: ImportantDate[];
  preferences: Preference[];
  /** Optional personality types (at most one per framework). Depth-as-lookup. */
  personalityTypes: PersonalityType[];
  /** Catch-up history, newest first is not guaranteed — sort on read. */
  interactions: Interaction[];
  createdAt: number;
  updatedAt: number;
  /** Soft-delete tombstone (canon § Backup #5) — null/undefined = active. */
  deletedAt?: number;
}

export type DueState = 'overdue' | 'soon' | 'ok' | 'none';

export interface DueStatus {
  state: DueState;
  dueAt: number | null;
  daysUntilDue: number | null;
}

export const INTERACTION_KINDS: readonly InteractionKind[] = ['call', 'text', 'inPerson', 'other'];

export function makePerson(name = ''): Person {
  const now = Date.now();
  return {
    id: makeId('p'),
    name: name.trim(),
    cadenceDays: null,
    lastContactedAt: null,
    notes: '',
    howWeMet: undefined,
    importantDates: [],
    preferences: [],
    personalityTypes: [],
    interactions: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** The currently selected value for a framework, or undefined if none set. Pure. */
export function personalityValue(person: Person, framework: PersonalityFramework): string | undefined {
  return person.personalityTypes.find((pt) => pt.framework === framework)?.value;
}

/**
 * Pure updater: set (or replace) the value for a framework, or clear it with
 * null. At most one entry per framework. Returns a new array.
 */
export function setPersonalityValue(
  types: PersonalityType[],
  framework: PersonalityFramework,
  value: string | null
): PersonalityType[] {
  const rest = types.filter((pt) => pt.framework !== framework);
  return value ? [...rest, { framework, value }] : rest;
}

export function makePreference(kind: PreferenceKind, text: string): Preference {
  return { id: makeId('pref'), kind, text: text.trim() };
}

export function makeImportantDate(label: string, month: number, day: number, year?: number): ImportantDate {
  return { id: makeId('date'), label: label.trim() || 'Date', month, day, year };
}

/** True for a month/day a person could mean. Feb 29 counts; Feb 30 doesn't. */
export function isRealMonthDay(month: number, day: number): boolean {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(2000, month, 0).getDate(); // 2000 is a leap year
}

export function makeInteraction(kind: InteractionKind, note?: string, at = Date.now()): Interaction {
  const trimmed = note?.trim();
  return { id: makeId('int'), at, kind, note: trimmed ? trimmed : undefined };
}

/**
 * Birthday is a first-class concept but stored as a canonical importantDate
 * (label "Birthday") so it needs no schema change and rides the existing
 * reminder + "Coming up" paths for free. These pure helpers give the UI a
 * structured birthday field on top of that storage. The label match is
 * case-insensitive so an imported "Birthday" and a hand-typed "birthday" are
 * the same concept — at most one per person.
 */
export const BIRTHDAY_LABEL = 'Birthday';

/** True when a date is the person's birthday (case-insensitive label match). Pure. */
export function isBirthday(date: ImportantDate): boolean {
  return date.label.trim().toLowerCase() === BIRTHDAY_LABEL.toLowerCase();
}

/** The person's birthday, if set (the first birthday-labeled date). Pure. */
export function getBirthday(person: Person): ImportantDate | undefined {
  return person.importantDates.find(isBirthday);
}

/** Every important date EXCEPT the birthday (which has its own field). Pure. */
export function otherImportantDates(person: Person): ImportantDate[] {
  return person.importantDates.filter((d) => !isBirthday(d));
}

/**
 * Replace any existing birthday with a single canonical one — pure updater over
 * a dates array (the store applies it). Non-birthday dates are untouched, and a
 * birthday's own reminder timing survives correcting the day.
 */
export function withBirthday(dates: ImportantDate[], month: number, day: number, year?: number): ImportantDate[] {
  const reminder = dates.find(isBirthday)?.reminder;
  const next = makeImportantDate(BIRTHDAY_LABEL, month, day, year);
  return [...dates.filter((d) => !isBirthday(d)), reminder ? { ...next, reminder } : next];
}

export function activePeople(people: Person[]): Person[] {
  return people.filter((p) => p.deletedAt == null);
}

/** Catch-ups newest first. */
export function sortedInteractions(person: Person): Interaction[] {
  return person.interactions.slice().sort((a, b) => b.at - a.at);
}

/**
 * Swap in an edited history and move "last in touch" to match it.
 *
 * `lastContactedAt` is normally the newest entry's time, so correcting or
 * deleting that entry has to move it too, or the reminder keeps counting from
 * something that didn't happen. The exception is a date the history doesn't
 * explain (an import that carried one, a record older than the history): that
 * one is kept unless the history now has something newer.
 */
export function withInteractions(person: Person, interactions: Interaction[]): Person {
  const newest = (list: Interaction[]) =>
    list.reduce<number | null>((max, i) => (max == null || i.at > max ? i.at : max), null);
  const before = newest(person.interactions);
  const after = newest(interactions);
  const unexplained =
    person.lastContactedAt != null && (before == null || person.lastContactedAt > before);
  const lastContactedAt = unexplained
    ? Math.max(person.lastContactedAt!, after ?? 0)
    : after;
  return { ...person, interactions, lastContactedAt };
}

/**
 * When the reminder clock starts: the last time you were in touch. If nothing is
 * logged, it's when you set the reminder. Asking for "weekly" on someone imported
 * five months ago is a fresh start, not five months of being late. (Records from
 * before `cadenceSince` existed fall back to when the person was added.)
 */
export function clockStart(person: Person): number {
  return person.lastContactedAt ?? person.cadenceSince ?? person.createdAt;
}

/**
 * The trust core: when is this person due for a check-in, and how does it read?
 * Pure + deterministic (now is passed in). No cadence means no due state (the app
 * never nags about someone you didn't ask it to).
 *
 * Due is a DAY, not a moment. The reminder arrives on that day at the hour
 * chosen in Settings, so the list has to call them due from the start of it too.
 */
export function dueStatus(person: Person, now: number, soonWindowDays = SOON_WINDOW_DAYS): DueStatus {
  if (person.cadenceDays == null || person.cadenceDays <= 0) {
    return { state: 'none', dueAt: null, daysUntilDue: null };
  }
  const dueAt = dueAfter(clockStart(person), person.cadenceDays, person.cadenceRule);
  const daysUntilDue = daysUntil(startOfDay(dueAt), now);
  let state: DueState;
  if (daysUntilDue <= 0) state = 'overdue';
  else if (daysUntilDue <= soonWindowDays) state = 'soon';
  else state = 'ok';
  return { state, dueAt, daysUntilDue };
}

/** Whole calendar days since you were last in touch (from creation if never).
 *  Always >= 0. Yesterday evening is 1, not 0. */
export function daysSinceContact(person: Person, now: number): number {
  const base = person.lastContactedAt ?? person.createdAt;
  return Math.max(0, -daysUntil(startOfDay(base), now));
}

const URGENCY: Record<DueState, number> = { overdue: 0, soon: 1, ok: 2, none: 3 };

/** Active people ordered for the home screen: most urgent first, then by name. */
export function sortByUrgency(people: Person[], now: number): Person[] {
  return activePeople(people)
    .slice()
    .sort((a, b) => {
      const da = dueStatus(a, now);
      const db = dueStatus(b, now);
      if (URGENCY[da.state] !== URGENCY[db.state]) return URGENCY[da.state] - URGENCY[db.state];
      if (da.dueAt != null && db.dueAt != null && da.dueAt !== db.dueAt) return da.dueAt - db.dueAt;
      return a.name.localeCompare(b.name);
    });
}

/** People who need action now — overdue or due soon — most urgent first. Powers
 *  the Today dashboard, which stays short no matter how many people you track. */
export function actionablePeople(people: Person[], now: number): Person[] {
  return sortByUrgency(people, now).filter((p) => {
    const st = dueStatus(p, now).state;
    return st === 'overdue' || st === 'soon';
  });
}

/** Active people sorted A→Z for the People directory. */
export function peopleByName(people: Person[]): Person[] {
  return activePeople(people)
    .slice()
    .sort((a, b) => (a.name.trim() || '￿').localeCompare(b.name.trim() || '￿'));
}

/**
 * The A→Z directory filtered by a name query (case-insensitive substring). An
 * empty/blank query returns the full directory. Pure — powers People search.
 */
export function searchPeople(people: Person[], query: string): Person[] {
  const sorted = peopleByName(people);
  const q = query.trim().toLowerCase();
  if (!q) return sorted;
  return sorted.filter((p) => p.name.trim().toLowerCase().includes(q));
}

/** Next annual occurrence (ms, local midnight) of a month/day on or after today. Pure. */
export function nextOccurrence(date: ImportantDate, now: number): number {
  const d = new Date(now);
  const startOfToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  let next = new Date(d.getFullYear(), date.month - 1, date.day).getTime();
  if (next < startOfToday) {
    next = new Date(d.getFullYear() + 1, date.month - 1, date.day).getTime();
  }
  return next;
}

/** Local midnight at the start of the day containing `ms`. */
export function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole calendar days from today until `ms` (0 = today). Pure. */
export function daysUntil(ms: number, now: number): number {
  return Math.round((ms - startOfDay(now)) / DAY_MS);
}

export interface UpcomingDate {
  person: Person;
  date: ImportantDate;
  at: number;
  days: number;
}

/** Important dates across all active people landing within `withinDays`, soonest first. Pure. */
export function upcomingDates(people: Person[], now: number, withinDays = UPCOMING_WINDOW_DAYS): UpcomingDate[] {
  const out: UpcomingDate[] = [];
  for (const p of activePeople(people)) {
    for (const date of p.importantDates) {
      const at = nextOccurrence(date, now);
      const days = daysUntil(at, now);
      if (days >= 0 && days <= withinDays) out.push({ person: p, date, at, days });
    }
  }
  return out.sort((a, b) => a.days - b.days);
}

// ---------- Reading a person back, from a backup file or this phone ----------
//
// THE RULE for everything below: leave out only what the app can't work with
// (it would throw, or draw nothing). Never shorten, tidy or drop anything else,
// however odd it looks: someone may have written it. The one exception is spaces
// around a name, which adding a person has always taken off.

/** Called for each thing in a file that had to be left out or guessed at, so the
 *  person can be told that some of it is missing. */
export type OnLost = () => void;

const isObject = (raw: unknown): raw is Record<string, unknown> => !!raw && typeof raw === 'object';

/** A moment the date maths can use, with room to add the longest gap below. */
export function isTime(raw: unknown): raw is number {
  return typeof raw === 'number' && Math.abs(raw) <= 4e15;
}

/** Days between catch-ups, if the date maths can use them (up to 100,000 years;
 *  zero or less means no reminder). A custom rule says how long it is, so it can
 *  stand in for a number that can't be used. */
function cadenceDaysFrom(raw: unknown, rule: CadenceRule | null | undefined): number | null {
  if (typeof raw === 'number' && Math.abs(raw) <= 36_500_000) return raw;
  return raw != null && rule ? approxDays(rule) : null;
}

/** Month and day numbers that make some date. Not isRealMonthDay: "April 31"
 *  can be on file, and the calendar reads it as May 1. */
function makesADate(month: unknown, day: unknown): boolean {
  return typeof month === 'number' && typeof day === 'number' && !Number.isNaN(new Date(2000, month - 1, day).getTime());
}

/**
 * One person from a backup file, made safe, or null if it isn't one. Always
 * under a fresh id, so nothing here can collide with someone already on the
 * phone; ./restore decides when the id in the file can be kept. Pure.
 */
export function sanitizeImportedPerson(raw: unknown, onLost: OnLost = () => {}): Person | null {
  if (!isObject(raw) || typeof raw.name !== 'string') return null;
  const r = raw;

  /** The value if it's usable; otherwise nothing, and noted if there was one. */
  const pick = <T>(value: unknown, ok: (v: unknown) => v is T): T | undefined => {
    if (ok(value)) return value;
    if (value != null) onLost();
    return undefined;
  };
  const isText = (v: unknown): v is string => typeof v === 'string';
  const isNumber = (v: unknown): v is number => Number.isFinite(v);
  const list = (value: unknown): unknown[] => pick(value, Array.isArray) ?? [];

  const importantDates: ImportantDate[] = [];
  for (const o of list(r.importantDates)) {
    if (!isObject(o) || !makesADate(o.month, o.day)) {
      onLost();
      continue;
    }
    const label = pick(o.label, isText) ?? '';
    const date = makeImportantDate(label, o.month as number, o.day as number, pick(o.year, isNumber));
    if (label.trim()) date.label = label;
    const reminder = cleanDateChoice(o.reminder);
    if (!reminder && o.reminder != null) onLost();
    importantDates.push(reminder ? { ...date, reminder } : date);
  }

  const preferences: Preference[] = [];
  for (const o of list(r.preferences)) {
    if (!isObject(o) || typeof o.text !== 'string') {
      onLost();
      continue;
    }
    const known = o.kind === 'like' || o.kind === 'dislike' || o.kind === 'gift';
    if (!known) onLost();
    preferences.push({ ...makePreference(known ? (o.kind as PreferenceKind) : 'like', ''), text: o.text });
  }

  const personalityTypes: PersonalityType[] = [];
  for (const o of list(r.personalityTypes)) {
    if (
      !isObject(o) ||
      typeof o.value !== 'string' ||
      (o.framework !== 'enneagram' && o.framework !== 'attachment') ||
      personalityTypes.some((x) => x.framework === o.framework) // one per framework
    ) {
      onLost();
      continue;
    }
    personalityTypes.push({ framework: o.framework, value: o.value });
  }

  const interactions: Interaction[] = [];
  for (const o of list(r.interactions)) {
    if (!isObject(o) || !isTime(o.at)) {
      onLost();
      continue;
    }
    const known = INTERACTION_KINDS.includes(o.kind as InteractionKind);
    if (!known) onLost();
    const entry = makeInteraction(known ? (o.kind as InteractionKind) : 'call', undefined, o.at);
    interactions.push({ ...entry, note: pick(o.note, isText) || undefined });
  }

  const rule = cleanRule(r.cadenceRule);
  const cadenceDays = cadenceDaysFrom(r.cadenceDays, rule);
  const cadenceRule = cadenceDays != null ? rule : null;
  if (r.cadenceDays != null && cadenceDays !== r.cadenceDays) onLost();
  if (r.cadenceRule != null && !cadenceRule) onLost();
  const cadenceSince = pick(r.cadenceSince, isTime);
  const howWeMet = pick(r.howWeMet, isText);
  const base = makePerson(raw.name);
  const createdAt = pick(r.createdAt, isTime) ?? base.createdAt;

  return {
    ...base,
    cadenceDays,
    ...(cadenceRule ? { cadenceRule } : {}),
    ...(cadenceSince != null ? { cadenceSince } : {}),
    lastContactedAt: pick(r.lastContactedAt, isTime) ?? null,
    notes: pick(r.notes, isText) ?? '',
    howWeMet: howWeMet?.trim() ? howWeMet : undefined,
    importantDates,
    preferences,
    personalityTypes,
    interactions,
    createdAt,
    updatedAt: pick(r.updatedAt, isTime) ?? createdAt,
  };
}

/**
 * One person as saved on this phone, or null if the record can't be read. What
 * was saved comes back exactly as it was; only an entry no screen could draw is
 * left out. The four lists have to be lists: one that isn't is damage, and
 * showing the person without it would save the loss over the original.
 */
export function readSavedPerson(raw: Person): Person | null {
  if (!isObject(raw) || !raw.id || typeof raw.name !== 'string' || typeof raw.notes !== 'string') return null;
  const { importantDates, preferences, personalityTypes, interactions, cadenceSince, ...rest } = raw;
  if (![importantDates, preferences, personalityTypes, interactions].every(Array.isArray)) return null;
  return {
    ...rest,
    ...(isTime(cadenceSince) ? { cadenceSince } : {}),
    cadenceDays: cadenceDaysFrom(raw.cadenceDays, raw.cadenceRule),
    lastContactedAt: isTime(raw.lastContactedAt) ? raw.lastContactedAt : null,
    importantDates: importantDates.filter((d) => isObject(d) && typeof d.label === 'string' && makesADate(d.month, d.day)),
    preferences: preferences.filter((p) => isObject(p) && typeof p.text === 'string'),
    personalityTypes: personalityTypes.filter((p) => isObject(p) && typeof p.value === 'string'),
    interactions: interactions.filter((i) => isObject(i) && isTime(i.at)),
  };
}
