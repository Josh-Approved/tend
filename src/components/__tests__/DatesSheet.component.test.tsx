/**
 * Component test — the important-dates sheet's controls (Uplevel-3 T3 action
 * coverage).
 *
 * Every saved date opens an editor (name, day, its own reminder, delete), and
 * the timing for all of them is reachable from here, because being told "you can
 * turn that off in Settings" is not the same as being able to change it (defect
 * tend-20261212-5). Two things can lose data or quietly do nothing: the editor's
 * Delete, and the + that files a new one. The +
 * refuses an out-of-range month/day rather than storing a date that can never
 * come round — so "does nothing" is the correct behaviour there and is asserted
 * as such, not left ambiguous.
 *
 * The sheet is a controlled component: it reports what the user did through its
 * callbacks and the screen owns the store, so the callbacks ARE the outcome.
 */

import React from 'react';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import type { ImportantDate } from '../../data/person';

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

const mockSetRule = jest.fn(async (_rule: unknown) => {});
const mockSync = jest.fn(async () => {});
jest.mock('../../lib/reminderAdapter', () => ({
  getBirthdayRemindersEnabled: async () => true,
  getDateReminderRule: async () => ({ leadDays: 0, repeatDays: null }),
  setDateReminderRule: (rule: unknown) => mockSetRule(rule),
  syncAppReminders: () => mockSync(),
}));
jest.mock('../../store/people', () => ({ usePeopleStore: { getState: () => ({ people: [] }) } }));

import { DatesSheet } from '../DatesSheet';

const handlers = {
  onClose: jest.fn(),
  onSetBirthday: jest.fn(),
  onAdd: jest.fn(),
  onUpdate: jest.fn(),
  onRemove: jest.fn(),
};

function birthday(): ImportantDate {
  return { id: 'b', label: 'Birthday', month: 3, day: 2 };
}

function anniversary(): ImportantDate {
  return { id: 'd1', label: 'Anniversary', month: 9, day: 14 };
}

async function renderSheet(opts: { birthday?: ImportantDate; otherDates?: ImportantDate[] } = {}) {
  await render(
    <GestureHandlerRootView>
      <SafeAreaProvider initialMetrics={METRICS}>
        <DatesSheet
          visible
          birthday={opts.birthday}
          otherDates={opts.otherDates ?? []}
          {...handlers}
        />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

describe('DatesSheet', () => {
  beforeEach(() => jest.clearAllMocks());

  it('deletes the birthday from its editor, once confirmed', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const user = userEvent.setup({ delay: 0 });
    await renderSheet({ birthday: birthday(), otherDates: [anniversary()] });

    await user.press(screen.getByRole('button', { name: /^Mar 2/ }));
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    expect(handlers.onRemove).not.toHaveBeenCalled();

    alert.mock.calls[0][2]!.find((b) => b.style === 'destructive')!.onPress!();
    expect(handlers.onRemove).toHaveBeenCalledWith('b');
    alert.mockRestore();
  });

  it('edits a saved date: name, day, and its own reminder', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet({ birthday: birthday(), otherDates: [anniversary()] });

    await user.press(screen.getByRole('button', { name: /^Anniversary · Sep 14/ }));
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Wedding day');
    const month = screen.getByLabelText('MM');
    await user.clear(month);
    await user.type(month, '10');
    await user.press(screen.getByRole('button', { name: 'Just for this one' }));
    await user.press(screen.getByRole('button', { name: '1 week early' }));
    await user.press(screen.getByRole('button', { name: 'Every 3 days' }));
    await user.press(screen.getByRole('button', { name: 'Done' }));

    expect(handlers.onUpdate).toHaveBeenCalledWith('d1', {
      label: 'Wedding day',
      month: 10,
      day: 14,
      reminder: { leadDays: 7, repeatDays: 3 },
    });
  });

  it('says when each date will actually remind you', async () => {
    await renderSheet({
      birthday: birthday(),
      otherDates: [{ ...anniversary(), reminder: 'off' }],
    });
    expect(screen.getByText('Reminder: On the day')).toBeTruthy();
    expect(screen.getByText('No reminder')).toBeTruthy();
  });

  it('opens the timing for all dates right here instead of sending you to Settings', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet({ birthday: birthday() });

    await user.press(screen.getByRole('button', { name: 'All dates: On the day' }));
    await user.press(screen.getByRole('button', { name: '1 week early' }));
    await user.press(screen.getAllByRole('button', { name: 'On the day' }).at(-1)!);

    expect(mockSetRule).toHaveBeenLastCalledWith({ leadDays: 7, repeatDays: 0 });
    await waitFor(() => expect(mockSync).toHaveBeenCalled());
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Reminder: 1 week early, then on the day')).toBeTruthy();
  });

  it('stores the birthday from its own check, once month and day are both valid', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    await user.type(screen.getByLabelText('Birthday MM'), '11');
    await user.type(screen.getByLabelText('Birthday DD'), '9');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(handlers.onSetBirthday).toHaveBeenCalledWith(11, 9);
    expect(handlers.onAdd).not.toHaveBeenCalled();
  });

  it('refuses to store a birthday that cannot exist', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    await user.type(screen.getByLabelText('Birthday MM'), '13');
    await user.type(screen.getByLabelText('Birthday DD'), '40');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    // A birthday that never comes round would arm a reminder that never fires.
    expect(handlers.onSetBirthday).not.toHaveBeenCalled();
  });

  it('files a new date from the add row and clears the form', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    await user.type(screen.getByLabelText('Anniversary, the day you met…'), 'Met at the market');
    await user.type(screen.getByLabelText('MM'), '6');
    await user.type(screen.getByLabelText('DD'), '21');
    await user.press(screen.getByRole('button', { name: 'Add date' }));

    expect(handlers.onAdd).toHaveBeenCalledWith('Met at the market', 6, 21);
    // The form empties, so the next date starts clean instead of re-filing this one.
    expect(screen.getByLabelText('Anniversary, the day you met…').props.value).toBe('');
    expect(screen.getByLabelText('MM').props.value).toBe('');
  });

  it('falls back to a generic label when only a date is entered', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    await user.type(screen.getByLabelText('MM'), '1');
    await user.type(screen.getByLabelText('DD'), '9');
    await user.press(screen.getByRole('button', { name: 'Add date' }));

    expect(handlers.onAdd).toHaveBeenCalledWith('Important dates', 1, 9);
  });

  it('refuses a day that cannot exist rather than storing it', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    await user.type(screen.getByLabelText('MM'), '13');
    await user.type(screen.getByLabelText('DD'), '40');
    await user.press(screen.getByRole('button', { name: 'Add date' }));

    expect(handlers.onAdd).not.toHaveBeenCalled();
  });
});
