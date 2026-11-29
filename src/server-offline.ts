import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { mountRoutes } from './routes/mount';
import { corsMiddleware } from './middleware/cors';
import { mountDocs } from './routes/docs';
import { rawRequestPath } from './protocol/item-path';
import { LocalStorage } from './services/local-storage';
import { createSqliteD1 } from './services/db/sqlite';
import { loadDevVars } from './dev-vars';
import { DEV_OWNER_EMAIL, S3_VARS, resolveAccountUsername } from './config';
import type { HonoEnv } from './types';

loadDevVars('.dev.vars');

const STORAGE_DIR = process.env.STORAGE_DIR || 'data/storage';
const DB_PATH = process.env.DB_PATH || 'data/remotestorage.db';
const port = parseInt(process.env.PORT || '8787');
// Loopback by default: the dev identity trusts the Host header, which anyone
// on the network could set to localhost if the server listened on every
// interface. Listening beyond loopback (LISTEN_HOST=0.0.0.0 in the Docker
// image) therefore switches the dev identity off; bearer tokens still work.
const LISTEN_HOST = process.env.LISTEN_HOST || '127.0.0.1';
const LOOPBACK = LISTEN_HOST === 'localhost' || LISTEN_HOST === '::1' || /^127\./.test(LISTEN_HOST);
// Offline mode is dev mode: unset values fall back to the dev defaults, with
// the public origin following the port actually listened on. The origin is
// set explicitly because, unlike Cloudflare's edge, a plain Node server does
// not vet the Host header, so the request origin is not trusted here. Requests to
// localhost are signed in as the dev identity (RSILO_DEV_EMAIL, default
// OWNER_EMAIL), since there is no Cloudflare Access in front of this server.
const ACCOUNT_USERNAME = resolveAccountUsername({ ...process.env, RSILO_DEV_MODE: 'true' });
const OWNER_EMAIL = process.env.OWNER_EMAIL || DEV_OWNER_EMAIL;
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || `http://localhost:${port}`;

const localStorage = new LocalStorage(STORAGE_DIR);
const db = createSqliteD1(DB_PATH);

// Route on the raw path, as the Worker does (src/index.ts).
const app = new Hono<HonoEnv>({ getPath: rawRequestPath });

app.use('*', corsMiddleware());

app.use('*', async (c, next) => {
  c.env.STORAGE = localStorage;
  // The SQLite shim implements the part of the D1 API that RSilo uses.
  c.env.DB = db as unknown as D1Database;
  c.env.RSILO_DEV_MODE = 'true';
  c.env.ACCOUNT_USERNAME = ACCOUNT_USERNAME;
  c.env.OWNER_EMAIL = OWNER_EMAIL;
  if (process.env.RSILO_DEV_EMAIL) c.env.RSILO_DEV_EMAIL = process.env.RSILO_DEV_EMAIL;
  c.env.PUBLIC_BASE_URL = PUBLIC_BASE_URL;
  if (!LOOPBACK) c.env.RSILO_DEV_IDENTITY = 'off';
  // S3_* in the environment (e.g. a local MinIO) replace the local directory.
  for (const name of [...S3_VARS, 'MAX_OBJECT_SIZE_BYTES'] as const) {
    if (process.env[name]) c.env[name] = process.env[name];
  }
  await next();
});

mountRoutes(app);

app.get('/health', (c) => c.json({ status: 'ok', mode: 'offline' }));

mountDocs(app);

console.log(`RemoteStorage Worker (offline mode)`);
console.log(`Storage: ${process.env.S3_ENDPOINT ? `S3 bucket ${process.env.S3_BUCKET} at ${process.env.S3_ENDPOINT}` : STORAGE_DIR}`);
console.log(`Database: ${DB_PATH}`);
console.log(`Account: ${ACCOUNT_USERNAME} at ${PUBLIC_BASE_URL} (owner ${OWNER_EMAIL})`);
console.log(`Listening on http://${LOOPBACK ? 'localhost' : LISTEN_HOST}:${port}`);
if (!LOOPBACK) console.log(`Dev identity off: listening on ${LISTEN_HOST}, beyond loopback. /account and /debug need an identity source; storage works with bearer tokens.`);

serve({
  fetch: app.fetch,
  port,
  hostname: LISTEN_HOST,
});

process.on('SIGINT', () => {
  console.log('\nShutting down...');
  db.close();
  process.exit(0);
});