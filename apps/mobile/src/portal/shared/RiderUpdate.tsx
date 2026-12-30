import { themed } from '../../theme';
import { MessageButton } from '../../components/MessageButton';
import { CallButton } from '../../components/CallButton';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { ConciergeRequest, SosIncident } from '@eldercare/shared';
import { useMobile } from '../../state/AppProvider';
import { Button } from '../../components/ui';
import { BillCard } from '../../components/BillCard';
import { colors, rd } from '../../styles';

const WITH_RIDER = ['RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS', 'RECEIPT_PENDING_VERIFY', 'PAYMENT_CAPTURING'];

/**
 * What a caregiver or the senior sees once a rider has the job: who is coming and when, the safe-entry
 * PIN to share at the door, and any new price the rider wants approved.
 */
export function RiderUpdate({ request, canDecide }: { request: ConciergeRequest; canDecide: boolean }) {
  const { data, call } = useMobile();
  if (!WITH_RIDER.includes(request.status)) return <BillCard request={request} />;
  const rider = data.riders.find((item) => item.id === request.riderId);
  const change = request.priceChange;
  const answer = (approve: boolean) =>
    void call('POST', `/concierge/requests/${request.id}/price-change/respond`, { approve }, (draft) => {
      const found = draft.requests.find((item) => item.id === request.id);
      if (found?.priceChange) {
        found.priceChange.status = approve ? 'approved' : 'declined';
        if (approve) found.estimatedAmount = found.priceChange.amount;
      }
    });

  return (
    <View style={styles.box}>
      <View style={styles.line}>
        <MaterialIcons name="verified-user" size={16} color={colors.blue} />
        <Text style={styles.text}>
          <Text style={styles.strong}>{rider?.name ?? 'A rider'}</Text>
          {request.riderAccepted ? `, ID checked, about ${request.etaMinutes ?? 15} minutes away` : ' has been sent and has not accepted yet'}
        </Text>
      </View>
      {rider?.phone ? <CallRider phone={rider.phone} name={rider.name} /> : null}
      {canDecide ? <MessageButton role="rider" riderId={request.riderId} name={rider?.name} /> : null}
      {request.safeEntryPin ? (
        <View style={styles.line}>
          <MaterialIcons name="vpn-key" size={16} color={colors.blue} />
          <Text style={styles.text}>
            Safe-entry PIN <Text style={styles.pin}>{request.safeEntryPin}</Text>. Give it only when the rider is at the door.
          </Text>
        </View>
      ) : null}
      {change?.status === 'pending' ? (
        <View style={styles.ask}>
          <Text style={styles.text}>
            <Text style={styles.strong}>New total ${change.amount.toFixed(2)}.</Text> {change.note}
          </Text>
          {canDecide ? (
            <>
              <Button title={`Approve $${change.amount.toFixed(2)}`} onPress={() => answer(true)} />
              <Button title="Decline" variant="secondary" onPress={() => answer(false)} />
            </>
          ) : (
            <Text style={styles.hint}>Your caregiver will answer the rider.</Text>
          )}
        </View>
      ) : null}
      <BillCard request={request} />
      {change?.status === 'declined' ? <Text style={styles.hint}>The new total was declined. The rider keeps to the first budget.</Text> : null}
    </View>
  );
}

function CallRider({ phone, name }: { phone: string; name: string }) {
  return (
    <TouchableOpacity style={styles.callBtn} onPress={() => void Linking.openURL(`tel:${phone.replace(/[^+0-9]/g, '')}`)} accessibilityRole="button" accessibilityLabel={`Call ${name}`}>
      <MaterialIcons name="call" size={18} color={colors.blue} />
      <Text style={styles.callText}>Call {name.split(' ')[0]}</Text>
    </TouchableOpacity>
  );
}

const STAGE: Record<string, string> = { alerted: 'has been alerted', en_route: 'is on the way', on_site: 'is at the door' };

/** The rider on an emergency, for the caregiver and the senior: who, how far, and a way to call them. */
export function SosRiderLine({ incident }: { incident: SosIncident }) {
  const { data } = useMobile();
  if (!incident.riderId) return null;
  const rider = data.riders.find((item) => item.id === incident.riderId);
  const name = incident.riderName ?? rider?.name ?? 'A rider';
  return (
    <View style={styles.box}>
      <View style={styles.line}>
        <MaterialIcons name="verified-user" size={16} color={colors.blue} />
        <Text style={styles.text}>
          <Text style={styles.strong}>{name}</Text> {STAGE[incident.riderStatus ?? 'alerted']}
          {incident.etaMinutes ? `, about ${incident.etaMinutes} minutes away` : ''}
        </Text>
      </View>
      {rider?.phone ? <CallRider phone={rider.phone} name={name} /> : null}
      <MessageButton role="rider" riderId={incident.riderId} name={name} />
      <CallButton role="rider" riderId={incident.riderId} name={name} />
    </View>
  );
}

/** Stars the caregiver gives the rider once the job is done. */
export function RateRider({ request }: { request: ConciergeRequest }) {
  const { data, call } = useMobile();
  if (request.status !== 'CLOSED_COMPLETED' || !request.riderId || request.riderRating) return null;
  const rider = data.riders.find((item) => item.id === request.riderId);
  const rate = (stars: number) =>
    void call('POST', `/concierge/requests/${request.id}/rate`, { stars }, (draft) => {
      const found = draft.requests.find((item) => item.id === request.id);
      if (found) found.riderRating = stars;
    });
  return (
    <View style={styles.box}>
      <Text style={styles.text}>
        <Text style={styles.strong}>{request.title}</Text> is done. How was {rider?.name ?? 'the rider'}?
      </Text>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((stars) => (
          <TouchableOpacity key={stars} style={styles.star} onPress={() => rate(stars)} accessibilityRole="button" accessibilityLabel={`${stars} star${stars > 1 ? 's' : ''}`}>
            <MaterialIcons name="star" size={28} color="#b07a00" />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  callBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 4 },
  callText: { fontSize: 15, fontWeight: '800', color: colors.blue },
  stars: { flexDirection: 'row' },
  star: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  box: { marginTop: 10, padding: 12, borderRadius: rd(12), borderWidth: 1, borderColor: colors.blueLine, backgroundColor: colors.blueSoft, gap: 8 },
  line: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  text: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.text },
  strong: { fontWeight: '800' },
  pin: { fontSize: 20, fontWeight: '800', letterSpacing: 3 },
  ask: { gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.blueLine },
  hint: { fontSize: 14, color: colors.muted, lineHeight: 20 },
}));
