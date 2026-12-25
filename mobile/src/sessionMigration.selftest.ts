#!/usr/bin/env tsx
/**
 * M3 self-test — session storage migration (pure logic in sessionMigration.ts).
 *
 * Old builds stored the session (user + bearer token) in AsyncStorage under `matrix.auth.v1`.
 * The new native builds read/write expo-secure-store and must migrate the old value ONCE without
 * logging the user out; the web keeps AsyncStorage; a failed secure write must not sign anyone out.
 *
 * Run: npx tsx src/sessionMigration.selftest.ts
 */
import assert from 'node:assert/strict';
import {
  SESSION_KEY,
  clearSessionValue,
  loadSessionValue,
  saveSessionValue,
  type KeyValueStore,
} from './sessionMigration';

let failures = 0;
async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log('PASS ' + name);
  } catch (err) {
    failures += 1;
    console.error('FAIL ' + name + ' :: ' + (err as Error).message);
  }
}

type MemStore = KeyValueStore & {
  data: Map<string, string>;
  failSet: boolean;
  failGet: boolean;
};

function mem(initial: Record<string, string> = {}): MemStore {
  const store: MemStore = {
    data: new Map(Object.entries(initial)),
    failSet: false,
    failGet: false,
    async getItem(k) {
      if (store.failGet) throw new Error('store unavailable');
      return store.data.has(k) ? store.data.get(k)! : null;
    },
    async setItem(k, v) {
      if (store.failSet) throw new Error('write failed');
      store.data.set(k, v);
    },
    async removeItem(k) {
      store.data.delete(k);
    },
  };
  return store;
}

const SESSION = JSON.stringify({ user_id: 7, username: 'anas', email: 'a@x.co', token: 'tok-abc123' });

async function main(): Promise<void> {
await check('fresh install (secure + legacy empty) -> null', async () => {
  const secure = mem();
  const legacy = mem();
  assert.equal(await loadSessionValue(secure, legacy), null);
});

await check('legacy AsyncStorage session is migrated to secure store and removed from AsyncStorage', async () => {
  const secure = mem();
  const legacy = mem({ [SESSION_KEY]: SESSION });
  const got = await loadSessionValue(secure, legacy);
  assert.equal(got, SESSION, 'the old session is returned (no logout)');
  assert.equal(secure.data.get(SESSION_KEY), SESSION, 'copied to SecureStore');
  assert.equal(legacy.data.has(SESSION_KEY), false, 'old AsyncStorage copy removed');
  // second app start reads from SecureStore only (legacy is empty)
  const again = await loadSessionValue(secure, legacy);
  assert.equal(again, SESSION);
});

await check('an existing SecureStore session wins over a stale legacy copy (legacy is not used)', async () => {
  const secure = mem({ [SESSION_KEY]: '{"token":"new-token"}' });
  const legacy = mem({ [SESSION_KEY]: '{"token":"old-token"}' });
  assert.equal(await loadSessionValue(secure, legacy), '{"token":"new-token"}');
  assert.equal(legacy.data.get(SESSION_KEY), '{"token":"old-token"}', 'legacy untouched when secure already has a session');
});

await check('migration write failure keeps the user logged in and retries next start', async () => {
  const secure = mem();
  secure.failSet = true;
  const legacy = mem({ [SESSION_KEY]: SESSION });
  const first = await loadSessionValue(secure, legacy);
  assert.equal(first, SESSION, 'still returns the legacy session when the secure write fails');
  assert.equal(legacy.data.get(SESSION_KEY), SESSION, 'legacy kept for the retry');
  secure.failSet = false; // keystore recovers
  const second = await loadSessionValue(secure, legacy);
  assert.equal(second, SESSION);
  assert.equal(secure.data.get(SESSION_KEY), SESSION);
  assert.equal(legacy.data.has(SESSION_KEY), false);
});

await check('empty / malformed legacy values are ignored (null, nothing copied)', async () => {
  const secure = mem();
  const legacy = mem({ [SESSION_KEY]: '' });
  assert.equal(await loadSessionValue(secure, legacy), null);
  assert.equal(secure.data.has(SESSION_KEY), false);
});

await check('saveSessionValue writes the primary store (secure on native)', async () => {
  const secure = mem();
  const legacy = mem();
  await saveSessionValue(secure, SESSION);
  assert.equal(secure.data.get(SESSION_KEY), SESSION);
  assert.equal(legacy.data.has(SESSION_KEY), false);
  assert.equal(await loadSessionValue(secure, legacy), SESSION);
});

await check('clearSessionValue removes the session from both secure and legacy stores', async () => {
  const secure = mem({ [SESSION_KEY]: SESSION });
  const legacy = mem({ [SESSION_KEY]: 'stale' });
  await clearSessionValue(secure, legacy);
  assert.equal(secure.data.has(SESSION_KEY), false);
  assert.equal(legacy.data.has(SESSION_KEY), false);
  assert.equal(await loadSessionValue(secure, legacy), null);
});

await check('web path (AsyncStorage only, no legacy) behaves as before', async () => {
  const webStore = mem();
  assert.equal(await loadSessionValue(webStore, null), null);
  await saveSessionValue(webStore, SESSION);
  assert.equal(await loadSessionValue(webStore, null), SESSION);
  await clearSessionValue(webStore, null);
  assert.equal(await loadSessionValue(webStore, null), null);
});

await check('secure-store read failure falls back to the legacy session (no logout)', async () => {
  const secure = mem();
  secure.failGet = true;
  const legacy = mem({ [SESSION_KEY]: SESSION });
  assert.equal(await loadSessionValue(secure, legacy), SESSION);
});

}

main()
  .then(() => {
    if (failures > 0) {
      console.error(`sessionMigration.selftest: ${failures} FAILED`);
      process.exit(1);
    }
    console.log('sessionMigration.selftest: ALL PASS');
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
