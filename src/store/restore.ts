/**
 * Carry out a restore: ask data/restore.ts what the backup adds to this phone,
 * save it, then show it. Saved first, and all of it or none of it, so what the
 * screen says afterwards is true.
 */

import { planRestore, type RestorePlan } from '../data/restore';
import type { Backup } from '../lib/transfer';
import { getBirthdayRemindersEnabled, restoreReminderSettings, type ReminderSettings } from '../lib/reminderAdapter';
import { copyMarks } from '../lib/restoreMessage';
import { logEvent } from '../feedback/log';
import { savedIds, saveRestored } from './db';
import { usePeopleStore } from './people';
import { useConversationsStore } from './conversations';
import { ME_KEY, useMeStore } from './me';
import { mergeMeProfile } from '../data/me';
import { getBirthday } from '../data/person';

export interface RestoreResult extends Pick<RestorePlan, 'added' | 'alreadyHere' | 'keptBoth'> {
  exportedAt: number | null;
  /** Something in the file couldn't be read. */
  partial: boolean;
  /** Answers on the Me page: filled in from the backup, and left as they were
   *  because this phone says something else. */
  me: { added: number; different: number };
  /** Reminder settings taken from the backup. */
  settings: ReminderSettings;
  /** Off in the backup, but left on for the birthdays already here. */
  birthdaysStayOn: boolean;
}

/** One at a time: two would share the database's one open transaction. */
let last: Promise<unknown> = Promise.resolve();

/** Throws if it can't be saved, and then nothing has been added. */
export function restoreBackup(backup: Backup): Promise<RestoreResult> {
  const mine = last.then(() => restore(backup));
  last = mine.catch(() => {});
  return mine;
}

async function restore(backup: Backup): Promise<RestoreResult> {
  const { people, ...saved } = usePeopleStore.getState();
  const { conversations, ...savedTalks } = useConversationsStore.getState();
  const { profile: answersHere, ...savedMe } = useMeStore.getState();
  // Until what's saved has been read, everyone in the file would look new, and
  // every answer on the Me page blank.
  if (![saved, savedTalks, savedMe].every((s) => s.hydrated && !s.loadFailed)) throw new Error('saved data was not loaded');

  const plan = planRestore(
    backup,
    { people, conversations, takenIds: await savedIds() },
    copyMarks(backup.exportedAt)
  );
  const { profile, added: answers } = mergeMeProfile(answersHere, backup.me);
  const meChanged: Record<string, string> = answers > 0 ? { [ME_KEY]: JSON.stringify(profile) } : {};
  await saveRestored(plan.addPeople, plan.addConversations, plan.relink, meChanged);

  // Settings before people: adding people plans their reminders.
  const { birthdayReminders, ...timing } = backup.settings;
  // Off in the backup must not silence a birthday this phone reminds you of.
  const birthdaysStayOn = birthdayReminders === false && people.some(getBirthday) && (await getBirthdayRemindersEnabled());
  const settings = await restoreReminderSettings(birthdaysStayOn ? timing : backup.settings);
  useConversationsStore.getState().showRestored(plan.addConversations, plan.relink);
  usePeopleStore.getState().showRestored(plan.addPeople);
  const me = useMeStore.getState().importProfile(backup.me);

  const { added, alreadyHere, keptBoth } = plan;
  logEvent('backup', 'restored', {
    peopleAdded: added.people,
    peopleHere: alreadyHere.people,
    peopleKeptBoth: keptBoth.people,
    conversationsAdded: added.conversations,
  });
  const { exportedAt, partial } = backup;
  return { added, alreadyHere, keptBoth, exportedAt, partial, me, settings, birthdaysStayOn };
}
