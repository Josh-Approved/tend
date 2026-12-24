import fc from 'fast-check';

jest.mock('expo-sqlite', () => require('../../../qa/testing/sqlite.cjs'));
jest.mock('../reminderScheduler', () => ({ getNotifyHour: async () => 9, setNotifyHour: jest.fn(), rescheduleReminders: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => false }));
const mockPick = jest.fn();
const mockRead = jest.fn();
let mockSize = 100;
const mockWrite = jest.fn(async (..._a: unknown[]) => {});
jest.mock('expo-document-picker', () => ({ getDocumentAsync: () => mockPick() }));
jest.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: () => mockRead(),
  getInfoAsync: async () => ({ exists: true, size: mockSize }),
  writeAsStringAsync: (...a: unknown[]) => mockWrite(...a),
}));

import { MAX_FILE_BYTES, exportData, parseBackup, pickAndParseData } from '../transfer';
import { planRestore } from '../../data/restore';
import type { Person } from '../../data/person';
import type { Conversation } from '../../data/conversation';
import { setAppSetting } from '../../storage/kv';
import { setBirthdayRemindersEnabled } from '../reminderAdapter';

/**
 * One file per export format there has been, written by that version's own code,
 * plus what the latest of them made of its own file when importing it. Every one
 * holds two Sarahs and someone with no name.
 */
const old: {
  files: Record<string, { payload: { people: Person[]; conversations?: Conversation[]; me?: object } }>;
  latestAsImportedByThatVersion: { people: Person[]; conversations: Conversation[] };
} = require('./fixtures/oldBackups.json');

const marks = { name: (n: string) => `${n} [b]`, topic: (x: string) => `[b] ${x}` };
const empty = { people: [], conversations: [], takenIds: new Set<string>() };
const wrap = (payload: unknown, more: object = {}) =>
  JSON.stringify({ app: 'tend', version: 1, exportedAt: 1_781_100_000_000, payload, ...more });

describe('files from every earlier version', () => {
  it.each(Object.keys(old.files))('%s', (key) => {
    const { payload } = old.files[key];
    const backup = parseBackup(JSON.stringify(old.files[key]))!;
    expect(backup.partial).toBe(false);
    const plan = planRestore(backup, empty, marks);

    const bare = (p: Person) => ({
      personalityTypes: [],
      ...JSON.parse(JSON.stringify(p)),
      importantDates: p.importantDates.map(({ id: _id, ...d }) => d),
      preferences: p.preferences.map(({ id: _id, ...x }) => x),
      interactions: (p.interactions ?? []).map(({ id: _id, ...i }) => i),
    });
    expect(plan.addPeople.map(bare)).toEqual(payload.people.map(bare));
    expect(plan.addConversations).toEqual(payload.conversations ?? []);
    expect(backup.me).toEqual(payload.me ?? {});
    expect(backup.settings).toEqual({});
  });

  it('recognises everyone who has a different id here than in the file', () => {
    const here = old.latestAsImportedByThatVersion;
    const phone = { ...here, takenIds: new Set(here.people.map((p) => p.id)) };
    const plan = planRestore(parseBackup(JSON.stringify(old.files['2026-12-13 latest']))!, phone, marks);
    expect(plan.addPeople).toEqual([]);
    expect(plan.addConversations).toEqual([]);
    // And their conversation finds its way back to the second Sarah.
    const friend = here.people.find((p) => p.notes === 'school')!;
    expect([...plan.relink.values()]).toEqual([friend.id]);
  });
});

describe('what counts as a backup', () => {
  it.each<[string, string]>([
    ['nothing', ''],
    ['cut short', wrap({ people: [] }).slice(0, -4)],
    ['not JSON', 'Dear Sarah,'],
    ['null', 'null'],
    ['a list', '[]'],
    ['a number', '7'],
    ['no payload', JSON.stringify({ app: 'tend' })],
    ['an empty payload', wrap({})],
    ['one where nothing can be read', wrap({ people: 'x', conversations: {} })],
    ['another app’s', JSON.stringify({ app: 'split-expenses', version: 1, payload: { people: [{ name: 'A' }] } })],
  ])('not %s', (_what, text) => expect(parseBackup(text)).toBeNull());

  it('an empty one is still a backup', () => {
    expect(parseBackup(wrap({ people: [], conversations: [] }))).toMatchObject({ people: [], partial: false });
  });

  it('reads one an editor has saved with a byte-order mark', () => {
    expect(parseBackup('\uFEFF' + wrap({ people: [{ id: 'p1', name: 'A' }] }))!.people).toHaveLength(1);
  });
});

describe('what is read from one', () => {
  it('reads what it can, and says when that is not everything', () => {
    const backup = parseBackup(wrap({ people: [null, 7, { id: 'p1', name: 'A' }, { name: 5 }], conversations: ['x', { topic: 'y' }] }))!;
    expect(backup.people.map((p) => p.record.name)).toEqual(['A']);
    expect(backup.conversations).toHaveLength(1);
    expect(backup.partial).toBe(true);
  });

  it.each<[string, object]>([
    ['one person', { people: [{ id: 'p1', name: 'A' }, 'x'] }],
    ['one detail', { people: [{ id: 'p1', name: 'A', interactions: [{ kind: 'call' }] }] }],
    ['the whole list of people', { people: {}, conversations: [{ topic: 'y' }] }],
    ['a list of people that is not there', { conversations: [{ topic: 'y' }] }],
    ['the whole list of conversations', { people: [], conversations: 'x' }],
    ['the Me page', { people: [], me: 'x' }],
    ['one answer on it', { people: [], me: { values: 5 } }],
    ['the settings', { people: [], settings: [] }],
    ['one of them', { people: [], settings: { notifyHour: 99 } }],
  ])('says so for %s', (_what, payload) => {
    expect(parseBackup(wrap(payload))!.partial).toBe(true);
  });
  it('says so for a file from a newer version, which may hold things this one cannot see', () => {
    expect(parseBackup(wrap({ people: [] }, { version: 2 }))!.partial).toBe(true);
  });

  it('reads all of a very long list', () => {
    const people = Array.from({ length: 20_000 }, (_, i) => ({ id: `p${i}`, name: 'A' }));
    const backup = parseBackup(wrap({ people }))!;
    expect(backup.people).toHaveLength(20_000);
    expect(backup.partial).toBe(false);
    expect(planRestore(backup, empty, marks).addPeople).toHaveLength(20_000);
  });

  it('reads a file that does not say which app it is from', () => {
    expect(parseBackup(JSON.stringify({ payload: { people: [{ name: 'A' }] } }))).toMatchObject({ partial: false, exportedAt: null });
  });

  it('only takes settings it knows, with values it knows', () => {
    const read = (settings: unknown) => parseBackup(wrap({ people: [], settings }))!.settings;
    expect(read({ notifyHour: 7, dateReminders: { leadDays: 7, repeatDays: 1 }, birthdayReminders: false, other: 'x' })).toEqual({
      notifyHour: 7,
      dateReminders: { leadDays: 7, repeatDays: 1 },
      birthdayReminders: false,
    });
    for (const odd of [null, 'x', [], { notifyHour: 24 }, { notifyHour: 7.5 }, { dateReminders: 'x' }, { birthdayReminders: 'no' }])
      expect(read(odd)).toEqual({});
  });

  it('never throws', () => {
    fc.assert(fc.property(fc.jsonValue(), fc.jsonValue(), fc.jsonValue(), (a, b, c) => {
      parseBackup(JSON.stringify(a));
      const backup = parseBackup(wrap({ people: [a, { id: a, name: 'A', importantDates: b, interactions: [c], preferences: [b] }], conversations: [b, { topic: 'x', flavorFields: c, personId: a }], me: c, settings: b }, { exportedAt: a }))!;
      planRestore(backup, empty, marks);
    }));
  });
});

describe('picking a file', () => {
  const file = (size?: number) => mockPick.mockResolvedValue({ canceled: false, assets: [{ uri: 'u', size }] });

  it('tells changing your mind from a file that is broken', async () => {
    mockPick.mockResolvedValue({ canceled: true, assets: null });
    expect(await pickAndParseData()).toEqual({ status: 'cancelled' });
    file();
    mockRead.mockResolvedValue('nope');
    expect(await pickAndParseData()).toEqual({ status: 'unreadable' });
    mockRead.mockRejectedValue(new Error('gone'));
    expect(await pickAndParseData()).toEqual({ status: 'unreadable' });
    mockRead.mockResolvedValue(wrap({ people: [] }));
    expect((await pickAndParseData()).status).toBe('ok');
  });

  it('does not open a file far bigger than any backup', async () => {
    mockRead.mockClear();
    file(MAX_FILE_BYTES + 1);
    expect(await pickAndParseData()).toEqual({ status: 'unreadable' });
    file(); // the picker didn't say how big it is
    mockSize = MAX_FILE_BYTES + 1;
    expect(await pickAndParseData()).toEqual({ status: 'unreadable' });
    expect(mockRead).not.toHaveBeenCalled();
  });
});

describe('what goes in the file', () => {
  const written = () => JSON.parse(mockWrite.mock.calls.at(-1)![1] as string).payload;

  it('people, conversations, Me, and only the reminder settings that were chosen', async () => {
    await exportData([], [], {});
    expect(written()).toEqual({ people: [], conversations: [], me: {}, settings: {} });
    await setAppSetting('notifyHour', '9');
    await setBirthdayRemindersEnabled(false);
    await setAppSetting('somethingElse', 'private');
    await exportData([], [], { values: 'x' });
    expect(written()).toEqual({ people: [], conversations: [], me: { values: 'x' }, settings: { notifyHour: 9, birthdayReminders: false } });
  });
});
