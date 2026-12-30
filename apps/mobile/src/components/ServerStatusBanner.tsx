import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { currentApiProblem, onApiProblem, type ApiProblem } from '../api/client';
import { themed } from '../theme';
import { colors } from '../styles';

/**
 * One slim bar at the top of every screen that says what is wrong with the connection, in plain words:
 * waking up, no internet, too slow, or server trouble. It disappears by itself when requests work again.
 * Sign-in expiry is handled elsewhere (the app signs out and explains), so it is not shown here.
 */
export function ServerStatusBanner() {
  const [problem, setProblem] = useState<ApiProblem | null>(currentApiProblem());
  useEffect(() => onApiProblem(setProblem), []);
  if (!problem || problem.kind === 'auth') return null;
  const waking = problem.kind === 'waking';
  return (
    <View style={[styles.bar, waking ? styles.info : styles.warn]} accessibilityLiveRegion="polite" pointerEvents="none">
      {waking ? <ActivityIndicator size="small" color={colors.blueInk} /> : null}
      <Text style={[styles.text, { color: waking ? colors.blueInk : colors.amberInk }]}>{problem.message}</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 36, paddingBottom: 10, zIndex: 50, elevation: 50 },
  info: { backgroundColor: colors.blueSoft },
  warn: { backgroundColor: colors.amberSoft },
  text: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: '600' },
}));
