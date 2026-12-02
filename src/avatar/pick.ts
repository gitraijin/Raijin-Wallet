import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';

import { getAvatar, MAX_AVATAR_BYTES, saveAvatar } from './store';

/**
 * Picks an image (PNG, JPEG, GIF, WebP, …) and keeps a copy in the app's
 * folder. Returns false when cancelled; throws when the file is too large.
 */
export async function pickAvatar(): Promise<boolean> {
  const result = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true, multiple: false });
  const asset = result.canceled ? null : result.assets?.[0];
  if (!asset) return false;
  const picked = new File(asset.uri);
  if ((asset.size ?? picked.size ?? 0) > MAX_AVATAR_BYTES) throw new Error('too-large');
  const ext = (asset.name.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'img').toLowerCase();
  // New name each time: image caches key on the URI.
  const target = new File(Paths.document, `avatar-${Date.now()}.${ext}`);
  picked.copy(target);
  const old = getAvatar();
  await saveAvatar(target.uri);
  if (old) {
    try {
      const f = new File(old);
      if (f.exists) f.delete();
    } catch {
      // old file already gone
    }
  }
  return true;
}

export async function removeAvatar(): Promise<void> {
  const old = getAvatar();
  await saveAvatar(null);
  if (old) {
    try {
      const f = new File(old);
      if (f.exists) f.delete();
    } catch {
      // gone
    }
  }
}
