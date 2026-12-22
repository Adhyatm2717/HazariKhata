export type Status = 'full' | 'half' | 'absent' | 'holiday';
export type Worker = { id: string; storeId: string; name: string; joinDate: string; leftDate?: string };
export type Salary = { workerId: string; monthlyAmount: number; effectiveFrom: string };
export type Attendance = { workerId: string; date: string; status: Status };
export type Transaction = {
  id: string; workerId: string; date: string; type: 'advance' | 'salary_paid'; amount: number; note: string;
};
export type EditLog = {
  recordType: 'attendance' | 'transaction'; recordId: string;
  oldValue: Attendance | Transaction | null; newValue: Attendance | Transaction | null; changedAt: string;
};
export type Ledger = { attendance: Attendance[]; transactions: Transaction[]; editLog: EditLog[] };
export type HolidayUndo = { date: string; previous: { workerId: string; status: Status | null }[] };

export const emptyLedger = (): Ledger => ({ attendance: [], transactions: [], editLog: [] });

function integer(value: number): number {
  if (!Number.isSafeInteger(value)) throw new Error('Amount exceeds safe integer range');
  return value;
}
function money(value: number): number {
  if (integer(value) < 0) throw new Error('Amount must be nonnegative paise');
  return value;
}
export function daysInMonth(month: string): number {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Invalid month');
  const [year, m] = month.split('-').map(Number) as [number, number];
  if (year < 100) throw new Error('Invalid year');
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}
function validDate(date: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date');
  const day = Number(date.slice(8));
  if (day < 1 || day > daysInMonth(date.slice(0, 7))) throw new Error('Invalid date');
}
export function salaryForMonth(workerId: string, month: string, salaries: Salary[]): number {
  daysInMonth(month);
  const applicable = salaries.filter(s => s.workerId === workerId && s.effectiveFrom <= month)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  const salary = applicable[0];
  if (!salary) throw new Error(`No salary for worker ${workerId} in ${month}`);
  daysInMonth(salary.effectiveFrom);
  if (applicable[1]?.effectiveFrom === salary.effectiveFrom) throw new Error('Duplicate salary month');
  return money(salary.monthlyAmount);
}

// Units are counted in halves so the only rounding occurs at the monthly result.
export function earnedForMonth(workerId: string, month: string, salaries: Salary[], attendance: Attendance[]): number {
  const days = daysInMonth(month);
  const salary = salaryForMonth(workerId, month, salaries);
  const seen = new Set<string>();
  let halfUnits = 0;
  for (const entry of attendance) {
    if (entry.workerId !== workerId || entry.date.slice(0, 7) !== month) continue;
    validDate(entry.date);
    if (seen.has(entry.date)) throw new Error('Duplicate attendance date');
    seen.add(entry.date);
    const units: Record<Status, number> = { full: 2, half: 1, absent: 0, holiday: 2 };
    halfUnits += units[entry.status];
  }
  const numerator = integer(salary * halfUnits);
  return Math.round(numerator / (days * 2));
}
export function workerBalance(workerId: string, salaries: Salary[], ledger: Ledger): number {
  const months = new Set(ledger.attendance.filter(a => a.workerId === workerId).map(a => a.date.slice(0, 7)));
  let balance = 0;
  for (const month of months) balance = integer(balance + earnedForMonth(workerId, month, salaries, ledger.attendance));
  for (const t of ledger.transactions.filter(t => t.workerId === workerId)) balance = integer(balance - money(t.amount));
  return balance;
}

export function markAttendance(ledger: Ledger, entry: Attendance, changedAt: string): Ledger {
  validDate(entry.date);
  const old = ledger.attendance.find(a => a.workerId === entry.workerId && a.date === entry.date);
  if (old?.status === entry.status) return ledger;
  const attendance = ledger.attendance.filter(a => a.workerId !== entry.workerId || a.date !== entry.date);
  return { ...ledger, attendance: [...attendance, entry], editLog: [...ledger.editLog, {
    recordType: 'attendance', recordId: `${entry.workerId}:${entry.date}`, oldValue: old ?? null, newValue: entry, changedAt,
  }] };
}
export function deleteAttendance(ledger: Ledger, workerId: string, date: string, changedAt: string): Ledger {
  const old = ledger.attendance.find(a => a.workerId === workerId && a.date === date);
  if (!old) return ledger;
  return { ...ledger, attendance: ledger.attendance.filter(a => a !== old), editLog: [...ledger.editLog, {
    recordType: 'attendance', recordId: `${workerId}:${date}`, oldValue: old, newValue: null, changedAt,
  }] };
}
export function markHoliday(ledger: Ledger, workers: Worker[], storeId: string, date: string, changedAt: string): { ledger: Ledger; undo: HolidayUndo } {
  validDate(date);
  const previous: HolidayUndo['previous'] = [];
  let updated = ledger;
  for (const worker of workers) {
    if (worker.storeId !== storeId || worker.joinDate > date || (worker.leftDate && worker.leftDate < date)) continue;
    const old = updated.attendance.find(a => a.workerId === worker.id && a.date === date);
    previous.push({ workerId: worker.id, status: old?.status ?? null });
    updated = markAttendance(updated, { workerId: worker.id, date, status: 'holiday' }, changedAt);
  }
  return { ledger: updated, undo: { date, previous } };
}
export function undoHoliday(ledger: Ledger, undo: HolidayUndo, changedAt: string): Ledger {
  let updated = ledger;
  for (const { workerId, status } of undo.previous) {
    const current = updated.attendance.find(a => a.workerId === workerId && a.date === undo.date);
    if (current?.status !== 'holiday') continue;
    updated = status === null ? deleteAttendance(updated, workerId, undo.date, changedAt)
      : markAttendance(updated, { workerId, date: undo.date, status }, changedAt);
  }
  return updated;
}

// The caller creates one ID per save intent and reuses it for repeated taps.
export function saveTransaction(ledger: Ledger, transaction: Transaction, changedAt: string): Ledger {
  validDate(transaction.date);
  money(transaction.amount);
  if (ledger.transactions.some(t => t.id === transaction.id)) return ledger;
  return { ...ledger, transactions: [...ledger.transactions, transaction], editLog: [...ledger.editLog, {
    recordType: 'transaction', recordId: transaction.id, oldValue: null, newValue: transaction, changedAt,
  }] };
}
export function editTransaction(ledger: Ledger, transaction: Transaction, changedAt: string): Ledger {
  validDate(transaction.date);
  money(transaction.amount);
  const old = ledger.transactions.find(t => t.id === transaction.id);
  if (!old) throw new Error('Transaction not found');
  return { ...ledger, transactions: ledger.transactions.map(t => t.id === transaction.id ? transaction : t), editLog: [...ledger.editLog, {
    recordType: 'transaction', recordId: transaction.id, oldValue: old, newValue: transaction, changedAt,
  }] };
}
export function deleteTransaction(ledger: Ledger, id: string, changedAt: string): Ledger {
  const old = ledger.transactions.find(t => t.id === id);
  if (!old) return ledger;
  return { ...ledger, transactions: ledger.transactions.filter(t => t.id !== id), editLog: [...ledger.editLog, {
    recordType: 'transaction', recordId: id, oldValue: old, newValue: null, changedAt,
  }] };
}
