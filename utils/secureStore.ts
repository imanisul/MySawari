import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Production-grade Secure Storage abstraction for MySawari.
 *
 * Uses iOS Keychain and Android EncryptedSharedPreferences (via expo-secure-store)
 * to store sensitive credentials (auth_token, refresh_token, install_id).
 *
 * Includes automatic migration for legacy tokens previously stored in AsyncStorage
 * and safe error handling without crashing app startup.
 */

const AUTH_KEYS = ['auth_token', 'refresh_token', 'user_id'];
const SENSITIVE_KEYS = new Set([...AUTH_KEYS, 'install_id']);
// Ephemeral RAM-only fallback when OS Keychain/Keystore is transiently unavailable.
// Credentials are never written back to unencrypted AsyncStorage on disk.
const memoryFallback = new Map<string, string>();

/**
 * Retrieves a securely stored item. Automatically migrates legacy tokens
 * from AsyncStorage to SecureStore if found.
 */
export async function getItemAsync(key: string): Promise<string | null> {
  try {
    const value = await SecureStore.getItemAsync(key);
    if (value !== null && value !== undefined) {
      return value;
    }

    // Check if legacy value exists in AsyncStorage (one-time migration)
    if (SENSITIVE_KEYS.has(key)) {
      try {
        const legacyValue = await AsyncStorage.getItem(key);
        if (legacyValue) {
          // Migrate to SecureStore and purge plaintext copy from AsyncStorage
          await SecureStore.setItemAsync(key, legacyValue);
          await AsyncStorage.removeItem(key);
          return legacyValue;
        }
      } catch {}
      return memoryFallback.get(key) ?? null;
    }

    return null;
  } catch {
    // Keep credentials in RAM only for sensitive keys; never read/write them to plaintext disk.
    if (SENSITIVE_KEYS.has(key)) {
      return memoryFallback.get(key) ?? null;
    }
    try {
      return await AsyncStorage.getItem(key);
    } catch {
      return null;
    }
  }
}

/**
 * Saves a sensitive item to SecureStore. Never logs or downgrades credentials to plaintext storage.
 */
export async function setItemAsync(key: string, value: string): Promise<void> {
  if (value === undefined || value === null) return;
  const serialized = String(value);
  try {
    await SecureStore.setItemAsync(key, serialized);
    memoryFallback.delete(key);
    // Purge any legacy unencrypted copy in AsyncStorage
    if (SENSITIVE_KEYS.has(key)) {
      AsyncStorage.removeItem(key).catch(() => {});
    }
  } catch {
    if (SENSITIVE_KEYS.has(key)) {
      memoryFallback.set(key, serialized);
      AsyncStorage.removeItem(key).catch(() => {});
      return;
    }
    try {
      await AsyncStorage.setItem(key, serialized);
    } catch {}
  }
}

/**
 * Deletes an item from SecureStore, in-memory fallback, and AsyncStorage.
 */
export async function deleteItemAsync(key: string): Promise<void> {
  memoryFallback.delete(key);
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {}
  try {
    await AsyncStorage.removeItem(key);
  } catch {}
}

/**
 * Atomically purges all authentication tokens and identifiers on logout.
 */
export async function clearAuthCredentials(): Promise<void> {
  await Promise.allSettled(AUTH_KEYS.map((k) => deleteItemAsync(k)));
}
