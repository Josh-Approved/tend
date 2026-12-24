/**
 * What a backup file adds to this phone. Pure (no RN / expo): the store reads
 * what's here, asks this file what to add, and saves it. Tested in
 * __tests__/restore.test.ts.
 *
 * THE PROMISE. Afterwards, everyone in the file is on the phone with everything
 * written about them, and nobody who was already here has changed.
 *
 * WHO IS THE SAME PERSON. The id each person was given when they were added,
 * which every version has written into its files. So an id that is free on this
 * phone is kept, and the next import of the same file recognises everyone. A
 * name is never enough: people know two Sarahs.
 *
 * One case has no id to go by: a person on this phone can have a different id
 * from the one in the file they came from. They count as the same person if the
 * name matches and there is proof beyond it: a catch-up, or the setting of a
 * reminder, at the very same instant, or every single thing written about them
 * being identical. Failing that they are kept as two people. A second copy can
 * be seen and removed; someone left out can't be.
 *
 * NOT THE SAME AS IN THE BACKUP. If the one here already holds everything the
 * file says (they've only gained things since), there's nothing to add. If the
 * file says something this phone doesn't, both are kept, and the one from the
 * file is marked with the backup's date. Which is newer can't be told for sure
 * (a backup can come from the other phone), so nothing claims to know.
 */

import { cleanRule } from './cadence';
import { cleanDateChoice } from './dateReminder';
import type { Conversation } from './conversation';
import type { Person } from './person';

/** A checked record from a file, with the id the file had for it. */
export interface Saved<T> {
  id: string | null;
  record: T;
}

/** The id a record had. Any text is a real id and is kept exactly as it is; only
 *  a record without one gets an id of its own. */
export function savedId(raw: unknown): string | null {
  return typeof raw === 'string' && raw !== '' ? raw : null;
}

export interface Tally {
  people: number;
  conversations: number;
}

export interface RestorePlan {
  addPeople: Person[];
  addConversations: Conversation[];
  /** Conversations already here to link to their person, who is here under a
   *  different id: conversation id → person id. */
  relink: Map<string, string>;
  added: Tally;
  alreadyHere: Tally;
  /** Not the same here as in the backup, so both versions are here now. */
  keptBoth: Tally;
}

export interface OnThisPhone {
  people: Person[];
  conversations: Conversation[];
  /** Every id in the database, including records that can't be read. */
  takenIds: ReadonlySet<string>;
}

/** What marks a record that came from the backup when both are kept. */
export interface CopyMarks {
  name: (name: string) => string;
  topic: (topic: string) => string;
}

// ---------- What a record says ----------

/**
 * A record boiled down to what it tells you, so two can be compared. `texts` are
 * single values that can be filled in or rewritten ('' = not filled in), `items`
 * are things in a list, `last` is when you were last in touch. Ids and
 * bookkeeping times are left out.
 */
interface Said {
  texts: string[];
  items: string[];
  last: number;
}

function personSays(p: Person): Said {
  const cadence = p.cadenceDays == null ? '' : JSON.stringify([p.cadenceDays, cleanRule(p.cadenceRule)]);
  return {
    texts: [p.name.trim(), p.notes.trim(), (p.howWeMet ?? '').trim(), cadence],
    items: [
      ...p.importantDates.map((d) => ['date', d.label.trim(), d.month, d.day, d.year ?? null, cleanDateChoice(d.reminder) ?? null]),
      ...p.preferences.map((x) => ['pref', x.kind, x.text.trim()]),
      ...p.personalityTypes.map((x) => ['type', x.framework, x.value]),
      ...p.interactions.map((i) => ['talk', i.at, i.kind, (i.note ?? '').trim()]),
    ].map((x) => JSON.stringify(x)),
    last: p.lastContactedAt ?? 0,
  };
}

function conversationSays(c: Conversation): Said {
  // 'open' is what a conversation is before you say what kind it is.
  const flavor = c.flavor === 'open' ? '' : c.flavor;
  return {
    texts: [c.personName, flavor, c.topic, c.story, c.impact, c.hope, c.reflection].map((s) => s.trim()),
    items: [
      ...Object.entries(c.flavorFields)
        .filter(([, v]) => v.trim())
        .map(([k, v]) => ['answer', k, v.trim()]),
      ...(c.status === 'had' ? [['had']] : []),
    ].map((x) => JSON.stringify(x)),
    last: 0,
  };
}

/** Does `here` already say everything `saved` does? */
function coversAll(here: Said, saved: Said): boolean {
  if (!saved.texts.every((text, i) => !text || text === here.texts[i])) return false;
  if (saved.last > here.last) return false;
  const left = new Map<string, number>();
  for (const item of here.items) left.set(item, (left.get(item) ?? 0) + 1);
  return saved.items.every((item) => {
    const n = left.get(item) ?? 0;
    left.set(item, n - 1);
    return n > 0;
  });
}

/** A short fixed code for what a record says (cyrb53: not for secrets). */
function codeFor(said: Said): string {
  const text = JSON.stringify([said.texts, [...said.items].sort(), said.last]);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// ---------- Recognising someone without an id ----------

/** A record with the parts every comparison needs worked out once. */
interface Read<T> {
  record: T;
  says: Said;
  code: string;
  name: string;
  instants: Set<number>;
}

/** The instants written into a person when something happened. Round ones are
 *  dates picked by hand ("3 days ago"), which two people can share. */
function personInstants(p: Person): Set<number> {
  const all = [p.lastContactedAt, p.cadenceSince, ...p.interactions.map((i) => i.at)];
  return new Set(all.filter((at): at is number => at != null && at % 1000 !== 0));
}

/** The proof described at the top, for two people with the same name. */
function samePerson(here: Read<Person>, saved: Read<Person>): boolean {
  for (const at of saved.instants) if (here.instants.has(at)) return true;
  // A reminder or a personality type alone is something any two people share.
  const { importantDates, preferences, interactions, notes, howWeMet } = saved.record;
  const entries = importantDates.length + preferences.length + interactions.length;
  return (entries > 0 || !!notes.trim() || !!howWeMet?.trim()) && here.code === saved.code;
}

/** A conversation is only its words, so if they're all here, so is it. Unless it
 *  was with someone else of the same name: see planRestore. */
function sameConversation(here: Read<Conversation>, saved: Read<Conversation>): boolean {
  const { topic, story, impact, hope, reflection, flavorFields } = saved.record;
  const words = [topic, story, impact, hope, reflection, ...Object.values(flavorFields)];
  return words.some((w) => w.trim()) && coversAll(here.says, saved.says);
}

// ---------- The plan ----------

interface Kind<T> {
  /** Starts the id of a record that came without one. */
  prefix: string;
  says: (record: T) => Said;
  /** Who it's about. Two records are only ever compared within a name. */
  name: (record: T) => string;
  instants?: (record: T) => Set<number>;
  same: (here: Read<T>, saved: Read<T>) => boolean;
  /** The copy to keep beside the one here. */
  marked: (record: T) => T;
}

interface Matched<T> {
  add: T[];
  added: number;
  alreadyHere: number;
  keptBoth: number;
  /** Id in the file → id on this phone. */
  idHere: Map<string, string>;
}

/** Go through one kind of record and decide, for each, whether it's here. */
function matchUp<T extends { id: string }>(
  fromFile: Saved<T>[],
  here: T[],
  takenIds: ReadonlySet<string>,
  kind: Kind<T>
): Matched<T> {
  const read = (record: T): Read<T> => {
    const says = kind.says(record);
    const instants = kind.instants?.(record) ?? new Set<number>();
    return { record, says, code: codeFor(says), name: kind.name(record).trim(), instants };
  };
  const byId = new Map(here.map((r) => [r.id, r]));
  const used = new Set([...takenIds, ...byId.keys()]);
  // Someone here whose own id is in the file is spoken for. The rest can each
  // stand for one person in the file, never for two.
  const inFile = new Set(fromFile.map((s) => s.id));
  const unclaimed = new Map<string, Read<T>[]>();
  for (const r of here) {
    if (inFile.has(r.id)) continue;
    const one = read(r);
    unclaimed.set(one.name, [...(unclaimed.get(one.name) ?? []), one]);
  }
  /** How far the numbering of same-looking records has got (see copyId). */
  const twins = new Map<string, number>();
  const out: Matched<T> = { add: [], added: 0, alreadyHere: 0, keptBoth: 0, idHere: new Map() };

  for (const { id, record } of fromFile) {
    const saved = read(record);
    // The same record from the same file always gets this id, so a copy made by
    // an earlier import is recognised, whatever has been done to it since. A
    // number is added only when the id is taken by a record that can't be read,
    // or by this record's twin in the file.
    const base = `${id ?? kind.prefix}~${saved.code}`;
    let copyId = base;
    let n = twins.get(base) ?? 1;
    while (used.has(copyId) && !byId.has(copyId)) copyId = `${base}~${++n}`;
    twins.set(base, n);
    const own = id ?? copyId;
    const settle = (idHere: string, as: 'added' | 'alreadyHere' | 'keptBoth') => {
      out[as] += 1;
      if (id != null && !out.idHere.has(id)) out.idHere.set(id, idHere);
    };
    const add = (as: T, newId: string) => {
      out.add.push({ ...as, id: newId });
      used.add(newId);
    };

    let match = byId.get(own);
    if (!match) {
      const namesakes = unclaimed.get(saved.name) ?? [];
      const at = namesakes.findIndex((r) => kind.same(r, saved));
      if (at >= 0) match = namesakes.splice(at, 1)[0].record;
    }
    if (byId.has(copyId)) {
      settle(match?.id ?? copyId, 'alreadyHere');
    } else if (!match) {
      const newId = used.has(own) ? copyId : own;
      add(record, newId);
      settle(newId, 'added');
    } else if (coversAll(kind.says(match), saved.says)) {
      settle(match.id, 'alreadyHere');
    } else {
      add(kind.marked(record), copyId);
      settle(match.id, 'keptBoth');
    }
  }
  return out;
}

export function planRestore(
  file: { people: Saved<Person>[]; conversations: Saved<Conversation>[] },
  phone: OnThisPhone,
  marks: CopyMarks
): RestorePlan {
  const people = matchUp(file.people, phone.people, phone.takenIds, {
    prefix: 'p',
    says: personSays,
    name: (p) => p.name,
    instants: personInstants,
    same: samePerson,
    marked: (p) => ({ ...p, name: marks.name(p.name) }),
  });
  const known = new Set([...phone.people, ...people.add].map((p) => p.id));
  /** Where a link leads on this phone. One to someone who isn't in the file
   *  either (deleted before the backup) stays as it was. */
  const personHere = (id: string | null) => (id == null || known.has(id) ? id : people.idHere.get(id) ?? id);

  /** Both lead to someone, and not to the same person. */
  const aboutDifferentPeople = (a: Conversation, b: Conversation) => {
    const [one, other] = [personHere(a.personId), personHere(b.personId)];
    return one != null && other != null && one !== other && known.has(one) && known.has(other);
  };
  const conversations = matchUp(file.conversations, phone.conversations, phone.takenIds, {
    prefix: 'htc',
    says: conversationSays,
    name: (c) => c.personName,
    same: (here, saved) => sameConversation(here, saved) && !aboutDifferentPeople(here.record, saved.record),
    marked: (c) => ({ ...c, topic: marks.topic(c.topic) }),
  });

  const relink = new Map<string, string>();
  for (const c of phone.conversations) {
    const to = personHere(c.personId);
    if (to != null && to !== c.personId) relink.set(c.id, to);
  }

  return {
    addPeople: people.add,
    addConversations: conversations.add.map((c) => ({ ...c, personId: personHere(c.personId) })),
    relink,
    added: { people: people.added, conversations: conversations.added },
    alreadyHere: { people: people.alreadyHere, conversations: conversations.alreadyHere },
    keptBoth: { people: people.keptBoth, conversations: conversations.keptBoth },
  };
}
