import { themed } from '../theme';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Image, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, type StyleProp, type ViewStyle,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing, target, rd, inkOn, look, shadowFor } from '../styles';

export function Screen({
  title,
  subtitle,
  children,
  headerRight,
  scroll = true,
  footer,
  onRefresh,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  headerRight?: ReactNode;
  scroll?: boolean;
  /** A sticky action bar pinned under the scrolling content. */
  footer?: ReactNode;
  /** When given, pulling the screen down runs this and shows a spinner until it finishes. */
  onRefresh?: () => Promise<unknown>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const pull = onRefresh
    ? <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void onRefresh().finally(() => setRefreshing(false)); }} />
    : undefined;
  const content = (
    <View style={[styles.screen, !scroll && styles.fill]}>
      <View style={styles.header}>
        <View style={styles.grow}>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        {headerRight}
      </View>
      {children}
    </View>
  );
  const body = scroll ? <ScrollView style={styles.bg} contentContainerStyle={styles.scroll} refreshControl={pull}>{content}</ScrollView> : <View style={styles.bg}>{content}</View>;
  if (!footer) return body;
  return <View style={styles.fill}>{body}{footer}</View>;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'emergency' | 'ghost' | 'success';

/**
 * Primary: solid brand colour. Secondary: soft tint. Danger: soft red tint for destructive taps (Remove, Decline).
 * Emergency: solid red, kept for SOS and 911 so urgent actions never look optional.
 */
export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
}) {
  const tone = {
    primary: { bg: colors.blue, border: colors.blue, text: colors.onBlue },
    secondary: { bg: colors.blueSoft, border: colors.blueLine, text: colors.blue },
    danger: { bg: colors.redSoft, border: colors.redLine, text: colors.red },
    emergency: { bg: colors.sos, border: colors.sos, text: '#FFFFFF' },
    ghost: { bg: 'transparent', border: 'transparent', text: colors.body },
    success: { bg: colors.green, border: colors.green, text: inkOn(colors.green) },
  }[variant];
  const raised = variant === 'primary' || variant === 'success' || variant === 'emergency';
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[styles.button, { backgroundColor: tone.bg, borderColor: tone.border, opacity: disabled ? 0.5 : 1 }, raised && shadowFor(1, tone.bg)]}
    >
      <Text style={[styles.buttonText, { color: tone.text }]}>{title}</Text>
    </TouchableOpacity>
  );
}

/** Full-width action bar pinned to the bottom of a screen, padded so it clears the phone's home gesture bar. */
export function StickyActionBar({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.sticky, { paddingBottom: Math.max(insets.bottom, spacing.sm) + spacing.sm }]}>{children}</View>;
}

/** A clean icon, a short message and an optional action, for a list with nothing in it. */
export function EmptyState({ icon = 'inbox', title, hint, actionTitle, onAction }: {
  icon?: keyof typeof MaterialIcons.glyphMap;
  title: string;
  hint?: string;
  actionTitle?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}><MaterialIcons name={icon} size={30} color={colors.muted} /></View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {hint ? <Text style={styles.emptyHint}>{hint}</Text> : null}
      {actionTitle && onAction ? <Button title={actionTitle} variant="secondary" onPress={onAction} /> : null}
    </View>
  );
}

/** A centred spinner for the moment a screen is waiting on the server. */
export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.blue} />
      <Text style={styles.hint}>{label}</Text>
    </View>
  );
}

/** Grey placeholder blocks that stand in for cards while data loads. */
export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={styles.card}>
          <View style={[styles.skeleton, { width: '55%', height: 16 }]} />
          <View style={[styles.skeleton, { width: '90%', height: 12, marginTop: spacing.sm }]} />
          <View style={[styles.skeleton, { width: '70%', height: 12, marginTop: spacing.sm }]} />
        </View>
      ))}
    </>
  );
}

/** One tappable row of a menu list: icon, label, hint and a chevron. */
export function MenuRow({ icon, label, hint, onPress, tone = 'blue' }: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  hint?: string;
  onPress: () => void;
  tone?: 'blue' | 'red';
}) {
  const color = tone === 'red' ? colors.red : colors.blue;
  return (
    <TouchableOpacity activeOpacity={0.7} style={styles.menuRow} onPress={onPress} accessibilityRole="button">
      <View style={[styles.menuIcon, { backgroundColor: tone === 'red' ? colors.redSoft : colors.blueSoft }]}>
        <MaterialIcons name={icon} size={22} color={color} />
      </View>
      <View style={styles.grow}>
        <Text style={styles.menuLabel}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <MaterialIcons name="chevron-right" size={22} color={colors.muted} />
    </TouchableOpacity>
  );
}

export function Badge({ label, tone = 'blue' }: { label: string; tone?: 'blue' | 'green' | 'amber' | 'red' | 'neutral' | 'purple' }) {
  const background = {
    blue: colors.blueSoft,
    green: colors.greenSoft,
    amber: colors.amberSoft,
    red: colors.redSoft,
    neutral: colors.neutralSoft,
    purple: colors.purpleSoft,
  }[tone];
  const color = {
    blue: colors.blueInk,
    green: colors.greenInk,
    amber: colors.amberInk,
    red: colors.redInk,
    neutral: colors.body,
    purple: colors.purpleInk,
  }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      <Text style={[styles.badgeText, { color }]}>{label.replaceAll('_', ' ')}</Text>
    </View>
  );
}

export function Avatar({ initials, color = colors.blue, size = 38, photo }: { initials: string; color?: string; size?: number; photo?: string }) {
  if (photo) {
    return <Image source={{ uri: photo }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
  }
  return (
    <View style={[styles.avatar, { backgroundColor: color, width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.avatarText, { fontSize: size * 0.36, color: inkOn(color) }]}>{initials}</Text>
    </View>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function StatRow({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <View style={styles.statRow}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Tabs<T extends string>({ items, value, onChange }: { items: readonly T[]; value: T; onChange: (next: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs}>
      {items.map((item) => (
        <TouchableOpacity activeOpacity={0.7} key={item} onPress={() => onChange(item)} style={[styles.tab, value === item && styles.tabActive]}>
          <Text style={[styles.tabText, value === item && styles.tabTextActive]}>{item}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

export function Field({ label, value, onChange, placeholder, numeric, multiline, secure }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  numeric?: boolean;
  multiline?: boolean;
  secure?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInputStyle value={value} onChange={onChange} placeholder={placeholder} numeric={numeric} multiline={multiline} secure={secure} />
    </View>
  );
}

function TextInputStyle({ value, onChange, placeholder, numeric, multiline, secure }: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  numeric?: boolean;
  multiline?: boolean;
  secure?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      style={[styles.input, multiline && styles.inputMultiline, focused && styles.inputFocused]}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholderTextColor={colors.muted}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      keyboardType={numeric ? 'numeric' : 'default'}
      secureTextEntry={secure}
      multiline={multiline}
    />
  );
}

const styles = themed(() => StyleSheet.create({
  bg: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingBottom: 28 },
  screen: { padding: spacing.md },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 },
  grow: { flex: 1 },
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 15, color: colors.body, marginTop: 4 },
  card: { backgroundColor: colors.card, borderRadius: radius.card, padding: spacing.md, marginBottom: spacing.md, borderWidth: look.line, borderColor: colors.border, ...shadowFor(1) },
  button: { paddingVertical: 12, paddingHorizontal: spacing.md + 4, borderRadius: radius.button, borderWidth: 1, alignItems: 'center', marginTop: spacing.sm, minHeight: look.button.height, justifyContent: 'center' },
  buttonText: { fontWeight: look.button.weight, fontSize: look.button.text, letterSpacing: look.button.tracking },
  badge: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: rd(999), alignSelf: 'flex-start', flexShrink: 0, maxWidth: '55%' },
  badgeText: { fontSize: 12, fontWeight: '700' },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '800' },
  section: { marginBottom: 10 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted, marginTop: 3 },
  statRow: { marginBottom: 12 },
  statLabel: { fontSize: 13, color: colors.muted },
  statValue: { fontSize: 22, fontWeight: '800', color: colors.text },
  tabs: { flexGrow: 0, marginBottom: 12 },
  tab: { paddingVertical: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: rd(10), marginRight: 6, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  tabActive: { backgroundColor: colors.blueSoft, borderColor: colors.blue },
  tabText: { fontSize: 14, fontWeight: '700', color: colors.muted },
  tabTextActive: { color: colors.blue },
  field: { marginBottom: 12 },
  fieldLabel: { fontSize: 14, fontWeight: '700', color: colors.body, marginBottom: 6 },
  input: { borderWidth: 1.5, borderColor: colors.inactive, borderRadius: rd(10), paddingHorizontal: 12, paddingVertical: 12, minHeight: target.field, fontSize: 16, color: colors.text, backgroundColor: colors.field },
  inputFocused: { borderColor: colors.blue, borderWidth: 2, backgroundColor: colors.card },
  sticky: { backgroundColor: colors.card, borderTopWidth: look.line || 1, borderTopColor: colors.border, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  empty: { alignItems: 'center', paddingVertical: spacing.lg, paddingHorizontal: spacing.md, gap: 4 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.neutralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: colors.text, textAlign: 'center' },
  emptyHint: { fontSize: 14, lineHeight: 20, color: colors.muted, textAlign: 'center' },
  loading: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  skeleton: { backgroundColor: colors.neutralSoft, borderRadius: rd(6) },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md - 4, backgroundColor: colors.card, borderWidth: look.line, borderColor: colors.border, ...shadowFor(1), borderRadius: radius.card, padding: spacing.md - 2, marginBottom: spacing.sm + 2, minHeight: 64 },
  menuIcon: { width: 40, height: 40, borderRadius: rd(12), alignItems: 'center', justifyContent: 'center' },
  menuLabel: { fontSize: 16, fontWeight: '800', color: colors.text },
  inputMultiline: { minHeight: 80, textAlignVertical: 'top' },
}));
