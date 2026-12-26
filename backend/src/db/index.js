// Uses Node's built-in node:sqlite (stable, no flag needed, since Node
// v22.13.0 / v23.4.0) instead of better-sqlite3. This removes a native
// (node-gyp) build step entirely — no Visual Studio / Xcode / build-essential
// needed on any platform, which is what used to make a fresh `npm install`
// fail on machines without a C++ toolchain. The wrapper below gives back a
// `db.prepare(sql).all/get/run(...)` surface and a `db.transaction(fn)`
// helper, matching the shape the rest of the codebase already expects.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'krikbuzz.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const raw = new DatabaseSync(DB_PATH);
raw.exec('PRAGMA journal_mode = WAL');
raw.exec('PRAGMA foreign_keys = ON');

const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
raw.exec(schema);

// Safe column migration for existing SQLite databases created before fielder was added
try {
  raw.exec('ALTER TABLE balls ADD COLUMN fielder TEXT');
} catch {
  // Column already exists
}

// Thin wrapper so the rest of the app can keep calling db.prepare(...).all()
// / .get() / .run() and db.transaction(fn) exactly as it did with
// better-sqlite3 — only this file knows which SQLite binding is underneath.
export const db = {
  prepare(sql) {
    const stmt = raw.prepare(sql);
    return {
      all: (...args) => stmt.all(...args),
      get: (...args) => stmt.get(...args),
      run: (...args) => stmt.run(...args),
    };
  },
  exec(sql) {
    return raw.exec(sql);
  },
  transaction(fn) {
    return (...args) => {
      raw.exec('BEGIN');
      try {
        const result = fn(...args);
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    };
  },
};

export default db;
