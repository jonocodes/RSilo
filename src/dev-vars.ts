import { readFileSync } from 'node:fs';

// Loads KEY=value lines from a wrangler-style .dev.vars file into process.env,
// for the local processes that run outside wrangler (the offline server and
// dev-token). Variables already set in the shell win. A missing file is fine.
export function loadDevVars(path = '.dev.vars'): void {
  let content: string;
  try {
    content = readFileSync(path, 'utf-8');
  } catch {
    return;
  }
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}
