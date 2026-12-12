import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
await rm(resolve(root, 'client.js'), { force: true });
await rm(resolve(root, 'workspace-assets'), { recursive: true, force: true });
