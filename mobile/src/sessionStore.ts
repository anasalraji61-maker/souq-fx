import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import {
  SESSION_KEY,
  clearSessionValue,
  loadSessionValue,
  saveSessionValue,
  type KeyValueStore,
} from './sessionMigration';

/**
 * M3: where the session (user + bearer token) is stored.
 *   - iOS / Android: expo-secure-store (Keychain / EncryptedSharedPreferences) — `matrix.auth.v1`
 *   - Web: AsyncStorage, unchanged.
 * `loadStoredSession` migrates an existing AsyncStorage session once (copy to SecureStore, delete
 * the old copy) so the update does not log anyone out.
 */
const asyncStore: KeyValueStore = {
  getItem: (k) => AsyncStorage.getItem(k),
  setItem: async (k, v) => {
    await AsyncStorage.setItem(k, v);
  },
  removeItem: async (k) => {
    await AsyncStorage.removeItem(k);
  },
};

const secureStore: KeyValueStore = {
  getItem: (k) => SecureStore.getItemAsync(k),
  setItem: async (k, v) => {
    await SecureStore.setItemAsync(k, v);
  },
  removeItem: async (k) => {
    await SecureStore.deleteItemAsync(k);
  },
};

const isWeb = Platform.OS === 'web';

/** Load the stored session string. Native: SecureStore (migrating a legacy AsyncStorage session once); web: AsyncStorage. */
export async function loadStoredSession(): Promise<string | null> {
  if (isWeb) return loadSessionValue(asyncStore, null);
  return loadSessionValue(secureStore, asyncStore);
}

export async function saveStoredSession(value: string): Promise<void> {
  if (isWeb) {
    await saveSessionValue(asyncStore, value);
    return;
  }
  await saveSessionValue(secureStore, value);
}

export async function clearStoredSession(): Promise<void> {
  if (isWeb) {
    await clearSessionValue(asyncStore, null);
    return;
  }
  await clearSessionValue(secureStore, asyncStore);
}

export { SESSION_KEY };
