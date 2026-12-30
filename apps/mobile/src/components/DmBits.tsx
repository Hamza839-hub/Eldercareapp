import { themed } from '../theme';
import { StyleSheet, Text, View } from 'react-native';
import type { DmRole } from '@eldercare/shared';
import { colors, rd, spacing } from '../styles';

export const DM_ROLE_LABEL: Record<DmRole, string> = { senior: 'Senior', caregiver: 'Caregiver', rider: 'Rider' };
const TINT: Record<DmRole, { bg: string; fg: string }> = themed(() => ({
  caregiver: { bg: colors.blueSoft, fg: colors.blue },
  senior: { bg: colors.greenSoft, fg: colors.greenInk },
  rider: { bg: colors.purpleSoft, fg: colors.purpleInk },
}));

/** A small role label next to a name. */
export function RoleTag({ role }: { role: DmRole }) {
  return (
    <View style={[styles.tag, { backgroundColor: TINT[role].bg }]}>
      <Text style={[styles.tagText, { color: TINT[role].fg }]}>{DM_ROLE_LABEL[role]}</Text>
    </View>
  );
}

/** Says out loud when chat is stale (offline, reconnecting, signed out) instead of failing silently. */
export function ConnectionBanner({ problem }: { problem: string }) {
  if (!problem) return null;
  return (
    <View style={bannerStyles.box} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={bannerStyles.text}>{problem}</Text>
    </View>
  );
}
const bannerStyles = themed(() => StyleSheet.create({
  box: { backgroundColor: colors.redSoft, borderColor: colors.redLine, borderWidth: 1, borderRadius: rd(12), paddingHorizontal: spacing.md, paddingVertical: 10, marginBottom: spacing.sm },
  text: { color: colors.red, fontSize: 14, fontWeight: '700' },
}));

/** The dot shown on a person: green when online. */
export function OnlineDot({ online }: { online: boolean }) {
  return <View style={[styles.dot, { backgroundColor: online ? '#22a06b' : colors.border }]} accessibilityLabel={online ? 'Online' : 'Offline'} />;
}

/** Time for today's messages, short date for older ones. */
export function shortTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

const styles = themed(() => StyleSheet.create({
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: rd(999) },
  tagText: { fontSize: 12, fontWeight: '700' },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: colors.card },
}));
