/**
 * Component test — the likes / dislikes / gift-ideas sheet (Uplevel-3 T3 action
 * coverage).
 *
 * Every saved item opens its own editor, because a bare ✕ with no way to edit
 * read as "you can't change these" (defect tend-20261212-4).
 *
 * Every control here either files something the user typed or throws it away,
 * and both failures are silent. Two of them are worth pinning specifically: the
 * kind chips decide WHICH list an entry lands in, so a chip that doesn't take
 * would file a dislike as a like with nothing on screen to say so; and the add
 * row is guarded on a non-blank entry, so "does nothing" is the correct outcome
 * for an empty box rather than a bug — asserted as such instead of left
 * ambiguous.
 *
 * The sheet is controlled: it reports what the user did through its callbacks
 * and the screen owns the store, so the callbacks ARE the outcome.
 */

import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { Alert, Keyboard } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import type { Preference } from '../../data/person';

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

import { PrefsSheet } from '../PrefsSheet';

const handlers = {
  onClose: jest.fn(),
  onAdd: jest.fn(),
  onUpdate: jest.fn(),
  onRemove: jest.fn(),
};

function coffee(): Preference {
  return { id: 'pref-1', kind: 'like', text: 'Flat whites' };
}

async function renderSheet(preferences: Preference[] = []) {
  await render(
    <GestureHandlerRootView>
      <SafeAreaProvider initialMetrics={METRICS}>
        <PrefsSheet visible preferences={preferences} {...handlers} />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

describe('PrefsSheet', () => {
  beforeEach(() => jest.clearAllMocks());

  it('opens a saved item to reword and refile it', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet([coffee()]);

    await user.press(screen.getByRole('button', { name: 'Likes Flat whites' }));
    const box = screen.getByLabelText('Note');
    expect(box.props.value).toBe('Flat whites');
    await user.clear(box);
    await user.type(box, 'Oat flat whites');
    await user.press(screen.getByRole('button', { name: 'Gift ideas' }));
    await user.press(screen.getByRole('button', { name: 'Done' }));

    expect(handlers.onUpdate).toHaveBeenCalledWith('pref-1', { kind: 'gift', text: 'Oat flat whites' });
  });

  it('going back from the editor without Done changes nothing', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet([coffee()]);

    await user.press(screen.getByRole('button', { name: 'Likes Flat whites' }));
    await user.type(screen.getByLabelText('Note'), ' and cake');
    await user.press(screen.getByRole('button', { name: 'Back' }));

    expect(handlers.onUpdate).not.toHaveBeenCalled();
    expect(handlers.onClose).not.toHaveBeenCalled(); // one step: back to the list
  });

  it('deletes a saved item from its editor, once confirmed', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const user = userEvent.setup({ delay: 0 });
    await renderSheet([coffee()]);

    await user.press(screen.getByRole('button', { name: 'Likes Flat whites' }));
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    expect(handlers.onRemove).not.toHaveBeenCalled();

    const buttons = alert.mock.calls[0][2]!;
    buttons.find((b) => b.style === 'destructive')!.onPress!();
    expect(handlers.onRemove).toHaveBeenCalledWith('pref-1');
    alert.mockRestore();
  });

  it('puts the keyboard away after adding from the + button', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();
    await user.type(screen.getByLabelText('Add something to remember'), 'Tulips');
    dismiss.mockClear();
    await user.press(screen.getByRole('button', { name: 'Add' }));
    expect(dismiss).toHaveBeenCalled();
    dismiss.mockRestore();
  });

  it('files the entry under the kind chip that is selected', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    // "Likes" is the default, so this proves the chip actually took.
    await user.press(screen.getByRole('button', { name: 'Gift ideas' }));
    await user.type(screen.getByLabelText('Add something to remember'), 'A good notebook');
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(handlers.onAdd).toHaveBeenCalledWith('gift', 'A good notebook');
  });

  it('announces which kind chip is selected rather than only filling it', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    await user.press(screen.getByRole('button', { name: 'Dislikes' }));

    expect(
      screen.getByRole('button', { name: 'Dislikes' }).props.accessibilityState
    ).toMatchObject({ selected: true });
    expect(
      screen.getByRole('button', { name: 'Likes' }).props.accessibilityState
    ).toMatchObject({ selected: false });
  });

  it('files from the keyboard return as well as the + button, and clears the box', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    const input = screen.getByLabelText('Add something to remember');
    await user.type(input, 'Hates cilantro', { submitEditing: true });

    expect(handlers.onAdd).toHaveBeenCalledWith('like', 'Hates cilantro');
    // The box empties, so the next entry starts clean instead of re-filing this one.
    expect(screen.getByLabelText('Add something to remember').props.value).toBe('');
  });

  it('files nothing from a blank box', async () => {
    const user = userEvent.setup({ delay: 0 });
    await renderSheet();

    await user.type(screen.getByLabelText('Add something to remember'), '   ', {
      submitEditing: true,
    });
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(handlers.onAdd).not.toHaveBeenCalled();
  });
});
