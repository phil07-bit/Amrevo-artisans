import pg from 'pg';

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

// Return bigint (int8) columns as JS numbers. Safe: pesewas amounts stay far below 2^53.
pg.types.setTypeParser(20, (v) => Number(v));

export const createPool = (url: string): Db => new pg.Pool({ connectionString: url, max: 10 });

/** Run fn in a transaction; rolls back on any thrown error. */
export async function withTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
