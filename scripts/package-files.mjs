import { readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

// The publish whitelist. Every packaged file must match one of these patterns;
// scripts/check-install.mjs fails on anything else so new artifacts cannot leak
// into a release unnoticed. Keep in sync with package.json "files".
const allowed = [
  /^package\.json$/,
  /^README(?:\.en)?\.md$/,
  /^LICENSE$/,
  /^CHANGELOG\.md$/,
  /^AGENTS\.md$/,
  /^index\.js$/,
  /^cordis\.patch\.yml$/,
  /^definitions\.json$/,
  /^icon\.(?:svg|png)$/,
  /^docs\/DETAIL\.md$/,
  /^locale\/[\w-]+\.json$/,
  /^host\/[\w-]+\.(mjs|ps1)$/,
  /^workspace-assets\/[\w-]+\.(js|cjs|mjs|css|ps1)$/,
];

async function* walk(dir, base = dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path, base);
    else yield relative(base, path).split(sep).join('/');
  }
}

export function isAllowed(name) {
  return allowed.some(pattern => pattern.test(name));
}

export async function unexpectedFiles(dir) {
  const found = [];
  for await (const name of walk(dir)) if (!isAllowed(name)) found.push(name);
  return found.sort();
}
