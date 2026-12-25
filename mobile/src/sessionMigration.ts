/**
 * M3 (Claude review): session-token storage migration helpers — pure, no React Native imports.
 *
 * The session (user + bearer token) used to live in AsyncStorage under `matrix.auth.v1`.
 * On iOS/Android it now lives in expo-secure-store (Keychain / EncryptedSharedPreferences); the
 * web keeps AsyncStorage. `loadSessionValue` migrates a legacy AsyncStorage session once: it is
 * copied to the secure store and removed from AsyncStorage, so an existing user stays logged in
 * without signing in again. Everything is dependency-injected and unit-testable in Node.
 */
export const SESSION_KEY = 'matrix.auth.v1';

export type KeyValueStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

/**
 * Read the session from `primary`; when absent, migrate a legacy value from `legacy` (if given):
 * copy it to `primary`, delete it from `legacy`, and return it. If the secure write fails we still
 * return the legacy session (the user must NOT be logged out) and the migration retries next start.
 */
export async function loadSessionValue(
  primary: KeyValueStore,
  legacy?: KeyValueStore | null,
): Promise<string | null> {
  let current: string | null = null;
  try {
    current = await primary.getItem(SESSION_KEY);
  } catch {
    current = null;
  }
  if (current != null && current !== '') return current;
  if (!legacy) return null;

  let old: string | null = null;
  try {
    old = await legacy.getItem(SESSION_KEY);
  } catch {
    old = null;
  }
  if (old == null || old === '') return null;

  try {
    await primary.setItem(SESSION_KEY, old);
    await legacy.removeItem(SESSION_KEY);
  } catch {
    // Secure write failed (e.g. keystore temporarily unavailable): keep the legacy session and
    // return it anyway so the user is not signed out; migration runs again on the next app start.
    return old;
  }
  return old;
}

export async function saveSessionValue(primary: KeyValueStore, value: string): Promise<void> {
  await primary.setItem(SESSION_KEY, value);
}

/** Clear the session from `primary`, and from the legacy store too (so it cannot come back on migrate). */
export async function clearSessionValue(primary: KeyValueStore, legacy?: KeyValueStore | null): Promise<void> {
  try {
    await primary.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
  if (legacy) {
    try {
      await legacy.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
  }
}
