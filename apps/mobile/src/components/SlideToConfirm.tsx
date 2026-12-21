import { themed } from '../theme';
import { useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Vibration, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, radius, inkOn } from '../styles';

const KNOB = 48;

/** A swipe-to-confirm control for state changes that must not happen by accident, like starting a ride. */
export function SlideToConfirm({ title, onConfirm, tone = 'primary', disabled }: { title: string; onConfirm: () => void; tone?: 'primary' | 'success' | 'danger'; disabled?: boolean }) {
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const max = Math.max(0, width - KNOB - 8);
  const maxRef = useRef(0);
  maxRef.current = max;
  const done = useRef(false);
  const confirmRef = useRef(onConfirm);
  confirmRef.current = onConfirm;
  const color = tone === 'danger' ? colors.red : tone === 'success' ? colors.green : colors.blue;

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !done.current,
      onMoveShouldSetPanResponder: () => !done.current,
      onPanResponderMove: (_event, gesture) => x.setValue(Math.min(maxRef.current, Math.max(0, gesture.dx))),
      onPanResponderRelease: (_event, gesture) => {
        if (maxRef.current > 0 && gesture.dx >= maxRef.current * 0.85) {
          done.current = true;
          Vibration.vibrate(40);
          Animated.timing(x, { toValue: maxRef.current, duration: 80, useNativeDriver: false }).start(() => {
            confirmRef.current();
            setTimeout(() => {
              done.current = false;
              Animated.timing(x, { toValue: 0, duration: 200, useNativeDriver: false }).start();
            }, 600);
          });
        } else {
          Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
        }
      },
    }),
  ).current;

  const labelOpacity = x.interpolate({ inputRange: [0, Math.max(1, max * 0.6)], outputRange: [1, 0], extrapolate: 'clamp' });
  return (
    <View
      style={[styles.track, { backgroundColor: color + '1F', borderColor: color + '55' }, disabled && styles.disabled]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={title}
      accessibilityHint="Swipe right, or double tap, to confirm"
      accessibilityActions={[{ name: 'activate', label: title }]}
      onAccessibilityAction={() => onConfirm()}
    >
      <Animated.Text style={[styles.label, { color, opacity: labelOpacity }]}>{title}</Animated.Text>
      <Animated.View {...(disabled ? {} : responder.panHandlers)} style={[styles.knob, { backgroundColor: color, transform: [{ translateX: x }] }]}>
        <MaterialIcons name="chevron-right" size={30} color={inkOn(color)} />
      </Animated.View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  track: { width: '100%', height: 56, borderRadius: radius.card, borderWidth: 1, justifyContent: 'center', padding: 3 },
  disabled: { opacity: 0.5 },
  label: { position: 'absolute', left: KNOB + 8, right: 12, textAlign: 'center', fontSize: 16, fontWeight: '800' },
  knob: { width: KNOB + 2, height: KNOB, borderRadius: radius.button + 2, alignItems: 'center', justifyContent: 'center' },
}));
