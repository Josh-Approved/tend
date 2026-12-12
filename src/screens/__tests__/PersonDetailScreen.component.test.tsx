/**
 * Component test — the person hub's own controls (Uplevel-3 T3 action coverage).
 *
 * This screen has two modes and both can lose work. In NEW mode nothing is
 * written until Save, so the tests assert the store is still empty until the
 * user commits, and that a blank name can't commit at all. In EDIT mode the
 * controls covered here are the ones with consequences: logging a catch-up,
 * starting a conversation about this person, and removing them.
 *
 * Removal goes through a destructive confirm, so the Alert is driven for real —
 * pressing "Remove this person" must NOT delete anything on its own; only the
 * confirm button does.
 *
 * The people/conversations stores are the REAL ones (only their SQLite layer is
 * stubbed), so each press is asserted against the record the store actually
 * holds afterwards rather than against a spy.
 */

import React from 'react';
import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Alert, Keyboard } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

jest.mock('expo-font', () => ({
  useFonts: () => [true, null],
  isLoaded: () => true,
  loadAsync: () => Promise.resolve(),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
// The stores' durable layer — in-memory state is what the screen reads.
jest.mock('../../store/db', () => ({
  loadAllPeople: jest.fn(async () => []),
  savePerson: jest.fn(async () => {}),
  deletePersonFromDb: jest.fn(async () => {}),
  loadAllConversations: jest.fn(async () => []),
  saveConversation: jest.fn(async () => {}),
  deleteConversationFromDb: jest.fn(async () => {}),
}));
jest.mock('../../storage/kv', () => ({ putTombstone: jest.fn(async () => {}) }));
// Reminder scheduling is an OS side effect, not part of what a press does here.
jest.mock('../../lib/reminderAdapter', () => ({
  optInToReminders: jest.fn(async () => {}),
  syncAppReminders: jest.fn(async () => {}),
  getBirthdayRemindersEnabled: jest.fn(async () => true),
  getDateReminderRule: jest.fn(async () => ({ leadDays: 0, repeatDays: null })),
}));
jest.mock('../../lib/reminderScheduler', () => ({
  NOTIFY_HOUR_PRESETS: [7, 9, 12, 18],
  getNotifyHour: jest.fn(async () => 9),
  setNotifyHour: jest.fn(async () => {}),
}));
jest.mock('../../qa/qaMode', () => ({ QA_MODE: false }));
jest.mock('../../qa/fixtures', () => ({ qaPeople: () => [], qaConversations: () => [] }));
jest.mock('expo-contacts/legacy', () => ({
  Fields: {},
  SortTypes: {},
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn(),
}));

import { usePeopleStore } from '../../store/people';
import { useConversationsStore } from '../../store/conversations';
import { makeConversation } from '../../data/conversation';
import PersonDetailScreen from '../PersonDetailScreen';

const nav = { goBack: jest.fn(), navigate: jest.fn(), replace: jest.fn() };

async function renderDetail(personId?: string) {
  await render(
    <GestureHandlerRootView>
      <SafeAreaProvider initialMetrics={METRICS}>
        <PersonDetailScreen
          // The screen only touches goBack/navigate/replace; the rest of the
          // react-navigation prop surface has no bearing on what is on screen.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          navigation={nav as any}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          route={{ key: 'PersonDetail', name: 'PersonDetail', params: { personId } } as any}
        />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function people() {
  return usePeopleStore.getState().people;
}

describe('PersonDetailScreen — new person', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePeopleStore.setState({ people: [] });
    useConversationsStore.setState({ conversations: [] });
  });

  it('creates nobody until Save, then opens the person it created', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(undefined);

    await user.type(screen.getByLabelText('Their name'), 'Ada');
    // Typing alone writes nothing — backing out here must leave no record.
    expect(people()).toHaveLength(0);

    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(people()).toHaveLength(1);
    expect(people()[0].name).toBe('Ada');
    // replace, not push — back from the saved person goes to the directory,
    // never to a stale draft of the same person.
    expect(nav.replace).toHaveBeenCalledWith('PersonDetail', { personId: people()[0].id });
  });

  it('saves from the keyboard return as well as the button', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(undefined);

    await user.type(screen.getByLabelText('Their name'), 'Ada', { submitEditing: true });

    expect(people()).toHaveLength(1);
    expect(people()[0].name).toBe('Ada');
  });

  it('refuses to save a blank name', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(undefined);

    await user.type(screen.getByLabelText('Their name'), '   ', { submitEditing: true });
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(people()).toHaveLength(0);
    expect(nav.replace).not.toHaveBeenCalled();
  });
});

describe('PersonDetailScreen — existing person', () => {
  let id: string;

  beforeEach(() => {
    jest.clearAllMocks();
    usePeopleStore.setState({ people: [] });
    useConversationsStore.setState({ conversations: [] });
    id = usePeopleStore.getState().createPerson('Ada');
  });

  it('logs a catch-up and clears the note', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);

    await user.type(screen.getByLabelText('What happened, what you talked about… (optional)'), 'Caught up over coffee');
    await user.press(screen.getByRole('button', { name: 'We touched base' }));

    const logged = people()[0];
    expect(logged.interactions).toHaveLength(1);
    expect(logged.interactions[0].note).toBe('Caught up over coffee');
    expect(logged.lastContactedAt).not.toBeNull();
    // The note box empties, so the next catch-up doesn't inherit this one's note.
    expect(screen.getByLabelText('What happened, what you talked about… (optional)').props.value).toBe('');
  });

  it('puts the keyboard away once the catch-up is logged (tend-20261212-2)', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);
    await user.type(screen.getByLabelText('What happened, what you talked about… (optional)'), 'Coffee');
    dismiss.mockClear();

    await user.press(screen.getByRole('button', { name: 'We touched base' }));

    expect(dismiss).toHaveBeenCalled();
    dismiss.mockRestore();
  });

  // Typed one character at a time against the real store: the bug was the store
  // trimming on every keystroke, so a whole-string assertion would miss it.
  it('lets a name hold more than one word (tend-20261212-1)', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);
    await user.type(screen.getByLabelText('Their name'), ' Lovelace King');
    expect(people()[0].name).toBe('Ada Lovelace King');
  });

  it('lets "How you met" hold a sentence, and Done returns to the person (tend-20261212-1)', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);
    await user.press(screen.getByRole('button', { name: /^How you met/ }));
    await user.type(screen.getByLabelText('How you met'), 'We met in line for coffee.', { submitEditing: true });

    expect(people()[0].howWeMet).toBe('We met in line for coffee.');
    // The keyboard's Done closes the pane rather than leaving you stranded on it.
    await waitFor(() => expect(screen.queryByLabelText('How you met')).toBeNull());
    expect(nav.goBack).not.toHaveBeenCalled();
  });

  it('edits a logged catch-up, and "last touched base" follows the corrected date', async () => {
    usePeopleStore.getState().logContact(id, 'call', 'Wrong note');
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);

    await user.press(screen.getByRole('button', { name: /Wrong note/ }));
    const note = screen.getByLabelText('Note');
    await user.clear(note);
    await user.type(note, 'Dinner at theirs');
    await user.press(screen.getByRole('button', { name: 'In person' }));
    await user.press(screen.getByRole('button', { name: 'A week ago' }));
    await user.press(screen.getByRole('button', { name: 'Done' }));

    const [entry] = people()[0].interactions;
    expect(entry).toMatchObject({ kind: 'inPerson', note: 'Dinner at theirs' });
    expect(people()[0].lastContactedAt).toBe(entry.at);
    expect(await screen.findByText('Last touched base 7d ago')).toBeTruthy();
  });

  it('deletes a logged catch-up once confirmed, and stops counting from it', async () => {
    usePeopleStore.getState().logContact(id, 'call', 'Never happened');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);

    await user.press(screen.getByRole('button', { name: /Never happened/ }));
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    expect(people()[0].interactions).toHaveLength(1);

    await act(async () => alert.mock.calls[0][2]!.find((b) => b.style === 'destructive')!.onPress!());
    expect(people()[0].interactions).toHaveLength(0);
    expect(people()[0].lastContactedAt).toBeNull();
    alert.mockRestore();
  });

  it('reaches older catch-ups, so every one of them can be fixed', async () => {
    for (let i = 1; i <= 8; i++) usePeopleStore.getState().logContact(id, 'call', `Chat ${i}`);
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);
    expect(screen.getAllByRole('button', { name: /Chat \d/ })).toHaveLength(6);
    await user.press(screen.getByRole('button', { name: 'Show all 8' }));
    expect(screen.getAllByRole('button', { name: /Chat \d/ })).toHaveLength(8);
  });

  it('sets a custom reminder: every 2 weeks on Sunday', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);
    await user.press(screen.getByRole('button', { name: /^Reach-out reminder/ }));
    await user.press(screen.getByRole('button', { name: 'Custom' }));
    await user.press(screen.getByRole('button', { name: 'Less' })); // 3 -> 2
    await user.press(screen.getByRole('button', { name: 'Sun' }));
    await user.press(screen.getByRole('button', { name: 'Done' }));

    expect(people()[0]).toMatchObject({
      cadenceDays: 14,
      cadenceRule: { every: 2, unit: 'week', weekdays: [0] },
    });
    expect(await screen.findByRole('button', { name: 'Reach-out reminder: Every 2 weeks · Sun' })).toBeTruthy();
  });

  it('logs the catch-up under the kind chip that is selected', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);

    // "Call" is the default, so this proves the chip actually took. Filing a
    // text as a call is a quiet wrong-record bug with nothing on screen to
    // flag it.
    await user.press(screen.getByRole('button', { name: 'In person' }));
    await user.press(screen.getByRole('button', { name: 'We touched base' }));

    expect(people()[0].interactions[0].kind).toBe('inPerson');
  });

  it('announces which kind chip is selected rather than only filling it', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);

    await user.press(screen.getByRole('button', { name: 'Text' }));

    expect(screen.getByRole('button', { name: 'Text' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole('button', { name: 'Call' }).props.accessibilityState).toMatchObject({
      selected: false,
    });
  });

  it('opens an existing conversation from its row on the hub', async () => {
    const conv = { ...makeConversation(id, 'Ada', 'open'), topic: 'The move' };
    useConversationsStore.setState({ conversations: [conv] });
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);

    await user.press(screen.getByRole('button', { name: 'The move' }));

    expect(nav.navigate).toHaveBeenCalledWith('ConversationDetail', {
      conversationId: conv.id,
    });
  });

  it('starts a conversation linked to this person and opens it', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);

    await user.press(screen.getByRole('button', { name: 'Plan a conversation' }));

    const created = useConversationsStore.getState().conversations;
    expect(created).toHaveLength(1);
    expect(created[0].personId).toBe(id);
    expect(nav.navigate).toHaveBeenCalledWith('ConversationDetail', {
      conversationId: created[0].id,
    });
  });

  it('asks before removing, and removes only once confirmed', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const user = userEvent.setup({ delay: 0 });
    await renderDetail(id);

    await user.press(screen.getByRole('button', { name: 'Remove this person' }));

    // The press itself deletes nothing — everything saved about a person is at
    // stake, so it costs one deliberate extra tap.
    expect(people()).toHaveLength(1);
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = alert.mock.calls[0] as unknown as [
      string,
      string,
      { text: string; style?: string; onPress?: () => void }[],
    ];
    expect(title).toContain('Ada');
    expect(buttons.find((b) => b.style === 'cancel')).toBeTruthy();

    const confirm = buttons.find((b) => b.style === 'destructive');
    expect(confirm).toBeTruthy();
    confirm!.onPress!();

    await waitFor(() => expect(people()).toHaveLength(0));
    expect(nav.goBack).toHaveBeenCalled();
    alert.mockRestore();
  });
});
