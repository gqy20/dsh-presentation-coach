// Builds the browser artifact `client.js` from the TypeScript sources.
//
// esbuild emits a CommonJS bundle with `react` left external; `wrap.mjs` gives
// it the loader factory shape the Client module table expects.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { wrapBundle } from './wrap.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const outfile = resolve(root, 'client.js');

const result = await build({
  absWorkingDir: root,
  entryPoints: [resolve(root, 'src/client/index.tsx')],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome120'],
  external: ['react', '@deepseek-ai/dsh-client-ui-primitives'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  legalComments: 'none',
  charset: 'utf8',
  minify: false,
  sourcemap: false,
  logLevel: 'warning',
});

const bundle = result.outputFiles[0].text;
const output = wrapBundle(bundle, pkg);
await writeFile(outfile, output, 'utf8');

console.log(`built ${pkg.name}@${pkg.version} -> client.js (${(Buffer.byteLength(output, 'utf8') / 1024).toFixed(1)} KiB)`);
