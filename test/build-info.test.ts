// What is running: the release and the deployed commit, on /health and in the
// footer of the landing and /account pages. `bun run deploy` tags the Worker
// Version with the commit (deploy-script.test.ts); the version_metadata binding
// hands that tag back at runtime.
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { createServer } from '../src/index';
import { buildInfo, buildLabel } from '../src/services/build-info';
import { createSqliteD1 } from '../src/services/db/sqlite';
import { MemoryStorage } from './helpers/memory-storage';

const SHA = '45dc044f3a1b2c3d4e5f60718293a4b5c6d7e8f9';
const meta = (tag: string, timestamp = '2026-11-29T05:27:59.000Z') => ({ id: 'version-id', tag, timestamp });
const app = createServer({});

describe('buildInfo', () => {
  it('reports the package version and a short commit from the version tag', () => {
    expect(buildInfo({ CF_VERSION_METADATA: meta(SHA) })).toEqual({
      version: pkg.version,
      commit: '45dc044',
      deployedAt: '2026-11-29T05:27:59.000Z',
    });
  });

  it('keeps the -dirty marker of a deploy from a checkout with uncommitted changes', () => {
    expect(buildInfo({ CF_VERSION_METADATA: meta(`${SHA}-dirty`) }).commit).toBe('45dc044-dirty');
  });

  it('has no commit when the Version has no tag, or one that is not a commit', () => {
    expect(buildInfo({ CF_VERSION_METADATA: meta('') }).commit).toBeNull();
    expect(buildInfo({ CF_VERSION_METADATA: meta('<b>release</b>') }).commit).toBeNull();
  });

  it('knows only the version outside a deployed Worker', () => {
    expect(buildInfo({})).toEqual({ version: pkg.version, commit: null, deployedAt: null });
    expect(buildLabel(buildInfo({}))).toBe(`v${pkg.version}`);
  });

  it('labels a deploy with version and commit', () => {
    expect(buildLabel(buildInfo({ CF_VERSION_METADATA: meta(SHA) }))).toBe(`v${pkg.version} · 45dc044`);
  });
});

describe('where the build shows', () => {
  const env = { STORAGE: new MemoryStorage(), DB: createSqliteD1(), CF_VERSION_METADATA: meta(SHA) };

  it('GET /health reports version, commit and deploy time', async () => {
    const res = await app.request('http://localhost/health', {}, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: 'ok',
      version: pkg.version,
      commit: '45dc044',
      deployedAt: '2026-11-29T05:27:59.000Z',
    });
  });

  it('the landing page footer names version and commit', async () => {
    const html = await (await app.request('http://localhost/', {}, env)).text();
    expect(html).toContain(`<footer>RSilo v${pkg.version} · 45dc044</footer>`);
  });

  it('every /account page footer names version and commit, with the deploy time on hover', async () => {
    for (const path of ['/account', '/account/browse']) {
      const html = await (await app.request(`http://localhost${path}`, {}, env)).text();
      expect(html, path).toContain(
        `<footer class="build" title="Deployed 2026-11-29T05:27:59.000Z">RSilo v${pkg.version} · 45dc044</footer>`
      );
    }
  });
});
