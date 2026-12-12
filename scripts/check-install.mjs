import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = resolve(process.argv[2], 'node_modules', '@gqy20/dsh-presentation-coach');
const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
assert.equal(manifest.name, '@gqy20/dsh-presentation-coach');
const patch = await readFile(join(dir, manifest.dsh.bundle.patch), 'utf8');
assert.ok(patch.includes('name: ' + JSON.stringify(manifest.name)));
const host = await import(pathToFileURL(join(dir, manifest.exports['.'])));
assert.equal(typeof host.apply, 'function');
for (const name of ["AGENTS.md", "definitions.json", "locale/zh.json", "host/export-slides.ps1", "workspace-assets/client.css", "workspace-assets/pdf.js", "workspace-assets/worker.mjs", "workspace-assets/import-powerpoint.ps1", "workspace-assets/capture.js"]) await access(join(dir, name));
let loaded;
globalThis.window = { __ModuleLoader__: { load(entry) { loaded = entry; } } };
await import(pathToFileURL(join(dir, manifest.exports['./client'])));
assert.equal(loaded.id, manifest.name);
assert.equal(typeof loaded.factory, 'function');
