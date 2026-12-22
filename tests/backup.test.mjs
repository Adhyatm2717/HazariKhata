import test from 'node:test';
import assert from 'node:assert/strict';
import { Repository, emptyData, backupReminderDue } from '../dist/database.js';
import { createBackup, previewBackup, restoreBackup } from '../dist/backup.js';
import { openTestDatabase } from './sqlite-driver.mjs';

const now = '2027-04-30T12:00:00.000Z';
const mark = { workerId: 'w1', date: '2027-04-01', status: 'half' };
const payment = { id: 't1', workerId: 'w1', date: '2027-04-02', type: 'advance', amount: 50000, note: 'दवा' };
const sample = () => ({
  stores: [{ id: 's1', name: 'Shop' }],
  workers: [{ id: 'w1', storeId: 's1', name: 'Asha', joinDate: '2027-01-01', leftDate: '2027-04-30' }],
  salaries: [{ workerId: 'w1', monthlyAmount: 600000, effectiveFrom: '2027-01' }, { workerId: 'w1', monthlyAmount: 700000, effectiveFrom: '2027-02' }],
  attendance: [mark], transactions: [payment],
  editLog: [{ recordType: 'attendance', recordId: 'w1:2027-04-01', oldValue: { ...mark, status: 'full' }, newValue: mark, changedAt: now },
    { recordType: 'transaction', recordId: 't1', oldValue: null, newValue: payment, changedAt: now }],
  lastBackupAt: '2027-04-20T12:00:00.000Z',
});
async function setup(t) {
  const db = await openTestDatabase();
  t.after(() => db.close());
  const repo = new Repository(db);
  await repo.replaceData(sample());
  return { db, repo };
}

test('backup then restore gives identical data', async t => {
  const { db, repo } = await setup(t);
  const [{ version }] = await db.query('SELECT sqlite_version() AS version');
  t.diagnostic(`${process.env.HAZRI_SQLITE_DRIVER === 'android' ? 'Android framework SQLite' : 'Node SQLite substitute'} ${version}`);
  const before = await repo.getData();
  const backup = await createBackup(repo, now);
  assert.equal((await previewBackup(backup)).exportedAt, now);
  await repo.replaceData(emptyData());
  await restoreBackup(repo, backup, true);
  assert.deepEqual(await repo.getData(), before);
});
test('corrupted or wrong files are rejected without touching existing data', async t => {
  const { db, repo } = await setup(t);
  const before = await repo.getData();
  const backup = await createBackup(repo, now);
  const changed = JSON.parse(backup);
  changed.data.stores[0].name = 'Changed';
  const wrong = JSON.parse(backup);
  wrong.format = 'Another app';
  const invalidReference = JSON.parse(backup);
  invalidReference.data.workers[0].storeId = 'missing';
  let writes = 0;
  const guarded = new Repository({ query: (...args) => db.query(...args), batch: async s => { writes++; await db.batch(s); } });
  for (const file of ['{broken', '{}', JSON.stringify(changed), JSON.stringify(wrong), JSON.stringify(invalidReference)]) {
    await assert.rejects(restoreBackup(guarded, file, true));
    assert.deepEqual(await repo.getData(), before);
  }
  await assert.rejects(restoreBackup(guarded, backup, false), /confirmation/);
  assert.equal(writes, 0);
});
test('a restore failing halfway rolls back to the old data', async t => {
  const { db, repo } = await setup(t);
  const before = await repo.getData();
  const different = sample();
  different.stores[0].name = 'Replacement';
  const backup = await createBackup(repo, now);
  await repo.replaceData(different);
  const old = await repo.getData();
  let injected = false;
  const failing = new Repository({ query: (...args) => db.query(...args), batch: async statements => {
    const s = [...statements];
    // Fail after deletes and some inserts, inside the same database transaction.
    s.splice(Math.floor(s.length / 2), 0, { sql: 'INSERT INTO stores (id, name) VALUES (?, ?)', values: ['s1', 'duplicate'] });
    injected = true;
    await db.batch(s);
  } });
  await assert.rejects(restoreBackup(failing, backup, true), /unique|constraint/i);
  assert.equal(injected, true);
  assert.notDeepEqual(old, before);
  assert.deepEqual(await repo.getData(), old);
});
test('backup reminder is due after seven days', () => {
  assert.equal(backupReminderDue(null, new Date(now)), true);
  assert.equal(backupReminderDue('2027-04-23T12:00:00.000Z', new Date(now)), false);
  assert.equal(backupReminderDue('2027-04-23T11:59:59.000Z', new Date(now)), true);
});
test('database updates retain relationships and serialize concurrent changes', async t => {
  const { repo } = await setup(t);
  await Promise.all([
    repo.update(d => ({ ...d, stores: d.stores.map(s => ({ ...s, name: 'Renamed' })) })),
    repo.update(d => ({ ...d, workers: d.workers.map(w => ({ ...w, name: 'Meera' })) })),
  ]);
  const data = await repo.getData();
  assert.equal(data.stores[0].name, 'Renamed');
  assert.equal(data.workers[0].name, 'Meera');
  await assert.rejects(repo.update(d => ({ ...d, stores: [] })));
  assert.deepEqual(await repo.getData(), data);
});
