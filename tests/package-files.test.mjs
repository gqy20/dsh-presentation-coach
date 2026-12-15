import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isAllowed, unexpectedFiles } from '../scripts/package-files.mjs';

test('白名单放行发布资源，拒绝源码、凭据与未知产物', () => {
  for (const name of ['package.json', 'index.js', 'definitions.json', 'docs/DETAIL.md',
    'locale/zh.json', 'host/reports.mjs', 'host/feedback.mjs', 'host/export-slides.ps1',
    'workspace-assets/client.js', 'workspace-assets/host.cjs', 'workspace-assets/client.css','workspace-assets/pdf-export.js'])
    assert.ok(isAllowed(name), name);
  for (const name of ['src/workspace/host.ts', 'docs/DESIGN.md', 'docs/ROADMAP.md',
    '.env', 'client.js', 'host/secret.txt', 'workspace-assets/client.js.map',
    'workspace-assets/nested/client.js', 'tests/package.test.mjs'])
    assert.ok(!isAllowed(name), name);
});

test('unexpectedFiles 列出目录中不在白名单内的文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'coach-pack-'));
  try {
    await mkdir(join(dir, 'host'), { recursive: true });
    await writeFile(join(dir, 'package.json'), '{}');
    await writeFile(join(dir, 'host', 'reports.mjs'), '');
    await writeFile(join(dir, '.env'), 'SECRET=1');
    await writeFile(join(dir, 'host', 'notes.txt'), '');
    assert.deepEqual(await unexpectedFiles(dir), ['.env', 'host/notes.txt']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
