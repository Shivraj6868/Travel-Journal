import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { gpsFromExif, takenAtFromExif } from '../utils/exif';
import { uuid } from '../utils/uuid';
import { getCurrentFix } from './location';

export type PhotoSource = 'camera' | 'library';

export interface CapturedPhoto {
  localUri: string;
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
  takenAt: number;
  width: number | null;
  height: number | null;
  locationSource: 'exif' | 'device' | 'none';
}

const PHOTO_DIR = `${FileSystem.documentDirectory}photos/`;

/** Copies picker output (a cache file the OS may purge) into the app's permanent documents dir. */
async function persist(uri: string): Promise<string> {
  await FileSystem.makeDirectoryAsync(PHOTO_DIR, { intermediates: true }).catch(() => {});
  const ext = (uri.split('.').pop() || 'jpg').split('?')[0].toLowerCase();
  const dest = `${PHOTO_DIR}${uuid()}.${ext.length <= 4 ? ext : 'jpg'}`;
  await FileSystem.copyAsync({ from: uri, to: dest });
  return dest;
}

/**
 * Capture or pick a photo and geo-tag it:
 *  1. GPS from EXIF (exact place the photo was taken), else
 *  2. the device's current GPS fix — camera shots only, since a library photo may be from elsewhere.
 * Returns null if the user cancelled.
 */
export async function acquirePhoto(source: PhotoSource): Promise<CapturedPhoto | null> {
  const perm =
    source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error(source === 'camera' ? 'Camera permission denied' : 'Photo library permission denied');

  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: true };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];

  let coords = gpsFromExif(asset.exif as any);
  let locationSource: CapturedPhoto['locationSource'] = coords ? 'exif' : 'none';
  if (!coords && source === 'camera') {
    const fix = await getCurrentFix();
    if (fix) {
      coords = { latitude: fix.latitude, longitude: fix.longitude, altitude: fix.altitude };
      locationSource = 'device';
    }
  }
  return {
    localUri: await persist(asset.uri),
    latitude: coords?.latitude ?? null,
    longitude: coords?.longitude ?? null,
    altitude: coords?.altitude ?? null,
    takenAt: takenAtFromExif(asset.exif as any) ?? Date.now(),
    width: asset.width ?? null,
    height: asset.height ?? null,
    locationSource,
  };
}

export async function deleteLocalFile(uri: string | null) {
  if (uri?.startsWith(PHOTO_DIR)) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
}
