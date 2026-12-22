import { useEffect, useRef, type ReactNode } from 'react';
import { X, Circle, CircleDashed, CalendarDays } from 'lucide-react';
import type { Status } from './ledger.js';

export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function dateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const value = new Date(y, m - 1, d);
  return `${d} ${value.toLocaleString('en-IN', { month: 'short' })}, ${value.toLocaleString('en-IN', { weekday: 'short' })}`;
}
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}
export function rupees(paise: number): string {
  return `₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function parseRupees(value: string): number {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) throw new Error('Enter a valid amount with up to two decimal places.');
  const [whole, fraction = ''] = value.trim().split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise <= 0) throw new Error('Enter an amount greater than zero.');
  return paise;
}
export const statusWords: Record<Status, string> = { full: 'Full day', half: 'Half day', absent: 'Absent', holiday: 'Holiday' };
function CircleHalf({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" />
  </svg>;
}
export function StatusMark({ status }: { status?: Status }) {
  const Icon = status === 'full' ? Circle : status === 'half' ? CircleHalf : status === 'holiday' ? CalendarDays : CircleDashed;
  return <span className={`status ${status ?? 'unmarked'}`}><Icon size={17} fill={status === 'full' ? 'currentColor' : 'none'} aria-hidden />{status ? statusWords[status] : 'Not marked'}</span>;
}
export function Balance({ amount }: { amount: number }) {
  return <span className={`balance ${amount < 0 ? 'negative' : 'positive'}`}><small>{amount < 0 ? 'Extra taken' : 'Can take'}</small><strong>{rupees(amount)}</strong></span>;
}
export function Sheet({ title, children, onClose, overlay = false }: { title: string; children: ReactNode; onClose: () => void; overlay?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.contains(document.activeElement)) { e.stopImmediatePropagation(); closeRef.current(); }
    };
    document.addEventListener('keydown', handle, true);
    return () => { document.removeEventListener('keydown', handle, true); previous?.focus(); };
  }, []);
  return <div className={`scrim ${overlay ? 'upper' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
      <div className="sheet-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={22} /></button></div>
      {children}
    </div>
  </div>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
