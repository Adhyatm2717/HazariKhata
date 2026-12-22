import type { Attendance, EditLog, Ledger, Salary, Transaction, Worker } from './ledger.js';
import { daysInMonth } from './ledger.js';

export type Store = { id: string; name: string };
export type AppData = Ledger & {
  stores: Store[]; workers: Worker[]; salaries: Salary[]; lastBackupAt: string | null;
};
export type SqlValue = string | number | null;
export type Statement = { sql: string; values: SqlValue[] };
export type Row = Record<string, SqlValue>;
// batch must execute all statements in one SQLite transaction, or roll them all back.
export interface Database {
  query(sql: string, values?: SqlValue[]): Promise<Row[]>;
  batch(statements: Statement[]): Promise<void>;
}
export const emptyData = (): AppData => ({
  stores: [], workers: [], salaries: [], attendance: [], transactions: [], editLog: [], lastBackupAt: null,
});

export const schema = `
CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workers (id TEXT PRIMARY KEY NOT NULL, storeId TEXT NOT NULL REFERENCES stores(id), name TEXT NOT NULL, joinDate TEXT NOT NULL, leftDate TEXT);
CREATE TABLE IF NOT EXISTS salaries (workerId TEXT NOT NULL REFERENCES workers(id), monthlyAmount INTEGER NOT NULL CHECK(monthlyAmount >= 0), effectiveFrom TEXT NOT NULL, PRIMARY KEY(workerId, effectiveFrom));
CREATE TABLE IF NOT EXISTS attendance (workerId TEXT NOT NULL REFERENCES workers(id), date TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('full','half','absent','holiday')), PRIMARY KEY(workerId, date));
CREATE TABLE IF NOT EXISTS transactions (id TEXT PRIMARY KEY NOT NULL, workerId TEXT NOT NULL REFERENCES workers(id), date TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('advance','salary_paid')), amount INTEGER NOT NULL CHECK(amount >= 0), note TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS edit_log (seq INTEGER PRIMARY KEY NOT NULL, recordType TEXT NOT NULL CHECK(recordType IN ('attendance','transaction')), recordId TEXT NOT NULL, oldValue TEXT, newValue TEXT, changedAt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS app_meta (id INTEGER PRIMARY KEY CHECK(id = 1), lastBackupAt TEXT);
`;

function fail(): never { throw new Error('Invalid backup data'); }
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return fail();
  return v as Record<string, unknown>;
}
function list(v: unknown): unknown[] { return Array.isArray(v) ? v : fail(); }
function text(v: unknown): string { return typeof v === 'string' && v.length > 0 ? v : fail(); }
function date(v: unknown): string {
  const s = text(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return fail();
  let days: number;
  try { days = daysInMonth(s.slice(0, 7)); } catch { return fail(); }
  if (+s.slice(8) < 1 || +s.slice(8) > days) return fail();
  return s;
}
function month(v: unknown): string {
  const s = text(v);
  try { daysInMonth(s); } catch { return fail(); }
  return s;
}
export function timestamp(v: unknown): string {
  const s = text(v);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s) || !Number.isFinite(Date.parse(s))) return fail();
  return s;
}
function amount(v: unknown): number { return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : fail(); }
function attendance(v: unknown): Attendance {
  const a = object(v);
  if (!['full', 'half', 'absent', 'holiday'].includes(a.status as string)) return fail();
  return { workerId: text(a.workerId), date: date(a.date), status: a.status as Attendance['status'] };
}
function transaction(v: unknown): Transaction {
  const t = object(v);
  if (!['advance', 'salary_paid'].includes(t.type as string) || typeof t.note !== 'string') return fail();
  return { id: text(t.id), workerId: text(t.workerId), date: date(t.date), type: t.type as Transaction['type'], amount: amount(t.amount), note: t.note };
}
function unique(keys: string[]): void { if (new Set(keys).size !== keys.length) fail(); }
export function validateData(input: unknown): AppData {
  const d = object(input);
  const stores = list(d.stores).map(v => { const s = object(v); return { id: text(s.id), name: text(s.name) }; });
  const workers = list(d.workers).map(v => {
    const w = object(v);
    const result: Worker = { id: text(w.id), storeId: text(w.storeId), name: text(w.name), joinDate: date(w.joinDate) };
    if (w.leftDate !== undefined) result.leftDate = date(w.leftDate);
    if (result.leftDate && result.leftDate < result.joinDate) fail();
    return result;
  });
  const salaries = list(d.salaries).map(v => { const s = object(v); return { workerId: text(s.workerId), monthlyAmount: amount(s.monthlyAmount), effectiveFrom: month(s.effectiveFrom) }; });
  const marks = list(d.attendance).map(attendance);
  const transactions = list(d.transactions).map(transaction);
  const editLog = list(d.editLog).map(v => {
    const e = object(v);
    if (e.recordType !== 'attendance' && e.recordType !== 'transaction') return fail();
    const parse = e.recordType === 'attendance' ? attendance : transaction;
    return { recordType: e.recordType, recordId: text(e.recordId), oldValue: e.oldValue === null ? null : parse(e.oldValue),
      newValue: e.newValue === null ? null : parse(e.newValue), changedAt: timestamp(e.changedAt) } as EditLog;
  });
  unique(stores.map(s => s.id)); unique(workers.map(w => w.id)); unique(transactions.map(t => t.id));
  unique(salaries.map(s => JSON.stringify([s.workerId, s.effectiveFrom])));
  unique(marks.map(a => JSON.stringify([a.workerId, a.date])));
  const storeIds = new Set(stores.map(s => s.id));
  const workerIds = new Set(workers.map(w => w.id));
  if (workers.some(w => !storeIds.has(w.storeId)) || [...salaries, ...marks, ...transactions].some(r => !workerIds.has(r.workerId))) fail();
  return { stores, workers, salaries, attendance: marks, transactions, editLog,
    lastBackupAt: d.lastBackupAt === null ? null : timestamp(d.lastBackupAt) };
}

type Table = { name: string; columns: string[]; key: string[]; rows: (d: AppData) => Row[] };
const tables: Table[] = [
  { name: 'stores', columns: ['id', 'name'], key: ['id'], rows: d => d.stores },
  { name: 'workers', columns: ['id', 'storeId', 'name', 'joinDate', 'leftDate'], key: ['id'], rows: d => d.workers.map(w => ({ ...w, leftDate: w.leftDate ?? null })) },
  { name: 'salaries', columns: ['workerId', 'monthlyAmount', 'effectiveFrom'], key: ['workerId', 'effectiveFrom'], rows: d => d.salaries },
  { name: 'attendance', columns: ['workerId', 'date', 'status'], key: ['workerId', 'date'], rows: d => d.attendance },
  { name: 'transactions', columns: ['id', 'workerId', 'date', 'type', 'amount', 'note'], key: ['id'], rows: d => d.transactions },
  { name: 'edit_log', columns: ['seq', 'recordType', 'recordId', 'oldValue', 'newValue', 'changedAt'], key: ['seq'], rows: d => d.editLog.map((e, seq) => ({
    ...e, seq, oldValue: e.oldValue === null ? null : JSON.stringify(e.oldValue), newValue: e.newValue === null ? null : JSON.stringify(e.newValue),
  })) },
  { name: 'app_meta', columns: ['id', 'lastBackupAt'], key: ['id'], rows: d => [{ id: 1, lastBackupAt: d.lastBackupAt }] },
];
const keyOf = (t: Table, r: Row) => JSON.stringify(t.key.map(k => r[k]));
function remove(t: Table, r: Row): Statement {
  return { sql: `DELETE FROM ${t.name} WHERE ${t.key.map(k => `${k} = ?`).join(' AND ')}`, values: t.key.map(k => r[k]!) };
}
function upsert(t: Table, r: Row): Statement {
  const update = t.columns.filter(c => !t.key.includes(c));
  return { sql: `INSERT INTO ${t.name} (${t.columns.join(', ')}) VALUES (${t.columns.map(() => '?').join(', ')}) ON CONFLICT (${t.key.join(', ')}) DO UPDATE SET ${update.map(c => `${c} = excluded.${c}`).join(', ')}`,
    values: t.columns.map(c => r[c] ?? null) };
}
function changes(before: AppData, after: AppData): Statement[] {
  const deletes: Statement[] = [], writes: Statement[] = [];
  for (const t of tables) {
    const old = new Map(t.rows(before).map(r => [keyOf(t, r), r]));
    const next = new Map(t.rows(after).map(r => [keyOf(t, r), r]));
    for (const [key, row] of old) if (!next.has(key)) deletes.unshift(remove(t, row));
    for (const [key, row] of next) if (JSON.stringify(old.get(key)) !== JSON.stringify(row)) writes.push(upsert(t, row));
  }
  return [...deletes, ...writes];
}

export class Repository {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private db: Database) {}
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn);
    this.queue = result.catch(() => undefined);
    return result;
  }
  private async read(): Promise<AppData> {
    const rows: Row[][] = [];
    for (const t of tables) rows.push(await this.db.query(`SELECT ${t.columns.join(', ')} FROM ${t.name} ORDER BY ${t.key.join(', ')}`));
    const [stores, workers, salaries, marks, transactions, logs, meta] = rows as [Row[], Row[], Row[], Row[], Row[], Row[], Row[]];
    return validateData({ stores, workers: workers.map(w => ({ ...w, leftDate: w.leftDate ?? undefined })), salaries, attendance: marks, transactions,
      editLog: logs.map(e => ({ recordType: e.recordType, recordId: e.recordId, oldValue: e.oldValue === null ? null : JSON.parse(e.oldValue as string),
        newValue: e.newValue === null ? null : JSON.parse(e.newValue as string), changedAt: e.changedAt })), lastBackupAt: meta[0]?.lastBackupAt ?? null });
  }
  getData(): Promise<AppData> { return this.exclusive(() => this.read()); }
  update(mutator: (data: AppData) => AppData): Promise<void> {
    return this.exclusive(async () => {
      const before = await this.read();
      const after = validateData(mutator(structuredClone(before)));
      const statements = changes(before, after);
      if (statements.length) await this.db.batch(statements);
    });
  }
  replaceData(input: AppData): Promise<void> {
    const data = validateData(input);
    return this.exclusive(async () => {
      const statements = [...tables].reverse().map(t => ({ sql: `DELETE FROM ${t.name}`, values: [] } as Statement));
      for (const t of tables) for (const row of t.rows(data)) statements.push(upsert(t, row));
      await this.db.batch(statements);
    });
  }
}

export function backupReminderDue(lastBackupAt: string | null, now: Date): boolean {
  return lastBackupAt === null || now.getTime() - Date.parse(timestamp(lastBackupAt)) > 7 * 24 * 60 * 60 * 1000;
}
