import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, radius, spacing } from '../styles';
import { themed } from '../theme';
import { useMobile } from '../state/AppProvider';
import { Avatar, Button } from './ui';
import { openDesignPicker } from '../lib/designPicker';

const SIZE = 320;

const initialsOf = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((part) => part[0]!.toUpperCase()).slice(0, 2).join('') || '?';

/** Picks a picture, squares it and shrinks it to a small JPEG data URL the server can store. */
async function pick(source: 'library' | 'camera'): Promise<string | null> {
  const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted && Platform.OS !== 'web') {
    Alert.alert('Permission needed', source === 'camera' ? 'Allow the camera to take a profile picture.' : 'Allow photo access to choose a profile picture.');
    return null;
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  const shortSide = Math.min(asset.width, asset.height);
  const squared = await ImageManipulator.manipulateAsync(
    asset.uri,
    [
      { crop: { originX: Math.floor((asset.width - shortSide) / 2), originY: Math.floor((asset.height - shortSide) / 2), width: shortSide, height: shortSide } },
      { resize: { width: SIZE, height: SIZE } },
    ],
    { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true },
  );
  return squared.base64 ? `data:image/jpeg;base64,${squared.base64}` : null;
}

/** The signed-in person's avatar. Tap it to open the picture editor. Works the same for every role. */
export function ProfileButton({ size = 36 }: { size?: number }) {
  const { user } = useMobile();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  return (
    <>
      <TouchableOpacity activeOpacity={0.7} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Change profile picture" style={styles.btn}>
        <Avatar initials={initialsOf(user.name)} photo={user.photo} size={size} color={colors.blue} />
        <View style={styles.cam}><MaterialIcons name="photo-camera" size={11} color={colors.onBlue} /></View>
      </TouchableOpacity>
      <ProfilePhotoModal visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function ProfilePhotoModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { user, setPhoto } = useMobile();
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const run = async (task: () => Promise<string | null | undefined>) => {
    setBusy(true);
    try {
      const error = await task();
      if (error) Alert.alert('Could not save the picture', error);
    } catch {
      Alert.alert('Could not open the picture', 'Try again, or choose a different picture.');
    } finally {
      setBusy(false);
    }
  };

  const choose = (source: 'library' | 'camera') =>
    run(async () => {
      const photo = await pick(source);
      return photo ? setPhoto(photo) : null;
    });

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Profile picture</Text>
          <View style={styles.preview}>
            <Avatar initials={initialsOf(user.name)} photo={user.photo} size={120} color={colors.blue} />
          </View>
          <Text style={styles.name}>{user.name}</Text>
          <Text style={styles.hint}>Your family and care team see this picture next to your name.</Text>
          {busy ? <ActivityIndicator color={colors.blue} style={{ marginVertical: spacing.md }} /> : (
            <View style={styles.actions}>
              <Button title="Choose from gallery" onPress={() => choose('library')} />
              {Platform.OS !== 'web' ? <Button title="Take a photo" variant="secondary" onPress={() => choose('camera')} /> : null}
              {user.photo ? <Button title="Remove picture" variant="ghost" onPress={() => run(() => setPhoto(null))} /> : null}
            </View>
          )}
          <Button title="Change look" variant="secondary" onPress={() => { onClose(); setTimeout(openDesignPicker, 250); }} />
          <Button title="Done" variant="secondary" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  btn: { position: 'relative' },
  cam: { position: 'absolute', right: -3, bottom: -3, width: 17, height: 17, borderRadius: 9, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.bg },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: colors.card, borderRadius: radius.card, padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 20, fontWeight: '800', color: colors.text, textAlign: 'center' },
  preview: { alignItems: 'center', marginTop: spacing.sm },
  name: { fontSize: 17, fontWeight: '700', color: colors.text, textAlign: 'center' },
  hint: { fontSize: 14, color: colors.muted, textAlign: 'center' },
  actions: { gap: spacing.sm },
}));
