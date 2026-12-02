import { useSyncExternalStore } from 'react';

import * as SecureStore from '@/lib/secure-store';

/**
 * The user's own picture in place of the Raijin mark (top left, menu).
 * Stores a file URI (native) or a data URL (desktop/web). Not secret, but the
 * app keeps all its settings in the same store.
 */
const KEY = 'raijin.avatar.v1';
export const MAX_AVATAR_BYTES = 3_000_000;

let current: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function emit(next: string | null) {
  current = next;
  listeners.forEach((l) => l());
}

export async function loadAvatar(): Promise<void> {
  if (loaded) return;
  loaded = true;
  emit(await SecureStore.getItemAsync(KEY).catch(() => null));
}

export async function saveAvatar(uri: string | null): Promise<void> {
  if (uri) await SecureStore.setItemAsync(KEY, uri);
  else await SecureStore.deleteItemAsync(KEY);
  emit(uri);
}

export function getAvatar(): string | null {
  return current;
}

/** The picture's URI, or null for the Raijin mark. */
export function useAvatar(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      void loadAvatar();
      return () => listeners.delete(l);
    },
    () => current,
    () => current,
  );
}
