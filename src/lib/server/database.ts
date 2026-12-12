import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import pg from 'pg';

export type Connection = pg.Client;

export async function transaction<T>(run: (connection: Connection) => Promise<T>): Promise<T> {
  const connectionString = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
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
