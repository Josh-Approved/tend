/**
 * Today, People and Have the Conversation at the accessibility text sizes. There
 * the title takes its own line, and the header scrolls with what's under it,
 * empty screens included.
 */

import React from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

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
// The intro on Have the Conversation remembers it was seen.
jest.mock('../../storage/kv', () => ({
  getAppSetting: jest.fn(async () => '1'),
  setAppSetting: jest.fn(async () => {}),
}));
jest.mock('expo-contacts/legacy', () => ({
  Fields: {},
  SortTypes: {},
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn(),
}));
// The funding footer and its pull-to-reveal are reanimated-backed; the screens'
// own layout is what's under test.
jest.mock('../../components/FundingFooter', () => ({ FundingFooter: () => null }));
jest.mock('../../components/usePullRevealFooter', () => ({
  usePullRevealFooter: () => ({
    pullToReveal: false,
    reveal: undefined,
    gesture: {},
    onScrollJS: undefined,
    onScrollViewLayout: undefined,
    onContentSizeChange: undefined,
  }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
}));

import { makePerson, type Person } from '../../data/person';
import { makeConversation, type Conversation } from '../../data/conversation';

const mockPeople: { people: Person[]; importPeople: jest.Mock; logContact: jest.Mock } = {
  people: [],
  importPeople: jest.fn(),
  logContact: jest.fn(),
};
jest.mock('../../store/people', () => ({
  usePeopleStore: (selector: (s: typeof mockPeople) => unknown) => selector(mockPeople),
}));
const mockConversations: { conversations: Conversation[]; createConversation: jest.Mock } = {
  conversations: [],
  createConversation: jest.fn(),
};
jest.mock('../../store/conversations', () => ({
  useConversationsStore: (selector: (s: typeof mockConversations) => unknown) =>
    selector(mockConversations),
}));

import TodayScreen from '../TodayScreen';
import PeopleScreen from '../PeopleScreen';
import HTCScreen from '../HTCScreen';

const window = Dimensions.get('window');

async function renderAt(fontScale: number, Screen: React.ComponentType<any>) {
  Dimensions.set({ window: { ...window, width: 390, height: 844, fontScale } });
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <Screen navigation={{ navigate: jest.fn() }} route={{ key: 'tab', name: 'tab' }} />
    </SafeAreaProvider>
  );
}

function overdue(name: string): Person {
  const p = makePerson(name);
  return { ...p, cadenceDays: 7, lastContactedAt: Date.now() - 90 * 24 * 60 * 60 * 1000 };
}

afterEach(() => {
  Dimensions.set({ window });
  mockPeople.people = [];
  mockConversations.conversations = [];
});

const SCREENS = [
  { name: 'Today', Screen: TodayScreen, list: 'today-list', title: 'Today', emptyText: "You're all caught up." },
  { name: 'People', Screen: PeopleScreen, list: 'people-list', title: 'People', emptyText: /^No one here yet/ },
  { name: 'Have the Conversation', Screen: HTCScreen, list: 'htc-list', title: 'Have the Conversation', emptyText: null },
] as const;

describe.each(SCREENS)('$name', ({ Screen, list, title, emptyText }) => {
  describe.each([
    ['with something in it', true],
    ['empty', false],
  ])('%s', (_state, filled) => {
    beforeEach(() => {
      if (!filled) return;
      mockPeople.people = [overdue('Sam')];
      mockConversations.conversations = [makeConversation(null, 'Sam', 'open')];
    });

    test.each([1.8, 3.6])('at %sx text the title has its own line and scrolls', async (scale) => {
      await renderAt(scale, Screen);
      const scroller = within(screen.getByTestId(list));
      const heading = scroller.getByRole('header', { name: title });
      expect(scroller.getByRole('button', { name: 'Settings' })).toBeTruthy();
      expect(StyleSheet.flatten(heading.props.style)).toMatchObject({ width: '100%' });
      if (!filled && emptyText) expect(scroller.getByText(emptyText)).toBeTruthy();
    });

    test.each([1, 1.35])('at %sx text the header stays above the list', async (scale) => {
      await renderAt(scale, Screen);
      expect(screen.getByRole('header', { name: title })).toBeTruthy();
      const scroller = screen.queryByTestId(list);
      if (scroller) expect(within(scroller).queryByRole('header', { name: title })).toBeNull();
    });
  });
});

test('an empty People screen keeps its import button in the scroll at large text', async () => {
  await renderAt(3.6, PeopleScreen);
  const scroller = within(screen.getByTestId('people-list'));
  expect(scroller.getByRole('button', { name: 'Import from contacts' })).toBeTruthy();
});
