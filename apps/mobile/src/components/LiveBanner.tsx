import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { themed } from '../theme';
import { colors, spacing, rd } from '../styles';
import { useDm } from '../state/dm';

interface Banner {
  key: number;
  kind: 'message' | 'request' | 'accepted' | 'job' | 'alert';
  connectionId?: string;
  who: string;
  text: string;
}

const SHOW_MS = 6000;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/**
 * A live banner for chat events while the app is open, like a messaging app: it drops in from the top,
 * tapping it opens that conversation, and it leaves on its own.
 * With the app in the background, the existing push notification covers the same events.
 */
export function LiveBanner() {
  const { subscribe, openChat, activeConnectionId } = useDm();
  const insets = useSafeAreaInsets();
  const [banner, setBanner] = useState<Banner | null>(null);
  const slide = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const counter = useRef(1);
  const activeRef = useRef(activeConnectionId);
  activeRef.current = activeConnectionId;

  const hide = useCallback(() => {
    clearTimeout(timer.current);
    Animated.timing(slide, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (finished) setBanner(null);
    });
  }, [slide]);

  const show = useCallback((next: Omit<Banner, 'key'>) => {
    clearTimeout(timer.current);
    setBanner({ ...next, key: counter.current++ });
    slide.setValue(0);
    Animated.timing(slide, { toValue: 1, duration: 380, easing: Easing.out(Easing.exp), useNativeDriver: true }).start();
    if (Platform.OS !== 'web') Vibration.vibrate(30);
    // A job stays until it is read, so what is needed is not missed.
    if (next.kind !== 'job') timer.current = setTimeout(hide, SHOW_MS);
  }, [slide, hide]);

  useEffect(() => subscribe((event: string, payload: any) => {
    if (event === 'dm:message') {
      const id = String(payload?.connectionId ?? '');
      if (id && activeRef.current === id) return;
      show({ kind: 'message', connectionId: id, who: payload?.from?.name ?? 'New message', text: String(payload?.message?.text ?? '') });
    } else if (event === 'dm:request') {
      show({ kind: 'request', who: 'New connection request', text: 'Open Chat, then Requests, to answer.' });
    } else if (event === 'dm:accepted') {
      show({ kind: 'accepted', connectionId: payload?.connectionId, who: 'Request accepted', text: 'You can start chatting now.' });
    } else if (event === 'notify' && !String(payload?.type ?? '').startsWith('dm') && payload?.type !== 'call') {
      show({ kind: payload?.type === 'job' ? 'job' : 'alert', who: String(payload?.title ?? ''), text: String(payload?.body ?? '') });
    }
  }), [subscribe, show]);

  useEffect(() => () => clearTimeout(timer.current), []);

  if (!banner) return null;
  const open = () => {
    if (banner.connectionId) openChat(banner.connectionId);
    hide();
  };
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        { top: insets.top + 8, opacity: slide, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }] },
      ]}
    >
      <View style={styles.card} accessibilityLiveRegion="polite">
        <TouchableOpacity style={styles.open} activeOpacity={0.8} onPress={open} accessibilityRole="button" accessibilityLabel={`${banner.who}. ${banner.text}. Open`}>
          <View style={[styles.avatar, banner.kind !== 'message' && { backgroundColor: colors.teal }]}>
            {banner.kind === 'message'
              ? <Text style={styles.avatarText}>{initials(banner.who)}</Text>
              : <MaterialIcons name={banner.kind === 'request' ? 'person-add' : banner.kind === 'job' ? 'shopping-bag' : banner.kind === 'alert' ? 'notifications' : 'how-to-reg'} size={22} color={colors.onBlue} />}
          </View>
          <View style={styles.body}>
            <Text style={styles.who} numberOfLines={1}>{banner.who}</Text>
            <Text style={styles.text} numberOfLines={banner.kind === 'job' ? 6 : 2}>{banner.text}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity style={styles.close} onPress={hide} accessibilityRole="button" accessibilityLabel="Dismiss notification" hitSlop={8}>
          <MaterialIcons name="close" size={20} color={colors.muted} />
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.md, right: spacing.md, zIndex: 1000, elevation: 1000, alignItems: 'center' },
  card: { width: '100%', maxWidth: 480, minHeight: 64, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: rd(16), borderWidth: 1, borderColor: colors.border, shadowColor: colors.shadow, shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  open: { flex: 1, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.onBlue, fontSize: 16, fontWeight: '800' },
  body: { flex: 1, gap: 2 },
  who: { color: colors.text, fontSize: 16, fontWeight: '800' },
  text: { color: colors.body, fontSize: 15 },
  close: { width: 48, minHeight: 64, alignItems: 'center', justifyContent: 'center' },
}));
