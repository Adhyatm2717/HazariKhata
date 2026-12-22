import { DatabaseSync } from 'node:sqlite';
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { schema } from '../dist/database.js';

export const adb = process.env.HAZRI_ADB || `${process.env.ANDROID_HOME || process.env.HOME + '/Library/Android/sdk'}/platform-tools/adb`;

class DesktopDatabase {
  db = new DatabaseSync(':memory:');
  constructor() { this.db.exec('PRAGMA foreign_keys = ON'); this.db.exec(schema); }
  async query(sql, values = []) { return this.db.prepare(sql).all(...values).map(r => ({ ...r })); }
  async batch(statements) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const s of statements) this.db.prepare(s.sql).run(...s.values);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  async close() { this.db.close(); }
}

class AndroidDatabase {
  pending = [];
  constructor() {
    const id = randomUUID();
    this.path = `/data/local/tmp/hazri-test-${id}.db`;
    const jar = process.env.HAZRI_ANDROID_BRIDGE;
    if (!jar || !/^\/data\/local\/tmp\/[\w.-]+$/.test(jar)) throw new Error('Android bridge not installed');
    this.proc = spawn(adb, ['shell', '-T', `CLASSPATH=${jar} app_process /system/bin AndroidSqliteBridge ${this.path}`]);
    const lines = createInterface({ input: this.proc.stdout });
    lines.on('line', line => {
      const next = this.pending.shift();
      if (!next) return;
      try { const response = JSON.parse(line); response.error ? next.reject(new Error(response.error)) : next.resolve(response.result); }
      catch (error) { next.reject(error); }
    });
    let stderr = '';
    this.proc.stderr.on('data', b => { stderr += b; });
    this.exited = new Promise(resolve => {
      this.proc.on('error', error => { for (const p of this.pending.splice(0)) p.reject(error); resolve(); });
      this.proc.on('exit', code => {
        for (const p of this.pending.splice(0)) p.reject(new Error(`Android bridge exited ${code}: ${stderr}`));
        resolve();
      });
    });
  }
  request(request) {
    return new Promise((resolve, reject) => {
      this.pending.push({ resolve, reject });
      this.proc.stdin.write(JSON.stringify(request) + '\n');
    });
  }
  async init() { await this.batch(schema.split(';').map(sql => sql.trim()).filter(Boolean).map(sql => ({ sql, values: [] }))); }
  async query(sql, values = []) { return this.request({ op: 'query', sql, values }); }
  async batch(statements) { await this.request({ op: 'batch', statements }); }
  async close() {
    this.proc.stdin.end();
    await this.exited;
    execFileSync(adb, ['shell', 'rm', '-f', this.path, this.path + '-journal', this.path + '-wal', this.path + '-shm']);
  }
}
export async function openTestDatabase() {
  if (process.env.HAZRI_SQLITE_DRIVER === 'android') {
    const db = new AndroidDatabase();
    try { await db.init(); return db; } catch (error) { await db.close(); throw error; }
  }
  return new DesktopDatabase();
}
