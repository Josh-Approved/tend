/**
 * Domain model for "Have the Conversation" (HTC) — a hard, honest conversation
 * you need to have with someone, and the simple framework that helps you prepare
 * for it. THIS IS APP-OWNED TRUST CORE: pure (no expo / RN imports) so jest tests
 * it directly (src/data/__tests__/conversation.test.ts).
 * `sanitizeImportedConversation` reads one out of a backup file;
 * `readSavedConversation` reads one off this phone.
 *
 * The thesis: intimacy stalls when something is big enough to put distance
 * between two people but hard enough that you hold it in. Naming it and planning
 * the conversation is the move. A "flavor" tailors the prompts to the kind of
 * conversation it is; the apology flavor carries the full reconciliation loop
 * (name what you did → name the hurt → ask forgiveness).
 *
 * The framework catalog (which prompts each flavor adds) + the i18n key helpers
 * live in ./conversationFramework; this file owns the stored shape, the pure
 * selectors the screens read, and crash-proof import sanitization.
 */

import { makeId } from '../lib/id';
import { isTime, type OnLost } from './person';

/** The kinds of conversation HTC facilitates. 'open' is the generic default. */
export type ConversationFlavor =
  | 'open'
  | 'hurt'
  | 'aboutMe'
  | 'boundary'
  | 'apology'
  | 'appreciation';

export const CONVERSATION_FLAVORS: readonly ConversationFlavor[] = [
  'open',
  'hurt',
  'aboutMe',
  'boundary',
  'apology',
  'appreciation',
];

/** Open = still to have; had = the conversation happened (the payoff state). */
export type ConversationStatus = 'open' | 'had';

export interface Conversation {
  id: string;
  /** Optional link to a Person record (enables the per-person badge). */
  personId: string | null;
  /** Display name — cached/freeform so it survives an unlinked person or a
   *  deleted Person record. */
  personName: string;
  flavor: ConversationFlavor;
  // Core framework (always shown):
  /** What you need to share or talk about. */
  topic: string;
  /** "The story I'm telling myself…" — what you're making it mean. */
  story: string;
  /** How it's affecting you / the relationship. */
  impact: string;
  /** What you hope comes from the conversation. */
  hope: string;
  /** Flavor-tailored answers, keyed by prompt key (see conversationFramework). */
  flavorFields: Record<string, string>;
  status: ConversationStatus;
  /** "How did it go?" — captured after the conversation, to reinforce the loop. */
  reflection: string;
  createdAt: number;
  updatedAt: number;
  /** When you marked it had, ms epoch. null while open. */
  hadAt: number | null;
  /** Soft-delete tombstone (canon § Backup #5) — null/undefined = active. */
  deletedAt?: number;
}

export function makeConversation(
  personId: string | null = null,
  personName = '',
  flavor: ConversationFlavor = 'open'
): Conversation {
  const now = Date.now();
  return {
    id: makeId('htc'),
    personId,
    personName: personName.trim(),
    flavor,
    topic: '',
    story: '',
    impact: '',
    hope: '',
    flavorFields: {},
    status: 'open',
    reflection: '',
    createdAt: now,
    updatedAt: now,
    hadAt: null,
  };
}

export function activeConversations(list: Conversation[]): Conversation[] {
  return list.filter((c) => c.deletedAt == null);
}

/** Conversations still to have — newest intent first. Pure. */
export function openConversations(list: Conversation[]): Conversation[] {
  return activeConversations(list)
    .filter((c) => c.status === 'open')
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Conversations you've had — most recently had first. Pure. */
export function hadConversations(list: Conversation[]): Conversation[] {
  return activeConversations(list)
    .filter((c) => c.status === 'had')
    .sort((a, b) => (b.hadAt ?? b.updatedAt) - (a.hadAt ?? a.updatedAt));
}

/** Still-to-have conversations linked to one person — powers the detail badge. */
export function openConversationsForPerson(list: Conversation[], personId: string): Conversation[] {
  return openConversations(list).filter((c) => c.personId === personId);
}

/** A one-line label for a row: the person, or a gentle fallback. Pure. */
export function conversationDisplayName(c: Conversation, fallback: string): string {
  return c.personName.trim() || fallback;
}

/**
 * One conversation from a backup file, made safe, or null if it isn't one.
 * Always under a fresh id; ./restore decides when the id in the file can be
 * kept, and which person it belongs to on this phone. Nothing is shortened, and
 * `onLost` is called for anything that had to be left out (see ./person). Pure.
 */
export function sanitizeImportedConversation(raw: unknown, onLost: OnLost = () => {}): Conversation | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  // A conversation with nothing in it isn't worth importing.
  if (![r.topic, r.personName, r.story].some((v) => typeof v === 'string')) return null;

  const text = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (value != null) onLost();
    return '';
  };
  const time = (value: unknown): number | null => {
    if (isTime(value)) return value;
    if (value != null) onLost();
    return null;
  };

  const flavorFields: Record<string, string> = {};
  if (r.flavorFields && typeof r.flavorFields === 'object') {
    for (const [k, v] of Object.entries(r.flavorFields)) {
      if (typeof v === 'string') flavorFields[k] = v;
      else if (v != null) onLost();
    }
  } else if (r.flavorFields != null) onLost();

  const known = CONVERSATION_FLAVORS.includes(r.flavor as ConversationFlavor);
  if (!known && r.flavor != null) onLost();
  const status: ConversationStatus = r.status === 'had' ? 'had' : 'open';
  if (r.status != null && r.status !== status) onLost();

  const base = makeConversation();
  const createdAt = time(r.createdAt) ?? base.createdAt;
  const updatedAt = time(r.updatedAt) ?? createdAt;
  const hadAt = time(r.hadAt);
  return {
    ...base,
    personId: text(r.personId) || null,
    personName: text(r.personName),
    flavor: known ? (r.flavor as ConversationFlavor) : 'open',
    topic: text(r.topic),
    story: text(r.story),
    impact: text(r.impact),
    hope: text(r.hope),
    flavorFields,
    status,
    reflection: text(r.reflection),
    createdAt,
    updatedAt,
    hadAt: status === 'had' ? hadAt ?? updatedAt : null,
  };
}

/** One conversation as saved on this phone, or null if it can't be read. What
 *  was saved comes back exactly as it was. */
export function readSavedConversation(raw: Conversation): Conversation | null {
  const { id, personName, topic, story, impact, hope, reflection, flavorFields } = raw;
  if (!id || !flavorFields || typeof flavorFields !== 'object') return null;
  if (![personName, topic, story, impact, hope, reflection, ...Object.values(flavorFields)].every((v) => typeof v === 'string')) return null;
  return {
    ...raw,
    flavor: CONVERSATION_FLAVORS.includes(raw.flavor) ? raw.flavor : 'open',
    hadAt: isTime(raw.hadAt) ? raw.hadAt : null,
  };
}
