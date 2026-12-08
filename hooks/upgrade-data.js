import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../src/lib/config.js';

const CONFIG = 'config.json';
const DATABASE = 'pages.db';
const ATTACHMENTS = 'attachments';
const STATE_ARCHIVE = 'migration-archive/artifact-state-orphans-v1.json';
const OPTIONAL_MIGRATION_PATHS = [ATTACHMENTS, STATE_ARCHIVE];
const RECOVERY_FILES = [DATABASE + '-wal', DATABASE + '-journal'];
const SHARED_MEMORY = DATABASE + '-shm';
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

export function snapshotUpgradeData() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const work = fs.mkdtempSync(path.join(DATA_DIR, '.upgrade-snapshot-'));
  const snapshot = path.join(work, 'snapshot');
  const previous = path.join(work, 'previous');
  let preserveWork = false;
  try {
    fs.mkdirSync(snapshot, { mode: 0o700 });
    const entries = { [CONFIG]: copyEntry(DATA_DIR, snapshot, CONFIG) };
    entries[DATABASE] = copyEntry(DATA_DIR, snapshot, DATABASE);
    // Core stops Pages before this hook. With writers stopped the main file
    // and its recovery files can be copied as a set. SQLite rebuilds the WAL index.
    if (entries[DATABASE]) {
      for (const entry of [...RECOVERY_FILES, ...OPTIONAL_MIGRATION_PATHS]) {
        entries[entry] = copyEntry(DATA_DIR, snapshot, entry);
      }
    }
    fs.writeFileSync(path.join(snapshot, MANIFEST), JSON.stringify(entries), { mode: 0o600 });

    // Publish only a completed snapshot. Core serializes component upgrades.
    const hadPrevious = existsAs(BACKUP_DIR, 'directory');
    if (hadPrevious) fs.renameSync(BACKUP_DIR, previous);
    try {
      fs.renameSync(snapshot, BACKUP_DIR);
    } catch (error) {
      if (hadPrevious) {
        try { fs.renameSync(previous, BACKUP_DIR); }
        catch (restoreError) {
          preserveWork = true;
          throw new AggregateError([error, restoreError], 'Previous Pages snapshot retained at ' + previous);
        }
      }
      throw error;
    }
  } finally {
    if (!preserveWork) fs.rmSync(work, { recursive: true, force: true });
  }
}

export function restoreUpgradeData() {
  const entries = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, MANIFEST), 'utf8'));
  const managed = [
    CONFIG, DATABASE,
    ...[...RECOVERY_FILES, ...OPTIONAL_MIGRATION_PATHS].filter(entry => Object.hasOwn(entries, entry)),
  ];
  const journals = [...RECOVERY_FILES, SHARED_MEMORY];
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

    // Move live journals away before replacing the DB and installing its matching recovery files.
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
