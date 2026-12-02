import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Token storage: Keychain/Keystore on phones. On web (development only) falls back to
 * localStorage, which is readable by any script on the page, so never ship a web client on it.
 */
export const storage = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') { try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; } }
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string | null): Promise<void> {
    if (Platform.OS === 'web') {
      try { value === null ? globalThis.localStorage?.removeItem(key) : globalThis.localStorage?.setItem(key, value); } catch { /* private mode */ }
      return;
    }
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
  },
};
