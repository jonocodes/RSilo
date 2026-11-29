// Drives `bun run dev-token` as a process against a throwaway offline DB, and
// checks the token it prints against the server's storage routes on that DB.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from '../src/index';
import { createSqliteD1 } from '../src/services/db/sqlite';
import { MemoryStorage } from './helpers/memory-storage';

const DEV_TOKEN = resolve('src/scripts/dev-token.ts');

let dir: string;

beforeEach(() => {
  // A fresh cwd, so no .dev.vars from the checkout leaks in.
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'rsilo-dev-token-')));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function devToken(args: string[], env: Record<string, string> = {}) {
  const res = spawnSync('bun', ['run', DEV_TOKEN, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      DB_PATH: join(dir, 'db.sqlite'),
      ...env,
    },
  });
  return { status: res.status, stdout: res.stdout.trim(), stderr: res.stderr };
}

// PUTs a document at `path` under `username` with `token`, through a server on the script's DB.
async function putAs(username: string, token: string, accountUsername: string, path = 'documents/x.txt'): Promise<number> {
  const db = createSqliteD1(join(dir, 'db.sqlite'));
  try {
    const env = {
      STORAGE: new MemoryStorage(),
      DB: db,
      ACCOUNT_USERNAME: accountUsername,
      OWNER_EMAIL: 'owner@example.com',
      PUBLIC_BASE_URL: 'http://localhost:8787',
    };
    const res = await createServer({}).request(`http://localhost:8787/storage/${username}/${path}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
      body: 'x',
    }, env);
    return res.status;
  } finally {
    db.close();
  }
}

describe('bun run dev-token', () => {
  it('refuses a username other than the Account, naming the Account and ACCOUNT_USERNAME', () => {
    const res = devToken(['opendal', '*:rw'], { ACCOUNT_USERNAME: 'alice' });
    expect(res.status).not.toBe(0);
    expect(res.stdout).toBe('');
    expect(res.stderr).toContain('"alice"');
    expect(res.stderr).toContain('ACCOUNT_USERNAME');
    expect(res.stderr).not.toContain('Created user opendal');
  });

  it('without a username, issues a token for the configured Account that storage accepts', async () => {
    const res = devToken([], { ACCOUNT_USERNAME: 'carol' });
    expect(res.status, res.stderr).toBe(0);
    expect(await putAs('carol', res.stdout, 'carol')).toBe(201);
  });

  it('reads ACCOUNT_USERNAME from .dev.vars, as the offline server does', async () => {
    writeFileSync(join(dir, '.dev.vars'), 'ACCOUNT_USERNAME=dave\nRSILO_DEV_MODE=true\n');
    expect(devToken(['alice']).status).not.toBe(0);
    const res = devToken([]);
    expect(res.status, res.stderr).toBe(0);
    expect(await putAs('dave', res.stdout, 'dave')).toBe(201);
  });

  it('takes a lone scopes argument as the scopes for the Account', async () => {
    const res = devToken(['*:rw'], { ACCOUNT_USERNAME: 'alice' });
    expect(res.status, res.stderr).toBe(0);
    expect(await putAs('alice', res.stdout, 'alice', 'opendal/x.txt')).toBe(201);
  });
});
