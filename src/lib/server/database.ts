import { error } from '@sveltejs/kit';
import pg from 'pg';

export type Connection = pg.Client;

export async function transaction<T>(platform: App.Platform | undefined, run: (connection: Connection) => Promise<T>): Promise<T> {
  const connectionString = platform?.env.HYPERDRIVE?.connectionString ?? platform?.env.DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connectionString) error(503, 'The database connection has not been configured.');
  const db = new pg.Client({ connectionString, connectionTimeoutMillis: 5_000 });
  try {
    await db.connect();
    await db.query('begin');
    const result = await run(db);
    await db.query('commit');
    return result;
  } catch (cause) {
    await db.query('rollback').catch(() => undefined);
    throw cause;
  } finally {
    await db.end();
  }
}
