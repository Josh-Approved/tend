jest.mock('expo-sqlite', () => require('../../../qa/testing/sqlite.cjs'));
jest.mock('../reminderScheduler', () => ({}));

import { copyMarks, restoreMessage } from '../restoreMessage';
import type { RestoreResult } from '../../store/restore';
import { resetToBaseStrings, setLocaleStrings } from '../../i18n';
import { LOCALES } from '../../i18n/locales';

const none = { people: 0, conversations: 0 };
const result = (more: Partial<RestoreResult> = {}): RestoreResult => ({
  added: none,
  alreadyHere: none,
  keptBoth: none,
  exportedAt: new Date(new Date().getFullYear(), 11, 3, 12).getTime(),
  partial: false,
  me: { added: 0, different: 0 },
  settings: {},
  birthdaysStayOn: false,
  ...more,
});

afterEach(resetToBaseStrings);

it('says only what happened', () => {
  expect(restoreMessage(result({ added: { people: 1, conversations: 0 } }))).toBe('Added: 1 person.');
  expect(restoreMessage(result({ added: { people: 0, conversations: 1 } }))).toBe('Added: 1 conversation.');
  expect(restoreMessage(result({ added: { people: 2, conversations: 3 } }))).toBe('Added: 2 people and 3 conversations.');
  expect(restoreMessage(result())).toBe('Nothing imported.');
  expect(restoreMessage(result({ partial: true }))).toBe('Nothing imported.\nPart of this file couldn’t be read, so something may be missing.');
});

it('marks the version from the backup: after a name, before a topic, and with the year when it is not this one', () => {
  const thisYear = copyMarks(result().exportedAt);
  expect(thisYear.name('Sarah')).toBe('Sarah (backup, Dec 3)');
  expect(thisYear.name('')).toBe('(backup, Dec 3)');
  expect(thisYear.topic('the wedding')).toBe('(backup, Dec 3) the wedding');
  expect(copyMarks(new Date(2019, 11, 3, 12).getTime()).name('Sarah')).toBe('Sarah (backup, Dec 3, 2019)');
  expect(copyMarks(null).name('Sarah')).toBe('Sarah (backup)');
});

it.each(['en', ...Object.keys(LOCALES)])('%s', (locale) => {
  if (locale !== 'en') setLocaleStrings(LOCALES[locale]);
  const everything = (n: number) =>
    restoreMessage(
      result({
        added: { people: n, conversations: n },
        alreadyHere: { people: n, conversations: 0 },
        keptBoth: { people: 0, conversations: n },
        partial: true,
        me: { added: n, different: n },
        settings: { notifyHour: 7 },
        birthdaysStayOn: true,
      })
    );
  const said = `${everything(1)}\n\n${everything(4)}`;
  expect(said).not.toMatch(/[{}]|restore\.|settings\.|—|!|undefined/);
  expect(`${said}\n\n${copyMarks(null).name('Sarah')}`).toMatchSnapshot();
});
