/**
 * People store — direct trust-core unit test (Uplevel 3 / T1).
 *
 * The intent fuzzer (intentFuzz.test.ts) drives randomized stories against the
 * store's OUTPUT; this file drives every action DIRECTLY and asserts the exact
 * mechanics the fuzzer can't see — that persistence actually fires with the right
 * object, that a persist/delete failure warns-and-keeps-state, that notifications
 * re-sync on the scheduling paths, and that each mutator touches only its target.
 * Together they close the store's surviving-mutant clusters (persist /
 * syncNotifications / mutate).
 */

jest.mock('../db', () => ({
  loadAllPeople: jest.fn(async () => []),
  savePerson: jest.fn(async () => {}),
  deletePersonFromDb: jest.fn(async () => {}),
}));
jest.mock('../../storage/kv', () => ({ putTombstone: jest.fn(async () => {}) }));
jest.mock('../../lib/reminderAdapter', () => ({
  syncAppReminders: jest.fn(async () => {}),
  optInToReminders: jest.fn(async () => {}),
}));
// The store pulls in lib/contacts (for the real dedupe), which top-level imports
// expo-contacts/legacy — a native module that won't load under jest. Stub it.
jest.mock('expo-contacts/legacy', () => ({
  Fields: {},
  SortTypes: {},
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn(),
}));
jest.mock('../../qa/qaMode', () => ({ QA_MODE: false }));
jest.mock('../../qa/fixtures', () => ({ qaPeople: () => [] }));

import { usePeopleStore } from '../people';
import { savePerson, loadAllPeople, deletePersonFromDb } from '../db';
import { putTombstone } from '../../storage/kv';
import { optInToReminders, syncAppReminders } from '../../lib/reminderAdapter';
import { makePerson, type Person } from '../../data/person';

const mSave = savePerson as jest.Mock;
const mLoad = loadAllPeople as jest.Mock;
const mDelete = deletePersonFromDb as jest.Mock;
const mTombstone = putTombstone as jest.Mock;
const mSync = syncAppReminders as jest.Mock;
const mOptIn = optInToReminders as jest.Mock;

/** Let fire-and-forget persist/delete `.catch` handlers run. */
const flush = () => new Promise((r) => setImmediate(r));

let nowValue: number;
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  nowValue = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => nowValue);
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  usePeopleStore.setState({ people: [], hydrated: false });
});

afterEach(() => {
  jest.restoreAllMocks();
});

const store = () => usePeopleStore.getState();

// ── createPerson ─────────────────────────────────────────────────────────────
describe('createPerson', () => {
  it('mints a person, prepends it, persists it, and returns its id', () => {
    const id = store().createPerson('Ada');
    const people = store().people;
    expect(people).toHaveLength(1);
    expect(people[0].id).toBe(id);
    expect(people[0].name).toBe('Ada');
    // persisted with the exact new person object
    expect(mSave).toHaveBeenCalledTimes(1);
    expect(mSave).toHaveBeenCalledWith(expect.objectContaining({ id, name: 'Ada' }));
  });

  it('prepends each new person to the front of the list', () => {
    store().createPerson('Ada');
    store().createPerson('Bo');
    const people = store().people;
    expect(people.map((p) => p.name)).toEqual(['Bo', 'Ada']);
  });
});

// ── persist failure handling (L51-52) ────────────────────────────────────────
describe('persist', () => {
  it('keeps the change in state and warns when savePerson rejects', async () => {
    mSave.mockRejectedValueOnce(new Error('disk full'));
    const id = store().createPerson('Ada');
    // state still holds the new person despite the failed disk write
    expect(store().people[0].id).toBe(id);
    await flush();
    expect(warnSpy).toHaveBeenCalledWith('people: failed to persist', expect.any(Error));
  });

  it('does not warn when the write succeeds', async () => {
    store().createPerson('Ada');
    await flush();
    expect(warnSpy).not.toHaveBeenCalledWith('people: failed to persist', expect.anything());
  });
});

// ── mutate core, exercised via renamePerson (L60-70) ─────────────────────────
describe('mutate (via renamePerson)', () => {
  it('changes only the target, bumps its updatedAt, and persists exactly it', () => {
    nowValue = 1_000_000;
    const idA = store().createPerson('Ada');
    const idB = store().createPerson('Bo');
    const beforeB = store().people.find((p) => p.id === idB)!;
    mSave.mockClear();

    nowValue = 2_000_000;
    store().renamePerson(idA, 'Adelaide');

    const a = store().people.find((p) => p.id === idA)!;
    const b = store().people.find((p) => p.id === idB)!;
    expect(a.name).toBe('Adelaide');
    expect(a.updatedAt).toBe(2_000_000); // bumped to the mutate-time clock
    // non-target person completely untouched (same object, same fields)
    expect(b).toBe(beforeB);
    expect(b.name).toBe('Bo');
    expect(b.updatedAt).toBe(1_000_000);
    // persisted exactly the updated target
    expect(mSave).toHaveBeenCalledTimes(1);
    expect(mSave).toHaveBeenCalledWith(expect.objectContaining({ id: idA, name: 'Adelaide', updatedAt: 2_000_000 }));
  });

  it('keeps the name exactly as typed, spaces included (tend-20261212-1)', () => {
    // renamePerson runs per keystroke. Trimming "Mary " to "Mary" eats the space
    // before "Ann" can follow it.
    const id = store().createPerson('Mary');
    store().renamePerson(id, 'Mary ');
    expect(store().getPerson(id)!.name).toBe('Mary ');
    store().renamePerson(id, 'Mary Ann');
    expect(store().getPerson(id)!.name).toBe('Mary Ann');
  });

  it('is a no-op (no state change, no persist) for a missing id', () => {
    const id = store().createPerson('Ada');
    const beforePerson = store().getPerson(id)!;
    mSave.mockClear();
    store().renamePerson('does-not-exist', 'X');
    // the target person is left byte-for-byte identical...
    expect(store().getPerson(id)).toBe(beforePerson);
    expect(store().getPerson(id)!.name).toBe('Ada');
    // ...and nothing is persisted (the mutate `updated` stayed undefined)
    expect(mSave).not.toHaveBeenCalled();
  });
});

// ── getPerson ────────────────────────────────────────────────────────────────
describe('getPerson', () => {
  it('returns the person for a known id and undefined otherwise', () => {
    const id = store().createPerson('Ada');
    expect(store().getPerson(id)!.name).toBe('Ada');
    expect(store().getPerson('nope')).toBeUndefined();
  });
});

// ── setCadence (L104-108) ────────────────────────────────────────────────────
describe('setCadence', () => {
  it('sets the cadence and reschedules WITH a prompt when non-null', () => {
    const id = store().createPerson('Ada');
    mSync.mockClear();
    mOptIn.mockClear();
    store().setCadence(id, 7);
    expect(store().getPerson(id)!.cadenceDays).toBe(7);
    expect(mOptIn).toHaveBeenCalledWith(expect.any(Array));
    expect(mSync).not.toHaveBeenCalled();
  });

  it('clears the cadence and reschedules WITHOUT a prompt when null', () => {
    const id = store().createPerson('Ada');
    store().setCadence(id, 30);
    mSync.mockClear();
    mOptIn.mockClear();
    store().setCadence(id, null);
    expect(store().getPerson(id)!.cadenceDays).toBeNull();
    expect(mSync).toHaveBeenCalledWith(expect.any(Array));
    expect(mOptIn).not.toHaveBeenCalled();
  });
});

// ── logContact ───────────────────────────────────────────────────────────────
describe('logContact', () => {
  it('prepends an interaction, sets lastContactedAt, and re-syncs notifications', () => {
    const id = store().createPerson('Ada');
    nowValue = 5_000_000;
    mSync.mockClear();
    mOptIn.mockClear();
    store().logContact(id, 'call', 'caught up');
    const p = store().getPerson(id)!;
    expect(p.interactions).toHaveLength(1);
    expect(p.interactions[0].kind).toBe('call');
    expect(p.interactions[0].note).toBe('caught up');
    expect(p.lastContactedAt).toBe(p.interactions[0].at);
    // notifications re-synced with the current people list
    expect(mSync).toHaveBeenCalledWith(store().people);
  });

  it('prepends newer interactions in front of older ones', () => {
    const id = store().createPerson('Ada');
    store().logContact(id, 'call');
    store().logContact(id, 'text');
    const p = store().getPerson(id)!;
    expect(p.interactions.map((i) => i.kind)).toEqual(['text', 'call']);
  });

  it("defaults the interaction kind to 'other' when none is given", () => {
    const id = store().createPerson('Ada');
    store().logContact(id); // no kind arg — exercises the L111 default
    expect(store().getPerson(id)!.interactions[0].kind).toBe('other');
  });
});

describe('correcting a logged catch-up', () => {
  it('edits it, moves last-in-touch, and re-syncs', () => {
    const id = store().createPerson('Ada');
    nowValue = 9_000_000_000;
    store().logContact(id, 'call', 'x');
    const entry = store().getPerson(id)!.interactions[0];
    mSync.mockClear();
    store().updateInteraction(id, entry.id, { kind: 'inPerson', at: 8_000_000_000, note: '  lunch ' });
    const p = store().getPerson(id)!;
    expect(p.interactions).toEqual([{ id: entry.id, kind: 'inPerson', at: 8_000_000_000, note: 'lunch' }]);
    expect(p.lastContactedAt).toBe(8_000_000_000);
    expect(mSync).toHaveBeenCalledWith(store().people);
  });

  it('deletes exactly one and falls back to the one before', () => {
    const id = store().createPerson('Ada');
    nowValue = 1_000_000_000;
    store().logContact(id, 'call', 'first');
    nowValue = 2_000_000_000;
    store().logContact(id, 'text', 'mistake');
    mSync.mockClear();
    store().removeInteraction(id, store().getPerson(id)!.interactions[0].id);
    const p = store().getPerson(id)!;
    expect(p.interactions.map((i) => i.note)).toEqual(['first']);
    expect(p.lastContactedAt).toBe(1_000_000_000);
    expect(mSync).toHaveBeenCalledWith(store().people);
  });
});

describe('custom cadence', () => {
  it('stores the rule, and a later preset clears it', () => {
    const id = store().createPerson('Ada');
    store().setCadence(id, 7, { every: 1, unit: 'week', weekdays: [0] });
    expect(store().getPerson(id)!.cadenceRule).toEqual({ every: 1, unit: 'week', weekdays: [0] });
    store().setCadence(id, 30);
    expect(store().getPerson(id)!).not.toHaveProperty('cadenceRule');
  });

  it('remembers when the reminder was set, and forgets it when turned off', () => {
    const id = store().createPerson('Ada');
    nowValue = 7_000_000_000;
    store().setCadence(id, 7);
    expect(store().getPerson(id)!.cadenceSince).toBe(7_000_000_000);
    store().setCadence(id, null);
    expect(store().getPerson(id)!).not.toHaveProperty('cadenceSince');
  });
});

// ── setNotes / setHowWeMet ───────────────────────────────────────────────────
describe('setNotes', () => {
  it('stores notes verbatim (no trimming)', () => {
    const id = store().createPerson('Ada');
    store().setNotes(id, '  keep the spaces  ');
    expect(store().getPerson(id)!.notes).toBe('  keep the spaces  ');
  });
});

describe('setHowWeMet', () => {
  it('keeps each keystroke exactly, spaces included (tend-20261212-1)', () => {
    const id = store().createPerson('Ada');
    store().setHowWeMet(id, 'met ');
    expect(store().getPerson(id)!.howWeMet).toBe('met ');
  });

  it('collapses an emptied field to undefined', () => {
    const id = store().createPerson('Ada');
    store().setHowWeMet(id, 'x');
    store().setHowWeMet(id, '');
    expect(store().getPerson(id)!.howWeMet).toBeUndefined();
  });
});

// ── important dates ──────────────────────────────────────────────────────────
describe('important dates', () => {
  it('adds a date and reschedules WITH a prompt (adding a date is the opt-in)', () => {
    const id = store().createPerson('Ada');
    mSync.mockClear();
    mOptIn.mockClear();
    store().addImportantDate(id, 'Birthday', 3, 14, 1990);
    const dates = store().getPerson(id)!.importantDates;
    expect(dates).toHaveLength(1);
    expect(dates[0]).toMatchObject({ label: 'Birthday', month: 3, day: 14, year: 1990 });
    expect(mOptIn).toHaveBeenCalledWith(store().people);
    expect(mSync).not.toHaveBeenCalled();
  });

  it('removes exactly the targeted date, keeping the others', () => {
    const id = store().createPerson('Ada');
    store().addImportantDate(id, 'Birthday', 3, 14);
    store().addImportantDate(id, 'Anniversary', 6, 1);
    const [first, second] = store().getPerson(id)!.importantDates;
    mSync.mockClear();
    mOptIn.mockClear();
    store().removeImportantDate(id, first.id);
    const remaining = store().getPerson(id)!.importantDates;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(second.id);
    expect(remaining[0].label).toBe('Anniversary');
    expect(mSync).toHaveBeenCalledWith(store().people);
  });

  it('setBirthday stores one canonical Birthday and replaces it on re-set', () => {
    const id = store().createPerson('Ada');
    store().addImportantDate(id, 'Anniversary', 6, 1);
    store().setBirthday(id, 3, 14);
    store().setBirthday(id, 4, 20); // re-set → replaces, never duplicates
    const dates = store().getPerson(id)!.importantDates;
    const births = dates.filter((d) => d.label.toLowerCase() === 'birthday');
    expect(births).toHaveLength(1);
    expect(births[0]).toMatchObject({ month: 4, day: 20 });
    expect(dates.some((d) => d.label === 'Anniversary')).toBe(true);
  });

  it('setBirthday reschedules WITH a prompt (saving a birthday is the opt-in)', () => {
    const id = store().createPerson('Ada');
    mSync.mockClear();
    mOptIn.mockClear();
    store().setBirthday(id, 3, 14);
    expect(mOptIn).toHaveBeenCalledWith(store().people);
    expect(mSync).not.toHaveBeenCalled();
  });

  it('edits one date in place, keeping its id, and reschedules WITH a prompt', () => {
    const id = store().createPerson('Ada');
    store().addImportantDate(id, 'Anniversary', 6, 1);
    const { id: dateId } = store().getPerson(id)!.importantDates[0];
    mOptIn.mockClear();
    store().updateImportantDate(id, dateId, { label: 'Wedding', day: 2, reminder: 'off' });
    expect(store().getPerson(id)!.importantDates).toEqual([
      expect.objectContaining({ id: dateId, label: 'Wedding', month: 6, day: 2, reminder: 'off' }),
    ]);
    expect(mOptIn).toHaveBeenCalledWith(store().people);
  });

  it('renaming a date to Birthday replaces the old birthday, never doubles it', () => {
    const id = store().createPerson('Ada');
    store().setBirthday(id, 3, 14);
    store().addImportantDate(id, 'Her day', 4, 1);
    const other = store().getPerson(id)!.importantDates.find((d) => d.label === 'Her day')!;
    store().updateImportantDate(id, other.id, { label: 'birthday' });
    expect(store().getPerson(id)!.importantDates.map((d) => d.id)).toEqual([other.id]);
  });
});

// ── preferences ──────────────────────────────────────────────────────────────
describe('preferences', () => {
  it('edits one in place, and refuses to blank it', () => {
    const id = store().createPerson('Ada');
    store().addPreference(id, 'like', 'Tulips');
    const { id: prefId } = store().getPerson(id)!.preferences[0];
    store().updatePreference(id, prefId, { kind: 'dislike', text: ' Lilies ' });
    expect(store().getPerson(id)!.preferences).toEqual([{ id: prefId, kind: 'dislike', text: 'Lilies' }]);
    store().updatePreference(id, prefId, { text: '  ' });
    expect(store().getPerson(id)!.preferences[0].text).toBe('Lilies');
  });

  it('adds a trimmed preference', () => {
    const id = store().createPerson('Ada');
    store().addPreference(id, 'gift', '  fountain pen  ');
    const prefs = store().getPerson(id)!.preferences;
    expect(prefs).toHaveLength(1);
    expect(prefs[0]).toMatchObject({ kind: 'gift', text: 'fountain pen' });
  });

  it('ignores a blank preference (no add, no persist)', () => {
    const id = store().createPerson('Ada');
    mSave.mockClear();
    store().addPreference(id, 'like', '   ');
    expect(store().getPerson(id)!.preferences).toHaveLength(0);
    expect(mSave).not.toHaveBeenCalled();
  });

  it('removes exactly the targeted preference, keeping the others', () => {
    const id = store().createPerson('Ada');
    store().addPreference(id, 'like', 'coffee');
    store().addPreference(id, 'dislike', 'cilantro');
    const [first, second] = store().getPerson(id)!.preferences;
    store().removePreference(id, first.id);
    const remaining = store().getPerson(id)!.preferences;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(second.id);
    expect(remaining[0].text).toBe('cilantro');
  });
});

// ── personality ──────────────────────────────────────────────────────────────
describe('setPersonalityType', () => {
  it('sets and then clears a framework value', () => {
    const id = store().createPerson('Ada');
    store().setPersonalityType(id, 'enneagram', '5');
    expect(store().getPerson(id)!.personalityTypes).toEqual([{ framework: 'enneagram', value: '5' }]);
    store().setPersonalityType(id, 'enneagram', null);
    expect(store().getPerson(id)!.personalityTypes).toEqual([]);
  });
});

// ── deletePerson ─────────────────────────────────────────────────────────────
describe('deletePerson', () => {
  it('removes exactly the target, tombstones it, and re-syncs notifications', () => {
    const idA = store().createPerson('Ada');
    const idB = store().createPerson('Bo');
    mSync.mockClear();
    mOptIn.mockClear();
    store().deletePerson(idA);
    const ids = store().people.map((p) => p.id);
    expect(ids).toEqual([idB]);
    expect(mDelete).toHaveBeenCalledWith(idA);
    expect(mTombstone).toHaveBeenCalledWith(idA, expect.any(Number));
    expect(mSync).toHaveBeenCalledWith(store().people);
  });

  it('keeps the state change but warns when the disk delete rejects', async () => {
    const id = store().createPerson('Ada');
    mDelete.mockRejectedValueOnce(new Error('locked'));
    store().deletePerson(id);
    expect(store().people).toHaveLength(0); // state already updated
    await flush();
    expect(warnSpy).toHaveBeenCalledWith('people: failed to delete', expect.any(Error));
  });
});

// ── importPeople (L164-173) ──────────────────────────────────────────────────
describe('importPeople', () => {
  it('adds fresh people, prepends them, persists each, and returns the count added', () => {
    store().createPerson('Existing');
    mSave.mockClear();
    const incoming: Person[] = [makePerson('Ada'), makePerson('Bo')];
    const added = store().importPeople(incoming);
    expect(added).toBe(2);
    const names = store().people.map((p) => p.name);
    expect(names).toEqual(['Ada', 'Bo', 'Existing']); // added prepended, order preserved
    expect(mSave).toHaveBeenCalledTimes(2);
  });

  it('dedupes by name — importing an already-tracked name adds 0', () => {
    store().createPerson('Ada');
    mSave.mockClear();
    const added = store().importPeople([makePerson('Ada')]);
    expect(added).toBe(0);
    expect(store().people).toHaveLength(1);
    expect(mSave).not.toHaveBeenCalled();
  });

  it('returns 0 and does not mutate when there is nothing to add', () => {
    const before = store().people;
    mSync.mockClear();
    mOptIn.mockClear();
    const added = store().importPeople([]);
    expect(added).toBe(0);
    expect(store().people).toBe(before);
    expect(mSync).not.toHaveBeenCalled();
    expect(mOptIn).not.toHaveBeenCalled();
  });

  it('re-syncs WITHOUT a prompt when the added people carry no dates', () => {
    mSync.mockClear();
    mOptIn.mockClear();
    store().importPeople([makePerson('Ada')]);
    expect(mSync).toHaveBeenCalledWith(store().people);
    expect(mOptIn).not.toHaveBeenCalled();
  });

  it('re-syncs WITH a prompt when the added people bring important dates', () => {
    mSync.mockClear();
    mOptIn.mockClear();
    const withDate: Person = {
      ...makePerson('Bo'),
      importantDates: [{ id: 'd1', label: 'Birthday', month: 3, day: 14 }],
    };
    store().importPeople([withDate]);
    expect(mOptIn).toHaveBeenCalledWith(store().people);
    expect(mSync).not.toHaveBeenCalled();
  });
});

// ── hydrate (L76-89) ─────────────────────────────────────────────────────────
describe('hydrate', () => {
  it('loads people from disk and re-syncs notifications', async () => {
    const loaded = [makePerson('Ada'), makePerson('Bo')];
    mLoad.mockResolvedValueOnce(loaded);
    await store().hydrate();
    expect(store().people).toEqual(loaded);
    expect(store().hydrated).toBe(true);
    expect(mSync).toHaveBeenCalledWith(store().people);
  });

  it('stays empty but marks hydrated when disk has no people (QA_MODE off)', async () => {
    mLoad.mockResolvedValueOnce([]);
    await store().hydrate();
    expect(store().people).toEqual([]);
    expect(store().hydrated).toBe(true);
  });

  it('warns, flips hydrated, and keeps people empty when the load rejects', async () => {
    mLoad.mockRejectedValueOnce(new Error('corrupt db'));
    await store().hydrate();
    expect(warnSpy).toHaveBeenCalledWith('people: failed to load from disk', expect.any(Error));
    expect(store().hydrated).toBe(true);
    expect(store().people).toEqual([]);
  });

  it('seeds QA fixtures when QA_MODE is on and disk is empty', async () => {
    const seeded = [makePerson('Fixture Fran')];
    const freshStore = requireQaStore({ loaded: [], fixtures: seeded });
    await freshStore.getState().hydrate();
    expect(freshStore.getState().people).toEqual(seeded);
    expect(freshStore.getState().hydrated).toBe(true);
  });

  it('keeps the LOADED people (not fixtures) when QA_MODE is on but disk is NON-empty', async () => {
    const loaded = [makePerson('Real Rita'), makePerson('Real Ravi')];
    const fixtures = [makePerson('Sentinel Fixture')]; // distinct ids
    const freshStore = requireQaStore({ loaded, fixtures });
    await freshStore.getState().hydrate();
    // real code takes the else branch (loaded.length !== 0) → keeps loaded;
    // both L79 mutants (QA_MODE || …, condition → true) would wrongly seed fixtures.
    expect(freshStore.getState().people).toEqual(loaded);
    expect(freshStore.getState().people).not.toEqual(fixtures);
  });

  it("starts hydrated=false before any hydrate/setState on a pristine module", () => {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const freshStore = require('../people').usePeopleStore;
    // observe the store's own initial state — beforeEach's setState hasn't touched
    // this fresh instance, so the L74 `hydrated: false` literal is exercised.
    expect(freshStore.getState().hydrated).toBe(false);
    expect(freshStore.getState().people).toEqual([]);
  });
});

/**
 * Re-require the store with QA_MODE forced on and controllable load/fixtures, in
 * a fresh module registry so the store's create() runs against these mocks.
 */
function requireQaStore(opts: { loaded: Person[]; fixtures: Person[] }) {
  jest.resetModules();
  jest.doMock('../db', () => ({
    loadAllPeople: jest.fn(async () => opts.loaded),
    savePerson: jest.fn(async () => {}),
    deletePersonFromDb: jest.fn(async () => {}),
  }));
  jest.doMock('../../storage/kv', () => ({ putTombstone: jest.fn(async () => {}) }));
  jest.doMock('../../lib/reminderAdapter', () => ({
    syncAppReminders: jest.fn(async () => {}),
    optInToReminders: jest.fn(async () => {}),
  }));
  jest.doMock('expo-contacts/legacy', () => ({
    Fields: {},
    SortTypes: {},
    requestPermissionsAsync: jest.fn(),
    getContactsAsync: jest.fn(),
  }));
  jest.doMock('../../qa/qaMode', () => ({ QA_MODE: true }));
  jest.doMock('../../qa/fixtures', () => ({ qaPeople: () => opts.fixtures }));
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('../people').usePeopleStore as typeof usePeopleStore;
}
