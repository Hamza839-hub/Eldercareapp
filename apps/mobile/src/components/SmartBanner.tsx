import { themed } from '../theme';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useMobile } from '../state/AppProvider';
import { useDm } from '../state/dm';
import { colors, radius, spacing } from '../styles';

type Live = { icon: keyof typeof MaterialIcons.glyphMap; text: string; tone: 'info' | 'warn' | 'urgent'; target?: string };

const TONES = themed(() => ({
  info: { bg: colors.blueSoft, line: colors.blueLine, ink: colors.blueInk },
  warn: { bg: colors.amberSoft, line: colors.amberLine, ink: colors.amberInk },
  urgent: { bg: colors.redSoft, line: colors.redLine, ink: colors.redInk },
} as const));

/** One slim line at the top of Home for the most useful live fact: rider ETA, a due medicine, or a chat request. */
export function SmartBanner({ onNavigate }: { onNavigate?: (screen: string) => void }) {
  const { data, activeSeniorId } = useMobile();
  const { pendingRequestCount } = useDm();

  const live = ((): Live | null => {
    const sos = data.incidents.find((item) => (!activeSeniorId || item.seniorId === activeSeniorId) && item.riderName && item.etaMinutes !== undefined && !item.resolvedAt);
    if (sos) return { icon: 'sos', tone: 'urgent', text: `${sos.riderName} is ${sos.etaMinutes} min away` };
    const trip = data.requests.find((item) => (!activeSeniorId || item.seniorId === activeSeniorId) && item.riderId && item.etaMinutes !== undefined && item.status !== 'CLOSED_COMPLETED' && item.status !== 'CANCELED_REFUNDED');
    if (trip) {
      const rider = data.riders.find((item) => item.id === trip.riderId);
      return { icon: 'two-wheeler', tone: 'info', text: `${rider?.name.split(' ')[0] ?? 'Your rider'} is ${trip.etaMinutes} min away`, target: 'activity' };
    }
    const due = data.medications.find((item) => (!activeSeniorId || item.seniorId === activeSeniorId) && item.status === 'pending');
    if (due) return { icon: 'medication', tone: 'warn', text: `${due.name} due at ${due.time}`, target: 'meds' };
    if (pendingRequestCount > 0) return { icon: 'chat', tone: 'info', text: `${pendingRequestCount} new chat request${pendingRequestCount > 1 ? 's' : ''}`, target: 'chat' };
    return null;
  })();

  if (!live) return null;
  const tone = TONES[live.tone];
  return (
    <TouchableOpacity
      activeOpacity={live.target && onNavigate ? 0.8 : 1}
      onPress={() => (live.target && onNavigate ? onNavigate(live.target) : undefined)}
      style={[styles.banner, { backgroundColor: tone.bg, borderColor: tone.line }]}
      accessibilityRole="alert"
      accessibilityLabel={live.text}
    >
      <MaterialIcons name={live.icon} size={20} color={tone.ink} />
      <Text style={[styles.text, { color: tone.ink }]} numberOfLines={1}>{live.text}</Text>
      {live.target ? <MaterialIcons name="chevron-right" size={20} color={tone.ink} /> : <View />}
    </TouchableOpacity>
  );
}

const styles = themed(() => StyleSheet.create({
  banner: { minHeight: 44, marginHorizontal: spacing.md, marginBottom: spacing.sm, paddingHorizontal: 12, borderRadius: radius.button, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { flex: 1, fontSize: 15, fontWeight: '800' },
}));
