/**
 * expo-sqlite for tests, over Node's own SQLite. The app's real SQL runs, so a
 * test sees what is really on disk, and "close the app and open it again" is
 * real too: clear the stores, then hydrate.
 *
 *   jest.mock('expo-sqlite', () => require('<rel>/qa/testing/sqlite.cjs'));
 *   beforeEach(() => require('<rel>/qa/testing/sqlite.cjs').wipe());
 */
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

const raw = new DatabaseSync(':memory:');
/** Tests set this to make matching statements fail: (sql) => boolean. */
const faults = { fail: null };

const values = (args) => {
  const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  return list.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
};

const db = {
  execAsync: async (sql) => {
    raw.exec(sql);
  },
  runAsync: async (sql, ...args) => {
    if (faults.fail && faults.fail(sql)) throw new Error('disk full');
    return raw.prepare(sql).run(...values(args));
  },
  getAllAsync: async (sql, ...args) => raw.prepare(sql).all(...values(args)).map((r) => ({ ...r })),
  getFirstAsync: async (sql, ...args) => {
    if (faults.fail && faults.fail(sql)) throw new Error('disk error');
    const row = raw.prepare(sql).get(...values(args));
    return row ? { ...row } : null;
  },
  withTransactionAsync: async (task) => {
    raw.exec('BEGIN');
    try {
      await task();
      raw.exec('COMMIT');
    } catch (err) {
      raw.exec('ROLLBACK');
      throw err;
    }
  },
};

/** A brand new phone: every table empty. */
function wipe() {
  faults.fail = null;
  const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  for (const { name } of tables) raw.exec(`DELETE FROM ${name}`);
}

module.exports = { __esModule: true, openDatabaseAsync: async () => db, raw, wipe, faults };
