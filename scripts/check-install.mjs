import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unexpectedFiles } from './package-files.mjs';

const dir = resolve(process.argv[2], 'node_modules', '@gqy20/dsh-presentation-coach');
const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
assert.equal(manifest.name, '@gqy20/dsh-presentation-coach');
assert.equal(manifest.license, 'MIT');
assert.ok((await readFile(join(dir, 'LICENSE'), 'utf8')).startsWith('MIT License'));
for (const locale of ['zh', 'en']) {
  const { meta } = JSON.parse(await readFile(join(dir, 'locale', locale + '.json'), 'utf8'));
  assert.equal(meta.description, manifest.dsh.catalog.summary[locale]);
  await access(join(dir, meta.detail));
}
await access(join(dir, manifest.icon));
const patch = await readFile(join(dir, manifest.dsh.bundle.patch), 'utf8');
assert.ok(patch.includes('name: ' + JSON.stringify(manifest.name)));
const host = await import(pathToFileURL(join(dir, manifest.exports['.'])));
assert.equal(typeof host.apply, 'function');
for (const name of ["AGENTS.md", "CHANGELOG.md", "definitions.json", "locale/zh.json", "host/export-slides.ps1", "host/feedback.mjs", "workspace-assets/studio.js", "workspace-assets/math.js", "workspace-assets/client.css", "workspace-assets/pdf.js", "workspace-assets/pdf-export.js", "workspace-assets/worker.mjs", "workspace-assets/import-powerpoint.ps1", "workspace-assets/capture.js"]) await access(join(dir, name));
const unexpected = await unexpectedFiles(dir);
assert.deepEqual(unexpected, [], '发布包中出现白名单之外的文件：' + unexpected.join(', '));
let loaded;
globalThis.window = { __ModuleLoader__: { load(entry) { loaded = entry; } } };
await import(pathToFileURL(join(dir, manifest.exports['./client'])));
assert.equal(loaded.id, manifest.name);
assert.equal(typeof loaded.factory, 'function');
const sheet = loaded.meta().stylesheets['workspace-assets/client.css'];
assert.equal(sheet.text(), await readFile(join(dir, 'workspace-assets/client.css'), 'utf8'));
// Generated artifacts must match the current sources when the checkout is
// present (CI). An extracted tarball alone carries no sources; skip there.
const checkout = fileURLToPath(new URL('..', import.meta.url));
try {
  await access(join(checkout, 'src', 'workspace', 'launcher.ts'));
} catch { process.exit(0); }
const { createHash } = await import('node:crypto');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
for (const name of ['client.js', 'host.cjs', 'math.js', 'studio.js', 'pdf-export.js', 'pdf.js', 'client.css', 'capture.js', 'worker.mjs', 'import-powerpoint.ps1']) {
  const packaged = await readFile(join(dir, 'workspace-assets', name));
  const rebuilt = await readFile(join(checkout, 'workspace-assets', name));
  assert.equal(digest(packaged), digest(rebuilt), '发布产物与当前源码构建不一致：workspace-assets/' + name);
}
