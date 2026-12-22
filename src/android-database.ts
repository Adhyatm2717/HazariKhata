import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Repository, schema, type Database, type Row, type SqlValue, type Statement } from './database.js';

export class CapacitorDatabase implements Database {
  constructor(private connection: SQLiteDBConnection) {}
  async query(sql: string, values: SqlValue[] = []): Promise<Row[]> {
    const result = await this.connection.query(sql, values);
    return (result.values ?? []) as Row[];
  }
  async batch(statements: Statement[]): Promise<void> {
    if (!statements.length) return;
    // The plugin executes the entire set in one native SQLite transaction.
    await this.connection.executeSet(statements.map(s => ({ statement: s.sql, values: s.values })), true);
  }
}

export async function openAndroidDatabase(): Promise<{ repository: Repository; close: () => Promise<void> }> {
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  const connection = await sqlite.createConnection('hazrikhata', false, 'no-encryption', 1, false);
  await connection.open();
  try {
    await connection.execute('PRAGMA foreign_keys = ON;', false);
    await connection.execute(schema, true);
    return { repository: new Repository(new CapacitorDatabase(connection)), close: async () => {
      await sqlite.closeConnection('hazrikhata', false);
    } };
  } catch (error) {
    await sqlite.closeConnection('hazrikhata', false);
    throw error;
  }
}
