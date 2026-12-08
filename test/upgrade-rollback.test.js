import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { assertIsolatedPagesDataDir } from './helpers/assert-isolated-data-dir.js';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-rollback-'));
  const data = path.join(home, 'data');
  const staged = path.join(home, 'staged');
  fs.mkdirSync(data);
  for (const file of ['package.json', 'src/lib/config.js', 'hooks/upgrade-data.js', 'hooks/pre-upgrade.js', 'hooks/rollback.js']) {
    const target = path.join(staged, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), target);
  }
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home, PAGES_DATA_DIR: data, TZ: 'Asia/Singapore' };
  return {
    data,
    hook(name) {
      assertIsolatedPagesDataDir(data, env);
      const hook = path.join(staged, 'hooks', name + '.js');
      return spawnSync(process.execPath, [hook], { cwd: staged, env, encoding: 'utf8', timeout: 5000 });
    },
  };
}

function succeeded(result) {
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
}

test('rollback restores committed WAL data, config and files affected by migration', t => {
  const { data, hook } = fixture(t);
  const config = path.join(data, 'config.json');
  const dbPath = path.join(data, 'pages.db');
  const attachment = path.join(data, 'attachments', 'article.txt');
  fs.writeFileSync(config, '{"theme":{"colorScheme":"dark"}}\n');
  fs.mkdirSync(path.dirname(attachment));
  fs.writeFileSync(attachment, 'original attachment');

  const archive = path.join(data, 'migration-archive', 'artifact-state-orphans-v1.json');
  fs.mkdirSync(path.dirname(archive));
  fs.writeFileSync(archive, 'original archive');
  const original = new Database(dbPath);
  let stoppedDatabase;
  let stoppedWal;
  try {
    fs.chmodSync(dbPath, 0o600);
    original.pragma('journal_mode = WAL');
    original.pragma('wal_autocheckpoint = 0');
    original.exec('CREATE TABLE artifact_attachments (artifact TEXT);');
    original.pragma('wal_checkpoint(TRUNCATE)');
    fs.copyFileSync(dbPath, path.join(data, 'main-only.db'));
    original.exec("INSERT INTO artifact_attachments VALUES ('article');");
    const mainOnly = new Database(path.join(data, 'main-only.db'), { readonly: true });
    try {
      assert.equal(mainOnly.prepare('SELECT count(*) AS n FROM artifact_attachments').get().n, 0);
    } finally {
      mainOnly.close();
    }
    stoppedDatabase = fs.readFileSync(dbPath);
    stoppedWal = fs.readFileSync(dbPath + '-wal');
  } finally {
    original.close();
  }
  // Recreate files left by a stopped writer whose WAL was not checkpointed.
  fs.writeFileSync(dbPath, stoppedDatabase);
  fs.writeFileSync(dbPath + '-wal', stoppedWal);
  succeeded(hook('pre-upgrade'));
  const backup = path.join(data, '.upgrade-backup');
  assert.deepEqual(fs.readFileSync(path.join(backup, 'pages.db-wal')), stoppedWal);
  assert.equal(fs.readFileSync(path.join(backup, 'config.json'), 'utf8'), '{"theme":{"colorScheme":"dark"}}\n');
  assert.equal(fs.readFileSync(path.join(backup, 'attachments', 'article.txt'), 'utf8'), 'original attachment');
  assert.equal(fs.readFileSync(path.join(backup, 'migration-archive', path.basename(archive)), 'utf8'), 'original archive');

  const failed = new Database(dbPath);
  failed.exec("ALTER TABLE artifact_attachments RENAME COLUMN artifact TO page_id;");
  failed.close();
  fs.chmodSync(dbPath, 0o644);
  fs.writeFileSync(config, '{}');
  fs.writeFileSync(archive, 'changed archive');
  fs.renameSync(attachment, path.join(data, 'attachments', 'moved.txt'));
  for (const suffix of ['-wal', '-shm', '-journal']) fs.writeFileSync(dbPath + suffix, 'failed attempt');

  succeeded(hook('rollback'));
  assert.equal(fs.statSync(dbPath).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(config, 'utf8'), '{"theme":{"colorScheme":"dark"}}\n');
  assert.equal(fs.readFileSync(attachment, 'utf8'), 'original attachment');
  assert.equal(fs.existsSync(path.join(data, 'attachments', 'moved.txt')), false);
  assert.equal(fs.readFileSync(archive, 'utf8'), 'original archive');
  for (const suffix of ['-shm', '-journal']) assert.equal(fs.existsSync(dbPath + suffix), false);
  assert.deepEqual(fs.readFileSync(dbPath + '-wal'), stoppedWal);
  const restored = new Database(dbPath, { readonly: true });
  try {
    assert.equal(restored.prepare('SELECT artifact FROM artifact_attachments').get().artifact, 'article');
  } finally {
    restored.close();
  }
});

test('rollback removes files created by the failed upgrade when the originals were absent', t => {
  const { data, hook } = fixture(t);
  succeeded(hook('pre-upgrade'));
  const config = path.join(data, 'config.json');
  const dbPath = path.join(data, 'pages.db');
  fs.writeFileSync(config, '{}');
  new Database(dbPath).close();

  succeeded(hook('rollback'));
  assert.equal(fs.existsSync(config), false);
  assert.equal(fs.existsSync(dbPath), false);
});

test('rollback exits unsuccessfully when a required snapshot file is missing', t => {
  const { data, hook } = fixture(t);
  const config = path.join(data, 'config.json');
  fs.writeFileSync(config, '{"original":true}');
  succeeded(hook('pre-upgrade'));
  fs.unlinkSync(path.join(data, '.upgrade-backup', 'config.json'));
  fs.writeFileSync(config, '{"migrated":true}');

  const result = hook('rollback');
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(fs.readFileSync(config, 'utf8'), '{"migrated":true}');
});
