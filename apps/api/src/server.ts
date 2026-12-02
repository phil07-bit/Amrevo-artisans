import { buildApp } from './app';
import { loadConfig } from './config';
import { createPool } from './db';
import { ConsoleSms } from './lib/sms';
import { sweep } from './services/matching';

const config = loadConfig();
const db = createPool(config.databaseUrl);
// TODO(M2): replace ConsoleSms with a real provider (Hubtel / Africa's Talking) behind the same interface.
const app = await buildApp({ db, sms: new ConsoleSms(), config });

// In-process offer sweep. Fine for one instance; move to a worker with a DB lock when scaling out.
const timer = setInterval(() => { sweep(db).catch((e) => app.log.error(e, 'sweep failed')); }, 5_000);

const shutdown = async () => { clearInterval(timer); await app.close(); await db.end(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.port, host: '0.0.0.0' });
