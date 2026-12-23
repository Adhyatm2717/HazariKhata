import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { ArrowLeft, BookOpenText, CalendarDays, ChevronLeft, ChevronRight, Download, History, Pencil, Plus, Settings, Store as StoreIcon, Trash2, Upload, Users, Wallet } from 'lucide-react';
import { CREATOR_CREDIT } from './LaunchScreen.js';
import { openAndroidDatabase } from './android-database.js';
import { confirmRestore, pickBackup, shareBackup } from './android-backup.js';
import { backupReminderDue, emptyData, type AppData, type Repository } from './database.js';
import { daysInMonth, deleteAttendance, deleteTransaction, earnedForMonth, editTransaction, markAttendance, markHoliday, saveTransaction, undoHoliday, workerBalance, type HolidayUndo, type Ledger, type Status, type Transaction, type Worker } from './ledger.js';
import { Balance, dateLabel, Field, localDate, monthLabel, parseRupees, rupees, Sheet, StatusMark, statusWords } from './ui.js';

type View = 'stores' | 'home' | 'history' | 'settings';
type Panel =
  | { kind: 'store'; id?: string }
  | { kind: 'worker'; id?: string }
  | { kind: 'workerDay'; id: string; date: string }
  | { kind: 'payment'; id: string; date: string; type: Transaction['type']; transactionId?: string }
  | { kind: 'salary'; id: string }
  | { kind: 'attendance'; id: string; date: string };
type Confirmation = { title: string; body: ReactNode; label: string; typed?: string; action: () => Promise<boolean> };
const stamp = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const ledgerOf = (d: AppData): Ledger => ({ attendance: d.attendance, transactions: d.transactions, editLog: d.editLog });
const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const moneyInput = (paise: number) => (paise / 100).toFixed(2);

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return localDate(new Date(y, m - 1 + delta, 1)).slice(0, 7);
}
function holidayUndo(data: AppData, storeId: string, date: string): HolidayUndo | null {
  const workers = new Set(data.workers.filter(w => w.storeId === storeId).map(w => w.id));
  const logs = [...data.editLog].reverse();
  const latest = logs.find(e => e.recordType === 'attendance' && e.newValue &&
    'status' in e.newValue && e.newValue.status === 'holiday' && e.newValue.date === date && workers.has(e.newValue.workerId));
  if (!latest) return null;
  const previous: HolidayUndo['previous'] = [];
  for (const e of logs) {
    if (e.changedAt !== latest.changedAt || e.recordType !== 'attendance' || !e.newValue || !('status' in e.newValue)) continue;
    const n = e.newValue;
    if (n.date !== date || n.status !== 'holiday' || !workers.has(n.workerId)) continue;
    if (!data.attendance.some(a => a.workerId === n.workerId && a.date === date && a.status === 'holiday')) continue;
    previous.push({ workerId: n.workerId, status: e.oldValue && 'status' in e.oldValue ? e.oldValue.status : null });
  }
  return previous.length ? { date, previous } : null;
}

export function App() {
  const [repo, setRepo] = useState<Repository | null>(null);
  const [data, setData] = useState<AppData>(emptyData);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<View>('stores');
  const [storeId, setStoreId] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [date, setDate] = useState(localDate());
  const [month, setMonth] = useState(localDate().slice(0, 7));
  const [panel, setPanel] = useState<Panel | null>(null);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [archived, setArchived] = useState(false);
  const backRef = useRef<() => void>(() => {});

  useEffect(() => {
    let active = true;
    let close: (() => Promise<void>) | undefined;
    if (!Capacitor.isNativePlatform()) {
      setError('Open HazriKhata on Android to use its SQLite ledger.');
      return;
    }
    openAndroidDatabase().then(async connection => {
      close = connection.close;
      const initial = await connection.repository.getData();
      if (active) { setData(initial); setRepo(connection.repository); }
      else await connection.close();
    }).catch(e => { if (active) setError(String(e)); });
    return () => { active = false; if (close) void close(); };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const back = () => {
    if (confirm) { setConfirm(null); return; }
    if (panel) { setPanel(null); return; }
    if (view === 'history') { setView('home'); return; }
    if (view === 'settings') { setView(storeId ? 'home' : 'stores'); return; }
    if (view === 'home') { setView('stores'); setStoreId(''); }
  };
  backRef.current = back;
  useEffect(() => {
    // Keep Android's back button available for sheets and screen navigation.
    const push = () => window.history.pushState({ hazri: true }, '', window.location.href);
    if (!window.history.state?.hazri) push();
    const pop = () => { push(); backRef.current(); };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  async function run(action: () => Promise<void>, message: string): Promise<boolean> {
    if (!repo || busyRef.current) return false;
    busyRef.current = true; setBusy(true);
    try {
      await action();
      setData(await repo.getData());
      if (message) setNotice(message);
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/cancel/i.test(msg)) setNotice(msg);
      return false;
    } finally { busyRef.current = false; setBusy(false); }
  }
  async function save(change: (d: AppData) => AppData, message = 'Saved'): Promise<boolean> {
    return run(() => repo!.update(change), message);
  }
  async function saveClose(change: (d: AppData) => AppData, message = 'Saved') {
    if (await save(change, message)) setPanel(null);
  }
  const ask = (c: Confirmation) => { setTyped(''); setConfirm(c); };
  const store = data.stores.find(s => s.id === storeId);
  const worker = data.workers.find(w => w.id === workerId);
  const panelWorker = panel && 'id' in panel ? data.workers.find(w => w.id === panel.id) : undefined;
  const activeWorkers = data.workers.filter(w => w.storeId === storeId && w.joinDate <= date && (!w.leftDate || w.leftDate >= date));
  const archivedWorkers = data.workers.filter(w => w.storeId === storeId && w.leftDate);
  const undo = holidayUndo(data, storeId, date);
  const today = localDate();
  const balance = (w: Worker) => workerBalance(w.id, data.salaries, data);
  const mark = (workerId: string, day: string, status: Status) =>
    saveClose(d => ({ ...d, ...markAttendance(ledgerOf(d), { workerId, date: day, status }, stamp()) }), statusWords[status] + ' saved');

  function doHoliday() {
    const day = date;
    ask({ title: 'Mark holiday?', body: 'Every worker who had joined by ' + dateLabel(day) + ' gets a full paid day.', label: 'Confirm holiday',
      action: () => save(d => ({ ...d, ...markHoliday(ledgerOf(d), d.workers, storeId, day, stamp()).ledger }), 'Holiday saved') });
  }
  function undoDay() {
    if (!undo) return;
    const previous = undo;
    ask({ title: 'Undo holiday?', body: 'Earlier attendance marks will be restored.', label: 'Undo holiday',
      action: () => save(d => ({ ...d, ...undoHoliday(ledgerOf(d), previous, stamp()) }), 'Holiday undone') });
  }
  function deleteStore(sid: string, name: string) {
    ask({ title: 'Delete store?', body: 'This deletes the store and its worker records. Type its name to confirm.', label: 'Delete store', typed: name,
      action: async () => {
        const ok = await save(d => {
          const ids = new Set(d.workers.filter(w => w.storeId === sid).map(w => w.id));
          return { ...d, stores: d.stores.filter(s => s.id !== sid), workers: d.workers.filter(w => !ids.has(w.id)),
            salaries: d.salaries.filter(s => !ids.has(s.workerId)), attendance: d.attendance.filter(a => !ids.has(a.workerId)),
            transactions: d.transactions.filter(t => !ids.has(t.workerId)),
            editLog: d.editLog.filter(e => ![e.oldValue, e.newValue].some(v => v && ids.has(v.workerId))) };
        }, 'Store deleted');
        if (ok) { setPanel(null); setStoreId(''); setView('stores'); }
        return ok;
      } });
  }
  function archiveWorker(w: Worker) {
    ask({ title: 'Archive worker?', body: 'History will be kept for ' + w.name + '.', label: 'Archive worker',
      action: async () => {
        const ok = await save(d => ({ ...d, workers: d.workers.map(x => x.id === w.id ? { ...x, leftDate: today < x.joinDate ? x.joinDate : today } : x) }), 'Worker archived');
        if (ok) setPanel(null);
        return ok;
      } });
  }
  function openHistory(wid: string) {
    setWorkerId(wid); setMonth(date.slice(0, 7)); setPanel(null); setView('history');
  }
  function openPayment(wid: string, type: Transaction['type'], day: string, transactionId?: string) {
    setPanel({ kind: 'payment', id: wid, type, date: day, transactionId });
  }
  async function submitPanel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!panel) return;
    const f = new FormData(e.currentTarget);
    try {
      if (panel.kind === 'store') {
        const name = field(f, 'name');
        if (!name) throw new Error('Enter a store name.');
        const sid = panel.id ?? id();
        await saveClose(d => ({ ...d, stores: panel.id ? d.stores.map(s => s.id === sid ? { ...s, name } : s) : [...d.stores, { id: sid, name }] }), 'Store saved');
      } else if (panel.kind === 'worker') {
        const name = field(f, 'name'), joinDate = field(f, 'joinDate');
        if (!name || !joinDate) throw new Error('Enter the worker name and join date.');
        const wid = id(), monthlyAmount = parseRupees(field(f, 'salary'));
        await saveClose(d => ({ ...d, workers: [...d.workers, { id: wid, storeId, name, joinDate }],
          salaries: [...d.salaries, { workerId: wid, monthlyAmount, effectiveFrom: joinDate.slice(0, 7) }] }), 'Worker added');
      } else if (panel.kind === 'salary') {
        const monthlyAmount = parseRupees(field(f, 'salary')), effectiveFrom = field(f, 'month'), wid = panel.id;
        await saveClose(d => ({ ...d, salaries: [...d.salaries.filter(s => s.workerId !== wid || s.effectiveFrom !== effectiveFrom),
          { workerId: wid, monthlyAmount, effectiveFrom }] }), 'Salary saved');
      } else if (panel.kind === 'payment') {
        const amount = parseRupees(field(f, 'amount')), note = field(f, 'note');
        const t: Transaction = { id: panel.transactionId ?? id(), workerId: panel.id, date: field(f, 'date'), type: panel.type, amount, note };
        const change = (d: AppData): AppData => ({ ...d, ...(panel.transactionId
          ? editTransaction(ledgerOf(d), t, stamp()) : saveTransaction(ledgerOf(d), t, stamp())) });
        const available = workerBalance(panel.id, data.salaries, data) +
          (panel.transactionId ? (data.transactions.find(x => x.id === panel.transactionId)?.amount ?? 0) : 0);
        if (t.type === 'advance' && amount > available) {
          ask({ title: 'Give anyway?', body: 'This is ' + rupees(amount - available) + ' more than earned. Give anyway?', label: 'Give anyway',
            action: async () => { const ok = await save(change, 'Money taken saved'); if (ok) setPanel(null); return ok; } });
        } else await saveClose(change, 'Payment saved');
      } else if (panel.kind === 'attendance') {
        const status = field(f, 'status') as Status;
        if (status) await mark(panel.id, panel.date, status);
      }
    } catch (e) { setNotice(e instanceof Error ? e.message : String(e)); }
  }
  function deletePayment(t: Transaction) {
    ask({ title: 'Delete payment?', body: rupees(t.amount) + ' will be removed from the balance.', label: 'Delete',
      action: async () => {
        const ok = await save(d => ({ ...d, ...deleteTransaction(ledgerOf(d), t.id, stamp()) }), 'Payment deleted');
        if (ok) setPanel(null);
        return ok;
      } });
  }
  function removeMark(wid: string, day: string) {
    ask({ title: 'Delete attendance?', body: dateLabel(day) + ' will become Not marked.', label: 'Delete',
      action: async () => {
        const ok = await save(d => ({ ...d, ...deleteAttendance(ledgerOf(d), wid, day, stamp()) }), 'Attendance deleted');
        if (ok) setPanel(null);
        return ok;
      } });
  }
  async function startRestore() {
    if (!repo) return;
    let picked: Awaited<ReturnType<typeof pickBackup>> = null;
    const ok = await run(async () => { picked = await pickBackup(); }, '');
    if (!ok || !picked) return;
    const selected = picked as { json: string; exportedAt: string };
    ask({ title: 'Restore backup?', body: 'Backup from ' + new Date(selected.exportedAt).toLocaleString('en-IN') + '. This replaces all current data.',
      label: 'Restore', action: async () => {
        const restored = await run(() => confirmRestore(repo, selected.json, true), 'Backup restored');
        if (restored) { setStoreId(''); setView('stores'); setPanel(null); }
        return restored;
      } });
  }

  const panelTitle = panel?.kind === 'store' ? (panel.id ? 'Rename store' : 'Add store')
    : panel?.kind === 'worker' ? 'Add worker'
    : panel?.kind === 'workerDay' ? (panelWorker?.name ?? 'Worker')
    : panel?.kind === 'payment' ? (panel.type === 'advance' ? 'Money taken' : 'Salary paid')
    : panel?.kind === 'salary' ? 'Change salary' : 'Edit attendance';
  const panelPayment = panel?.kind === 'payment' && panel.transactionId ? data.transactions.find(t => t.id === panel.transactionId) : undefined;
  const panelMark = panel?.kind === 'attendance' ? data.attendance.find(a => a.workerId === panel.id && a.date === panel.date) : undefined;
  const isForm = panel && panel.kind !== 'workerDay';
  const historyMarks = data.attendance.filter(a => a.workerId === workerId && a.date.startsWith(month));
  const historyPayments = data.transactions.filter(t => t.workerId === workerId).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const monthPayments = historyPayments.filter(t => t.date.startsWith(month));
  const monthEarned = worker && historyMarks.length ? earnedForMonth(worker.id, month, data.salaries, data.attendance) : 0;
  const firstWeekday = new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1).getDay();

  if (!repo) return <main className="loading"><BookOpenText size={32} /><h1>HazriKhata</h1><p>{error || 'Opening your ledger…'}</p></main>;
  return <div className="app">
    <header className="topbar">
      <div className="top-brand"><span className="brand-icon"><BookOpenText size={23} /></span><strong>HazriKhata</strong></div>
      <button className="icon-button" aria-label="Settings" onClick={() => setView('settings')}><Settings size={22} /></button>
    </header>
    <main className={view === 'settings' ? 'content settings-page' : 'content'}>
      {view !== 'stores' && <button className="back" onClick={back}><ArrowLeft size={19} /> {view === 'history' ? 'Store home' : view === 'settings' ? 'Back' : 'Stores'}</button>}
      {view === 'stores' && <>
        <div className="page-heading"><div><p className="eyebrow">Your ledger</p><h1>Stores</h1></div><span className="count">{data.stores.length} {data.stores.length === 1 ? 'store' : 'stores'}</span></div>
        <button className="primary wide" onClick={() => setPanel({ kind: 'store' })}><Plus size={20} /> Add store</button>
        {data.stores.length === 0 && <div className="empty card"><StoreIcon size={30} /><h2>No stores yet</h2><p>Add a store to start its worker ledger.</p></div>}
        <div className="stack">{data.stores.map(s => <div className="card store-row" key={s.id}>
          <button className="row-main" onClick={() => { setStoreId(s.id); setDate(today); setView('home'); }}>
            <span className="tile-icon"><StoreIcon size={22} /></span><span><strong>{s.name}</strong><small>{data.workers.filter(w => w.storeId === s.id && !w.leftDate).length} {data.workers.filter(w => w.storeId === s.id && !w.leftDate).length === 1 ? 'worker' : 'workers'}</small></span><ChevronRight size={20} />
          </button>
          <button className="icon-button" aria-label={'Edit ' + s.name} onClick={() => setPanel({ kind: 'store', id: s.id })}><Pencil size={19} /></button>
        </div>)}</div>
        {backupReminderDue(data.lastBackupAt, new Date()) && <button className="reminder card" onClick={() => setView('settings')}><Download size={21} /> Backup reminder <ChevronRight size={19} /></button>}
      </>}
      {view === 'home' && store && <>
        <div className="page-heading"><div><p className="eyebrow">Store home</p><h1>{store.name}</h1></div></div>
        <div className="card date-card"><CalendarDays size={22} /><Field label="Attendance date"><input type="date" value={date} onChange={e => { if (e.target.value) setDate(e.target.value); }} /></Field><span className="date-label">{dateLabel(date)}</span></div>
        <button className="primary wide holiday" disabled={busy} onClick={doHoliday}><CalendarDays size={21} />{date === today ? 'Today is holiday' : 'Mark ' + dateLabel(date).split(',')[0] + ' as holiday'}</button>
        {undo && <button className="secondary wide" disabled={busy} onClick={undoDay}>Undo holiday</button>}
        <div className="section-heading"><h2>Workers</h2><span className="count">{activeWorkers.length} {activeWorkers.length === 1 ? 'worker' : 'workers'}</span></div>
        <button className="secondary wide" onClick={() => setPanel({ kind: 'worker' })}><Plus size={20} /> Add worker</button>
        {activeWorkers.length === 0 && <div className="card empty"><Users size={28} /><p>No workers for this date.</p></div>}
        <div className="stack">{activeWorkers.map(w => {
          const status = data.attendance.find(a => a.workerId === w.id && a.date === date)?.status;
          return <button className="card worker-row" key={w.id} onClick={() => setPanel({ kind: 'workerDay', id: w.id, date })}>
            <span className="worker-info"><strong>{w.name}</strong><StatusMark status={status} /></span><Balance amount={balance(w)} /><ChevronRight size={18} />
          </button>;
        })}</div>
        {archivedWorkers.length > 0 && <><button className="secondary wide" onClick={() => setArchived(!archived)}>{archived ? 'Hide archived workers' : 'Archived workers'}</button>
          {archived && <div className="stack">{archivedWorkers.map(w => <button className="card worker-row" key={w.id} onClick={() => openHistory(w.id)}><strong>{w.name}</strong><span>Archived</span><History size={19} /></button>)}</div>}</>}
      </>}
      {view === 'history' && worker && <>
        <div className="page-heading"><div><p className="eyebrow">Worker history</p><h1>{worker.name}</h1></div><Balance amount={balance(worker)} /></div>
        <section className="card calendar-card">
          <div className="calendar-heading"><button className="icon-button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></button><strong>{monthLabel(month)}</strong>
            <button className="icon-button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight /></button></div>
          <div className="calendar">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <span className="weekday" key={d}>{d}</span>)}
            {Array.from({ length: firstWeekday }, (_, i) => <span key={'blank' + i} />)}
            {Array.from({ length: daysInMonth(month) }, (_, i) => {
              const day = month + '-' + String(i + 1).padStart(2, '0');
              const status = historyMarks.find(a => a.date === day)?.status;
              return <button className={'day ' + (status ?? 'unmarked')} key={day} disabled={day < worker.joinDate || (!!worker.leftDate && day > worker.leftDate)} aria-label={dateLabel(day) + ', ' + (status ? statusWords[status] : 'Not marked')}
                onClick={() => setPanel({ kind: 'attendance', id: worker.id, date: day })}>{i + 1}</button>;
            })}</div>
          <div className="legend">{(['full', 'half', 'absent', 'holiday'] as Status[]).map(s => <StatusMark key={s} status={s} />)}</div>
          <div className="totals"><span>Month earned <strong>{rupees(monthEarned)}</strong></span><span>Money paid <strong>{rupees(monthPayments.reduce((n, t) => n + t.amount, 0))}</strong></span></div>
        </section>
        <div className="section-heading"><h2>Transactions</h2></div>
        {!historyPayments.length && <div className="card empty"><Wallet size={24} /><p>No transactions yet.</p></div>}
        <div className="stack">{historyPayments.map(t => <button className="card transaction-row" key={t.id} onClick={() => openPayment(worker.id, t.type, t.date, t.id)}>
          <span className="tile-icon"><Wallet size={20} /></span><span className="worker-info"><strong>{t.type === 'advance' ? 'Money taken' : 'Salary paid'}</strong><small>{dateLabel(t.date)}{t.note ? ' · ' + t.note : ''}</small></span><strong>{rupees(t.amount)}</strong><Pencil size={17} />
        </button>)}</div>
        <div className="section-heading"><h2>Edit history</h2></div>
        <div className="stack">{data.editLog.filter(e => [e.oldValue, e.newValue].some(v => v?.workerId === worker.id)).slice().reverse().map((e, i) =>
          <div className="card log-row" key={i}><strong>{e.recordType === 'attendance' ? 'Attendance' : 'Transaction'}</strong><small>{new Date(e.changedAt).toLocaleString('en-IN')}</small>
            <span>{e.oldValue ? ('status' in e.oldValue ? statusWords[e.oldValue.status] : rupees(e.oldValue.amount)) : 'New'} → {e.newValue ? ('status' in e.newValue ? statusWords[e.newValue.status] : rupees(e.newValue.amount)) : 'Deleted'}</span></div>)}</div>
      </>}
      {view === 'settings' && <>
        <div className="page-heading"><div><p className="eyebrow">HazriKhata</p><h1>Settings</h1></div></div>
        <section className="card settings-card"><h2>Backup and restore</h2>
          <p>{data.lastBackupAt ? 'Last backup: ' + new Date(data.lastBackupAt).toLocaleString('en-IN') : 'No backup yet.'}</p>
          {backupReminderDue(data.lastBackupAt, new Date()) && <p className="reminder-text">A backup is due.</p>}
          <button className="primary wide" disabled={busy} onClick={() => void run(() => shareBackup(repo), 'Backup shared')}><Upload size={20} /> Back up now</button>
          <button className="secondary wide" disabled={busy} onClick={() => void startRestore()}><Download size={20} /> Restore</button>
        </section>
        <footer className="settings-credit">{CREATOR_CREDIT}</footer>
      </>}
    </main>
    {notice && <div className="toast" role="status">{notice}</div>}
    {panel && <Sheet title={panelTitle} onClose={() => setPanel(null)}>
      {panel.kind === 'workerDay' && panelWorker && <>
        <p className="sheet-sub">{dateLabel(panel.date)} · <StatusMark status={data.attendance.find(a => a.workerId === panel.id && a.date === panel.date)?.status} /></p>
        <div className="sheet-balance"><Balance amount={balance(panelWorker)} /></div>
        <div className="action-grid">{(['absent', 'half', 'full'] as Status[]).map(s => <button className="secondary" key={s} disabled={busy} onClick={() => void mark(panel.id, panel.date, s)}><StatusMark status={s} /></button>)}</div>
        <button className="primary wide" onClick={() => openPayment(panel.id, 'advance', panel.date)}><Wallet size={20} /> Money taken</button>
        <button className="secondary wide" onClick={() => openPayment(panel.id, 'salary_paid', panel.date)}><Wallet size={20} /> Salary paid</button>
        <button className="secondary wide" onClick={() => openHistory(panel.id)}><History size={20} /> Worker history</button>
        <div className="link-actions"><button onClick={() => setPanel({ kind: 'salary', id: panel.id })}>Change salary</button>
          <button onClick={() => archiveWorker(panelWorker)}>Archive worker</button></div>
      </>}
      {isForm && <form onSubmit={submitPanel}>
        {panel.kind === 'store' && <><Field label="Store name"><input name="name" required defaultValue={data.stores.find(s => s.id === panel.id)?.name ?? ''} /></Field>
          {panel.id && <button type="button" className="secondary wide" onClick={() => deleteStore(panel.id!, data.stores.find(s => s.id === panel.id)!.name)}><Trash2 size={19} /> Delete store</button>}</>}
        {panel.kind === 'worker' && <>
          <Field label="Worker name"><input name="name" required /></Field>
          <Field label="Join date"><input name="joinDate" type="date" required defaultValue={today} /></Field>
          <Field label="Monthly salary (₹)"><input name="salary" inputMode="decimal" required placeholder="Enter salary" /></Field></>}
        {panel.kind === 'salary' && <>
          <Field label="Monthly salary (₹)"><input name="salary" inputMode="decimal" required /></Field>
          <Field label="Applies from month"><input name="month" type="month" required defaultValue={date.slice(0, 7)} /></Field></>}
        {panel.kind === 'payment' && <>
          <Field label="Amount (₹)"><input name="amount" inputMode="decimal" required defaultValue={panelPayment ? moneyInput(panelPayment.amount) : ''} /></Field>
          <Field label="Date"><input name="date" type="date" required defaultValue={panel.date} /></Field>
          <Field label="Note (optional)"><input name="note" defaultValue={panelPayment?.note ?? ''} /></Field>
          {panelPayment && <button type="button" className="secondary wide" onClick={() => deletePayment(panelPayment)}><Trash2 size={19} /> Delete payment</button>}</>}
        {panel.kind === 'attendance' && <>
          <p>{dateLabel(panel.date)}</p>
          <Field label="Attendance"><select name="status" defaultValue={panelMark?.status ?? 'full'}>
            {(['full', 'half', 'absent', 'holiday'] as Status[]).map(s => <option key={s} value={s}>{statusWords[s]}</option>)}
          </select></Field>
          {panelMark && <button type="button" className="secondary wide" onClick={() => removeMark(panel.id, panel.date)}><Trash2 size={19} /> Delete attendance</button>}</>}
        <button className="primary wide" type="submit" disabled={busy}>Save</button>
      </form>}
    </Sheet>}
    {confirm && <Sheet title={confirm.title} overlay onClose={() => setConfirm(null)}>
      <p>{confirm.body}</p>
      {confirm.typed && <Field label="Store name"><input value={typed} onChange={e => setTyped(e.target.value)} /></Field>}
      <button className="primary wide" disabled={busy || (!!confirm.typed && typed !== confirm.typed)}
        onClick={async () => { if (await confirm.action()) setConfirm(null); }}>{confirm.label}</button>
      <button className="secondary wide" onClick={() => setConfirm(null)}>Cancel</button>
    </Sheet>}
  </div>;
}
