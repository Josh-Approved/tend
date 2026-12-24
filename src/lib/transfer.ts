/**
 * Manual export / import (canon § Backup & restore Layer 3) for Relationships.
 * This file owns the backup file itself: what goes in, and reading one back into
 * checked records. What a file adds to the phone is decided in data/restore.ts
 * and carried out by store/restore.ts.
 *
 * WHAT'S IN THE FILE. People came first; conversations, the Me page and when
 * reminders arrive (`settings`) were added later. Nothing has ever been renamed
 * or removed, so every file ever exported reads the same way, and an older
 * version of the app ignores what it doesn't know.
 *
 * A file is outside data. It may be cut short, edited by hand, or not a backup
 * at all, so every record is checked on the way in. Anything that can't be read
 * is left out and the person is told; everything else comes in whole.
 *
 * The writing half uses the shell's lib/backup.ts. The picking half is here
 * because that one gives the same answer for "changed my mind" and "that file is
 * broken", and a person restoring a backup has to be told which.
 */

import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { exportEnvelope } from './backup';
import { cleanReminderSettings, reminderSettingsToExport, type ReminderSettings } from './reminderAdapter';
import { type Person, isTime, sanitizeImportedPerson } from '../data/person';
import { type Conversation, sanitizeImportedConversation } from '../data/conversation';
import { type MeProfile, sanitizeImportedMe } from '../data/me';
import { type Saved, savedId } from '../data/restore';
import { logEvent, logWarn } from '../feedback/log';

const APP_SLUG = 'tend';
const EXPORT_VERSION = 1;

/** A file bigger than this isn't opened at all; one that is opened is read in
 *  full. Far past any real backup (500 people with 300 catch-ups each is about
 *  20 MB), and still small enough for an old phone to open. */
export const MAX_FILE_BYTES = 40 * 1024 * 1024;

export async function exportData(people: Person[], conversations: Conversation[], me: MeProfile): Promise<void> {
  const settings = await reminderSettingsToExport();
  await exportEnvelope(APP_SLUG, EXPORT_VERSION, { people, conversations, me, settings });
}

export interface Backup {
  people: Saved<Person>[];
  conversations: Saved<Conversation>[];
  me: MeProfile;
  settings: ReminderSettings;
  /** When the file was made, if it says. */
  exportedAt: number | null;
  /** Something in the file couldn't be read, however small. */
  partial: boolean;
}

export type PickedFile = { status: 'cancelled' } | { status: 'unreadable' } | { status: 'ok'; backup: Backup };

/** Turn the text of a file into checked records, or null if it isn't a backup
 *  made by this app. Pure, and never throws. */
export function parseBackup(text: string): Backup | null {
  let file: { app?: unknown; version?: unknown; exportedAt?: unknown; payload?: unknown } | null;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, '')); // some editors add a byte-order mark
  } catch {
    return null;
  }
  if (!file || typeof file !== 'object') return null;
  // Split Expenses' backups hold "people" too. One that says it belongs to
  // another app does.
  if (file.app != null && file.app !== APP_SLUG) return null;
  const { people, conversations, me, settings } = (file.payload ?? {}) as Record<string, unknown>;
  if (![people, conversations].some(Array.isArray) && !(me && typeof me === 'object')) return null;

  let partial = false;
  const onLost = () => {
    partial = true;
  };
  // Every version has written a list of people, and the older ones nothing else.
  if (!Array.isArray(people) || (conversations != null && !Array.isArray(conversations))) onLost();
  // A newer version may have put in something this one doesn't know to look for.
  if (typeof file.version === 'number' && file.version > EXPORT_VERSION) onLost();

  const readAll = <T>(list: unknown, read: (raw: unknown, onLost: () => void) => T | null): Saved<T>[] => {
    const out: Saved<T>[] = [];
    for (const raw of Array.isArray(list) ? list : []) {
      const record = read(raw, onLost);
      if (record) out.push({ id: savedId(raw.id), record });
      else onLost();
    }
    return out;
  };
  const backup = {
    people: readAll(people, sanitizeImportedPerson),
    conversations: readAll(conversations, sanitizeImportedConversation),
    me: sanitizeImportedMe(me, onLost),
    settings: cleanReminderSettings(settings, onLost),
    exportedAt: isTime(file.exportedAt) ? file.exportedAt : null,
  };
  return { ...backup, partial };
}

/** Let the person pick a file, and read it. */
export async function pickAndParseData(): Promise<PickedFile> {
  const picked = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
  const asset = picked.canceled ? null : picked.assets?.[0];
  if (!asset) {
    logEvent('backup', 'import cancelled');
    return { status: 'cancelled' };
  }
  let backup: Backup | null = null;
  let bytes = asset.size ?? 0;
  try {
    if (!asset.size) {
      // The picker doesn't always know; the copy it made does.
      const info = await FileSystem.getInfoAsync(asset.uri);
      if (info.exists) bytes = info.size;
    }
    if (bytes <= MAX_FILE_BYTES) backup = parseBackup(await FileSystem.readAsStringAsync(asset.uri));
  } catch {
    // Unreadable, like the rest. The error can quote the file, so it isn't logged.
  }
  if (!backup) {
    logWarn('backup', 'import file could not be read', { bytes });
    return { status: 'unreadable' };
  }
  logEvent('backup', 'import file read', { bytes, partial: backup.partial });
  return { status: 'ok', backup };
}
