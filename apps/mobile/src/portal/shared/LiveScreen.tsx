import { themed } from '../../theme';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { LivePerson, LiveSnapshot } from '@eldercare/shared';
import { TileMap } from '../../components/TileMap';
import { showOnMap } from '../../components/PlaceMap';
import { apiCall } from '../../api/client';
import { useMobile } from '../../state/AppProvider';
import { startCaregiverShare, stopCaregiverShare, useCaregiverShare } from '../../state/location';
import { MessageButton } from '../../components/MessageButton';
import { CallButton } from '../../components/CallButton';
import { Button, Card, Screen, SectionTitle } from '../../components/ui';
import { colors, rd, inkOn } from '../../styles';

const POLL_MS = 5000;
const MAP_HEIGHT = 260;
const ROLE_NAME = { senior: 'Senior', caregiver: 'Caregiver', rider: 'Rider' } as const;
const ROLE_COLOR = themed(() => ({ senior: '#0f6b4a', caregiver: colors.blue, rider: colors.purple }));
const DURATIONS = [
  { label: '15 min', minutes: 15 },
  { label: '1 hour', minutes: 60 },
  { label: '8 hours', minutes: 480 },
  { label: 'Until I stop', minutes: 0 },
];

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?';
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const distanceText = (meters: number) => (meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1)} km`);


/** Live map of one senior: who is sharing, and each rider on the way with distance and arrival time. */
export function LiveView({ seniorId, canShare }: { seniorId: string; canShare: boolean }) {
  const { role, user } = useMobile();
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [problem, setProblem] = useState('');
  const [minutes, setMinutes] = useState(60);
  const sharing = useCaregiverShare();
  const on = sharing !== undefined;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const result = await apiCall<LiveSnapshot>('GET', `/live/${encodeURIComponent(seniorId)}`);
      if (cancelled) return;
      if (result.error || !result.data) return setProblem(result.error ?? 'Could not load the map');
      setProblem('');
      setSnapshot(result.data);
    };
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [seniorId]);

  const people = snapshot?.people ?? [];
  const trips = snapshot?.trips ?? [];
  const destinations = trips.map((trip) => trip.destination).filter((item): item is NonNullable<typeof item> => Boolean(item));

  const activeTrip = trips.find((trip) => trip.rider && trip.destination && !trip.arrived);
  const riderPerson = activeTrip ? people.find((person) => person.role === 'rider' && person.name === activeTrip.riderName) : undefined;
  const destIndex = activeTrip?.destination ? destinations.findIndex((place) => place.lat === activeTrip.destination!.lat && place.lng === activeTrip.destination!.lng) : -1;
  const routeIds: [string, string] | undefined = riderPerson && destIndex >= 0 ? [`rider:${riderPerson.id}`, `dest-${destIndex}`] : undefined;

  const toggleShare = async (value: boolean) => {
    setProblem('');
    if (!value) return stopCaregiverShare();
    const error = await startCaregiverShare(minutes);
    if (error) setProblem(error);
  };

  return (
    <View style={styles.wrap}>
      <TileMap
        height={MAP_HEIGHT + 60}
        routeBetween={routeIds}
        googleTo={activeTrip?.destination ?? people.find((person) => person.role === 'senior') ?? null}
        pins={[
          ...people.map((person: LivePerson) => ({ id: `${person.role}:${person.id}`, lat: person.lat, lng: person.lng, label: initial(person.name), color: ROLE_COLOR[person.role] })),
          ...destinations.map((place, index) => ({ id: `dest-${index}`, lat: place.lat, lng: place.lng, label: 'DEST', color: colors.navy })),
        ]}
        empty={
          snapshot ? (
            <>
              <MaterialIcons name="location-searching" size={30} color={colors.muted} />
              <Text style={styles.hint}>No one is sharing right now. The senior’s phone, caregivers who choose to share, and riders on a job appear here.</Text>
            </>
          ) : null
        }
      />
      <Text style={styles.hint}>Drag the map to move it. Use + and − to zoom, and the target button to show everyone.</Text>
      {problem ? <Text style={styles.error}>{problem}</Text> : null}

      {trips.map((trip) => (
        <View key={trip.requestId} style={[styles.trip, trip.arrived && styles.tripArrived]}>
          <View style={styles.tripTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>
                {trip.riderName.split(' ')[0]} <Text style={styles.hint}>· {trip.title}</Text>
              </Text>
              <Text style={styles.hint}>
                {trip.destination?.label ?? 'Destination not shared yet'}
                {trip.distanceMeters !== null && !trip.arrived ? ` · ${distanceText(trip.distanceMeters)} to go` : ''}
              </Text>
            </View>
            <Text style={[styles.eta, trip.arrived && { color: colors.green }]}>
              {trip.arrived ? 'Arrived' : trip.etaMinutes === null ? 'Waiting for GPS' : `${trip.etaMinutes} min`}
            </Text>
            {trip.destination ? (
              <TouchableOpacity
                style={styles.mapsHit}
                onPress={() => showOnMap({ lat: trip.destination!.lat, lng: trip.destination!.lng, label: trip.destination!.label ?? 'Destination' })}
                accessibilityRole="link"
                accessibilityLabel="Show the destination on the map"
              >
                <MaterialIcons name="navigation" size={22} color={colors.blue} />
              </TouchableOpacity>
            ) : null}
          </View>
          {role !== 'rider' ? (
            <View style={styles.tripActions}>
              <View style={{ flex: 1 }}><MessageButton role="rider" name={trip.riderName} seniorId={seniorId} /></View>
              <View style={{ flex: 2 }}><CallButton role="rider" name={trip.riderName} seniorId={seniorId} /></View>
            </View>
          ) : null}
        </View>
      ))}

      {people.map((person) => {
        const you = (role === 'senior' && person.role === 'senior') || (role === 'caregiver' && person.role === 'caregiver' && person.id === user?.id);
        return (
          <View key={`row-${person.role}:${person.id}`} style={styles.personRow}>
            <View style={[styles.dot, { backgroundColor: ROLE_COLOR[person.role] }]}>
              <Text style={[styles.dotText, { color: inkOn(ROLE_COLOR[person.role]) }]}>{initial(person.name)}</Text>
            </View>
            <View style={styles.personText}>
              <Text style={styles.strong} numberOfLines={1}>{you ? `${person.name} (you)` : person.name}</Text>
              <Text style={styles.hint}>{ROLE_NAME[person.role]} · updated {timeOf(person.at)}</Text>
            </View>
          </View>
        );
      })}

      {canShare ? (
        <View style={styles.share}>
          <Text style={styles.strong}>{on ? 'You are sharing your live location' : 'Share your live location'}</Text>
          <Text style={styles.hint}>
            {on
              ? sharing
                ? `Visible to the family until ${timeOf(new Date(sharing).toISOString())}.`
                : 'Visible to the family until you stop.'
              : 'Only the family and the rider on your errands see it, and only while you share.'}
          </Text>
          {!on ? (
            <View style={styles.durations}>
              {DURATIONS.map((item) => (
                <TouchableOpacity key={item.minutes} style={[styles.chip, minutes === item.minutes && styles.chipOn]} onPress={() => setMinutes(item.minutes)} accessibilityRole="button" accessibilityState={{ selected: minutes === item.minutes }}>
                  <Text style={[styles.chipText, minutes === item.minutes && styles.chipTextOn]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <Button title={on ? 'Stop sharing' : 'Start sharing'} variant={on ? 'secondary' : 'primary'} onPress={() => void toggleShare(!on)} />
        </View>
      ) : null}
    </View>
  );
}

/** A card for dashboards. */
export function LiveCard({ seniorId, canShare = false }: { seniorId: string; canShare?: boolean }) {
  return (
    <Card>
      <SectionTitle title="Where everyone is" hint="Updates every few seconds" />
      <LiveView seniorId={seniorId} canShare={canShare} />
    </Card>
  );
}

/** Full screen: the caregiver's Live map. */
export function LiveScreen() {
  const { data, role, activeSeniorId } = useMobile();
  const seniorId = role === 'rider' ? data.seniors[0]?.id ?? '' : activeSeniorId;
  const senior = data.seniors.find((item) => item.id === seniorId);
  if (!seniorId) {
    return (
      <Screen title="Live map" subtitle="See where everyone is">
        <Text style={styles.hint}>The live map opens once a senior is linked to your account.</Text>
      </Screen>
    );
  }
  return (
    <Screen title="Live map" subtitle={senior ? `${senior.name} and the people helping` : 'Where everyone is'}>
      <LiveView seniorId={seniorId} canShare={role !== 'rider' && role !== 'senior'} />
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: 10, zIndex: 0, overflow: 'hidden' },
  hint: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  strong: { fontSize: 16, fontWeight: '800', color: colors.text },
  attrib: { fontSize: 11, color: colors.muted, textAlign: 'right', marginTop: -6 },
  error: { color: colors.red, fontSize: 14 },
  map: { height: MAP_HEIGHT, borderRadius: rd(16), backgroundColor: colors.blueSoft, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  line: { position: 'absolute', height: 0, borderTopWidth: 3, borderStyle: 'dashed', borderColor: colors.purple },
  dest: { position: 'absolute', width: 18, height: 18, borderRadius: rd(4), backgroundColor: colors.navy, borderWidth: 3, borderColor: '#fff' },
  pin: { position: 'absolute', width: 34, height: 34, borderRadius: 17, borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pinText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  empty: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 20 },
  trip: { gap: 10, padding: 12, borderRadius: rd(12), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  tripTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tripActions: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  tripArrived: { backgroundColor: colors.greenSoft, borderColor: colors.greenLine },
  eta: { fontSize: 16, fontWeight: '800', color: colors.purpleInk },
  mapsHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, paddingHorizontal: 12, borderRadius: rd(12), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  personText: { flex: 1, gap: 2 },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dotText: { color: '#fff', fontWeight: '800', fontSize: 17 },
  share: { gap: 8, padding: 12, borderRadius: rd(12), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.field },
  durations: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: rd(22), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { fontSize: 15, fontWeight: '700', color: colors.blue },
  chipTextOn: { color: colors.onBlue },
}));
