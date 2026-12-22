import { Repository, timestamp, validateData, type AppData } from './database.js';

const format = 'HazriKhata';
const version = 1;
type Payload = { format: string; version: number; exportedAt: string; data: AppData };

async function digest(payload: Payload): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
export async function encodeBackup(data: AppData, exportedAt: string): Promise<string> {
  const payload: Payload = { format, version, exportedAt: timestamp(exportedAt), data: validateData(data) };
  return JSON.stringify({ ...payload, checksum: await digest(payload) });
}
export async function previewBackup(json: string): Promise<{ exportedAt: string; data: AppData }> {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { throw new Error('Invalid backup file'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid backup file');
  const p = parsed as Record<string, unknown>;
  if (p.format !== format || p.version !== version || typeof p.checksum !== 'string') throw new Error('Wrong backup format');
  const exportedAt = timestamp(p.exportedAt);
  const data = validateData(p.data);
  // Hash the original JSON data so changes to any field are detected.
  const payload = { format, version, exportedAt, data: p.data as AppData };
  if (await digest(payload) !== p.checksum) throw new Error('Backup checksum does not match');
  return { exportedAt, data };
}
export async function createBackup(repo: Repository, now: string): Promise<string> {
  return encodeBackup(await repo.getData(), now);
}
export async function restoreBackup(repo: Repository, json: string, confirmed: boolean): Promise<void> {
  const backup = await previewBackup(json);
  if (!confirmed) throw new Error('Restore requires confirmation');
  await repo.replaceData(backup.data);
}
