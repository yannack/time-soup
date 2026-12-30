export const STORAGE_PREFIX = 'time-soup:';

const SESSION_KEY = `${STORAGE_PREFIX}session`;
const PREFS_KEY = `${STORAGE_PREFIX}prefs`;
const LAST_PLAYERS_KEY = `${STORAGE_PREFIX}lastPlayers`;

function getDefaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function safeReadJson(key, storage) {
  const store = storage || getDefaultStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function safeWriteJson(key, value, storage) {
  const store = storage || getDefaultStorage();
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function saveSessionState(state, storage) {
  return safeWriteJson(SESSION_KEY, state, storage);
}

export function loadSessionState(storage) {
  return safeReadJson(SESSION_KEY, storage);
}

export function clearSessionState(storage) {
  const store = storage || getDefaultStorage();
  if (!store) return;
  try {
    store.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function savePreferences(prefs, storage) {
  return safeWriteJson(PREFS_KEY, prefs, storage);
}

export function loadPreferences(storage) {
  return safeReadJson(PREFS_KEY, storage);
}

export function saveLastPlayers(names, storage) {
  const cleaned = Array.isArray(names)
    ? names.map((n) => String(n || '').trim()).filter(Boolean)
    : [];
  return safeWriteJson(LAST_PLAYERS_KEY, cleaned, storage);
}

export function loadLastPlayers(storage) {
  const data = safeReadJson(LAST_PLAYERS_KEY, storage);
  return Array.isArray(data) ? data.filter((n) => typeof n === 'string' && n.trim()) : [];
}
