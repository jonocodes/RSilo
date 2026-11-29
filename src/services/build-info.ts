import pkg from '../../package.json';
import type { AppEnv } from '../types';

/** What is running: the release from package.json and, when deployed, the commit it was built from. */
export interface BuildInfo {
  version: string;
  /** Short commit SHA, with "-dirty" if deployed from a checkout with uncommitted changes; null when unknown. */
  commit: string | null;
  /** When this Worker Version was uploaded (ISO 8601); null outside a deployed Worker. */
  deployedAt: string | null;
}

export const VERSION = (pkg as { version?: string }).version || 'unknown';

// `bun run deploy` tags each Worker Version with the commit (scripts/deploy.ts).
// Anything else in the tag (a hand-run `wrangler deploy --tag`) is not shown.
const COMMIT_TAG = /^([0-9a-f]{7,40})(-dirty)?$/;

export function buildInfo(env: Pick<AppEnv, 'CF_VERSION_METADATA'>): BuildInfo {
  const meta = env.CF_VERSION_METADATA;
  const match = meta?.tag ? COMMIT_TAG.exec(meta.tag) : null;
  return {
    version: VERSION,
    commit: match ? match[1].slice(0, 7) + (match[2] ?? '') : null,
    deployedAt: meta?.timestamp || null,
  };
}

/** "v0.4.1 · 45dc044", or "v0.4.1" when the commit is unknown. Plain text; escape before putting in HTML. */
export function buildLabel(info: BuildInfo): string {
  return info.commit ? `v${info.version} · ${info.commit}` : `v${info.version}`;
}
