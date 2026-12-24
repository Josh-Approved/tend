import fc from 'fast-check';
import { planRestore, savedId, type OnThisPhone, type RestorePlan, type Saved } from '../restore';
import {
  makeImportantDate,
  makeInteraction,
  makePerson,
  makePreference,
  readSavedPerson,
  sanitizeImportedPerson,
  type Person,
} from '../person';
import {
  makeConversation,
  readSavedConversation,
  sanitizeImportedConversation,
  type Conversation,
} from '../conversation';

const marks = { name: (n: string) => `${n} [b]`, topic: (x: string) => `[b] ${x}` };
const phone = (people: Person[] = [], conversations: Conversation[] = [], unreadable: string[] = []): OnThisPhone => ({
  people,
  conversations,
  takenIds: new Set([...people, ...conversations].map((r) => r.id).concat(unreadable)),
});
/** What a file says after a trip through JSON and the readers. */
const inFile = (people: Person[], conversations: Conversation[] = []) => {
  const raw = JSON.parse(JSON.stringify({ people, conversations }));
  return {
    people: raw.people.map((p: Person) => ({ id: savedId(p.id), record: sanitizeImportedPerson(p)! })) as Saved<Person>[],
    conversations: raw.conversations.map((c: Conversation) => ({
      id: savedId(c.id),
      record: sanitizeImportedConversation(c)!,
    })) as Saved<Conversation>[],
  };
};
/** The phone after a plan is carried out. */
const after = (before: OnThisPhone, plan: RestorePlan): OnThisPhone =>
  phone(
    [...plan.addPeople, ...before.people],
    [
      ...plan.addConversations,
      ...before.conversations.map((c) => (plan.relink.has(c.id) ? { ...c, personId: plan.relink.get(c.id)! } : c)),
    ],
    [...before.takenIds]
  );
const person = (name: string, more: Partial<Person> = {}): Person => ({ ...makePerson(name), ...more });
const talk = (more: Partial<Conversation> = {}): Conversation => ({ ...makeConversation(), ...more });
const none = { people: 0, conversations: 0 };

/** The same person under a different id, everything else the same. */
const reminted = (p: Person): Person => ({ ...p, id: makePerson().id, createdAt: p.createdAt + 1, updatedAt: p.updatedAt + 1 });

describe('who is the same person', () => {
  it('keeps the id in the file when it is free, and recognises it next time', () => {
    const sarahs = [person('Sarah'), person('Sarah'), person('')];
    const first = planRestore(inFile(sarahs), phone(), marks);
    expect(first.addPeople.map((p) => p.id)).toEqual(sarahs.map((p) => p.id));
    expect(first.added.people).toBe(3);
    const second = planRestore(inFile(sarahs), after(phone(), first), marks);
    expect(second.addPeople).toEqual([]);
    expect(second.alreadyHere.people).toBe(3);
  });

  it('never matches, or marks, on a name alone', () => {
    const plan = planRestore(
      inFile([person('Sarah', { cadenceDays: 7, personalityTypes: [{ framework: 'enneagram', value: '4' }] })]),
      phone([person('Sarah', { cadenceDays: 7, personalityTypes: [{ framework: 'enneagram', value: '4' }] })]),
      marks
    );
    expect(plan.addPeople.map((p) => p.name)).toEqual(['Sarah']);
  });

  it('does not take a day picked by hand for proof', () => {
    const at = new Date(2026, 4, 1, 12).getTime();
    const here = person('Sarah', { notes: 'work', lastContactedAt: at, interactions: [makeInteraction('call', '', at)] });
    const saved = person('Sarah', { notes: 'school', lastContactedAt: at, interactions: [makeInteraction('call', '', at)] });
    expect(planRestore(inFile([saved]), phone([here]), marks).added.people).toBe(1);
  });

  it('recognises someone who has a different id here, by a catch-up', () => {
    const at = 1_780_000_000_123;
    const saved = person('Sarah', { lastContactedAt: at, interactions: [makeInteraction('call', 'hi', at)] });
    const here = { ...reminted(saved), notes: 'added later' };
    const plan = planRestore(inFile([saved]), phone([here]), marks);
    expect(plan.addPeople).toEqual([]);
    expect(plan.alreadyHere.people).toBe(1);
  });

  it('or by everything written about them being the same', () => {
    const saved = person('Sarah', { notes: 'school', preferences: [makePreference('gift', 'Clay')] });
    expect(planRestore(inFile([saved]), phone([reminted(saved)]), marks).addPeople).toEqual([]);
  });

  it('lets one person here stand for one in the file, not two', () => {
    const saved = person('Sarah', { notes: 'same' });
    const twin = person('Sarah', { notes: 'same' });
    const plan = planRestore(inFile([saved, twin]), phone([reminted(saved)]), marks);
    expect(plan.addPeople.map((p) => p.id)).toEqual([twin.id]);
  });

  it('does not match someone here whose own id is in the file', () => {
    const at = 1_780_000_000_123;
    const one = person('Sarah', { lastContactedAt: at, notes: 'one' });
    const two = person('Sarah', { lastContactedAt: at, notes: 'two' });
    const plan = planRestore(inFile([two, one]), phone([one]), marks);
    expect(plan.addPeople.map((p) => p.notes)).toEqual(['two']);
  });
});

describe('not the same as in the backup', () => {
  const saved = person('Sarah', {
    notes: 'moving in May',
    cadenceDays: 30,
    preferences: [makePreference('gift', 'Clay')],
    importantDates: [makeImportantDate('Birthday', 3, 14)],
    lastContactedAt: 1_780_000_000_123,
    interactions: [makeInteraction('call', 'hi', 1_780_000_000_123)],
  });
  const outcome = (here: Person) => planRestore(inFile([saved]), phone([here]), marks);

  it.each<[string, Partial<Person>]>([
    ['the name', { name: 'Sara' }],
    ['the notes', { notes: 'moved' }],
    ['notes cleared', { notes: '' }],
    ['how often', { cadenceDays: 7 }],
    ['reminder off', { cadenceDays: null }],
    ['a gift removed', { preferences: [] }],
    ['a birthday moved', { importantDates: [makeImportantDate('Birthday', 3, 15)] }],
    ['a date reminder set', { importantDates: [{ ...makeImportantDate('Birthday', 3, 14), reminder: 'off' }] }],
    ['a catch-up removed', { interactions: [], lastContactedAt: null }],
    ['in touch more recently in the backup', { lastContactedAt: 1_770_000_000_123 }],
  ])('keeps both: %s', (_what, change) => {
    const here = { ...saved, ...change };
    const plan = outcome(here);
    expect(plan.keptBoth.people).toBe(1);
    expect(plan.added).toEqual(none);
    expect(plan.addPeople).toHaveLength(1);
    expect(plan.addPeople[0]).toMatchObject({ name: 'Sarah [b]', notes: saved.notes, cadenceDays: 30 });
    expect(plan.addPeople[0].id).not.toBe(saved.id);

    // And only once, even if the copy has been renamed and rewritten by then.
    const tidied = after(phone([here]), plan);
    tidied.people = tidied.people.map((p) => (p.id === saved.id ? p : { ...p, name: 'Sarah Old', notes: '' }));
    expect(planRestore(inFile([saved]), tidied, marks)).toMatchObject({ addPeople: [], alreadyHere: { people: 1 } });
  });

  it.each<[string, Partial<Person>]>([
    ['another catch-up', { lastContactedAt: 1_790_000_000_001, interactions: [...saved.interactions, makeInteraction('text')] }],
    ['another gift', { preferences: [makePreference('gift', 'Tulips'), ...saved.preferences] }],
    ['how we met filled in', { howWeMet: 'School' }],
    ['the order', { importantDates: [makeImportantDate('Name day', 1, 1), ...saved.importantDates] }],
  ])('adds nothing when the one here has only gained: %s', (_what, change) => {
    const plan = outcome({ ...saved, ...change });
    expect(plan.addPeople).toEqual([]);
    expect(plan.alreadyHere.people).toBe(1);
  });

  it('goes on giving conversations to the one here, not to the copy', () => {
    const here = { ...reminted(saved), notes: 'now' };
    const file = inFile([saved], [talk({ personId: saved.id, personName: 'Sarah', topic: 'x' })]);
    const now = after(phone([here]), planRestore(file, phone([here]), marks));
    const emptied = { ...now, conversations: [] };
    expect(planRestore(file, emptied, marks).addConversations).toMatchObject([{ personId: here.id }]);
  });

  it('two different backups of one person can each leave a copy', () => {
    const here = { ...saved, notes: 'now' };
    const once = after(phone([here]), outcome(here));
    const older = { ...saved, notes: 'long ago' };
    expect(planRestore(inFile([older]), once, marks).keptBoth.people).toBe(1);
  });
});

describe('conversations', () => {
  const sarah = person('Sarah', { notes: 'x', lastContactedAt: 1_780_000_000_123 });

  it('goes to the person here, when they were imported under a new id', () => {
    const here = reminted(sarah);
    const saved = talk({ personId: sarah.id, personName: 'Sarah', topic: 'the wedding' });
    const plan = planRestore(inFile([sarah], [saved]), phone([here]), marks);
    expect(plan.addConversations).toMatchObject([{ id: saved.id, personId: here.id }]);
  });

  it('gives a conversation already here back to its person', () => {
    const here = reminted(sarah);
    const saved = talk({ personId: sarah.id, personName: 'Sarah', topic: 'the wedding' });
    const lost = { ...saved, id: 'htc-other-id' }; // still names the id in the file
    const plan = planRestore(inFile([sarah], [saved]), phone([here], [lost]), marks);
    expect(plan.addConversations).toEqual([]);
    expect([...plan.relink]).toEqual([[lost.id, here.id]]);
  });

  it('never moves one that already belongs to someone', () => {
    const other = person('Ben');
    const mine = talk({ personId: other.id, personName: 'Ben', topic: 'x' });
    expect(planRestore(inFile([sarah], [mine]), phone([other], [mine]), marks).relink.size).toBe(0);
  });

  it('leaves a link to someone who is nowhere as it was', () => {
    const saved = talk({ personId: 'pgone', personName: 'Ann', topic: 'x' });
    expect(planRestore(inFile([], [saved]), phone(), marks).addConversations[0].personId).toBe('pgone');
  });

  it('keeps two that have no words in them, and takes neither for the other', () => {
    const saved = talk({ personName: 'Sarah' });
    const plan = planRestore(inFile([], [saved]), phone([], [talk({ personName: 'Sarah' })]), marks);
    expect(plan.added.conversations).toBe(1);
  });

  it('keeps both when it was rewritten, with the mark first', () => {
    const saved = talk({ personId: sarah.id, personName: 'Sarah', topic: 'the wedding' });
    const plan = planRestore(inFile([sarah], [saved]), phone([sarah], [{ ...saved, topic: 'rewritten' }]), marks);
    expect(plan.addConversations).toMatchObject([{ topic: '[b] the wedding', personId: sarah.id }]);
    expect(plan.keptBoth.conversations).toBe(1);
  });

  describe('about two people with the same name', () => {
    const sister = person('Sarah', { notes: 'my sister' });
    const colleague = person('Sarah', { notes: 'from work' });
    const about = (p: Person, more: Partial<Conversation> = {}) =>
      talk({ personId: p.id, personName: p.name, topic: 'Money', ...more });

    it('is never taken for the one about the other', () => {
      const here = about(colleague);
      const saved = about(sister);
      const before = phone([colleague], [here]);
      const file = inFile([sister], [saved]);
      const plan = planRestore(file, before, marks);
      expect(plan.addConversations).toEqual([expect.objectContaining({ id: saved.id, personId: sister.id })]);
      expect(plan.added).toEqual({ people: 1, conversations: 1 });

      const now = after(before, plan);
      expect(now.conversations.map((c) => c.personId).sort()).toEqual([sister.id, colleague.id].sort());
      const again = planRestore(file, now, marks);
      expect([again.addPeople, again.addConversations]).toEqual([[], []]);
      expect(again.alreadyHere).toEqual({ people: 1, conversations: 1 });
    });

    it('nor when both people are already here', () => {
      const before = phone([colleague, sister], [about(colleague)]);
      expect(planRestore(inFile([sister], [about(sister)]), before, marks).added.conversations).toBe(1);
      // Nor when the one in the file has a different id here.
      const renamed = phone([colleague, reminted(sister)], [about(colleague)]);
      expect(planRestore(inFile([sister], [about(sister)]), renamed, marks).added.conversations).toBe(1);
    });

    it('is still recognised when its person, or it, has a different id here', () => {
      const here = reminted(sister);
      for (const personId of [here.id, sister.id, null]) {
        const before = phone([here, colleague], [about(sister, { personId })]);
        const plan = planRestore(inFile([sister], [about(sister)]), before, marks);
        expect([plan.addPeople, plan.addConversations]).toEqual([[], []]);
        expect(plan.alreadyHere).toEqual({ people: 1, conversations: 1 });
      }
    });

    it('and when the person it was about is no longer anywhere', () => {
      const gone = person('Sarah');
      for (const [here, saved] of [[gone, gone], [gone, sister], [sister, gone]]) {
        const before = phone([sister], [about(here)]);
        expect(planRestore(inFile([sister], [about(saved)]), before, marks).addConversations).toEqual([]);
      }
    });
  });
});

describe('ids', () => {
  it('uses another id when the one in the file is taken by a record that cannot be read', () => {
    const saved = person('Ben', { notes: 'pool' });
    const before = phone([], [], [saved.id]);
    const plan = planRestore(inFile([saved]), before, marks);
    expect(plan.addPeople).toHaveLength(1);
    expect(plan.addPeople[0].name).toBe('Ben'); // there is only one to see
    expect(plan.addPeople[0].id).not.toBe(saved.id);
    expect(planRestore(inFile([saved]), after(before, plan), marks).addPeople).toEqual([]);
  });

  it('settles down even when the copy cannot be read either', () => {
    const saved = person('Ben', { notes: 'pool' });
    const first = planRestore(inFile([saved]), phone([], [], [saved.id]), marks).addPeople[0].id;
    const before = phone([], [], [saved.id, first]);
    const plan = planRestore(inFile([saved]), before, marks);
    expect(planRestore(inFile([saved]), after(before, plan), marks).addPeople).toEqual([]);
  });

  it('keeps everyone when ids are missing, odd or repeated, and only once', () => {
    const people = [person('A', { notes: '1' }), person('A', { notes: '1' }), person('B', { id: 'p1' }), person('C', { id: 'p1' })];
    const file = inFile(people);
    file.people[0].id = null;
    file.people[1].id = null;
    const plan = planRestore(file, phone(), marks);
    expect(plan.addPeople.map((p) => p.name)).toEqual(['A', 'A', 'B', 'C']);
    expect(new Set(plan.addPeople.map((p) => p.id)).size).toBe(4);
    expect(planRestore(file, after(phone(), plan), marks).addPeople).toEqual([]);
  });

  it.each([null, undefined, 7, '', {}])('is missing when it is %p', (id) => {
    expect(savedId(id)).toBeNull();
  });
  it.each(['a b', ' a ', 'é~1', "x' OR 1", 'x'.repeat(500), '__proto__'])('is kept exactly as it is: %p', (id) => {
    const plan = planRestore(inFile([person('A', { id })]), phone(), marks);
    expect(plan.addPeople.map((p) => p.id)).toEqual([id]);
    expect(planRestore(inFile([person('A', { id })]), after(phone(), plan), marks).addPeople).toEqual([]);
  });
  it('are made up quickly for a great many records without one', () => {
    const file = inFile([person('A')]);
    file.people = Array.from({ length: 20_000 }, () => ({ id: null, record: file.people[0].record }));
    const plan = planRestore(file, phone(), marks);
    expect(new Set(plan.addPeople.map((p) => p.id)).size).toBe(20_000);
    expect(planRestore(file, after(phone(), plan), marks).addPeople).toEqual([]);
  });
  it('that share a beginning are still two people', () => {
    const [one, two] = ['a~1', 'a~2'].map((id) => person('Sarah', { id, notes: 'then' }));
    const here = [one, two].map((p) => ({ ...p, notes: 'now' }));
    const plan = planRestore(inFile([one, two]), phone(here), marks);
    expect(plan.keptBoth.people).toBe(2);
    expect(planRestore(inFile([one]), after(phone(here), planRestore(inFile([two]), phone(here), marks)), marks).keptBoth.people).toBe(1);
  });
});

// ---------- Whatever anyone has written ----------

const text = fc.oneof(fc.constant(''), fc.constantFrom('Sarah', 'Sarah ', 'Ben', 'x'), fc.string({ maxLength: 12 }));
const time = fc.oneof(
  fc.constantFrom(1_780_000_000_123, 1_780_000_000_456, 1_780_000_000_000),
  fc.integer({ min: 1_500_000_000_000, max: 1_900_000_000_000 })
);
const anyPerson: fc.Arbitrary<Person> = fc
  .record({
    name: text,
    notes: text,
    howWeMet: fc.option(text.filter((s) => s.trim() !== ''), { nil: undefined }),
    cadenceDays: fc.option(fc.integer({ min: 1, max: 400 }), { nil: null }),
    lastContactedAt: fc.option(time, { nil: null }),
    dates: fc.array(fc.tuple(text, fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 31 })), { maxLength: 3 }),
    prefs: fc.array(fc.tuple(fc.constantFrom('like' as const, 'dislike' as const, 'gift' as const), text), { maxLength: 3 }),
    talks: fc.array(fc.tuple(fc.constantFrom('call' as const, 'text' as const, 'other' as const), text, time), { maxLength: 3 }),
  })
  .map(({ dates, prefs, talks, ...rest }) => ({
    ...makePerson(),
    ...rest,
    importantDates: dates.map(([l, m, d]) => makeImportantDate(l, m, d)),
    preferences: prefs.map(([k, x]) => makePreference(k, x)),
    interactions: talks.map(([k, n, at]) => makeInteraction(k, n, at)),
  }));
const anyTalk: fc.Arbitrary<Conversation> = fc
  .record({ personName: text, topic: text, story: text, had: fc.boolean(), at: time })
  .map(({ had, at, ...rest }) => ({ ...talk(rest), status: had ? 'had' : 'open', hadAt: had ? at : null }));

const world = fc.record({
  file: fc.array(anyPerson, { maxLength: 5 }),
  talks: fc.array(anyTalk, { maxLength: 4 }),
  mine: fc.array(anyPerson, { maxLength: 4 }),
  keep: fc.array(fc.constantFrom('same', 'edited', 'reminted', 'gone'), { minLength: 5, maxLength: 5 }),
});
type World = typeof world extends fc.Arbitrary<infer W> ? W : never;
const build = ({ file, talks, mine, keep }: World) => {
  const conversations = talks.map((c, i) => (file.length && i % 2 ? { ...c, personId: file[i % file.length].id } : c));
  const here = file.flatMap((p, i) =>
    keep[i] === 'gone' ? [] : [keep[i] === 'edited' ? { ...p, notes: 'rewritten' } : keep[i] === 'reminted' ? reminted(p) : p]
  );
  return { file: inFile(file, conversations), before: phone([...mine, ...here]) };
};

describe('for any backup and any phone', () => {
  const facts = (p: Person) =>
    JSON.stringify([p.notes.trim(), p.cadenceDays, p.importantDates.length, p.preferences.map((x) => x.text), p.interactions.map((i) => i.at)]);

  it('nothing already here changes, everyone in the file is accounted for, and twice is the same as once', () => {
    fc.assert(
      fc.property(world, (w) => {
        const { file, before } = build(w);
        const snapshot = JSON.stringify([before.people, before.conversations]);
        const plan = planRestore(file, before, marks);
        expect(JSON.stringify([before.people, before.conversations])).toBe(snapshot);
        for (const p of plan.addPeople) expect(before.takenIds.has(p.id)).toBe(false);
        const { added, alreadyHere, keptBoth } = plan;
        expect(added.people + alreadyHere.people + keptBoth.people).toBe(file.people.length);
        expect(added.conversations + alreadyHere.conversations + keptBoth.conversations).toBe(file.conversations.length);

        const now = after(before, plan);
        const ids = [...now.people, ...now.conversations].map((r) => r.id);
        expect(new Set(ids).size).toBe(ids.length);
        // Someone in the file is here with at least everything the file says.
        for (const { record } of file.people) {
          const has = now.people.some(
            (p) =>
              (!record.notes.trim() || p.notes.trim() === record.notes.trim()) &&
              record.interactions.every((i) => p.interactions.some((x) => x.at === i.at)) &&
              record.preferences.every((i) => p.preferences.some((x) => x.text === i.text))
          );
          if (!has) throw new Error(`lost ${facts(record)}`);
        }
        // Every conversation tied to someone in the file is tied to someone here.
        const known = new Set(now.people.map((p) => p.id));
        for (const c of plan.addConversations) if (c.personId) expect(known.has(c.personId)).toBe(true);

        const again = planRestore(file, now, marks);
        expect([again.addPeople, again.addConversations, again.relink.size]).toEqual([[], [], 0]);
      }),
      { numRuns: 400 }
    );
  });
});

describe('nothing written is cut or left out', () => {
  const long = 'x'.repeat(200_000);
  const everything: Person = {
    ...person(long, { notes: long, howWeMet: long, cadenceDays: 0.5, lastContactedAt: -1, cadenceSince: 0, createdAt: 0, updatedAt: 9e14 }),
    importantDates: [{ id: 'd', label: ` ${long} `, month: 13, day: 0, year: 1.5 }, ...Array.from({ length: 6000 }, () => makeImportantDate('a', 2, 31))],
    preferences: [{ id: 'x y', kind: 'gift', text: ` ${long}\n` }],
    personalityTypes: [{ framework: 'enneagram', value: long }],
    interactions: Array.from({ length: 6000 }, (_, i) => ({ id: `i${i}`, kind: 'call', note: ' hi ', at: i })),
  };
  const words: Conversation = talk({ personName: ` ${long}`, topic: long, story: long, reflection: long, flavorFields: { sorryFor: long, '': '' }, hadAt: 0, status: 'had', createdAt: -5, updatedAt: 0 });

  it('from a file', () => {
    const onLost = jest.fn();
    const p = sanitizeImportedPerson(JSON.parse(JSON.stringify(everything)), onLost)!;
    const ids = (x: Person) => ({ ...x, id: '', importantDates: x.importantDates.map((d) => ({ ...d, id: '' })), preferences: x.preferences.map((d) => ({ ...d, id: '' })), interactions: x.interactions.map((d) => ({ ...d, id: '' })) });
    expect(ids(p)).toEqual(ids(everything));
    expect({ ...sanitizeImportedConversation(JSON.parse(JSON.stringify(words)), onLost)!, id: '' }).toEqual({ ...words, id: '' });
    expect(onLost).not.toHaveBeenCalled();
  });

  it('from this phone, down to the last id', () => {
    expect(readSavedPerson(everything)).toEqual(everything);
    expect(readSavedConversation(words)).toEqual(words);
  });

  it('and what has to be left out of a file is always reported', () => {
    const lost = (record: object, read: typeof sanitizeImportedPerson | typeof sanitizeImportedConversation) => {
      const onLost = jest.fn();
      read(record, onLost);
      return onLost.mock.calls.length > 0;
    };
    const good = { ...makePerson('A'), cadenceDays: 7 };
    expect(lost(good, sanitizeImportedPerson)).toBe(false);
    const bad: Record<string, unknown[]> = {
      cadenceDays: ['x', 1e300, {}],
      cadenceRule: ['x', { every: 0, unit: 'day' }],
      cadenceSince: ['x', 1e300],
      lastContactedAt: ['x', 1e300],
      createdAt: ['x'],
      updatedAt: [[]],
      notes: [5, {}],
      howWeMet: [5],
      importantDates: ['x', {}, [null], [{ label: 'x', month: 'x', day: 1 }], [{ label: 'x', month: 1e300, day: 1 }], [{ label: 5, month: 1, day: 1 }], [{ label: 'x', month: 1, day: 1, year: 'x' }], [{ label: 'x', month: 1, day: 1, reminder: 'x' }]],
      preferences: ['x', [7], [{ kind: 'gift' }], [{ kind: 'x', text: 'y' }]],
      personalityTypes: ['x', [7], [{ framework: 'x', value: 'y' }], [{ framework: 'enneagram', value: '4' }, { framework: 'enneagram', value: '5' }]],
      interactions: ['x', [7], [{ at: 'x' }], [{ at: 1, kind: 'x' }], [{ at: 1, kind: 'call', note: 5 }]],
    };
    for (const [key, values] of Object.entries(bad))
      for (const value of values) expect([key, value, lost({ ...good, [key]: value }, sanitizeImportedPerson)]).toEqual([key, value, true]);

    const fine = talk({ topic: 'x' });
    expect(lost(fine, sanitizeImportedConversation)).toBe(false);
    const worse = { personId: 5, personName: 5, flavor: 'x', story: 5, impact: {}, hope: 5, reflection: 5, status: 'x', createdAt: 'x', updatedAt: 'x', hadAt: 'x', flavorFields: 'x' };
    for (const [key, value] of [...Object.entries(worse), ['flavorFields', { a: 5 }] as const])
      expect([key, lost({ ...fine, [key]: value }, sanitizeImportedConversation)]).toEqual([key, true]);
  });
});

describe('reading saved records', () => {
  it('gives back exactly what the app saved', () => {
    fc.assert(
      fc.property(anyPerson, anyTalk, (p, c) => {
        expect(readSavedPerson(JSON.parse(JSON.stringify(p)))).toEqual(JSON.parse(JSON.stringify(p)));
        expect(readSavedConversation(JSON.parse(JSON.stringify(c)))).toEqual(JSON.parse(JSON.stringify(c)));
      })
    );
  });

  it('never throws, whatever it is given', () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), (a, b) => {
        for (const read of [sanitizeImportedPerson, readSavedPerson, sanitizeImportedConversation, readSavedConversation] as ((
          raw: never
        ) => unknown)[]) {
          if (a && typeof a === 'object') read(a as never);
          read({ id: 'p1', name: 'A', topic: 'x', importantDates: [a], preferences: [b], personalityTypes: a, interactions: [b], flavorFields: a, cadenceDays: b, cadenceRule: a, lastContactedAt: b, hadAt: a } as never);
        }
      })
    );
  });
});
