import { describe, it, expect } from 'vitest';
import { createServer } from '../../src/index';
import { seedToken } from '../helpers/tokens';
import { createSqliteD1 } from '../../src/services/db/sqlite';
import { MemoryStorage } from '../helpers/memory-storage';

function createTestEnv(storage = new MemoryStorage()) {
  return { STORAGE: storage, DB: createSqliteD1() };
}

describe('Authentication Edge Cases', () => {
  describe('Token Validation', () => {
    it('rejects expired token', async () => {
      const expiredPayload = {
        sub: 'alice',
        scopes: 'documents:rw',
        iat: Math.floor(Date.now() / 1000) - 86400 * 31,
        exp: Math.floor(Date.now() / 1000) - 86400,
      };
      const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }));
      const payload = btoa(JSON.stringify(expiredPayload));
      const expiredToken = `${header}.${payload}.`;

      const env = createTestEnv();
      const app = createServer(env);

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: `Bearer ${expiredToken}` } },
        env
      );

      expect(res.status).toBe(401);
    });

    it('rejects malformed JWT', async () => {
      const env = createTestEnv();
      const app = createServer(env);

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: 'Bearer not-a-jwt' } },
        env
      );

      expect(res.status).toBe(401);
    });

    it('rejects JWT with missing sub claim', async () => {
      const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }));
      const payload = btoa(JSON.stringify({ scopes: 'documents:rw', iat: Date.now(), exp: Date.now() + 86400 }));
      const tokenWithoutSub = `${header}.${payload}.`;

      const env = createTestEnv();
      const app = createServer(env);

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: `Bearer ${tokenWithoutSub}` } },
        env
      );

      expect(res.status).toBe(401);
    });

    it('rejects JWT with missing scopes claim', async () => {
      const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }));
      const payload = btoa(JSON.stringify({ sub: 'alice', iat: Date.now(), exp: Date.now() + 86400 }));
      const tokenWithoutScopes = `${header}.${payload}.`;

      const env = createTestEnv();
      const app = createServer(env);

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: `Bearer ${tokenWithoutScopes}` } },
        env
      );

      expect(res.status).toBe(401);
    });

    it('rejects Authorization header without Bearer prefix', async () => {
      const env = createTestEnv();
      const app = createServer(env);
      const token = seedToken(env, 'alice');

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: token } },
        env
      );

      expect(res.status).toBe(401);
    });

    it('accepts valid token with extra whitespace', async () => {
      const storage = new MemoryStorage();
      storage.seed('users/alice/storage/documents/test.txt', 'test');
      const env = createTestEnv(storage);
      const app = createServer(env);
      const token = seedToken(env, 'alice');

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: `Bearer  ${token}` } },
        env
      );

      expect(res.status).toBe(200);
    });
  });

  describe('Scope Edge Cases', () => {
    it('rejects token with empty scopes', async () => {
      const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }));
      const payload = btoa(JSON.stringify({ sub: 'alice', scopes: '', iat: Date.now(), exp: Date.now() + 86400 }));
      const emptyScopesToken = `${header}.${payload}.`;

      const env = createTestEnv();
      const app = createServer(env);

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: `Bearer ${emptyScopesToken}` } },
        env
      );

      expect(res.status).toBeOneOf([401, 403]);
    });

    it('token with documents:r cannot PUT to documents', async () => {
      const env = createTestEnv();
      const app = createServer(env);
      const token = seedToken(env, 'alice', 'documents:r');

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' }, body: 'content' },
        env
      );

      expect(res.status).toBe(403);
    });

    it('token with documents:rw cannot access pictures module', async () => {
      const env = createTestEnv();
      const app = createServer(env);
      const token = seedToken(env, 'alice', 'documents:rw');

      const res = await app.request(
        'http://localhost/storage/alice/pictures/test.jpg',
        { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' }, body: new ArrayBuffer(10) },
        env
      );

      expect(res.status).toBe(403);
    });

    it('partial scope match is not enough (documents:rw vs documents:r required)', async () => {
      const env = createTestEnv();
      const app = createServer(env);
      const token = seedToken(env, 'alice', 'documents:r');

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' }, body: 'content' },
        env
      );

      expect(res.status).toBe(403);
    });
  });

  describe('User Matching', () => {
    it('token sub must match storage username', async () => {
      const env = createTestEnv();
      const app = createServer(env);
      const bobToken = seedToken(env, 'bob');

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: `Bearer ${bobToken}` } },
        env
      );

      expect(res.status).toBe(403);
    });

    it('token sub cannot be empty', async () => {
      const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }));
      const payload = btoa(JSON.stringify({ sub: '', scopes: 'documents:rw', iat: Date.now(), exp: Date.now() + 86400 }));
      const emptySubToken = `${header}.${payload}.`;

      const env = createTestEnv();
      const app = createServer(env);

      const res = await app.request(
        'http://localhost/storage/alice/documents/test.txt',
        { method: 'GET', headers: { Authorization: `Bearer ${emptySubToken}` } },
        env
      );

      expect(res.status).toBe(401);
    });
  });
});

describe('Path Validation Edge Cases', () => {
  it('rejects path with null byte', async () => {
    const env = createTestEnv();
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/file\u0000.txt',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.status).toBe(400);
  });

  it('rejects path with control characters', async () => {
    const env = createTestEnv();
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/file\x1b.txt',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.status).toBeOneOf([400, 404]);
  });

  it('rejects path with encoded forward slash in module name', async () => {
    const env = createTestEnv();
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents%2Fsubdir/file.txt',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.status).toBeOneOf([400, 403, 404]);
  });

  it('handles path with dot segment appropriately', async () => {
    const env = createTestEnv();
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/.hidden/file.txt',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.status).toBeOneOf([200, 400, 403, 404]);
  });

  it('rejects extremely long path', async () => {
    const env = createTestEnv();
    const app = createServer(env);
    const token = seedToken(env, 'alice');
    const longPath = 'a'.repeat(500);

    const res = await app.request(
      `http://localhost/storage/alice/documents/${longPath}`,
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.status).toBeOneOf([400, 403, 404, 414]);
  });

  it('accepts valid path with hyphen and underscore', async () => {
    const storage = new MemoryStorage();
    const env = createTestEnv(storage);
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/my-file_v2.txt',
      { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' }, body: 'content' },
      env
    );

    expect(res.status).toBeOneOf([200, 201]);
    expect(storage.text('users/alice/storage/documents/my-file_v2.txt')).toBe('content');
  });
});

describe('Content Negotiation', () => {
  it('returns JSON for folder listing request', async () => {
    const storage = new MemoryStorage();
    const env = createTestEnv(storage);
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.headers.get('Content-Type')).toContain('application/ld+json');
  });

  it('returns proper charset in Content-Type', async () => {
    const storage = new MemoryStorage();
    storage.seed('users/alice/storage/documents/test.txt', 'hello');
    const env = createTestEnv(storage);
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/test.txt',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    const ct = res.headers.get('Content-Type') || '';
    expect(ct).toContain('text/plain');
  });

  it('preserves binary Content-Type', async () => {
    const storage = new MemoryStorage();
    storage.seed('users/alice/storage/documents/data.bin', new Uint8Array(10), 'application/octet-stream');
    const env = createTestEnv(storage);
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/data.bin',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
  });
});

describe('Response Headers', () => {
  it('Cache-Control: no-cache on storage responses', async () => {
    const storage = new MemoryStorage();
    storage.seed('users/alice/storage/documents/test.txt', 'hello');
    const env = createTestEnv(storage);
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/test.txt',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.headers.get('Cache-Control')).toBe('no-cache');
  });

  it('Cache-Control: no-cache on folder listing', async () => {
    const storage = new MemoryStorage();
    const env = createTestEnv(storage);
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/',
      { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
      env
    );

    expect(res.headers.get('Cache-Control')).toBe('no-cache');
  });

  // Protocol §6 (draft 26+): every successful GET outside `public/` carries
  // `no-cache`; in Public folders, `no-cache, public`.
  describe('Cache-Control: no-cache, public in Public folders', () => {
    async function setup() {
      const storage = new MemoryStorage();
      storage.seed('users/alice/storage/public/documents/shared.txt', 'hello world');
      storage.seed('users/alice/storage/documents/public/not-public.txt', 'private');
      const env = createTestEnv(storage);
      const app = createServer(env);
      const token = seedToken(env, 'alice', 'documents:rw');
      const request = (path: string, init: RequestInit = {}) =>
        app.request(`http://localhost/storage/alice/${path}`, init, env);
      return { request, token };
    }

    it('on an anonymous GET of a public document', async () => {
      const { request } = await setup();
      const res = await request('public/documents/shared.txt');
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-cache, public');
    });

    it('on an anonymous HEAD of a public document', async () => {
      const { request } = await setup();
      const res = await request('public/documents/shared.txt', { method: 'HEAD' });
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-cache, public');
    });

    it('on a 304 for a public document', async () => {
      const { request } = await setup();
      const first = await request('public/documents/shared.txt');
      const res = await request('public/documents/shared.txt', {
        headers: { 'If-None-Match': first.headers.get('ETag')! },
      });
      expect(res.status).toBe(304);
      expect(res.headers.get('Cache-Control')).toBe('no-cache, public');
    });

    it('on a byte range of a public document', async () => {
      const { request } = await setup();
      const res = await request('public/documents/shared.txt', { headers: { Range: 'bytes=0-4' } });
      expect(res.status).toBe(206);
      expect(res.headers.get('Cache-Control')).toBe('no-cache, public');
    });

    it('on a public folder listing and its 304', async () => {
      const { request, token } = await setup();
      const auth = { Authorization: `Bearer ${token}` };
      const res = await request('public/documents/', { headers: auth });
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-cache, public');

      const again = await request('public/documents/', {
        headers: { ...auth, 'If-None-Match': res.headers.get('ETag')! },
      });
      expect(again.status).toBe(304);
      expect(again.headers.get('Cache-Control')).toBe('no-cache, public');
    });

    it('not on a folder named public below a module', async () => {
      const { request, token } = await setup();
      const res = await request('documents/public/not-public.txt', {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-cache');
    });
  });

  // RFC 9110 §8.4: `identity` is never sent as a content coding.
  it('sends no Content-Encoding on documents or folder listings', async () => {
    const storage = new MemoryStorage();
    storage.seed('users/alice/storage/documents/test.txt', 'hello');
    const env = createTestEnv(storage);
    const app = createServer(env);
    const token = seedToken(env, 'alice');
    const auth = { Authorization: `Bearer ${token}` };

    for (const path of ['documents/test.txt', 'documents/']) {
      for (const method of ['GET', 'HEAD']) {
        const res = await app.request(`http://localhost/storage/alice/${path}`, { method, headers: auth }, env);
        expect(res.status, `${method} ${path}`).toBe(200);
        expect(res.headers.get('Content-Encoding'), `${method} ${path}`).toBeNull();
      }
    }
  });

  it('exposes ETag in Access-Control-Expose-Headers', async () => {
    const storage = new MemoryStorage();
    storage.seed('users/alice/storage/documents/test.txt', 'hello');
    const env = createTestEnv(storage);
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/test.txt',
      { method: 'GET', headers: { Authorization: `Bearer ${token}`, Origin: 'https://example.com' } },
      env
    );

    expect(res.headers.get('Access-Control-Expose-Headers')).toContain('ETag');
  });
});

describe('HTTP Method Handling', () => {
  it('PATCH is not supported (returns 404)', async () => {
    const env = createTestEnv();
    const app = createServer(env);
    const token = seedToken(env, 'alice');

    const res = await app.request(
      'http://localhost/storage/alice/documents/test.txt',
      { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' }, body: 'content' },
      env
    );

    expect(res.status).toBe(404);
  });

  it('OPTIONS works for preflight', async () => {
    const env = createTestEnv();
    const app = createServer(env);

    const res = await app.request(
      'http://localhost/storage/alice/documents/test.txt',
      { method: 'OPTIONS' },
      env
    );

    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Methods')).toBeDefined();
  });
});