import test from 'node:test';
import assert from 'node:assert/strict';

import {
  STORAGE_PREFIX,
  saveSessionState,
  loadSessionState,
  clearSessionState,
  savePreferences,
  loadPreferences,
  saveLastPlayers,
  loadLastPlayers
} from '../src/js/storage.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { throw new Error('Must never call localStorage.clear()'); }
  };
}

test('storage uses time-soup: prefix, never calls clear(), and ignores foreign keys', () => {
  const store = createMemoryStorage();
  store.setItem('other-app:data', '{"keep":true}');

  assert.equal(STORAGE_PREFIX, 'time-soup:');
  saveSessionState({ phase: 'setup', players: ['Alice'] }, store);
  assert.deepEqual(loadSessionState(store), { phase: 'setup', players: ['Alice'] });

  savePreferences({ lang: 'fr', muted: true }, store);
  assert.deepEqual(loadPreferences(store), { lang: 'fr', muted: true });

  clearSessionState(store);
  assert.equal(loadSessionState(store), null);
  assert.equal(store.getItem('other-app:data'), '{"keep":true}');
  // Preferences survive session reset
  assert.deepEqual(loadPreferences(store), { lang: 'fr', muted: true });
});

test('storage handles corrupt JSON gracefully without throwing', () => {
  const store = createMemoryStorage();
  store.setItem(`${STORAGE_PREFIX}session`, '{broken-json');
  assert.equal(loadSessionState(store), null);
});

test('storage preserves last player names across games and survives clearSessionState()', () => {
  const store = createMemoryStorage();
  saveLastPlayers(['Alice', 'Bob', 'Clara'], store);
  saveSessionState({ view: 'game' }, store);

  clearSessionState(store);
  assert.equal(loadSessionState(store), null);
  assert.deepEqual(loadLastPlayers(store), ['Alice', 'Bob', 'Clara']);
});
