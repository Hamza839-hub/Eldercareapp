import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

/** A photo of the medicine box or prescription, shrunk to a small JPEG data URL the server can store. */
export async function pickOrderPhoto(source: 'camera' | 'library'): Promise<{ dataUrl?: string; error?: string }> {
  const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted && Platform.OS !== 'web') return { error: source === 'camera' ? 'Allow the camera to take a photo.' : 'Allow photo access to choose a photo.' };
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return {};
  const asset = result.assets[0];
  const small = await ImageManipulator.manipulateAsync(
    asset.uri,
    [{ resize: asset.width >= asset.height ? { width: 900 } : { height: 900 } }],
    { compress: 0.5, format: ImageManipulator.SaveFormat.JPEG, base64: true },
  );
  if (!small.base64) return { error: 'Could not read that photo.' };
  return { dataUrl: `data:image/jpeg;base64,${small.base64}` };
}
