/**
 * Moving to a new phone, and importing onto one that already has people.
 *
 * Everything here goes through the two buttons a person presses in Settings,
 * Export and Import, over the real stores, the real file format and a real
 * database. What good looks like: everyone in the file is on the phone
 * afterwards with everything written about them, nobody already there has
 * changed, and doing it twice adds nothing.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('expo-sqlite', () => require('../../../qa/testing/sqlite.cjs'));

/** The file the person exported, and the one they pick to import. */
const mockFile: { text: string; cancel: boolean } = { text: '', cancel: false };
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'cache/',
  writeAsStringAsync: async (_uri: string, text: string) => {
    mockFile.text = text;
  },
  readAsStringAsync: async () => mockFile.text,
  getInfoAsync: async () => ({ exists: true, size: mockFile.text.length }),
}));
jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: jest.fn(async () => {}) }));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () =>
    mockFile.cancel
      ? { canceled: true, assets: null }
      : { canceled: false, assets: [{ uri: 'picked', name: 'backup.json' }] },
}));

// The OS notification calls: what gets armed is read from here.
const mockReschedule = jest.fn(async (..._args: unknown[]) => ({ armed: 0, permission: true, skipped: false }));
jest.mock('../../lib/reminderScheduler', () => {
  const kv = require('../../storage/kv');
  return {
    NOTIFY_HOUR_PRESETS: [7, 9, 12, 18],
    getNotifyHour: async () => Number((await kv.getAppSetting('notifyHour')) ?? 9),
    setNotifyHour: async (h: number) => kv.setAppSetting('notifyHour', String(h)),
    rescheduleReminders: (...args: unknown[]) => mockReschedule(...args),
  };
});

jest.mock('expo-font', () => ({
  useFonts: () => [true, null],
  isLoaded: () => true,
  loadAsync: () => Promise.resolve(),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-contacts/legacy', () => ({
  Fields: {},
  SortTypes: {},
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn(),
}));
jest.mock('../../lib/tipJar', () => ({
  isStoreKnownUnavailable: () => true,
  useTipJar: () => ({ status: 'unavailable', products: [], pendingSku: null, tip: jest.fn() }),
}));
jest.mock('../../components/MoreFromJA', () => ({ MoreFromJA: () => null }));
jest.mock('../../components/FundingFooter', () => ({ FundingFooter: () => null }));
jest.mock('../../components/usePullRevealFooter', () => ({
  usePullRevealFooter: () => ({
    pullToReveal: false,
    reveal: { value: 0 },
    gesture: {},
    onScrollJS: undefined,
    onScrollViewLayout: undefined,
    onContentSizeChange: undefined,
  }),
}));
jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  return {
    ...jest.requireActual('react-native-gesture-handler'),
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    GestureHandlerRootView: View,
  };
});
jest.mock('../../feedback/FeedbackProvider', () => ({ useFeedback: () => ({ open: jest.fn() }) }));
jest.mock('../../qa/qaMode', () => ({ QA_MODE: false }));

import SettingsScreen from '../SettingsScreen';
import TodayScreen from '../TodayScreen';
import PeopleScreen from '../PeopleScreen';
import PersonDetailScreen from '../PersonDetailScreen';
import HTCScreen from '../HTCScreen';
import ConversationDetailScreen from '../ConversationDetailScreen';
import MeScreen from '../MeScreen';
import { usePeopleStore } from '../../store/people';
import { useConversationsStore } from '../../store/conversations';
import { useMeStore } from '../../store/me';
import type { Person } from '../../data/person';
import { getAppSetting, setAppSetting } from '../../storage/kv';
import { getBirthdayRemindersEnabled, getDateReminderRule, setBirthdayRemindersEnabled, setDateReminderRule } from '../../lib/reminderAdapter';
import { setNotifyHour } from '../../lib/reminderScheduler';
import { t, setLocaleStrings, resetToBaseStrings } from '../../i18n';
import { LOCALES } from '../../i18n/locales';
import type { Conversation } from '../../data/conversation';

const disk = require('../../../qa/testing/sqlite.cjs');

const people = () => usePeopleStore.getState();
const talks = () => useConversationsStore.getState();
const me = () => useMeStore.getState();
const byNotes = (notes: string): Person => {
  const found = people().people.filter((p) => p.notes === notes);
  expect(found).toHaveLength(1);
  return found[0];
};
const byTopic = (topic: string): Conversation => {
  const found = talks().conversations.filter((c) => c.topic === topic);
  expect(found).toHaveLength(1);
  return found[0];
};
/** Fire-and-forget saves have landed. */
const settle = () => new Promise((r) => setTimeout(r, 20));

async function draw(Screen: React.ComponentType<any>, params: object = {}) {
  await render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}
    >
      <Screen
        navigation={{ navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn(), addListener: () => () => {} }}
        route={{ key: 'k', name: 'n', params }}
      />
    </SafeAreaProvider>
  );
}

/** Close the app and open it again. */
async function restart() {
  await settle();
  usePeopleStore.setState({ people: [], hydrated: false });
  useConversationsStore.setState({ conversations: [], hydrated: false });
  useMeStore.setState({ profile: {}, hydrated: false });
  await people().hydrate();
  await talks().hydrate();
  await me().hydrate();
}

/** A phone with nothing on it. */
async function newPhone() {
  await settle();
  disk.wipe();
  await restart();
}

/** Press Export and return the file. */
async function exportFile(): Promise<string> {
  mockFile.text = '';
  await draw(SettingsScreen);
  fireEvent.press(screen.getByRole('button', { name: 'Export' }));
  await waitFor(() => expect(mockFile.text).not.toBe(''));
  await settle();
  await cleanup();
  return mockFile.text;
}

/** Press Import, pick this file, and return what the screen says afterwards. */
async function importFile(
  text: string,
  { look, button, ...file }: { cancel?: boolean; look?: () => void; button?: boolean } = {}
): Promise<string> {
  Object.assign(mockFile, { cancel: false }, file, { text });
  await draw(SettingsScreen);
  const before = new Set(words());
  fireEvent.press(button ? screen.getByRole('button', { name: t('settings.import') }) : screen.getByRole('button', { name: 'Import' }));
  await waitFor(() => expect(words().some((w) => !before.has(w))).toBe(true));
  await settle();
  look?.();
  const said = words().filter((w) => !before.has(w) && /\n|\p{L}{4}|[ぁ-ん]/u.test(w));
  await cleanup();
  return said.join('\n');
}
/** Every piece of text on screen. */
const words = (): string[] =>
  screen.getAllByText(/./).map((n) => [n.props.children].flat(3).filter((c) => typeof c === 'string').join(''));

/** Open every screen on what's saved now. A crash fails the test. */
async function openEverything() {
  for (const S of [TodayScreen, PeopleScreen, HTCScreen, MeScreen, SettingsScreen]) {
    await draw(S as React.ComponentType<any>);
    await cleanup();
  }
  for (const p of people().people) {
    await draw(PersonDetailScreen as React.ComponentType<any>, { personId: p.id });
    await cleanup();
  }
  for (const c of talks().conversations) {
    await draw(ConversationDetailScreen as React.ComponentType<any>, { conversationId: c.id });
    await cleanup();
  }
}

const everyone = () => [...people().people].sort((a, b) => a.id.localeCompare(b.id));
const everyTalk = () => [...talks().conversations].sort((a, b) => a.id.localeCompare(b.id));

/** An old phone with the shapes real life has: two Sarahs, someone nameless. */
async function oldPhone() {
  await newPhone();
  const sister = people().createPerson('Sarah');
  people().setNotes(sister, 'sister in law');
  people().setHowWeMet(sister, 'At the wedding');
  people().setBirthday(sister, 3, 14, 1988);
  people().addImportantDate(sister, 'Anniversary', 6, 21);
  const anniversary = people().getPerson(sister)!.importantDates.find((d) => d.label === 'Anniversary')!;
  people().updateImportantDate(sister, anniversary.id, { reminder: { leadDays: 14, repeatDays: 3 } });
  people().setCadence(sister, 7, { every: 1, unit: 'week', weekdays: [0] });
  people().logContact(sister, 'inPerson', 'Sunday lunch');
  people().addPreference(sister, 'gift', 'A pottery class');
  people().setPersonalityType(sister, 'enneagram', '4');

  const friend = people().createPerson('Sarah');
  people().setNotes(friend, 'school friend, moving in May');
  people().setCadence(friend, 30);

  const neighbour = people().createPerson('');
  people().setNotes(neighbour, 'neighbour with the dog, name unknown');

  const wedding = talks().createConversation(sister, 'Sarah', 'apology');
  talks().setField(wedding, 'topic', 'what I said at the wedding');
  talks().setFlavorField(wedding, 'sorryFor', 'the joke');
  const move = talks().createConversation(friend, 'Sarah');
  talks().setField(move, 'topic', 'helping with the move');
  talks().markHad(move);
  talks().setField(move, 'reflection', 'she was glad');
  const open = talks().createConversation(null, 'Dr. Lee');
  talks().setField(open, 'topic', 'the results');

  me().setField('values', 'showing up');
  await settle();
  return { sister, friend, neighbour, wedding, move, open };
}

beforeEach(async () => {
  jest.clearAllMocks();
  await newPhone();
});
afterEach(cleanup);

describe('moving to a new phone', () => {
  it('brings back every person, two Sarahs and someone with no name included', async () => {
    await oldPhone();
    const before = { people: everyone(), talks: everyTalk(), me: me().profile };
    const file = await exportFile();
    await newPhone();
    await importFile(file);

    expect(people().people.map((p) => p.notes).sort()).toEqual([
      'neighbour with the dog, name unknown',
      'school friend, moving in May',
      'sister in law',
    ]);
    // Everything written about them, not just the names, and still there after
    // the app is closed and opened again.
    await restart();
    const plain = (p: Person) => ({
      ...p,
      importantDates: p.importantDates.map(({ id: _id, ...d }) => d),
      preferences: p.preferences.map(({ id: _id, ...d }) => d),
      interactions: p.interactions.map(({ id: _id, ...d }) => d),
    });
    expect(everyone().map(plain)).toEqual(before.people.map(plain));
    expect(everyTalk()).toEqual(before.talks);
    expect(me().profile).toEqual(before.me);
  });

  it('keeps each conversation with the right Sarah', async () => {
    await oldPhone();
    const file = await exportFile();
    await newPhone();
    await importFile(file);
    await restart();
    expect(byTopic('what I said at the wedding').personId).toBe(byNotes('sister in law').id);
    expect(byTopic('helping with the move').personId).toBe(byNotes('school friend, moving in May').id);
    expect(byTopic('the results').personId).toBeNull();
  });

  it('says how many people and conversations came in', async () => {
    await oldPhone();
    const file = await exportFile();
    await newPhone();
    const said = await importFile(file);
    expect(said).toMatch(/\b3 people\b/);
    expect(said).toMatch(/\b3 conversations\b/);
  });

  it('arms the restored reminders, and asks for permission when there are some', async () => {
    await oldPhone();
    const file = await exportFile();
    await newPhone();
    mockReschedule.mockClear();
    await importFile(file);
    const [items, , opts] = mockReschedule.mock.calls.at(-1) as [{ id: string }[], unknown, { prompt?: boolean }];
    expect(items.map((i) => i.id)).toContain(`reachout:${byNotes('school friend, moving in May').id}`);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(opts.prompt).toBe(true);
  });
});

describe('importing the same file again', () => {
  it('adds nothing the second time', async () => {
    await oldPhone();
    const file = await exportFile();
    await newPhone();
    await importFile(file);
    const once = { people: everyone(), talks: everyTalk() };
    const said = await importFile(file);
    expect({ people: everyone(), talks: everyTalk() }).toEqual(once);
    expect(said).toMatch(/already here/i);
    expect(said).toMatch(/\b3 people\b/);
    expect(said).not.toMatch(/added/i);
  });

  it('adds nothing on the phone the file came from, or after a restart', async () => {
    await oldPhone();
    const before = { people: everyone(), talks: everyTalk() };
    const file = await exportFile();
    await importFile(file);
    await restart();
    expect({ people: everyone(), talks: everyTalk() }).toEqual(before);
  });
});

describe('importing onto a phone that already has people', () => {
  it('changes nobody, and a shared name is not taken for the same person', async () => {
    await oldPhone();
    const file = await exportFile();
    await newPhone();
    const mine = people().createPerson('Sarah');
    people().setNotes(mine, 'from work');
    const blank = people().createPerson('Sarah');
    const before = everyone();
    await importFile(file);
    await restart();
    expect(people().people).toHaveLength(5);
    expect([mine, blank].map((id) => people().getPerson(id))).toEqual(
      [mine, blank].map((id) => before.find((p) => p.id === id))
    );
    expect(byTopic('what I said at the wedding').personId).toBe(byNotes('sister in law').id);
  });

  it('two people with only a name in common both stay, even with nothing else written', async () => {
    people().createPerson('Sarah');
    const file = await exportFile();
    await newPhone();
    people().createPerson('Sarah');
    await importFile(file);
    expect(people().people.map((p) => p.name)).toEqual(['Sarah', 'Sarah']);
  });

  it('keeps both when someone was edited since, and shows which came from the backup', async () => {
    const { sister, wedding } = await oldPhone();
    const file = await exportFile();
    people().setNotes(sister, 'sister in law, now divorced');
    await settle();
    const edited = people().getPerson(sister);
    const said = await importFile(file);
    await restart();

    expect(people().people).toHaveLength(4);
    expect(people().getPerson(sister)).toEqual(edited);
    const copy = byNotes('sister in law');
    expect(copy.name).toMatch(/^Sarah \(backup, .+\)$/);
    expect(said).toMatch(/different in this backup/i);
    expect(said).toMatch(/\b1 person\b/);
    // The conversation is untouched, and still belongs to the live one.
    expect(byTopic('what I said at the wedding')).toMatchObject({ id: wedding, personId: sister });

    await importFile(file);
    expect(people().people).toHaveLength(4);
  });

  it('keeps both when a conversation was rewritten since', async () => {
    const { wedding } = await oldPhone();
    const file = await exportFile();
    talks().setField(wedding, 'topic', 'the wedding, again');
    await settle();
    await importFile(file);
    await importFile(file);
    await restart();
    expect(talks().conversations).toHaveLength(4);
    expect(talks().getConversation(wedding)!.topic).toBe('the wedding, again');
    const copy = talks().conversations.find((c) => c.topic.includes('what I said at the wedding'))!;
    expect(copy.topic).toMatch(/backup, .+what I said at the wedding$/);
    expect(copy.personId).toBe(talks().getConversation(wedding)!.personId);
  });

  it('says nothing about which is newer: the backup may be from the other phone', async () => {
    const { sister } = await oldPhone();
    const before = await exportFile();
    people().setNotes(sister, 'sister in law, moved to Leeds');
    await settle();
    const later = await exportFile();
    await newPhone();
    await importFile(before);
    const said = await importFile(later);
    expect(byNotes('sister in law').name).toBe('Sarah');
    expect(byNotes('sister in law, moved to Leeds').name).toMatch(/backup/);
    expect(said).not.toMatch(/since|older|newer/i);
  });

  it('does not make a second copy of someone who has only gained things since', async () => {
    const { sister, neighbour, friend } = await oldPhone();
    const file = await exportFile();
    people().logContact(sister, 'call', 'a quick hello');
    people().addPreference(sister, 'like', 'Tulips');
    people().renamePerson(neighbour, 'Walter');
    people().setBirthday(friend, 9, 1);
    await settle();
    const before = everyone();
    const said = await importFile(file);
    expect(everyone()).toEqual(before);
    expect(said).toMatch(/already here/i);
  });

  it('brings back someone deleted since, with their conversation', async () => {
    const { friend, move } = await oldPhone();
    const file = await exportFile();
    people().deletePerson(friend);
    await settle();
    const said = await importFile(file);
    await restart();
    expect(byNotes('school friend, moving in May').id).toBe(friend);
    expect(talks().getConversation(move)!.personId).toBe(friend);
    expect(said).toMatch(/added/i);
    expect(said).toMatch(/\b1 person\b/);
    expect(disk.raw.prepare('SELECT id FROM tombstones').all()).toEqual([]);
  });
});

describe('when reminders arrive', () => {
  it('comes across to a new phone, and Settings shows it', async () => {
    people().setBirthday(people().createPerson('Ada'), 3, 14);
    await setNotifyHour(18);
    await setDateReminderRule({ leadDays: 14, repeatDays: 3 });
    await setBirthdayRemindersEnabled(false);
    const file = await exportFile();
    await newPhone();
    const said = await importFile(file, { look: () => expect(screen.getByText(/6:00\sPM/)).toBeTruthy() });
    expect(said).toMatch(/Reminder settings restored/);
    expect(await getAppSetting('notifyHour')).toBe('18');
    expect(await getDateReminderRule()).toEqual({ leadDays: 14, repeatDays: 3 });
  });

  it('leaves alone what has been chosen on this phone', async () => {
    await setNotifyHour(18);
    const file = await exportFile();
    await setNotifyHour(7);
    expect(await importFile(file)).toBe('Nothing imported.');
    expect(await getAppSetting('notifyHour')).toBe('7');
  });

  it('does not go quiet about a birthday already here because they were off in the backup', async () => {
    people().createPerson('Ada');
    await setBirthdayRemindersEnabled(false);
    await setNotifyHour(18);
    const file = await exportFile();
    await newPhone();
    const mine = people().createPerson('Ben');
    people().setBirthday(mine, 3, 14);
    await settle();
    const said = await importFile(file);
    expect(await getBirthdayRemindersEnabled()).toBe(true);
    const [items] = mockReschedule.mock.calls.at(-1) as [{ id: string }[]];
    expect(items.map((i) => i.id)).toContain(`date:${people().getPerson(mine)!.importantDates[0].id}`);
    expect(said).toMatch(/Birthday reminders are off in this backup. They are still on here\./);
    // The rest of its settings silence nobody, so they still come across.
    expect(await getAppSetting('notifyHour')).toBe('18');
  });

  it('turns birthday reminders off on a phone with no birthdays yet, as they were', async () => {
    people().setBirthday(people().createPerson('Ada'), 3, 14);
    await setBirthdayRemindersEnabled(false);
    const file = await exportFile();
    await newPhone();
    people().createPerson('Ben');
    expect(await importFile(file)).not.toMatch(/Birthday/);
    expect(await getBirthdayRemindersEnabled()).toBe(false);
  });
});

describe('your own answers on Me', () => {
  it('fills in what is blank, keeps what is here, and says so', async () => {
    me().setField('values', 'showing up');
    me().setField('growth', 'patience');
    const file = await exportFile();
    me().setField('values', 'being on time');
    me().setField('growth', '');
    await settle();
    const said = await importFile(file);
    expect(me().profile).toMatchObject({ values: 'being on time', growth: 'patience' });
    expect(said).toMatch(/1 answer added/);
    expect(said).toMatch(/the ones on this phone were kept/);
  });

  it('are not written over, or left out of a file, when they could not be loaded', async () => {
    me().setField('values', 'showing up');
    const file = await exportFile();
    me().setField('values', 'being on time');
    await settle();
    disk.faults.fail = (sql: string) => /FROM app_settings/.test(sql);
    useMeStore.setState({ profile: {} });
    await me().hydrate();
    disk.faults.fail = null;
    expect(await importFile(file)).toBe('Couldn’t save to this phone. Nothing was added.');
    await draw(SettingsScreen);
    mockFile.text = '';
    fireEvent.press(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(screen.getByText("Couldn't export.")).toBeTruthy());
    expect(mockFile.text).toBe('');
    await cleanup();
    await restart();
    expect(me().profile).toEqual({ values: 'being on time' });
  });

  it('that cannot be made sense of are put aside, not lost to an import', async () => {
    me().setField('values', 'showing up');
    const file = await exportFile();
    await setAppSetting('me.profile', '{"values":"being on ti');
    await restart();
    expect(await importFile(file)).toMatch(/1 answer added/);
    expect(await getAppSetting('me.profile.unreadable')).toBe('{"values":"being on ti');
  });
});

describe('files that are not quite right', () => {
  const wrap = (person: object, more: object = {}) =>
    JSON.stringify({ app: 'tend', version: 1, exportedAt: 1, payload: { people: [person], conversations: [], ...more } });
  const numbers = [-5, 0, 0.5, 13, 32, 1e6, 36_500_000, 4e9, 1e13, 4e15, -4e15, 8.6e15, 1e300, -1e300];
  const odd = [null, ...numbers, '', 'x', 'y'.repeat(5000), [], {}, [null], [[]], [{}], { a: 1 }, true];

  it('shows a reminder that can never come round as no reminder, and lets you set one', async () => {
    await importFile(wrap({ id: 'p1', name: 'A', cadenceDays: -5 }));
    await restart();
    await openEverything();
    await draw(PersonDetailScreen as React.ComponentType<any>, { personId: 'p1' });
    fireEvent.press(screen.getByRole('button', { name: 'Reach-out reminder: No reminder' }));
    fireEvent.press(await screen.findByText('Monthly'));
    await waitFor(() => expect(people().people[0].cadenceDays).toBe(30));
  });

  it('every screen opens on whatever numbers are saved', async () => {
    for (const [i, v] of numbers.entries()) {
      const row = { month: v, day: v, year: v, label: 'x', id: 'd' };
      const dates = JSON.stringify([row, { ...row, month: 2, reminder: { leadDays: 7, repeatDays: 1 } }, { ...row, day: 2 }, { ...row, month: 2, day: 2 }]);
      const talks_ = JSON.stringify([{ id: 'i', kind: 'call', at: v }]);
      const rules = [null, JSON.stringify({ every: 1, unit: 'week', weekdays: [1] }), JSON.stringify({ every: 2, unit: 'month', monthDay: 31 })];
      for (const [j, rule] of rules.entries()) {
        disk.raw
          .prepare(
            `INSERT INTO people (id, name, cadenceDays, cadenceRule, cadenceSince, lastContactedAt, notes, howWeMet, importantDates, preferences, personalityTypes, interactions, createdAt, updatedAt)
             VALUES (?, 'A', ?, ?, ?, ?, 'n', NULL, ?, '[]', '[]', ?, ?, ?)`
          )
          .run(`p${i}-${j}`, v, rule, v, j === 1 ? null : v, dates, talks_, v, v);
      }
    }
    await restart();
    expect(people().people).toHaveLength(3 * numbers.length);
    await openEverything();
  });

  it('every screen opens, now and next time, whatever is in each field', async () => {
    const people_: object[] = [];
    const talks_: object[] = [];
    odd.forEach((v, i) => {
      const lists = { importantDates: v, preferences: v, personalityTypes: v, interactions: v };
      people_.push(
        { id: `pa${i}`, name: 'A', cadenceDays: v, cadenceRule: v, cadenceSince: v, lastContactedAt: v, createdAt: v },
        { id: v, name: 'B', notes: v, howWeMet: v, updatedAt: v, ...lists },
        {
          id: `pc${i}`,
          name: 'C',
          cadenceDays: 7,
          cadenceRule: { every: v, unit: 'week', weekdays: v, monthDay: v },
          importantDates: [{ id: v, label: v, month: v, day: v, year: v, reminder: v }, { label: 'x', month: 2, day: 31, year: v, reminder: { leadDays: v, repeatDays: v } }],
          preferences: [{ id: v, kind: v, text: 'x' }],
          personalityTypes: [{ framework: 'enneagram', value: v }, { framework: 'attachment', value: 'nope' }],
          interactions: [{ id: v, at: 5, kind: v, note: v }, { at: v }],
        },
        { id: `pd${i}`, name: v }
      );
      talks_.push({ id: `htc${i}`, personId: v, personName: 'A', topic: v, flavor: v, flavorFields: v, status: 'had', hadAt: v, createdAt: v });
    });
    await importFile(JSON.stringify({ app: 'tend', payload: { people: people_, conversations: talks_, me: { values: 'x', growth: [] } } }));
    expect(people().people.length).toBeGreaterThanOrEqual(3 * odd.length);
    await openEverything();
    const before = everyone();
    await restart();
    expect(everyone()).toEqual(before);
    await openEverything();
  });

  it('a saved Me page that makes no sense opens as a blank one', async () => {
    await setAppSetting('me.profile', 'null');
    await restart();
    expect(me().profile).toEqual({});
    await openEverything();
  });

  it('says when it cannot be read, and when you change your mind', async () => {
    expect(await importFile('{"app":"tend","payl')).toBe("Couldn't read that file.");
    expect(await importFile('', { cancel: true })).toBe('Nothing imported.');
    expect(await importFile(wrap({ name: 7 }))).toBe('Nothing imported.\nPart of this file couldn’t be read, so something may be missing.');
  });
});

describe('when it cannot be saved', () => {
  it('adds nothing at all, and says so', async () => {
    await oldPhone();
    const file = await exportFile();
    await newPhone();
    const mine = people().createPerson('Ada');
    await settle();
    disk.faults.fail = (sql: string) => /INTO conversations/.test(sql);
    expect(await importFile(file)).toBe('Couldn’t save to this phone. Nothing was added.');
    expect(people().people.map((p) => p.id)).toEqual([mine]);
    disk.faults.fail = null;
    await restart();
    expect(people().people.map((p) => p.id)).toEqual([mine]);
    // And it works the next time.
    await importFile(file);
    expect(people().people).toHaveLength(4);
  });

  it('does not add, or export, while the saved people could not be loaded', async () => {
    await oldPhone();
    const file = await exportFile();
    usePeopleStore.setState({ people: [], loadFailed: true });
    expect(await importFile(file)).toBe('Couldn’t save to this phone. Nothing was added.');
    await draw(SettingsScreen);
    mockFile.text = '';
    fireEvent.press(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(screen.getByText("Couldn't export.")).toBeTruthy());
    expect(mockFile.text).toBe('');
  });
});

describe('in every language', () => {
  afterEach(resetToBaseStrings);

  it.each(['en', ...Object.keys(LOCALES)])('%s: says what was added, was here, and is kept twice', async (locale) => {
    const { sister } = await oldPhone();
    const file = await exportFile();
    if (locale !== 'en') setLocaleStrings(LOCALES[locale]);
    const again = await importFile(file, { button: true });
    people().setNotes(sister, 'rewritten');
    await settle();
    const both = await importFile(file, { button: true });
    await newPhone();
    const fresh = await importFile(file, { button: true });
    expect(new Set([again, both, fresh]).size).toBe(3);
    for (const said of [again, both, fresh]) {
      expect(said).not.toMatch(/[{}]|restore\.|settings\.|—|!|undefined/);
      expect(said).toMatch(/3/);
    }
    expect(both).toMatch(/1/);
  });
});

describe('one saved record that cannot be read', () => {
  it('hides nobody else, stays on disk, and is not overwritten by an import', async () => {
    const ada = people().createPerson('Ada');
    people().setNotes(ada, 'from the library');
    const ben = people().createPerson('Ben');
    people().setNotes(ben, 'from the pool');
    const talk = talks().createConversation(ada, 'Ada');
    talks().setField(talk, 'topic', 'the book');
    const other = talks().createConversation(ben, 'Ben');
    talks().setField(other, 'topic', 'the lane');
    const file = await exportFile();
    disk.raw.exec(`UPDATE people SET preferences = '{not json' WHERE id = '${ben}'`);
    disk.raw.exec(`UPDATE conversations SET flavorFields = '{not json' WHERE id = '${other}'`);
    const row = () => ({ ...disk.raw.prepare('SELECT * FROM people WHERE id = ?').get(ben) });
    const damaged = row();
    await restart();
    expect(people().people.map((p) => p.name)).toEqual(['Ada']);
    expect(talks().conversations.map((c) => c.topic)).toEqual(['the book']);

    await importFile(file);
    await importFile(file);
    await restart();
    expect(row()).toEqual(damaged);
    expect(people().people.map((p) => p.name).sort()).toEqual(['Ada', 'Ben']);
    expect(byTopic('the lane').personId).toBe(byNotes('from the pool').id);
  });
});
