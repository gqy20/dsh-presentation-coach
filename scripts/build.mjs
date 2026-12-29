// Builds the browser artifact `workspace-assets/client.js` from the TypeScript sources.
//
// esbuild emits a CommonJS bundle with `react` left external; `wrap.mjs` gives
// it the loader factory shape the Client module table expects.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {execFileSync} from 'node:child_process'
import { build } from 'esbuild';
import { wrapBundle } from './wrap.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const readText=async file=>(await readFile(resolve(root,file),'utf8')).replaceAll('\r\n','\n')
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));

let buildId='local'
try{
  buildId=execFileSync('git',['rev-parse','--short','HEAD'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
  if(execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim())buildId+='-dirty'
}catch{}
const assets = resolve(root, 'workspace-assets');
const outfile = resolve(assets, 'client.js');
await mkdir(assets, { recursive: true });
await Promise.all([
  build({entryPoints:['src/studio/math-engine.ts'],bundle:true,minify:true,platform:'browser',format:'esm',
    target:'chrome120',outfile:resolve(assets,'math.js')}),
  build({entryPoints:['src/studio/worker.ts'],define:{coachBuild:JSON.stringify(buildId)},bundle:true,platform:'browser',format:'esm',
    target:'chrome120',outfile:resolve(assets,'studio.js')}),
  build({entryPoints:['src/studio/pdf-export.ts'],bundle:true,platform:'browser',format:'esm',
    target:'chrome120',outfile:resolve(assets,'pdf-export.js')}),
  build({ entryPoints: ['src/workspace/host.ts'], bundle: true, platform: 'node', format: 'cjs',define:{coachBuild:JSON.stringify(buildId)},
    target: 'node22', outfile: resolve(assets, 'host.cjs'), external: ['ws','elkjs'] }),
  build({ entryPoints: ['src/workspace/pdf-engine.ts'], bundle: true, format: 'esm',
    target: 'chrome130', outfile: resolve(assets, 'pdf.js') }),
  copyFile(fileURLToPath(import.meta.resolve('pdfjs-dist/build/pdf.worker.min.mjs')), resolve(assets, 'worker.mjs')),
  writeFile(resolve(assets, 'capture.js'), await readText('src/workspace/capture.js')),
  writeFile(resolve(assets, 'import-powerpoint.ps1'), await readText('scripts/import-powerpoint.ps1')),
]);
const styles = (await Promise.all(['src/workspace/client.css','src/studio/studio.css','src/studio/sections.css',
  'src/studio/pdf-review.css','src/studio/reading-edition.css',
  'src/studio/export-ui.css','src/studio/design-choices.css','src/workspace/preferences.css','src/workspace/usage.css','src/workspace/cloud-ui.css',
  'src/workspace/credentials.css','src/workspace/compact-actions.css','src/studio/gallery-tools.css','src/studio/search.css','src/studio/fields.css']
  .map(readText))).join('\n')
await writeFile(resolve(assets,'client.css'), styles)
const result = await build({
  absWorkingDir: root,
  entryPoints: [resolve(root, 'src/workspace/launcher.ts')],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome120'],
  external: ['react', 'react/jsx-runtime', 'react-dom/client', '@deepseek-ai/dsh-client-ui-primitives/client'],
  jsx: 'automatic',
  define: {
    coachBuild:JSON.stringify(buildId),
    coachHookSource: JSON.stringify(await readFile(resolve(root,'src/workspace/hooks.ts'),'utf8')),
    coachEvidenceSource: JSON.stringify(await readFile(resolve(root,'src/workspace/evidence.ts'),'utf8')),
    coachProjectText: JSON.stringify(await readFile(resolve(root,'AGENTS.md'),'utf8')),
  },
  legalComments: 'none',
  charset: 'utf8',
  minify: false,
  sourcemap: false,
  logLevel: 'warning',
});

const bundle = result.outputFiles[0].text;
const output = wrapBundle(bundle, pkg, styles);
await writeFile(outfile, output, 'utf8');

console.log(`built ${pkg.name}@${pkg.version} -> workspace-assets/client.js (${(Buffer.byteLength(output, 'utf8') / 1024).toFixed(1)} KiB)`);
