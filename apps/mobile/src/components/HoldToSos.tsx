import { themed } from '../theme';
import { useRef, useState } from 'react';
import { Alert, Animated, Easing, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useMobile } from '../state/AppProvider';
import { colors, radius, inkOn } from '../styles';

const HOLD_MS = 2000;

/** Header SOS pill. It fires only after a 2 second press-and-hold, so a pocket tap can never alert the family. */
export function HoldToSos() {
  const { call, activeSeniorId, role } = useMobile();
  const progress = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [holding, setHolding] = useState(false);
  const [sent, setSent] = useState(false);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
    Animated.timing(progress, { toValue: 0, duration: 160, useNativeDriver: false }).start();
  };

  const fire = async () => {
    timer.current = null;
    setHolding(false);
    Vibration.vibrate([0, 80, 60, 160]);
    progress.setValue(0);
    if (!activeSeniorId) return Alert.alert('SOS not sent', 'No senior is linked to this account yet.');
    const result = await call('POST', '/sos/trigger', { seniorId: activeSeniorId, type: 'active', reason: role === 'senior' ? 'Emergency SOS' : 'Emergency SOS from caregiver', autoRider: false });
    if (result) {
      setSent(true);
      setTimeout(() => setSent(false), 6000);
    } else {
      Alert.alert('SOS not sent', 'Check your connection and try again, or call 911 now.');
    }
  };

  const start = () => {
    setHolding(true);
    Vibration.vibrate(30);
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: false }).start();
    timer.current = setTimeout(() => void fire(), HOLD_MS);
  };

  const width = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <Pressable
      onPressIn={start}
      onPressOut={cancel}
      style={[styles.pill, sent && styles.sent]}
      accessibilityRole="button"
      accessibilityLabel="Emergency SOS. Press and hold for two seconds."
      accessibilityHint="Alerts your family, caregivers and nearby riders"
    >
      <Animated.View pointerEvents="none" style={[styles.fill, { width }]} />
      <View style={styles.inner}>
        <MaterialIcons name={sent ? 'check' : 'sos'} size={18} color={sent ? inkOn(colors.green) : '#FFFFFF'} />
        <Text style={[styles.text, sent && { color: inkOn(colors.green) }]}>{sent ? 'Help is coming' : holding ? 'Keep holding…' : 'Hold for SOS'}</Text>
      </View>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  pill: { height: 44, minWidth: 128, borderRadius: radius.pill, backgroundColor: colors.sos, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: 14 },
  sent: { backgroundColor: colors.green },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.28)' },
  inner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  text: { color: '#fff', fontSize: 14, fontWeight: '800' },
}));
