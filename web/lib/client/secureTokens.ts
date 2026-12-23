import { registerPlugin } from "@capacitor/core";
import { isNativeApp } from "./runtime";

/**
 * Native Android plugin backed by Android Keystore (AES/GCM) and
 * SharedPreferences. It never returns the refresh token to web storage.
 */
export interface SecureTokenStorePlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

export const SecureTokenStore = registerPlugin<SecureTokenStorePlugin>("SecureTokenStore");

export const REFRESH_TOKEN_KEY = "fileora.mobile.refresh";

// Browser/dev fallback only: memory, never localStorage or sessionStorage.
const memory = new Map<string, string>();

export async function readSecureToken(key = REFRESH_TOKEN_KEY): Promise<string | null> {
  if (!isNativeApp()) return memory.get(key) ?? null;
  const result = await SecureTokenStore.get({ key });
  return result.value ?? null;
}

export async function writeSecureToken(value: string, key = REFRESH_TOKEN_KEY): Promise<void> {
  if (!isNativeApp()) {
    memory.set(key, value);
    return;
  }
  await SecureTokenStore.set({ key, value });
}

export async function removeSecureToken(key = REFRESH_TOKEN_KEY): Promise<void> {
  memory.delete(key);
  if (!isNativeApp()) return;
  await SecureTokenStore.remove({ key });
}
