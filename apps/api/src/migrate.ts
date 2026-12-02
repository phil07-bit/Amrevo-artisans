import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, type Db, withTx } from './db';

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = join(here, '..', 'migrations');

/** Apply migrations/*.sql in filename order, each once, each in its own transaction. */
export async function migrate(db: Db, dir = DEFAULT_DIR, log: (m: string) => void = console.log): Promise<string[]> {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = await readFile(join(dir, f), 'utf8');
    await withTx(db, async (tx) => {
      await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
    });
    log(`applied ${f}`);
    applied.push(f);
  }
  return applied;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error('DATABASE_URL is required'); process.exit(1); }
  const db = createPool(url);
  migrate(db).then(() => db.end()).catch((e) => { console.error(e); process.exit(1); });
}
