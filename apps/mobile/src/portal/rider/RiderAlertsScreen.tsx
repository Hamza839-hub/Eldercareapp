import { themed } from '../../theme';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { SosIncident, SosRiderStage } from '@eldercare/shared';
import { SlideToConfirm } from '../../components/SlideToConfirm';
import { useMobile, useRiderId } from '../../state/AppProvider';
import { Avatar, Badge, Button, Card, EmptyState, Screen, SectionTitle } from '../../components/ui';
import { colors, rd } from '../../styles';
import { Reach } from './Reach';
import { useState } from 'react';
import { TileMap, type RouteInfo } from '../../components/TileMap';
import { useLatestFix } from '../../state/location';
import type { Senior } from '@eldercare/shared';

/** Where the senior is, and where this rider is, on a real map. */
function SosMap({ senior }: { senior?: Senior }) {
  const fix = useLatestFix();
  const spot = senior?.position;
  const [info, setInfo] = useState<RouteInfo | null>(null);
  return (
    <>
    <TileMap
      height={240}
      style={{ marginTop: 12 }}
      routeBetween={spot && fix ? ['me', 'senior'] : undefined}
      onRoute={setInfo}
      pins={[
        ...(spot ? [{ id: 'senior', lat: spot.lat, lng: spot.lng, label: 'SOS', color: colors.red }] : []),
        ...(fix ? [{ id: 'me', lat: fix.lat, lng: fix.lng, label: 'YOU', color: colors.blue }] : []),
      ]}
      empty={<Text style={styles.hint}>The senior has not shared a location yet, so there is nothing to show on the map.</Text>}
    />
    {info ? <Text style={styles.hint}>{info.km.toFixed(1)} km · about {info.minutes} min {info.road ? 'by road' : '(straight line)'}</Text> : spot && !fix ? <Text style={styles.hint}>Turn on your GPS to see the route.</Text> : null}
    </>
  );
}


const stageTone = (stage?: SosRiderStage) =>
  stage === 'on_site' ? 'purple' : stage === 'en_route' ? 'blue' : 'amber';

export function RiderAlertsScreen() {
  const RIDER_ID = useRiderId();
  const riderLabel = useMobile().user?.name ?? 'Your rider';
  const { data, call } = useMobile();
  const open = data.incidents.filter(
    (item) => !item.resolvedAt && !item.status.includes('ARCHIVED'),
  );
  const assigned = open.filter((item) => item.riderId === RIDER_ID);
  const offered = open.filter((item) => !item.riderId);

  const accept = (incident: SosIncident) =>
    void call('POST', `/sos/${incident.id}/dispatch-rider`, { riderId: RIDER_ID }, (draft) => {
      const found = draft.incidents.find((item) => item.id === incident.id);
      if (found) {
        found.riderId = RIDER_ID;
        found.riderName = riderLabel;
        found.riderStatus = 'alerted';
        found.etaMinutes = 4;
        found.status = 'FIELD_CHECK_IN_PROGRESS';
        found.timeline.push({
          state: 'FIELD_CHECK_IN_PROGRESS',
          at: 'Just now',
          note: `${riderLabel} accepted the direct SOS alert.`,
        });
      }
    });

  const stage = (incident: SosIncident, next: SosRiderStage) =>
    void call(
      'POST',
      `/sos/${incident.id}/rider/${next === 'en_route' ? 'accept' : 'on-site'}`,
      { riderId: RIDER_ID },
      (draft) => {
        const found = draft.incidents.find((item) => item.id === incident.id);
        if (found) {
          found.riderStatus = next;
          found.timeline.push({
            state: next === 'en_route' ? 'RIDER_EN_ROUTE' : 'RIDER_ON_SITE',
            at: 'Just now',
            note: next === 'en_route' ? 'Accepted · heading to the senior.' : 'Arrived at the doorstep.',
          });
        }
      },
    );

  const safe = (incident: SosIncident) =>
    void call('POST', `/sos/${incident.id}/rider/safe`, { riderId: RIDER_ID }, (draft) => {
      const found = draft.incidents.find((item) => item.id === incident.id);
      if (found) {
        found.status = 'RESOLVED_SAFE';
        found.resolvedAt = 'Just now';
        found.timeline.push({
          state: 'RESOLVED_SAFE',
          at: 'Just now',
          note: 'Rider confirmed the senior is safe.',
        });
      }
    });

  /** Records the request on the server, then opens the phone's own dialer. Nothing is dialed without confirmation. */
  const emergency911 = (incident: SosIncident) =>
    Alert.alert(
      'Call 911 now?',
      `Your phone will dial 911 for ${incident.reason ?? 'this emergency'} at ${incident.location}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Call 911',
          style: 'destructive',
          onPress: () => {
            void call('POST', `/sos/${incident.id}/911`, {});
            void Linking.openURL('tel:911');
          },
        },
      ],
    );

  return (
    <Screen title="SOS Alerts" subtitle="Direct link from seniors in trouble">
      <Card style={[styles.banner, (assigned.length > 0 || offered.length > 0) && styles.bannerLive]}>
        <View style={styles.row}>
          <MaterialIcons
            name="warning"
            size={24}
            color={assigned.length > 0 || offered.length > 0 ? '#fff' : colors.muted}
          />
          <View style={{ flex: 1 }}>
            <Text style={[styles.strong, (assigned.length > 0 || offered.length > 0) && styles.liveText]}>
              Direct SOS link is active
            </Text>
            <Text style={[styles.hint, (assigned.length > 0 || offered.length > 0) && styles.liveText]}>
              {assigned.length} assigned · {offered.length} waiting for a rider
            </Text>
          </View>
        </View>
      </Card>

      <SectionTitle title="Assigned to me" hint="Senior SOS alerts routed straight to your phone" />
      {assigned.length === 0 ? (
        <Card><EmptyState icon="verified-user" title="No emergency checks right now" hint="A caregiver can send you one if the senior needs a welfare check." /></Card>
      ) : null}
      {assigned.map((incident) => {
        const senior = data.seniors.find((item) => item.id === incident.seniorId);
        return (
          <Card key={incident.id} style={styles.alertCard}>
            <View style={styles.rowBetween}>
              <View style={styles.row}>
                <Avatar initials={senior?.initials ?? '?'} photo={senior?.photo} color={colors.red} size={42} />
                <View>
                  <Text style={styles.strong}>{senior?.name ?? incident.seniorId}</Text>
                  <Text style={styles.hint}>{incident.id} · {incident.triggeredAt}</Text>
                </View>
              </View>
              <Badge label={incident.riderStatus ?? 'alerted'} tone={stageTone(incident.riderStatus)} />
            </View>

            <View style={styles.reasonBox}>
              <MaterialIcons name="sick" size={18} color={colors.red} />
              <Text style={styles.reason}>{incident.reason ?? 'Emergency SOS'}</Text>
            </View>
            <Text style={styles.hint}>
              {incident.location}
              {incident.distanceKm !== undefined ? ` · ${incident.distanceKm} km away` : ' · distance unknown until GPS is shared'}
              {incident.etaMinutes !== undefined ? ` · ETA ${incident.etaMinutes} min` : ''}
            </Text>
            <SosMap senior={senior} />

            {/* Medical details are withheld from riders by the server unless the senior's care team shares them. */}
            {senior && (senior.bloodType || senior.allergies.length > 0 || senior.conditions.length > 0) ? (
              <>
                <View style={styles.rowBetweenSpaced}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Blood type</Text>
                    <Text style={styles.strong}>{senior.bloodType || '—'}</Text>
                  </View>
                  <View style={{ flex: 2 }}>
                    <Text style={styles.label}>Allergies</Text>
                    <Text style={styles.strong}>{senior.allergies.join(', ') || '—'}</Text>
                  </View>
                </View>
                <Text style={styles.hint}>Conditions: {senior.conditions.join(', ') || '—'}</Text>
              </>
            ) : (
              <Text style={styles.hint}>Medical details are not shown to riders.</Text>
            )}

            <Reach senior={senior} />
            <View style={styles.row}>
              {(!incident.riderStatus || incident.riderStatus === 'alerted') && (
                <SlideToConfirm title="Slide to accept · en route" tone="success" onConfirm={() => stage(incident, 'en_route')} />
              )}
              {incident.riderStatus === 'en_route' && (
                <SlideToConfirm title="Slide when arrived" onConfirm={() => stage(incident, 'on_site')} />
              )}
              {incident.riderStatus === 'on_site' ? (
                <>
                  <Button title="Confirm safe" variant="success" onPress={() => safe(incident)} />
                  <Button title="Call 911" variant="emergency" onPress={() => emergency911(incident)} />
                </>
              ) : null}
            </View>

            <SectionTitle title="Incident timeline" />
            {incident.timeline.map((entry, index) => (
              <View key={`${entry.state}-${index}`} style={styles.timelineRow}>
                <Text style={styles.strong}>{entry.state.replaceAll('_', ' ')}</Text>
                <Text style={styles.hint}>{entry.note} · {entry.at}</Text>
              </View>
            ))}
            {senior?.emergencyContacts.map((contact) => (
              <TouchableOpacity key={contact.id} style={styles.contactRow}>
                <MaterialIcons name="phone" size={15} color={colors.green} />
                <Text style={styles.hint}>{contact.name} · {contact.phone}</Text>
              </TouchableOpacity>
            ))}
          </Card>
        );
      })}

      <SectionTitle title="Emergency jobs waiting" hint="Senior alerts without a rider yet" />
      {offered.length === 0 ? (
        <Card><Text style={styles.hint}>Every open SOS has a rider assigned.</Text></Card>
      ) : null}
      {offered.map((incident) => {
        const senior = data.seniors.find((item) => item.id === incident.seniorId);
        return (
          <Card key={incident.id}>
            <View style={styles.rowBetween}>
              <Text style={styles.strong}>{senior?.name ?? incident.seniorId}</Text>
              <Badge label={incident.status} tone="red" />
            </View>
            <Text style={styles.hint}>{incident.reason} · {incident.location}</Text>
            <SosMap senior={senior} />
            <View style={{ height: 12 }} />
            <SlideToConfirm title="Slide to accept emergency" tone="danger" onConfirm={() => accept(incident)} />
          </Card>
        );
      })}
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  banner: { backgroundColor: colors.card },
  bannerLive: { backgroundColor: colors.sos, borderColor: colors.sos },
  liveText: { color: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowBetweenSpaced: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 12 },
  strong: { fontSize: 16, fontWeight: '800', color: colors.text },
  hint: { fontSize: 13, color: colors.muted, marginTop: 4 },
  label: { fontSize: 14, color: colors.muted, fontWeight: '700' },
  alertCard: { borderColor: colors.red },
  reasonBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.redSoft, borderRadius: rd(9), padding: 10, marginTop: 12 },
  reason: { fontSize: 13, fontWeight: '800', color: colors.red },
  timelineRow: { borderLeftWidth: 2, borderLeftColor: colors.blue, paddingLeft: 9, marginTop: 10 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
}));
