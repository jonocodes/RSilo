// Runs a real remoteStorage.js build in Chromium against the offline server:
// discovery picks the PKCE code flow (protocol §10.1), the Owner approves on
// the real consent page, the app syncs a file, and an expired access token is
// renewed with the refresh token. Skipped unless RSILO_RSJS_BUNDLE points at a
// built remotestorage.js; CI does not run it. PKCE needs remoteStorage.js after
// 2.0.0-beta.10 (master until the next release):
//
//   git clone https://github.com/remotestorage/remotestorage.js /tmp/rsjs
//   (cd /tmp/rsjs && npm ci --ignore-scripts && npm run build:dev)
//   RSILO_RSJS_BUNDLE=/tmp/rsjs/release/remotestorage.js \
//   bun run test -- test/e2e/remotestoragejs-live.test.ts
//
// Chromium comes from `bunx playwright install chromium`, or CHROME_PATH where
// that one will not launch (see docs/development.md).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'child_process';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { createServer, type Server } from 'http';
import { tmpdir } from 'os';
import { join } from 'path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createSqliteD1 } from '../../src/services/db/sqlite';
import { waitForServer } from './helpers';

const bundle = process.env.RSILO_RSJS_BUNDLE;

const SERVER_URL = 'http://localhost:8792';
const APP_PORT = 8793;
const APP_URL = `http://localhost:${APP_PORT}/`;
const TOKEN_URL = `${SERVER_URL}/oauth/alice/token`;
const TEXT = 'hi from remoteStorage.js';

// The app: remoteStorage.js claiming one module, no local cache, every event recorded.
const APP_HTML = `<!doctype html><meta charset="utf-8"><title>remoteStorage.js against RSilo</title>
<script src="/remotestorage.js"></script>
<script>
  window.events = [];
  const rs = new RemoteStorage({ cache: false });
  rs.access.claim('e2e', 'rw');
  window.rs = rs;
  for (const name of ['ready', 'connected', 'not-connected', 'disconnected', 'error']) {
    rs.on(name, (e) => window.events.push(name + (e ? ' ' + String(e) : '')));
  }
</script>`;

// What the page exposes, as seen from page.evaluate.
interface AppWindow {
  events: string[];
  rs: {
    connect(userAddress: string): void;
    remote: { token?: string | null; refreshToken?: string | null; TOKEN_URL?: string };
    scope(path: string): {
      storeFile(contentType: string, path: string, body: string): Promise<unknown>;
      getFile(path: string, maxAge: false): Promise<{ data: string }>;
    };
  };
}

describe.skipIf(!bundle)('remoteStorage.js against the offline server', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rsilo-rsjs-'));
  const dbPath = join(dir, 'remotestorage.db');
  let server: ReturnType<typeof spawn>;
  let app: Server;
  let browser: Browser;
  let page: Page;
  const tokenRequests: string[] = [];

  beforeAll(async () => {
    server = spawn('bun', ['run', 'src/server-offline.ts'], {
      env: { ...process.env, STORAGE_DIR: join(dir, 'storage'), DB_PATH: dbPath, PORT: '8792' },
      stdio: 'ignore',
    });
    const script = readFileSync(bundle!);
    app = createServer((req, res) => {
      if (req.url === '/remotestorage.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(script);
      if (req.url === '/favicon.ico') return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(APP_HTML);
    });
    await new Promise<void>((resolve) => app.listen(APP_PORT, resolve));
    await waitForServer(SERVER_URL);

    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    page = await browser.newPage();
    page.on('request', (r) => {
      // postDataJSON parses form bodies too.
      if (r.url() === TOKEN_URL) tokenRequests.push((r.postDataJSON() as { grant_type?: string } | null)?.grant_type ?? '?');
    });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => app?.close(resolve));
    server?.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  const session = () => page.evaluate(() => {
    const { remote } = (globalThis as unknown as AppWindow).rs;
    return { token: remote.token, refreshToken: remote.refreshToken, tokenURL: remote.TOKEN_URL };
  });
  const readBack = () => page.evaluate(
    async () => (await (globalThis as unknown as AppWindow).rs.scope('/e2e/').getFile('hello.txt', false)).data,
  );

  it('connects with the PKCE code flow and gets a refresh token', async () => {
    await page.goto(APP_URL);
    await page.waitForFunction(() => (globalThis as unknown as AppWindow).events.includes('ready'));
    await page.evaluate(() => (globalThis as unknown as AppWindow).rs.connect('alice@localhost:8792'));

    // Offline requests to localhost are signed in as the dev identity (the Owner).
    await page.waitForURL((url) => url.href.startsWith(`${SERVER_URL}/account/oauth/authorize`));
    const consent = new URL(page.url()).searchParams;
    expect(consent.get('response_type')).toBe('code');
    expect(consent.get('code_challenge_method')).toBe('S256');
    expect(consent.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);

    await page.click('button[value="approve"]');
    await page.waitForURL((url) => url.href.startsWith(APP_URL));
    await page.waitForFunction(() => (globalThis as unknown as AppWindow).events.includes('connected'), null, { timeout: 15_000 });

    expect(tokenRequests).toEqual(['authorization_code']);
    const { token, refreshToken, tokenURL } = await session();
    expect(token).toBeTruthy();
    expect(refreshToken).toBeTruthy();
    expect(tokenURL).toBe(TOKEN_URL);
  });

  it('stores and reads a document', async () => {
    await page.evaluate(
      (text) => (globalThis as unknown as AppWindow).rs.scope('/e2e/').storeFile('text/plain', 'hello.txt', text),
      TEXT,
    );
    expect(await readBack()).toBe(TEXT);
  });

  it('renews an expired access token with the refresh token', async () => {
    const before = await session();
    const db = createSqliteD1(dbPath);
    await db.prepare('UPDATE oauth_tokens SET expires_at = unixepoch() - 60').run();
    tokenRequests.length = 0;

    expect(await readBack()).toBe(TEXT);
    expect(tokenRequests).toEqual(['refresh_token']);
    const after = await session();
    expect(after.token).toBeTruthy();
    expect(after.token).not.toBe(before.token);
    // Refresh tokens rotate on use (oauth.ts).
    expect(after.refreshToken).not.toBe(before.refreshToken);
  });
});
