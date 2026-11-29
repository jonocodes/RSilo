// Drives `bun run dev-token` as a process against a throwaway offline DB, and
// checks the token it prints against the server's storage routes on that DB.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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

// PUTs a document at `path` in `account`'s storage with `token`, through a
// server for that Account on the script's DB.
// `--d1` runs node_modules/.bin/wrangler from the cwd: a fake that records
// the SQL it is given and succeeds.
function fakeWrangler(): () => string {
  mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
  const bin = join(dir, 'node_modules', '.bin', 'wrangler');
  writeFileSync(bin, `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${join(dir, 'wrangler.log')}"\n`);
  chmodSync(bin, 0o755);
  return () => readFileSync(join(dir, 'wrangler.log'), 'utf8');
}

async function putAs(account: string, token: string, path = 'documents/x.txt'): Promise<number> {
  const db = createSqliteD1(join(dir, 'db.sqlite'));
  try {
    const env = {
      STORAGE: new MemoryStorage(),
      DB: db,
      ACCOUNT_USERNAME: account,
      OWNER_EMAIL: 'owner@example.com',
      PUBLIC_BASE_URL: 'http://localhost:8787',
    };
    const res = await createServer({}).request(`http://localhost:8787/storage/${account}/${path}`, {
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
    expect(await putAs('carol', res.stdout)).toBe(201);
  });

  it('reads ACCOUNT_USERNAME from .dev.vars, as the offline server does', async () => {
    writeFileSync(join(dir, '.dev.vars'), 'ACCOUNT_USERNAME=dave\nRSILO_DEV_MODE=true\n');
    expect(devToken(['alice']).status).not.toBe(0);
    const res = devToken([]);
    expect(res.status, res.stderr).toBe(0);
    expect(await putAs('dave', res.stdout)).toBe(201);
  });

  it('takes a lone scopes argument as the scopes for the Account', async () => {
    const res = devToken(['*:rw'], { ACCOUNT_USERNAME: 'alice' });
    expect(res.status, res.stderr).toBe(0);
    expect(await putAs('alice', res.stdout, 'opendal/x.txt')).toBe(201);
  });

  it('accepts quoted values in .dev.vars, as wrangler does', async () => {
    writeFileSync(join(dir, '.dev.vars'), 'ACCOUNT_USERNAME="dave"\n');
    const res = devToken([]);
    expect(res.status, res.stderr).toBe(0);
    expect(await putAs('dave', res.stdout)).toBe(201);
  });

  it('refuses to run when ACCOUNT_USERNAME is invalid', () => {
    const res = devToken(['Bad'], { ACCOUNT_USERNAME: 'Bad' });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('ACCOUNT_USERNAME must match');
  });

  describe('--d1', () => {
    // `wrangler dev` reads wrangler.toml [vars] and .dev.vars, never the shell.
    it('takes the Account from .dev.vars, ignoring the shell', () => {
      const sql = fakeWrangler();
      writeFileSync(join(dir, '.dev.vars'), 'ACCOUNT_USERNAME=dave\n');
      const env = { ACCOUNT_USERNAME: 'bob' };
      const refused = devToken(['--d1', 'bob'], env);
      expect(refused.status).not.toBe(0);
      expect(refused.stderr).toContain('"dave"');
      const res = devToken(['--d1'], env);
      expect(res.status, res.stderr).toBe(0);
      expect(sql()).toContain("'dave'");
      expect(sql()).not.toContain("'bob'");
    });

    it('takes the Account from wrangler.toml [vars], and defaults to "me" outside dev mode', () => {
      fakeWrangler();
      writeFileSync(join(dir, 'wrangler.toml'), 'name = "rsilo"\n\n[vars]\nACCOUNT_USERNAME = "erin"\n');
      expect(devToken(['--d1', 'erin']).status).toBe(0);
      writeFileSync(join(dir, 'wrangler.toml'), 'name = "rsilo"\n');
      const res = devToken(['--d1', 'alice'], { RSILO_DEV_MODE: 'true' });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain('"me"');
    });
  });
});
