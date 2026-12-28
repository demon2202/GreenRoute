// In-memory data cache with TTL support.
// Old entries (no timestamp) are migrated gracefully and treated as fresh.
const memoryStore = new Map();

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes - sane default for most cached data

/**
 * Get cached data, respecting TTL.
 * @param {string} key
 * @param {*} fallback - returned if no cache or cache expired
 * @returns {*}
 */
export const getCachedData = (key, fallback = null) => {
  if (memoryStore.has(key)) {
    const entry = memoryStore.get(key);
    // entry shape: { data, expiresAt }
    if (entry && (!entry.expiresAt || entry.expiresAt > Date.now())) {
      return entry.data;
    }
    memoryStore.delete(key);
  }
  try {
    const local = localStorage.getItem(`gr_cache_${key}`);
    if (local) {
      const parsed = JSON.parse(local);
      // Backwards-compatible: old format was raw data, new is { data, expiresAt }.
      // If we got an object that looks like our envelope, validate the TTL.
      if (parsed && typeof parsed === 'object' && 'data' in parsed && 'expiresAt' in parsed) {
        if (parsed.expiresAt > Date.now()) {
          memoryStore.set(key, parsed);
          return parsed.data;
        }
        // Expired - clean up
        localStorage.removeItem(`gr_cache_${key}`);
        return fallback;
      }
      // Legacy raw entry - accept it (treat as no TTL) and migrate to new format on next set
      memoryStore.set(key, { data: parsed, expiresAt: 0 });
      return parsed;
    }
  } catch {
    /* ignore storage errors */
  }
  return fallback;
};

/**
 * Set cached data with optional TTL.
 * @param {string} key
 * @param {*} data
 * @param {number} ttlMs - time-to-live in ms (0 = no expiry). Defaults to 5 minutes.
 */
export const setCachedData = (key, data, ttlMs = DEFAULT_TTL_MS) => {
  const entry = {
    data,
    expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0,
  };
  memoryStore.set(key, entry);
  try {
    localStorage.setItem(`gr_cache_${key}`, JSON.stringify(entry));
  } catch {
    /* ignore storage errors */
  }
};

/**
 * Remove one cached entry from both memory and localStorage.
 * Use after a mutation (save, edit, delete) so the next read is fresh.
 * @param {string} key
 */
export const invalidateCachedData = (key) => {
  memoryStore.delete(key);
  try {
    localStorage.removeItem(`gr_cache_${key}`);
  } catch {
    /* ignore storage errors */
  }
};

/**
 * Clear all cached data on logout.
 * Prevents cross-account data leakage on shared devices.
 */
export const clearAllCache = () => {
  memoryStore.clear();
  try {
    const keysToRemove = Object.keys(localStorage).filter(k => k.startsWith('gr_'));
    keysToRemove.forEach(k => localStorage.removeItem(k));
  } catch {
    /* ignore storage errors */
  }
  try {
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith('gr_')) sessionStorage.removeItem(k);
    });
  } catch {
    /* ignore storage errors */
  }
};
