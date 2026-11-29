import { readFileSync } from 'node:fs';
import { resolveAccountUsername } from './config';

// Configuration for the local processes that run outside wrangler: the
// offline server and dev-token.

/**
 * KEY=value lines of a wrangler-style .dev.vars file. A value wrapped in
 * matching single or double quotes is unquoted, as wrangler's dotenv parser
 * does. A missing file reads as empty.
 */
export function readDevVars(path: string): Record<string, string> {
  let content: string;
  try {
    content = readFileSync(path, 'utf-8');
  } catch {
    return {};
  }
  const vars: Record<string, string> = {};
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (key) vars[key] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  return vars;
}

/** Loads .dev.vars into process.env; variables already set in the shell win. */
export function loadDevVars(): void {
  for (const [key, value] of Object.entries(readDevVars('.dev.vars'))) {
    if (!(key in process.env)) process.env[key] = value;
  }
}

/** The Account the offline server serves: it always runs in dev mode. */
export function offlineAccountUsername(): string {
  return resolveAccountUsername({ ...process.env, RSILO_DEV_MODE: 'true' });
}
