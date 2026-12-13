/**
 * Trust-core unit tests (canon § QA & testing Tier 1) for Relationships. The trust core
 * is the pure data layer in ../person — above all `dueStatus` (who's due to reach
 * out to) and `upcomingDates` (birthdays/anniversaries coming up), plus the date
 * math and additive, crash-proof import sanitization.
 */

import { describe, it, expect } from '@jest/globals';
import {
  DAY_MS,
  makePerson,
  makePreference,
  makeImportantDate,
  makeInteraction,
  sortedInteractions,
  dueStatus,
  daysSinceContact,
  sortByUrgency,
  actionablePeople,
  peopleByName,
  searchPeople,
  personalityValue,
  setPersonalityValue,
  nextOccurrence,
  upcomingDates,
  sanitizeImportedPerson,
  isBirthday,
  getBirthday,
  otherImportantDates,
  withBirthday,
  withInteractions,
  isRealMonthDay,
  type Person,
} from '../person';

const at = (name: string, patch: Partial<Person> = {}): Person => ({ ...makePerson(name), ...patch });

describe('birthday helpers', () => {
  const bday = makeImportantDate('Birthday', 3, 3, 1990);
  const anniv = makeImportantDate('Anniversary', 6, 1);

  it('isBirthday matches the canonical label case-insensitively', () => {
    expect(isBirthday(makeImportantDate('Birthday', 1, 1))).toBe(true);
    expect(isBirthday(makeImportantDate('  birthday ', 1, 1))).toBe(true);
    expect(isBirthday(anniv)).toBe(false);
  });

  it('getBirthday returns the birthday date; otherImportantDates excludes it', () => {
    const p = at('Mom', { importantDates: [anniv, bday] });
    expect(getBirthday(p)?.month).toBe(3);
    expect(otherImportantDates(p).map((d) => d.label)).toEqual(['Anniversary']);
  });

  it('getBirthday is undefined when none is set', () => {
    expect(getBirthday(at('Solo', { importantDates: [anniv] }))).toBeUndefined();
  });

  it('withBirthday replaces any existing birthday and keeps other dates', () => {
    const next = withBirthday([anniv, bday], 12, 25);
    const births = next.filter(isBirthday);
    expect(births).toHaveLength(1);
    expect(births[0]).toMatchObject({ month: 12, day: 25 });
    expect(next.some((d) => d.label === 'Anniversary')).toBe(true);
  });

  it('correcting the day keeps the birthday’s own reminder timing', () => {
    const own = { leadDays: 7, repeatDays: 0 };
    const [next] = withBirthday([{ ...bday, reminder: own }], 12, 25);
    expect(next).toMatchObject({ month: 12, day: 25, reminder: own });
  });

  it('isRealMonthDay accepts Feb 29 and refuses days that never come round', () => {
    expect(isRealMonthDay(2, 29)).toBe(true);
    for (const [m, d] of [[2, 30], [4, 31], [13, 1], [0, 1], [1, 0], [NaN, 1]]) {
      expect(isRealMonthDay(m, d)).toBe(false);
    }
  });
});

describe('constructors', () => {
  it('makePerson trims, starts with no cadence / never-contacted, empty history', () => {
    const p = makePerson('  Mom  ');
    expect(p.name).toBe('Mom');
    expect(p.cadenceDays).toBeNull();
    expect(p.lastContactedAt).toBeNull();
    expect(p.interactions).toEqual([]);
    expect(p.id).toMatch(/^p/);
  });

  it('makeInteraction trims notes and drops empties', () => {
    expect(makeInteraction('call', '  rang her ').note).toBe('rang her');
    expect(makeInteraction('text', '   ').note).toBeUndefined();
  });
});

describe('dueStatus — the trust core', () => {
  const now = 1_700_000_000_000;

  it('returns "none" when there is no cadence', () => {
    expect(dueStatus(at('A', { cadenceDays: null }), now).state).toBe('none');
    expect(dueStatus(at('A', { cadenceDays: 0 }), now).dueAt).toBeNull();
  });

  it('counts from last contact, and flags overdue once past due', () => {
    const p = at('Mom', { cadenceDays: 7, lastContactedAt: now - 10 * DAY_MS });
    const s = dueStatus(p, now);
    expect(s.state).toBe('overdue');
    expect(s.dueAt).toBe(now - 10 * DAY_MS + 7 * DAY_MS);
    expect(s.daysUntilDue).toBeLessThan(0);
  });

  it('reads as "soon" inside the window and "ok" outside it', () => {
    expect(dueStatus(at('S', { cadenceDays: 14, lastContactedAt: now - 13 * DAY_MS }), now).state).toBe('soon');
    expect(dueStatus(at('O', { cadenceDays: 30, lastContactedAt: now - 5 * DAY_MS }), now).state).toBe('ok');
  });

  it('is due for the whole of the due day, matching when the reminder arrives', () => {
    const lastNight = new Date(2026, 5, 1, 23, 40).getTime();
    const dueMorning = new Date(2026, 5, 8, 9, 0).getTime();
    const s = dueStatus(at('Late', { cadenceDays: 7, lastContactedAt: lastNight }), dueMorning);
    expect(s).toMatchObject({ state: 'overdue', daysUntilDue: 0 });
  });

  it('follows a custom rule instead of the plain number of days', () => {
    const wed = new Date(2026, 11, 9, 18).getTime(); // Wed 9 Dec 2026
    const p = at('Mom', {
      cadenceDays: 7,
      cadenceRule: { every: 1, unit: 'week', weekdays: [0] },
      lastContactedAt: wed,
    });
    expect(dueStatus(p, wed)).toMatchObject({ daysUntilDue: 4 }); // Sun 13 Dec
  });

  it('a reminder set today on someone added months ago is not already late', () => {
    const p = at('Imported', { cadenceDays: 7, createdAt: now - 150 * DAY_MS, cadenceSince: now });
    expect(dueStatus(p, now)).toMatchObject({ state: 'ok', daysUntilDue: 7 });
  });

  it('being in touch restarts the clock, whenever the reminder was set', () => {
    const p = at('Mom', { cadenceDays: 7, cadenceSince: now, lastContactedAt: now - 3 * DAY_MS });
    expect(dueStatus(p, now).daysUntilDue).toBe(4);
  });

  it('falls back to createdAt when never contacted', () => {
    const p = at('New', { cadenceDays: 7, lastContactedAt: null, createdAt: now - 9 * DAY_MS });
    expect(dueStatus(p, now).state).toBe('overdue');
  });
});

describe('withInteractions — correcting history moves "last in touch"', () => {
  const now = 1_700_000_000_000;
  const old = makeInteraction('call', 'old', now - 20 * DAY_MS);
  const recent = makeInteraction('text', 'recent', now - 2 * DAY_MS);
  const p = at('Mom', { interactions: [recent, old], lastContactedAt: recent.at });

  it('deleting the newest falls back to the one before it', () => {
    expect(withInteractions(p, [old]).lastContactedAt).toBe(old.at);
  });
  it('deleting the last one means never in touch', () => {
    expect(withInteractions({ ...p, interactions: [recent] }, []).lastContactedAt).toBeNull();
  });
  it('moving an entry’s date moves it too', () => {
    const moved = { ...recent, at: now - 9 * DAY_MS };
    expect(withInteractions(p, [moved, old]).lastContactedAt).toBe(moved.at);
  });
  it('keeps a date the history never explained (an import, an old record)', () => {
    const imported = at('Dad', { interactions: [old], lastContactedAt: now - 1 * DAY_MS });
    expect(withInteractions(imported, []).lastContactedAt).toBe(now - 1 * DAY_MS);
  });
});

describe('daysSinceContact', () => {
  const now = 1_700_000_000_000;
  it('measures from last contact, never negative', () => {
    expect(daysSinceContact(at('A', { lastContactedAt: now - 3 * DAY_MS }), now)).toBe(3);
    expect(daysSinceContact(at('A', { lastContactedAt: now + 5 * DAY_MS }), now)).toBe(0);
  });
});

describe('sortByUrgency', () => {
  const now = 1_700_000_000_000;
  it('orders overdue → soon → ok → none, drops tombstoned', () => {
    const overdue = at('Overdue', { cadenceDays: 7, lastContactedAt: now - 30 * DAY_MS });
    const soon = at('Soon', { cadenceDays: 14, lastContactedAt: now - 13 * DAY_MS });
    const ok = at('Ok', { cadenceDays: 30, lastContactedAt: now - 1 * DAY_MS });
    const none = at('None', { cadenceDays: null });
    const gone = at('Gone', { cadenceDays: 7, lastContactedAt: now - 99 * DAY_MS, deletedAt: now });
    const sorted = sortByUrgency([none, ok, soon, overdue, gone], now);
    expect(sorted.map((p) => p.name)).toEqual(['Overdue', 'Soon', 'Ok', 'None']);
  });
});

describe('actionablePeople (Today dashboard)', () => {
  const now = 1_700_000_000_000;
  it('keeps only overdue + soon, most urgent first', () => {
    const overdue = at('Overdue', { cadenceDays: 7, lastContactedAt: now - 30 * DAY_MS });
    const soon = at('Soon', { cadenceDays: 14, lastContactedAt: now - 13 * DAY_MS });
    const ok = at('Ok', { cadenceDays: 30, lastContactedAt: now - 1 * DAY_MS });
    const none = at('None', { cadenceDays: null });
    expect(actionablePeople([none, ok, soon, overdue], now).map((p) => p.name)).toEqual(['Overdue', 'Soon']);
  });
});

describe('peopleByName (directory)', () => {
  it('sorts A→Z and drops tombstoned', () => {
    const list = [at('Zoe'), at('amir'), at('Gone', { deletedAt: Date.now() }), at('Bea')];
    expect(peopleByName(list).map((p) => p.name)).toEqual(['amir', 'Bea', 'Zoe']);
  });
});

describe('searchPeople (directory search)', () => {
  it('returns the full A→Z directory for a blank query', () => {
    const list = [at('Zoe'), at('amir'), at('Bea')];
    expect(searchPeople(list, '   ').map((p) => p.name)).toEqual(['amir', 'Bea', 'Zoe']);
  });

  it('filters by case-insensitive name substring and drops tombstoned', () => {
    const list = [at('Sarah Chen'), at('sara lee'), at('Marcus'), at('Gone', { deletedAt: Date.now() })];
    expect(searchPeople(list, 'sar').map((p) => p.name)).toEqual(['sara lee', 'Sarah Chen']);
    expect(searchPeople(list, 'xyz')).toEqual([]);
  });
});

describe('personality types', () => {
  it('getter reads the value for a framework, undefined when unset', () => {
    const p = at('A', { personalityTypes: [{ framework: 'enneagram', value: '5' }] });
    expect(personalityValue(p, 'enneagram')).toBe('5');
    expect(personalityValue(p, 'attachment')).toBeUndefined();
  });

  it('setPersonalityValue replaces within a framework, keeps others, and clears with null', () => {
    let types = setPersonalityValue([], 'enneagram', '5');
    types = setPersonalityValue(types, 'attachment', 'secure');
    expect(types).toHaveLength(2);
    types = setPersonalityValue(types, 'enneagram', '8'); // replace, not append
    expect(types.filter((t) => t.framework === 'enneagram')).toEqual([{ framework: 'enneagram', value: '8' }]);
    expect(types).toHaveLength(2);
    types = setPersonalityValue(types, 'enneagram', null); // clear
    expect(types).toEqual([{ framework: 'attachment', value: 'secure' }]);
  });
});

describe('sortedInteractions', () => {
  it('returns catch-ups newest first', () => {
    const p = at('A', {
      interactions: [makeInteraction('call', undefined, 100), makeInteraction('text', undefined, 300), makeInteraction('other', undefined, 200)],
    });
    expect(sortedInteractions(p).map((i) => i.at)).toEqual([300, 200, 100]);
  });
});

describe('nextOccurrence + upcomingDates', () => {
  it('rolls a passed date to next year and keeps an upcoming one', () => {
    const jan1 = new Date(2024, 0, 1).getTime();
    expect(new Date(nextOccurrence(makeImportantDate('B', 12, 25), jan1)).getFullYear()).toBe(2024);
    const feb1 = new Date(2024, 1, 1).getTime();
    expect(new Date(nextOccurrence(makeImportantDate('A', 1, 10), feb1)).getFullYear()).toBe(2025);
  });

  it('surfaces only dates within the window, soonest first', () => {
    const now = new Date(2024, 5, 1).getTime(); // Jun 1
    const a = at('A', { importantDates: [makeImportantDate('Birthday', 6, 10)] }); // +9d
    const b = at('B', { importantDates: [makeImportantDate('Anniversary', 6, 3)] }); // +2d
    const far = at('Far', { importantDates: [makeImportantDate('Birthday', 12, 1)] }); // far off
    const up = upcomingDates([a, far, b], now, 30);
    expect(up.map((u) => u.person.name)).toEqual(['B', 'A']);
    expect(up.every((u) => u.days <= 30)).toBe(true);
  });
});

describe('sanitizeImportedPerson', () => {
  it('re-mints the id, keeps valid nested data incl. interactions + howWeMet', () => {
    const safe = sanitizeImportedPerson({
      id: 'OLD-COLLIDING-ID',
      name: 'Sarah',
      cadenceDays: 14,
      notes: 'Hates lilies',
      howWeMet: 'College',
      importantDates: [{ label: 'Birthday', month: 5, day: 2 }, { nope: 1 }],
      preferences: [{ kind: 'dislike', text: 'Lilies' }, 'garbage'],
      personalityTypes: [
        { framework: 'enneagram', value: '4' },
        { framework: 'mbti', value: 'INTJ' }, // unknown framework → dropped
        { framework: 'enneagram', value: '7' }, // duplicate framework → dropped
        { framework: 'attachment', value: 'secure' },
      ],
      interactions: [{ at: 123, kind: 'text', note: 'caught up' }, { kind: 'call' }],
    });
    expect(safe).not.toBeNull();
    expect(safe!.id).not.toBe('OLD-COLLIDING-ID');
    expect(safe!.howWeMet).toBe('College');
    expect(safe!.importantDates).toHaveLength(1);
    expect(safe!.preferences).toHaveLength(1);
    expect(safe!.personalityTypes).toEqual([
      { framework: 'enneagram', value: '4' },
      { framework: 'attachment', value: 'secure' },
    ]);
    expect(safe!.interactions).toHaveLength(1); // the one without `at` is dropped
    expect(safe!.interactions[0].kind).toBe('text');
  });

  it('returns null for non-person shapes instead of throwing', () => {
    expect(sanitizeImportedPerson(null)).toBeNull();
    expect(sanitizeImportedPerson({ notes: 'x' })).toBeNull();
    expect(sanitizeImportedPerson('nope')).toBeNull();
  });
});
