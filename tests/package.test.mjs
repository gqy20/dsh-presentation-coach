import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../index.js';
import { loadDefinitions } from '../host/definitions.mjs';

test('registers the saved-report, speech, question and study routes', () => {
  const paths = new Set();
  const disposers = [];
  apply({ effect(fn) { disposers.push(fn()); }, webServer: { register(route) {
    paths.add(route.path);
    return () => paths.delete(route.path);
  } } });
  try {
    for (const path of ['/definitions', '/rules', '/refs', '/live/start', '/live/audio', '/live/events',
      '/live/stop', '/ask', '/study', '/report', '/sessions', '/session', '/audio', '/deck', '/render', '/slide']) {
      assert.ok(paths.has('/dsh-presentation-coach' + path), path);
    }
  } finally { for (const dispose of disposers.reverse()) dispose(); }
  assert.equal(paths.size, 0);
});

test('loads the same rules and hooks used by the settings view', async () => {
  const defs = await loadDefinitions();
  assert.ok(defs.conventions.length && defs.hooks.length && defs.rules.length && defs.citations.length);
});
