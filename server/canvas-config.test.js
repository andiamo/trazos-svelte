import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cloneVirtualCanvasConfig,
  DEFAULT_VIRTUAL_CANVAS,
  normalizeRoomName,
  normalizeVirtualCanvasConfig
} from './canvas-config.js';

test('normalizeVirtualCanvasConfig validates integer bounds', () => {
  assert.deepEqual(normalizeVirtualCanvasConfig({ width: 3600, height: 2400 }), {
    width: 3600,
    height: 2400
  });
  assert.equal(normalizeVirtualCanvasConfig({ width: 319, height: 2400 }), null);
  assert.equal(normalizeVirtualCanvasConfig({ width: 3600, height: 16001 }), null);
  assert.equal(normalizeVirtualCanvasConfig({ width: 1200.5, height: 800 }), null);
});

test('cloneVirtualCanvasConfig falls back cleanly on invalid input', () => {
  assert.deepEqual(cloneVirtualCanvasConfig(null), DEFAULT_VIRTUAL_CANVAS);
  assert.deepEqual(cloneVirtualCanvasConfig({ width: 2000, height: 1500 }), {
    width: 2000,
    height: 1500
  });
});

test('normalizeRoomName trims and rejects empty or oversized names', () => {
  assert.equal(normalizeRoomName('  taller-1  '), 'taller-1');
  assert.equal(normalizeRoomName('   '), '');
  assert.equal(normalizeRoomName('a'.repeat(65)), '');
});
