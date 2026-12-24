/**
 * What Settings says after a backup is imported, in plain words: one line for
 * each thing that happened, and nothing for what didn't.
 */

import { t, formatDate } from '../i18n';
import type { CopyMarks, Tally } from '../data/restore';
import type { RestoreResult } from '../store/restore';

const some = (one: string, many: string, count: number): string => t(count === 1 ? one : many, { count });

/** "2 people and 1 conversation", or '' when there are neither. */
function listed({ people, conversations }: Tally): string {
  const a = people > 0 ? some('restore.onePerson', 'restore.people', people) : '';
  const b = conversations > 0 ? some('restore.oneConversation', 'restore.conversations', conversations) : '';
  return a && b ? t('restore.and', { a, b }) : a || b;
}

/** "(backup, Dec 3)": says which of two versions came from the file. */
export function backupMark(exportedAt: number | null): string {
  if (exportedAt == null) return t('restore.markUndated');
  const sameYear = new Date(exportedAt).getFullYear() === new Date().getFullYear();
  const date = formatDate(exportedAt, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  return t('restore.mark', { date });
}

/** Where the mark goes. After a name, which is short; before a topic, which is
 *  cut off after two lines. Japanese brackets bring their own space. */
export function copyMarks(exportedAt: number | null): CopyMarks {
  const mark = backupMark(exportedAt);
  const gap = mark.startsWith('（') ? '' : ' ';
  return {
    name: (name) => (name.trim() ? name.trim() + gap + mark : mark),
    topic: (topic) => (topic.trim() ? mark + gap + topic.trim() : mark),
  };
}

export function restoreMessage(r: RestoreResult): string {
  const added = listed(r.added);
  const alreadyHere = listed(r.alreadyHere);
  const keptBoth = listed(r.keptBoth);
  const lines = [
    added && t('restore.added', { what: added }),
    alreadyHere && t('restore.alreadyHere', { what: alreadyHere }),
    keptBoth && t('restore.keptBoth', { what: keptBoth, mark: backupMark(r.exportedAt) }),
    r.me.added > 0 && some('restore.oneMeAnswer', 'restore.meAnswers', r.me.added),
    r.me.different > 0 && t('restore.meKept'),
    Object.keys(r.settings).length > 0 && t('restore.settings'),
    r.birthdaysStayOn && t('restore.birthdaysStayOn'),
  ].filter(Boolean);
  if (lines.length === 0) lines.push(t('settings.nothingImported'));
  if (r.partial) lines.push(t('restore.partial'));
  return lines.join('\n');
}
