/**
 * People store — Zustand state with disk-backed persistence. React state updates
 * synchronously (UI feels instant); the SQLite save runs fire-and-forget. The
 * store is the in-memory source of truth; db.ts is durable backup. Scheduling-
 * relevant changes also re-sync local reminders (fire-and-forget, never blocking).
 *
 * Note the curried `create<State>()(...)` form — Zustand v5 requires it
 * (stack/zustand.md).
 */

import { create } from 'zustand';
import {
  type Person,
  type PreferenceKind,
  type InteractionKind,
  type PersonalityFramework,
  type Interaction,
  type ImportantDate,
  type Preference,
  makePerson,
  makePreference,
  makeImportantDate,
  makeInteraction,
  setPersonalityValue,
  withBirthday,
  withInteractions,
  isBirthday,
} from '../data/person';
import type { CadenceRule } from '../data/cadence';
import { putTombstone } from '../storage/kv';
import { dedupePeopleByName } from '../lib/contacts';
import { loadAllPeople, savePerson, deletePersonFromDb } from './db';
import { optInToReminders, syncAppReminders } from '../lib/reminderAdapter';
import { logEvent, logError } from '../feedback/log';
import { QA_MODE } from '../qa/qaMode';
import { qaPeople } from '../qa/fixtures';

interface PeopleState {
  people: Person[];
  hydrated: boolean;
  /** The database couldn't be read, so an empty list doesn't mean nobody. */
  loadFailed: boolean;
  hydrate: () => Promise<void>;

  createPerson: (name?: string) => string;
  getPerson: (id: string) => Person | undefined;
  renamePerson: (id: string, name: string) => void;
  setCadence: (id: string, cadenceDays: number | null, rule?: CadenceRule) => void;
  logContact: (id: string, kind?: InteractionKind, note?: string) => void;
  updateInteraction: (id: string, interactionId: string, patch: Partial<Omit<Interaction, 'id'>>) => void;
  removeInteraction: (id: string, interactionId: string) => void;
  setNotes: (id: string, notes: string) => void;
  setHowWeMet: (id: string, howWeMet: string) => void;
  addImportantDate: (id: string, label: string, month: number, day: number, year?: number) => void;
  updateImportantDate: (id: string, dateId: string, patch: Partial<Omit<ImportantDate, 'id'>>) => void;
  removeImportantDate: (id: string, dateId: string) => void;
  setBirthday: (id: string, month: number, day: number, year?: number) => void;
  addPreference: (id: string, kind: PreferenceKind, text: string) => void;
  updatePreference: (id: string, prefId: string, patch: Partial<Omit<Preference, 'id'>>) => void;
  removePreference: (id: string, prefId: string) => void;
  setPersonalityType: (id: string, framework: PersonalityFramework, value: string | null) => void;
  deletePerson: (id: string) => void;
  /** People picked from the phone's contacts. */
  importPeople: (incoming: Person[]) => number;
  /** People from a backup, already saved by ./restore. */
  showRestored: (restored: Person[]) => void;
}

function persist(person: Person): void {
  savePerson(person).catch((err) => console.warn('people: failed to persist', err));
}

export const usePeopleStore = create<PeopleState>()((set, get) => {
  function syncNotifications(): void {
    syncAppReminders(get().people).catch(() => {});
  }

  /** The explicit opt-in — the one path allowed to raise the OS dialog. */
  function optIn(): void {
    optInToReminders(get().people).catch(() => {});
  }

  function mutate(id: string, fn: (p: Person) => Person): void {
    let updated: Person | undefined;
    set((s) => ({
      people: s.people.map((p) => {
        if (p.id !== id) return p;
        updated = { ...fn(p), updatedAt: Date.now() };
        return updated;
      }),
    }));
    if (updated) persist(updated);
  }

  return {
    people: [],
    hydrated: false,
    loadFailed: false,

    hydrate: async () => {
      try {
        const loaded = await loadAllPeople();
        if (QA_MODE && loaded.length === 0) {
          set({ people: qaPeople(), hydrated: true, loadFailed: false });
        } else {
          // The count that answers "I opened it and everyone was gone".
          logEvent('people', 'hydrated', { people: loaded.length });
          set({ people: loaded, hydrated: true, loadFailed: false });
        }
      } catch (err) {
        logError('people', err, { during: 'hydrate' });
        console.warn('people: failed to load from disk', err);
        set({ hydrated: true, loadFailed: true });
      }
      syncNotifications();
    },

    createPerson: (name) => {
      const person = makePerson(name);
      set((s) => ({ people: [person, ...s.people] }));
      persist(person);
      return person.id;
    },

    getPerson: (id) => get().people.find((p) => p.id === id),

    // renamePerson / setHowWeMet / setNotes run on EVERY KEYSTROKE of a live
    // field, so they store exactly what was typed. Trimming here eats each space
    // the moment it's typed and the field can never hold two words (defect
    // tend-20261212-1). Screens trim when they display.
    renamePerson: (id, name) => {
      mutate(id, (p) => ({ ...p, name }));
    },

    setCadence: (id, cadenceDays, rule) => {
      mutate(id, ({ cadenceRule: _rule, cadenceSince: _since, ...p }) => ({
        ...p,
        cadenceDays,
        ...(cadenceDays != null ? { cadenceSince: Date.now() } : {}),
        ...(cadenceDays != null && rule ? { cadenceRule: rule } : {}),
      }));
      // Setting a cadence is the explicit opt-in: this is the only place that may
      // prompt for notification permission. Skip the prompt when clearing it.
      if (cadenceDays != null) optIn();
      else syncNotifications();
    },

    logContact: (id, kind = 'other', note) => {
      const entry = makeInteraction(kind, note);
      mutate(id, (p) => ({
        ...p,
        lastContactedAt: entry.at,
        interactions: [entry, ...p.interactions],
      }));
      syncNotifications();
    },

    updateInteraction: (id, interactionId, patch) => {
      mutate(id, (p) =>
        withInteractions(
          p,
          p.interactions.map((i) => {
            if (i.id !== interactionId) return i;
            const next = { ...i, ...patch };
            return { ...next, note: next.note?.trim() || undefined };
          })
        )
      );
      // Correcting the date moves when they're next due.
      syncNotifications();
    },

    removeInteraction: (id, interactionId) => {
      mutate(id, (p) => withInteractions(p, p.interactions.filter((i) => i.id !== interactionId)));
      syncNotifications();
    },

    setNotes: (id, notes) => {
      mutate(id, (p) => ({ ...p, notes }));
    },

    setHowWeMet: (id, howWeMet) => {
      mutate(id, (p) => ({ ...p, howWeMet: howWeMet || undefined }));
    },

    addImportantDate: (id, label, month, day, year) => {
      mutate(id, (p) => ({
        ...p,
        importantDates: [...p.importantDates, makeImportantDate(label, month, day, year)],
      }));
      // Saving a date IS the point of value — the one moment it's fair to ask
      // for notification permission (and the opt-in only asks if the date
      // actually produces a reminder).
      optIn();
    },

    updateImportantDate: (id, dateId, patch) => {
      mutate(id, (p) => {
        const importantDates = p.importantDates.map((d) => {
          if (d.id !== dateId) return d;
          const next = { ...d, ...patch };
          return { ...next, label: next.label.trim() || d.label };
        });
        // Renaming a date to "Birthday" makes it THE birthday: there's only one.
        const edited = importantDates.find((d) => d.id === dateId);
        return {
          ...p,
          importantDates:
            edited && isBirthday(edited)
              ? importantDates.filter((d) => d.id === dateId || !isBirthday(d))
              : importantDates,
        };
      });
      // Choosing when to be reminded is asking to be reminded.
      optIn();
    },

    removeImportantDate: (id, dateId) => {
      mutate(id, (p) => ({ ...p, importantDates: p.importantDates.filter((d) => d.id !== dateId) }));
      syncNotifications();
    },

    setBirthday: (id, month, day, year) => {
      mutate(id, (p) => ({ ...p, importantDates: withBirthday(p.importantDates, month, day, year) }));
      // Same point-of-value opt-in as addImportantDate — saving a birthday is
      // the user asking to be reminded of it.
      optIn();
    },

    addPreference: (id, kind, text) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      mutate(id, (p) => ({ ...p, preferences: [...p.preferences, makePreference(kind, trimmed)] }));
    },

    updatePreference: (id, prefId, patch) => {
      mutate(id, (p) => ({
        ...p,
        preferences: p.preferences.map((pr) => {
          if (pr.id !== prefId) return pr;
          const next = { ...pr, ...patch };
          return { ...next, text: next.text.trim() || pr.text };
        }),
      }));
    },

    removePreference: (id, prefId) => {
      mutate(id, (p) => ({ ...p, preferences: p.preferences.filter((pr) => pr.id !== prefId) }));
    },

    setPersonalityType: (id, framework, value) => {
      mutate(id, (p) => ({ ...p, personalityTypes: setPersonalityValue(p.personalityTypes, framework, value) }));
    },

    deletePerson: (id) => {
      set((s) => ({ people: s.people.filter((p) => p.id !== id) }));
      deletePersonFromDb(id).catch((err) => console.warn('people: failed to delete', err));
      putTombstone(id, Date.now()).catch(() => {});
      syncNotifications();
    },

    importPeople: (incoming) => {
      // Skip names we already have, so picking someone from contacts who is
      // already tracked never doubles them. Contacts only: a backup can hold two
      // people with one name, and goes through ./restore instead. Return the
      // count ACTUALLY added so the UI can speak the truth.
      const toAdd = dedupePeopleByName(get().people, incoming);
      if (toAdd.length === 0) return 0;
      set((s) => ({ people: [...toAdd, ...s.people] }));
      for (const p of toAdd) persist(p);
      // An import that brings in birthdays/anniversaries is the same point of
      // value as typing one in — but only then. A plain name-only import never
      // raises the permission dialog.
      const broughtDates = toAdd.some((p) => p.importantDates.length > 0);
      if (broughtDates) optIn();
      else syncNotifications();
      return toAdd.length;
    },

    showRestored: (restored) => {
      set((s) => {
        const here = new Set(s.people.map((p) => p.id));
        return { people: [...restored.filter((p) => !here.has(p.id)), ...s.people] };
      });
      // On a new phone nothing has asked to send notifications yet, so without
      // the question every reminder in the backup would come back silent. The
      // scheduler only asks when there is a reminder to arm.
      if (restored.some((p) => p.cadenceDays != null || p.importantDates.length > 0)) optIn();
      else syncNotifications();
    },
  };
});
