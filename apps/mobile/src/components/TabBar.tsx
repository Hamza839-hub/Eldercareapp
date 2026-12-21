import { themed } from '../theme';
import type { ReactNode } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, inkOn, look, radius, rd, shadowFor, spacing } from '../styles';
import { useMobile } from '../state/AppProvider';
import { useTextSize } from '../lib/textScale';
import { HoldToSos } from './HoldToSos';
import { ThemeToggle } from './ThemeToggle';
import { ProfileButton } from './ProfilePhoto';
import { isDark } from '../theme';

export interface Tab {
  key: string;
  label: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  /** Small red counter on the icon. */
  badge?: number;
  /** A highlighted dot when something needs attention but has no count. */
  alert?: boolean;
}

export interface CenterAction {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  onPress: () => void;
  /** Visual state: red for SOS, green when live, grey when off. */
  color?: string;
}

/**
 * Shell shared by every portal: a slim header (text size, SOS), content, and a floating pill bar
 * with four tabs and a raised centre action.
 */
export function PortalShell({
  tabs,
  activeKey,
  isActive,
  onSelect,
  center,
  showSos,
  banner,
  children,
}: {
  tabs: Tab[];
  activeKey: string;
  /** Lets a tab stay highlighted for the screens grouped under it, like More. */
  isActive?: (tab: Tab) => boolean;
  onSelect: (key: string) => void;
  /** The raised button in the middle of the bar. */
  center?: CenterAction;
  /** Shows the hold-to-trigger SOS pill in the header. */
  showSos?: boolean;
  banner?: ReactNode;
  children: ReactNode;
}) {
  const active = (tab: Tab) => (isActive ? isActive(tab) : tab.key === activeKey);
  const insets = useSafeAreaInsets();
  const { size, cycle } = useTextSize();
  const { online } = useMobile();
  const split = center ? Math.ceil(tabs.length / 2) : tabs.length;
  // SOS red always uses the deep emergency red, so its white icon stays readable in every look.
  const centerFill = !center?.color ? colors.blue : center.color === colors.red ? colors.sos : center.color;

  const renderTab = (tab: Tab) => (
    <TouchableOpacity key={tab.key} activeOpacity={0.7} style={styles.tab} onPress={() => onSelect(tab.key)} accessibilityRole="button" accessibilityLabel={tab.label} accessibilityState={{ selected: active(tab) }}>
      {look.tab === 'flat' && active(tab) ? <View style={styles.marker} /> : null}
      <View style={[styles.iconWrap, active(tab) && styles.iconWrapActive]}>
        <MaterialIcons name={tab.icon} size={24} color={active(tab) ? colors.blue : colors.inactive} />
        {tab.badge && tab.badge > 0 ? (
          <View style={styles.badge}><Text style={styles.badgeText}>{tab.badge > 99 ? '99+' : tab.badge}</Text></View>
        ) : tab.alert ? (
          <View style={styles.dot} />
        ) : null}
      </View>
      <Text style={[styles.tabLabel, active(tab) && styles.tabLabelActive]} numberOfLines={1}>{tab.label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.root}>
      <StatusBar style={isDark() ? 'light' : 'dark'} />
      <View style={[styles.header, { paddingTop: Math.max(insets.top, spacing.sm) }]}>
        <TouchableOpacity onPress={cycle} style={styles.sizeBtn} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Text size: ${size}. Tap to change.`}>
          <Text style={styles.sizeA}>A<Text style={styles.sizeBig}>A</Text></Text>
          <Text style={styles.sizeText}>{size}</Text>
        </TouchableOpacity>
        <ProfileButton />
        <ThemeToggle />
        {showSos ? <HoldToSos /> : null}
      </View>
      {!online ? (
        <View style={styles.offline} accessibilityRole="alert">
          <MaterialIcons name="cloud-off" size={18} color={colors.amberInk} />
          <Text style={styles.offlineText}>No signal. Showing your saved schedule and contacts.</Text>
        </View>
      ) : null}
      {banner}
      <View key={size} style={styles.content}>{children}</View>
      <View style={[styles.barWrap, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]} pointerEvents="box-none">
        <View style={styles.bar}>
          {tabs.slice(0, split).map(renderTab)}
          {center ? (
            <View style={styles.centerSlot}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={center.onPress}
                style={[styles.centerBtn, { backgroundColor: centerFill }]}
                accessibilityRole="button"
                accessibilityLabel={center.label}
              >
                <MaterialIcons name={center.icon} size={30} color={inkOn(centerFill)} />
              </TouchableOpacity>
              <Text style={styles.centerLabel} numberOfLines={1}>{center.label}</Text>
            </View>
          ) : null}
          {tabs.slice(split).map(renderTab)}
        </View>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: spacing.md, paddingBottom: spacing.sm, backgroundColor: colors.bg },
  sizeBtn: { height: 44, minWidth: 44, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: 6 },
  sizeA: { fontSize: 14, fontWeight: '800', color: colors.blue },
  sizeBig: { fontSize: 20, fontWeight: '800', color: colors.blue },
  sizeText: { fontSize: 13, fontWeight: '700', color: colors.body },
  offline: { marginHorizontal: spacing.md, marginBottom: spacing.sm, minHeight: 40, paddingHorizontal: 12, borderRadius: radius.button, backgroundColor: colors.amberSoft, flexDirection: 'row', alignItems: 'center', gap: 8 },
  offlineText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.amberInk },
  barWrap: look.tab === 'floating'
    ? { paddingHorizontal: spacing.md, paddingTop: spacing.xs, backgroundColor: 'transparent' }
    : { paddingHorizontal: 0, paddingTop: 0, backgroundColor: 'transparent' },
  bar: look.tab === 'floating'
    ? { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: rd(24), borderWidth: 1, borderColor: colors.border, paddingHorizontal: 6, paddingVertical: 6, ...shadowFor(2) }
    : look.tab === 'chunky'
      ? { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderTopLeftRadius: rd(22), borderTopRightRadius: rd(22), paddingHorizontal: 10, paddingTop: 10, paddingBottom: 6, ...shadowFor(2) }
      : { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.text, paddingHorizontal: 4 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: look.tab === 'chunky' ? 62 : 56 },
  marker: { position: 'absolute', top: 0, left: '22%', right: '22%', height: 3, backgroundColor: colors.blue },
  iconWrap: look.tab === 'flat'
    ? { width: 52, height: 30, alignItems: 'center', justifyContent: 'center' }
    : { width: look.tab === 'chunky' ? 62 : 52, height: look.tab === 'chunky' ? 34 : 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  iconWrapActive: look.tab === 'flat' ? {} : { backgroundColor: colors.blueSoft },
  centerSlot: { width: 76, alignItems: 'center', justifyContent: 'flex-end', minHeight: 56 },
  centerBtn: look.tab === 'flat'
    ? { width: 52, height: 52, borderRadius: rd(14), alignItems: 'center', justifyContent: 'center', marginTop: 2 }
    : { width: look.tab === 'chunky' ? 66 : 60, height: look.tab === 'chunky' ? 66 : 60, borderRadius: look.tab === 'chunky' ? 33 : 30, alignItems: 'center', justifyContent: 'center', marginTop: look.tab === 'chunky' ? -34 : -30, borderWidth: 4, borderColor: colors.card, ...shadowFor(2) },
  centerLabel: { fontSize: 11, fontWeight: '800', color: colors.body, marginTop: 2 },
  badge: { position: 'absolute', top: -2, right: 6, minWidth: 18, height: 18, borderRadius: rd(9), paddingHorizontal: 4, backgroundColor: colors.sos, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.card },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  dot: { position: 'absolute', top: 0, right: 14, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.sos, borderWidth: 2, borderColor: colors.card },
  tabLabel: { fontSize: 12, color: colors.inactive, fontWeight: '600' },
  tabLabelActive: { color: colors.blue, fontWeight: '800' },
}));
