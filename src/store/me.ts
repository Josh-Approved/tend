/**
 * The "Me" manual store — a single profile (not a list), so it persists as one
 * JSON blob in app_settings (which rides the same SQLite file + OS auto-backup as
 * everything else). React state updates synchronously; the save is fire-and-forget.
 *
 * Note the curried `create<State>()(...)` form — Zustand v5 requires it.
 */

import { create } from 'zustand';
import { type MeProfile, mergeMeProfile, readSavedMe } from '../data/me';
import { getAppSetting, setAppSetting } from '../storage/kv';
import { logEvent, logError, logWarn } from '../feedback/log';
import { QA_MODE } from '../qa/qaMode';
import { qaMeProfile } from '../qa/fixtures';

export const ME_KEY = 'me.profile';

interface MeState {
  profile: MeProfile;
  hydrated: boolean;
  /** The database couldn't be read, so a blank page doesn't mean no answers.
   *  Calling hydrate again tries once more. */
  loadFailed: boolean;
  hydrate: () => Promise<void>;
  setField: (key: string, value: string) => void;
  /** Fill in what's blank from a backup. Returns what was filled in, and what
   *  was left because it says something different here. */
  importProfile: (incoming: MeProfile) => { added: number; different: number };
}

function persist(profile: MeProfile): void {
  setAppSetting(ME_KEY, JSON.stringify(profile)).catch((err) => console.warn('me: failed to persist', err));
}

/** The saved answers. If they can't be made sense of the page starts blank, and
 *  what was saved is put aside first, because the next answer replaces it. */
async function readMe(raw: string): Promise<MeProfile> {
  try {
    return readSavedMe(JSON.parse(raw));
  } catch {
    logWarn('me', 'saved answers could not be read, put aside');
    await setAppSetting(`${ME_KEY}.unreadable`, raw);
    return {};
  }
}

export const useMeStore = create<MeState>()((set, get) => ({
  profile: {},
  hydrated: false,
  loadFailed: false,

  hydrate: async () => {
    try {
      const raw = await getAppSetting(ME_KEY);
      const loaded: MeProfile = raw ? await readMe(raw) : {};
      if (QA_MODE && Object.keys(loaded).length === 0) {
        const seeded = qaMeProfile();
        set({ profile: seeded, hydrated: true, loadFailed: false });
        persist(seeded);
      } else {
        set({ profile: loaded, hydrated: true, loadFailed: false });
      }
    } catch (err) {
      logError('me', err, { during: 'hydrate' });
      console.warn('me: failed to load', err);
      set({ hydrated: true, loadFailed: true });
    }
  },

  setField: (key, value) => {
    // Every answer is saved together, so one written before the rest have been
    // read would replace them.
    if (!get().hydrated || get().loadFailed) return;
    const profile = { ...get().profile, [key]: value };
    set({ profile });
    persist(profile);
  },

  importProfile: (incoming) => {
    const { profile, added, different } = mergeMeProfile(get().profile, incoming);
    if (added > 0) {
      set({ profile });
      persist(profile);
    }
    return { added, different };
  },
}));
