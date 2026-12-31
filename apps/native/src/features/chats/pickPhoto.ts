import { resizeFor } from '../recaps/compose';

/** One photo from the gallery, or null when nothing was chosen. */
export async function pickPhoto() {
  const { launchImageLibraryAsync } = await import('expo-image-picker');
  const result = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 1 });
  return result.canceled ? null : (result.assets?.[0] ?? null);
}

/** Photos leave the phone as JPEG, at most 2048 px on the long side: HEIC is accepted and the upload stays light. */
export async function preparePhoto(asset: { uri: string; width: number; height: number }): Promise<string> {
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  const resize = resizeFor(asset.width, asset.height);
  const out = await manipulateAsync(asset.uri, resize ? [{ resize }] : [], { compress: 0.85, format: SaveFormat.JPEG });
  return out.uri;
}
