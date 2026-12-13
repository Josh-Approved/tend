/**
 * Domain SQLite persistence for Relationships. Opens the SAME connection the shell's
 * storage/kv.ts owns (one file, one backup unit — canon § Backup Layer 1: the DB
 * lives in Documents and rides OS auto-backup) and adds the one domain table.
 *
 * Nested collections (importantDates, preferences, interactions) are stored as
 * JSON columns — a person is one row, one backup unit. Writes are fire-and-forget
 * (the in-memory store is the source of truth); hydrate() is awaited once at start.
 */

import { getDb } from '../storage/kv';
import type { Person, ImportantDate, Preference, Interaction, PersonalityType } from '../data/person';
import { cleanRule } from '../data/cadence';
import type { Conversation, ConversationFlavor, ConversationStatus } from '../data/conversation';

// Memoize the in-flight PROMISE, not a resolved flag: hydration (people),
// the conversation list and the shell's settings read all reach for the
// database in the same startup tick, and a resolved-only cache would let each
// of them run its own CREATE + ALTER sequence concurrently. A rejected setup
// is deliberately NOT cached — otherwise one transient open failure would
// leave the people list empty for the rest of the process, with a retry that
// can never succeed.
let _ready: Promise<void> | null = null;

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

function rowToPerson(row: PersonRow): Person {
  const rule = row.cadenceRule ? cleanRule(JSON.parse(row.cadenceRule)) : null;
  return {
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
  };
}

export async function loadAllPeople(): Promise<Person[]> {
  await ensureTable();
  const db = await getDb();
  const rows = await db.getAllAsync<PersonRow>('SELECT * FROM people ORDER BY updatedAt DESC');
  return rows.map(rowToPerson);
}

export async function savePerson(person: Person): Promise<void> {
  await ensureTable();
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO people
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

function rowToConversation(row: ConversationRow): Conversation {
  return {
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
  };
}

export async function loadAllConversations(): Promise<Conversation[]> {
  await ensureConversationsTable();
  const db = await getDb();
  const rows = await db.getAllAsync<ConversationRow>('SELECT * FROM conversations ORDER BY updatedAt DESC');
  return rows.map(rowToConversation);
}

export async function saveConversation(c: Conversation): Promise<void> {
  await ensureConversationsTable();
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO conversations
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
