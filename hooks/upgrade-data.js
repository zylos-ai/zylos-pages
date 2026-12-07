import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DATA_DIR } from '../src/lib/config.js';
import { tableExists } from '../src/db/pages-db.js';

const CONFIG = 'config.json';
const DATABASE = 'pages.db';
const ATTACHMENTS = 'attachments';
const STATE_ARCHIVE = 'migration-archive/artifact-state-orphans-v1.json';
const OPTIONAL_MIGRATION_PATHS = [ATTACHMENTS, STATE_ARCHIVE];
const BACKUP_DIR = path.join(DATA_DIR, '.upgrade-backup');
const MANIFEST = 'manifest.json';

function existsAs(target, kind = 'file') {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return false;
  if (kind === 'directory' ? !stat.isDirectory() : !stat.isFile()) {
    throw new Error(`Expected ${kind} at ${target}`);
  }
  return true;
}

function copyEntry(from, to, entry) {
  const source = path.join(from, entry);
  const destination = path.join(to, entry);
  const directory = entry === ATTACHMENTS;
  if (!existsAs(source, directory ? 'directory' : 'file')) return false;
  fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
  fs.cpSync(source, destination, { recursive: directory, errorOnExist: true, force: false, verbatimSymlinks: true });
  return true;
}

function hasPendingMigration(db, table) {
  return tableExists(db, `${table}_by_uri`)
    || db.pragma(`table_info(${table})`).some(column => column.name === 'artifact');
}

export async function snapshotUpgradeData() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const work = fs.mkdtempSync(path.join(DATA_DIR, '.upgrade-snapshot-'));
  const snapshot = path.join(work, 'snapshot');
  try {
    fs.mkdirSync(snapshot, { mode: 0o700 });
    const entries = { [CONFIG]: copyEntry(DATA_DIR, snapshot, CONFIG), [DATABASE]: false };
    const dbPath = path.join(DATA_DIR, DATABASE);
    if (existsAs(dbPath)) {
      const originalMode = fs.statSync(dbPath).mode & 0o7777;
      const source = new Database(dbPath, { readonly: true, fileMustExist: true });
      const destination = path.join(snapshot, DATABASE);
      try {
        // SQLite's backup API reads committed pages from both the DB and WAL.
        await source.backup(destination);
      } finally {
        source.close();
      }
      const saved = new Database(destination, { fileMustExist: true });
      try {
        // Store a standalone DB that can be restored without a journal.
        if (saved.pragma('journal_mode = DELETE', { simple: true }) !== 'delete') {
          throw new Error('Could not make the Pages snapshot standalone');
        }
        for (const [table, entry] of [
          ['artifact_attachments', ATTACHMENTS],
          ['artifact_state', STATE_ARCHIVE],
        ]) {
          if (hasPendingMigration(saved, table)) {
            entries[entry] = copyEntry(DATA_DIR, snapshot, entry);
          }
        }
      } finally {
        saved.close();
      }
      fs.chmodSync(destination, originalMode);
      entries[DATABASE] = true;
    }
    fs.writeFileSync(path.join(snapshot, MANIFEST), JSON.stringify(entries), { mode: 0o600 });

    // Publish only a completed snapshot. Core serializes component upgrades.
    if (existsAs(BACKUP_DIR, 'directory')) {
      fs.renameSync(BACKUP_DIR, path.join(work, 'previous'));
    }
    fs.renameSync(snapshot, BACKUP_DIR);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export function restoreUpgradeData() {
  const entries = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, MANIFEST), 'utf8'));
  const managed = [
    CONFIG, DATABASE,
    ...OPTIONAL_MIGRATION_PATHS.filter(entry => Object.hasOwn(entries, entry)),
  ];
  const journals = ['-wal', '-shm', '-journal'].map(suffix => DATABASE + suffix);
  const work = fs.mkdtempSync(path.join(DATA_DIR, '.upgrade-restore-'));
  try {
    // Validate and stage the whole restore before touching the live paths.
    for (const entry of managed) {
      if (typeof entries[entry] !== 'boolean'
          || (entries[entry] && !copyEntry(BACKUP_DIR, work, entry))) {
        throw new Error(`Incomplete Pages upgrade snapshot for ${entry}`);
      }
      existsAs(path.join(DATA_DIR, entry), entry === ATTACHMENTS ? 'directory' : 'file');
    }
    for (const journal of journals) existsAs(path.join(DATA_DIR, journal));

    // Move journals away before replacing the DB so SQLite cannot replay them.
    const displaced = path.join(work, 'displaced');
    fs.mkdirSync(displaced, { mode: 0o700 });
    for (const journal of journals) {
      const live = path.join(DATA_DIR, journal);
      if (existsAs(live)) fs.renameSync(live, path.join(displaced, journal));
    }
    for (const entry of managed) {
      const live = path.join(DATA_DIR, entry);
      if (entry === ATTACHMENTS && existsAs(live, 'directory')) {
        fs.renameSync(live, path.join(displaced, entry));
      }
      if (entries[entry]) {
        fs.mkdirSync(path.dirname(live), { recursive: true, mode: 0o700 });
        fs.renameSync(path.join(work, entry), live);
      } else if (entry !== ATTACHMENTS && existsAs(live)) {
        fs.unlinkSync(live);
      }
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
