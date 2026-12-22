import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { createBackup, previewBackup, restoreBackup } from './backup.js';
import { Repository } from './database.js';

export async function shareBackup(repo: Repository, now = new Date()): Promise<void> {
  const exportedAt = now.toISOString();
  const json = await createBackup(repo, exportedAt);
  const file = await Filesystem.writeFile({ path: `HazriKhata-${exportedAt.replace(/[:.]/g, '-')}.json`,
    data: json, directory: Directory.Cache, encoding: Encoding.UTF8 });
  await Share.share({ title: 'HazriKhata backup', files: [file.uri], dialogTitle: 'Back up now' });
  // The share API reports completion of the share flow, not delivery by the receiving app.
  await repo.update(data => ({ ...data, lastBackupAt: exportedAt }));
}

export async function pickBackup(): Promise<{ json: string; exportedAt: string } | null> {
  const result = await FilePicker.pickFiles({ types: ['application/json', 'application/octet-stream'], limit: 1, readData: true });
  const file = result.files[0];
  if (!file?.data) return null;
  const bytes = Uint8Array.from(atob(file.data), c => c.charCodeAt(0));
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const { exportedAt } = await previewBackup(json);
  return { json, exportedAt };
}
export async function confirmRestore(repo: Repository, json: string, confirmed: boolean): Promise<void> {
  await restoreBackup(repo, json, confirmed);
}
