import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyLedger, daysInMonth, earnedForMonth, workerBalance, markAttendance, deleteAttendance,
  markHoliday, undoHoliday, saveTransaction, editTransaction, deleteTransaction,
} from '../src/ledger.ts';

const stamp = '2027-04-30T12:00:00Z';
const salary = (amount, from = '2027-01', workerId = 'a') => ({ workerId, monthlyAmount: amount * 100, effectiveFrom: from });
const entries = (month, statuses, workerId = 'a') => statuses.map((status, i) => ({
  workerId, date: `${month}-${String(i + 1).padStart(2, '0')}`, status,
}));
const full = n => Array(n).fill('full');
const transaction = (amount, type = 'advance', id = 't1') => ({ id, workerId: 'a', date: '2027-04-30', type, amount: amount * 100, note: '' });

const cases = [
  ['30 days, five full', '2027-04', 6000, full(5), 500, 100000, 50000],
  ['31 days, ten full and half', '2027-01', 9000, [...full(10), 'half'], 0, 304839, 304839],
  ['30 days, mixed attendance', '2027-04', 7500, [...full(10), 'half', 'half', 'holiday', 'absent', 'absent', 'absent'], 3500, 300000, -50000],
  ['31 days, all full', '2027-01', 6000, full(31), 0, 600000, 600000],
  ['February 2027', '2027-02', 6000, full(28), 0, 600000, 600000],
  ['February 2028', '2028-02', 6000, full(29), 0, 600000, 600000],
];
for (const [name, month, amount, statuses, taken, earned, balance] of cases) {
  test(name, () => {
    const salaries = [salary(amount)];
    let ledger = { ...emptyLedger(), attendance: entries(month, statuses) };
    if (taken) ledger = saveTransaction(ledger, transaction(taken), stamp);
    assert.equal(earnedForMonth('a', month, salaries, ledger.attendance), earned);
    assert.equal(workerBalance('a', salaries, ledger), balance);
  });
}
test('carry forward after a negative balance', () => {
  let ledger = { ...emptyLedger(), attendance: [
    ...entries('2027-04', [...full(10), 'half', 'half', 'holiday', 'absent', 'absent', 'absent']),
    ...entries('2027-05', [...full(9), 'half', 'half']),
  ] };
  // Ten paid units at ₹6200 / 31 earn ₹2000.
  const salaries = [salary(7500), salary(6200, '2027-05')];
  ledger = saveTransaction(ledger, transaction(3500), stamp);
  assert.equal(earnedForMonth('a', '2027-05', salaries, ledger.attendance), 200000);
  assert.equal(workerBalance('a', salaries, ledger), 150000);
});
test('salary changes apply from the chosen month', () => {
  const ledger = { ...emptyLedger(), attendance: [...entries('2027-01', full(31)), ...entries('2027-02', full(28))] };
  assert.equal(workerBalance('a', [salary(6000), salary(7000, '2027-02')], ledger), 1300000);
});
test('workers use their own salaries', () => {
  const attendance = [...entries('2027-04', ['full'], 'a'), ...entries('2027-04', ['full'], 'b')];
  const salaries = [salary(6000), salary(9000, '2027-01', 'b')];
  assert.equal(earnedForMonth('a', '2027-04', salaries, attendance), 20000);
  assert.equal(earnedForMonth('b', '2027-04', salaries, attendance), 30000);
  assert.throws(() => earnedForMonth('c', '2027-04', salaries, attendance), /No salary/);
});
test('marking again replaces the old status', () => {
  let ledger = markAttendance(emptyLedger(), { workerId: 'a', date: '2027-04-01', status: 'full' }, stamp);
  ledger = markAttendance(ledger, { workerId: 'a', date: '2027-04-01', status: 'half' }, stamp);
  assert.equal(ledger.attendance.length, 1);
  assert.equal(workerBalance('a', [salary(6000)], ledger), 10000);
  assert.equal(ledger.editLog[1].oldValue.status, 'full');
});
test('holiday undo restores previous marks and unmarked days', () => {
  const workers = ['a', 'b', 'c', 'd'].map(id => ({ id, storeId: 's', name: id, joinDate: id === 'd' ? '2027-05-01' : '2027-01-01' }));
  const before = markAttendance(emptyLedger(), { workerId: 'a', date: '2027-04-01', status: 'absent' }, stamp);
  const { ledger, undo } = markHoliday(before, workers, 's', '2027-04-01', stamp);
  assert.equal(ledger.attendance.length, 3);
  assert.ok(ledger.attendance.every(a => a.status === 'holiday'));
  const restored = undoHoliday(ledger, undo, stamp);
  assert.deepEqual(restored.attendance, before.attendance);
});
test('repeated save with the same intent ID creates one transaction', () => {
  const t = transaction(500);
  const once = saveTransaction(emptyLedger(), t, stamp);
  const twice = saveTransaction(once, t, stamp);
  assert.equal(twice.transactions.length, 1);
  assert.equal(twice.editLog.length, 1);
});
test('editing and deleting entries updates balance and logs old values', () => {
  let ledger = markAttendance(emptyLedger(), { workerId: 'a', date: '2027-04-01', status: 'full' }, stamp);
  ledger = saveTransaction(ledger, transaction(50, 'salary_paid'), stamp);
  assert.equal(workerBalance('a', [salary(6000)], ledger), 15000);
  ledger = editTransaction(ledger, transaction(100, 'salary_paid'), stamp);
  assert.equal(workerBalance('a', [salary(6000)], ledger), 10000);
  assert.equal(ledger.editLog.at(-1).oldValue.amount, 5000);
  ledger = deleteTransaction(ledger, 't1', stamp);
  assert.equal(workerBalance('a', [salary(6000)], ledger), 20000);
  ledger = deleteAttendance(ledger, 'a', '2027-04-01', stamp);
  assert.equal(workerBalance('a', [salary(6000)], ledger), 0);
  assert.equal(ledger.editLog.at(-1).oldValue.status, 'full');
});
test('calendar validation and unmarked days', () => {
  assert.equal(daysInMonth('2028-02'), 29);
  assert.equal(earnedForMonth('a', '2027-04', [salary(6000)], []), 0);
  assert.throws(() => markAttendance(emptyLedger(), { workerId: 'a', date: '2027-02-29', status: 'full' }, stamp));
});
