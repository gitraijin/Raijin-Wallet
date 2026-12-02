import * as DocumentPicker from 'expo-document-picker';

import { MAX_AVATAR_BYTES, saveAvatar } from './store';

/** Desktop/web: the picture is kept as a data URL. */
export async function pickAvatar(): Promise<boolean> {
  const result = await DocumentPicker.getDocumentAsync({ type: 'image/*', multiple: false });
  const asset = result.canceled ? null : result.assets?.[0];
  if (!asset) return false;
  const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
  if (blob.size > MAX_AVATAR_BYTES) throw new Error('too-large');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  await saveAvatar(dataUrl);
  return true;
}

export async function removeAvatar(): Promise<void> {
  await saveAvatar(null);
}
