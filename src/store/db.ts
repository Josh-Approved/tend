/**
 * Domain SQLite persistence for Relationships. Opens the SAME connection the shell's
 * storage/kv.ts owns (one file, one backup unit — canon § Backup Layer 1: the DB
 * lives in Documents and rides OS auto-backup) and adds the one domain table.
 *
 * Nested collections (importantDates, preferences, interactions) are stored as
 * JSON columns — a person is one row, one backup unit. Writes are fire-and-forget
 * (the in-memory store is the source of truth); hydrate() is awaited once at start.
 */

import { getDb, setAppSetting } from '../storage/kv';
import {
  type Person,
  type ImportantDate,
  type Preference,
  type Interaction,
  type PersonalityType,
  readSavedPerson,
} from '../data/person';
import { cleanRule } from '../data/cadence';
import {
  type Conversation,
  type ConversationFlavor,
  type ConversationStatus,
  readSavedConversation,
} from '../data/conversation';
import { logWarn } from '../feedback/log';

// Memoize the in-flight PROMISE, not a resolved flag: hydration (people),
// the conversation list and the shell's settings read all reach for the
// database in the same startup tick, and a resolved-only cache would let each
// of them run its own CREATE + ALTER sequence concurrently. A rejected setup
// is deliberately NOT cached — otherwise one transient open failure would
// leave the people list empty for the rest of the process, with a retry that
// can never succeed.
let _ready: Promise<void> | null = null;

/**
 * Read saved rows one at a time, so one that's damaged can't hide the rest. It
 * is left out of the app and left alone on disk, where it can still be rescued.
 */
function readRows<R, T>(what: string, rows: R[], read: (row: R) => T | null): T[] {
  const out: T[] = [];
  let unreadable = 0;
  for (const row of rows) {
    let record: T | null = null;
    try {
      record = read(row);
    } catch {
      // Counted below. The error itself can quote what someone wrote.
    }
    if (record) out.push(record);
    else unreadable += 1;
  }
  if (unreadable > 0) logWarn(what, 'saved records could not be read, left on disk', { count: unreadable });
  return out;
}

async function ensureTable(): Promise<void> {
  if (_ready) return _ready;
  _ready = (async () => {
    const db = await getDb();
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS people (
        id              TEXT PRIMARY KEY NOT NULL,
        name            TEXT NOT NULL,
        cadenceDays     INTEGER,
        cadenceRule     TEXT,
        cadenceSince    INTEGER,
        lastContactedAt INTEGER,
        notes           TEXT NOT NULL,
        howWeMet        TEXT,
        importantDates  TEXT NOT NULL,
        preferences     TEXT NOT NULL,
        personalityTypes TEXT NOT NULL DEFAULT '[]',
        interactions    TEXT NOT NULL DEFAULT '[]',
        createdAt       INTEGER NOT NULL,
        updatedAt       INTEGER NOT NULL
      );
    `);
    // Migrate installs created before howWeMet / interactions / personalityTypes /
    // cadenceRule / cadenceSince existed.
    for (const stmt of [
      `ALTER TABLE people ADD COLUMN howWeMet TEXT`,
      `ALTER TABLE people ADD COLUMN interactions TEXT NOT NULL DEFAULT '[]'`,
      `ALTER TABLE people ADD COLUMN personalityTypes TEXT NOT NULL DEFAULT '[]'`,
      `ALTER TABLE people ADD COLUMN cadenceRule TEXT`,
      `ALTER TABLE people ADD COLUMN cadenceSince INTEGER`,
    ]) {
      try {
        await db.execAsync(stmt);
      } catch {
        // column already exists — expected on a current schema
      }
    }
  })().catch((err) => {
    _ready = null; // a failed setup must not be cached
    throw err;
  });
  return _ready;
}

interface PersonRow {
  id: string;
  name: string;
  cadenceDays: number | null;
  cadenceRule: string | null;
  cadenceSince: number | null;
  lastContactedAt: number | null;
  notes: string;
  howWeMet: string | null;
  importantDates: string;
  preferences: string;
  personalityTypes: string | null;
  interactions: string | null;
  createdAt: number;
  updatedAt: number;
}

function rowToPerson(row: PersonRow): Person | null {
  const rule = row.cadenceRule ? cleanRule(JSON.parse(row.cadenceRule)) : null;
  return readSavedPerson({
    id: row.id,
    name: row.name,
    cadenceDays: row.cadenceDays ?? null,
    ...(rule ? { cadenceRule: rule } : {}),
    ...(row.cadenceSince != null ? { cadenceSince: row.cadenceSince } : {}),
    lastContactedAt: row.lastContactedAt ?? null,
    notes: row.notes,
    howWeMet: row.howWeMet ?? undefined,
    importantDates: JSON.parse(row.importantDates) as ImportantDate[],
    preferences: JSON.parse(row.preferences) as Preference[],
    personalityTypes: row.personalityTypes ? (JSON.parse(row.personalityTypes) as PersonalityType[]) : [],
    interactions: row.interactions ? (JSON.parse(row.interactions) as Interaction[]) : [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export async function loadAllPeople(): Promise<Person[]> {
  await ensureTable();
  const db = await getDb();
  const rows = await db.getAllAsync<PersonRow>('SELECT * FROM people ORDER BY updatedAt DESC');
  return readRows('people', rows, rowToPerson);
}

/** `INSERT` refuses an id that's already saved; the default replaces it. */
type Write = 'INSERT' | 'INSERT OR REPLACE';

export async function savePerson(person: Person, write: Write = 'INSERT OR REPLACE'): Promise<void> {
  await ensureTable();
  const db = await getDb();
  await db.runAsync(
    `${write} INTO people
      (id, name, cadenceDays, cadenceRule, cadenceSince, lastContactedAt, notes, howWeMet, importantDates, preferences, personalityTypes, interactions, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      person.id,
      person.name,
      person.cadenceDays,
      person.cadenceRule ? JSON.stringify(person.cadenceRule) : null,
      person.cadenceSince ?? null,
      person.lastContactedAt,
      person.notes,
      person.howWeMet ?? null,
      JSON.stringify(person.importantDates),
      JSON.stringify(person.preferences),
      JSON.stringify(person.personalityTypes),
      JSON.stringify(person.interactions),
      person.createdAt,
      person.updatedAt,
    ]
  );
}

export async function deletePersonFromDb(id: string): Promise<void> {
  await ensureTable();
  const db = await getDb();
  await db.runAsync('DELETE FROM people WHERE id = ?', [id]);
}

// ---------- Conversations (Have the Conversation) ----------
// Same connection / file / backup unit as people; flavorFields is a JSON column.

let _convReady: Promise<void> | null = null;

async function ensureConversationsTable(): Promise<void> {
  if (_convReady) return _convReady;
  _convReady = (async () => {
    const db = await getDb();
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS conversations (
        id           TEXT PRIMARY KEY NOT NULL,
        personId     TEXT,
        personName   TEXT NOT NULL,
        flavor       TEXT NOT NULL,
        topic        TEXT NOT NULL,
        story        TEXT NOT NULL,
        impact       TEXT NOT NULL,
        hope         TEXT NOT NULL,
        flavorFields TEXT NOT NULL DEFAULT '{}',
        status       TEXT NOT NULL,
        reflection   TEXT NOT NULL,
        createdAt    INTEGER NOT NULL,
        updatedAt    INTEGER NOT NULL,
        hadAt        INTEGER
      );
    `);
  })().catch((err) => {
    _convReady = null; // a failed setup must not be cached
    throw err;
  });
  return _convReady;
}

interface ConversationRow {
  id: string;
  personId: string | null;
  personName: string;
  flavor: string;
  topic: string;
  story: string;
  impact: string;
  hope: string;
  flavorFields: string;
  status: string;
  reflection: string;
  createdAt: number;
  updatedAt: number;
  hadAt: number | null;
}

function rowToConversation(row: ConversationRow): Conversation | null {
  return readSavedConversation({
    id: row.id,
    personId: row.personId ?? null,
    personName: row.personName,
    flavor: row.flavor as ConversationFlavor,
    topic: row.topic,
    story: row.story,
    impact: row.impact,
    hope: row.hope,
    flavorFields: JSON.parse(row.flavorFields) as Record<string, string>,
    status: row.status as ConversationStatus,
    reflection: row.reflection,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    hadAt: row.hadAt ?? null,
  });
}

export async function loadAllConversations(): Promise<Conversation[]> {
  await ensureConversationsTable();
  const db = await getDb();
  const rows = await db.getAllAsync<ConversationRow>('SELECT * FROM conversations ORDER BY updatedAt DESC');
  return readRows('conversations', rows, rowToConversation);
}

export async function saveConversation(c: Conversation, write: Write = 'INSERT OR REPLACE'): Promise<void> {
  await ensureConversationsTable();
  const db = await getDb();
  await db.runAsync(
    `${write} INTO conversations
      (id, personId, personName, flavor, topic, story, impact, hope, flavorFields, status, reflection, createdAt, updatedAt, hadAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      c.id,
      c.personId,
      c.personName,
      c.flavor,
      c.topic,
      c.story,
      c.impact,
      c.hope,
      JSON.stringify(c.flavorFields),
      c.status,
      c.reflection,
      c.createdAt,
      c.updatedAt,
      c.hadAt,
    ]
  );
}

export async function deleteConversationFromDb(id: string): Promise<void> {
  await ensureConversationsTable();
  const db = await getDb();
  await db.runAsync('DELETE FROM conversations WHERE id = ?', [id]);
}

// ---------- Restoring a backup ----------

/** Every id in the database, including records the app can't read. */
export async function savedIds(): Promise<Set<string>> {
  await ensureTable();
  await ensureConversationsTable();
  const db = await getDb();
  const rows = await db.getAllAsync<{ id: string }>('SELECT id FROM people UNION SELECT id FROM conversations');
  return new Set(rows.map((r) => r.id));
}

/**
 * Save what a backup adds, all of it or none of it. Plain INSERTs, so whatever
 * the caller got wrong, a record that's already saved can't be written over. A
 * deleted record that's back is no longer deleted, so its marker goes.
 */
export async function saveRestored(
  people: Person[],
  conversations: Conversation[],
  relink: ReadonlyMap<string, string>,
  /** Anything in app settings that has to be saved along with them. */
  settings: Record<string, string> = {}
): Promise<void> {
  await ensureTable();
  await ensureConversationsTable();
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const p of people) await savePerson(p, 'INSERT');
    for (const c of conversations) await saveConversation(c, 'INSERT');
    for (const [id, personId] of relink) {
      await db.runAsync('UPDATE conversations SET personId = ? WHERE id = ?', [personId, id]);
    }
    for (const [key, value] of Object.entries(settings)) await setAppSetting(key, value);
    for (const { id } of [...people, ...conversations]) {
      await db.runAsync('DELETE FROM tombstones WHERE id = ?', [id]);
    }
  });
}
