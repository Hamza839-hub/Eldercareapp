import { themed } from '../../theme';
import { TileMap } from '../../components/TileMap';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { apiCall } from '../../api/client';
import { Card, SectionTitle } from '../../components/ui';
import { colors, rd } from '../../styles';

interface NearbyRider {
  id: string;
  firstName: string;
  lat: number;
  lng: number;
  distanceMeters: number;
}

interface NearbyResponse {
  origin: { lat: number; lng: number } | null;
  radiusMeters: number;
  riders: NearbyRider[];
  note?: string;
}

const REFRESH_MS = 15_000;
const MAP_SIZE = 240;

function formatDistance(meters: number): string {
  return meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Available riders near a senior, with the senior at the centre of a schematic map.
 * Riders are shown by first name and approximate position only. The list refreshes every 15 seconds.
 */
export function NearbyRiders({ seniorId }: { seniorId: string }) {
  const [data, setData] = useState<NearbyResponse | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const result = await apiCall<NearbyResponse>('GET', `/seniors/${seniorId}/nearby-riders`);
      if (cancelled) return;
      if (result.error) return setProblem(result.error);
      setProblem('');
      setData(result.data ?? null);
    };
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [seniorId]);

  const origin = data?.origin ?? null;
  const riders = data?.riders ?? [];

  return (
    <Card>
      <SectionTitle title="Nearby riders" hint="Available now, within a few kilometres" />
      {problem ? <Text style={styles.hint}>{problem}</Text> : null}
      {!data && !problem ? <Text style={styles.hint}>Looking for nearby riders…</Text> : null}
      {data && !origin ? (
        <Text style={styles.hint}>{data.note ?? 'Nearby riders appear once the senior’s phone has shared its location.'}</Text>
      ) : null}
      {data && origin ? (
        <>
          <TileMap
            height={MAP_SIZE}
            googleTo={origin}
            style={{ marginVertical: 8 }}
            pins={[
              { id: 'senior', lat: origin.lat, lng: origin.lng, label: 'Senior', color: colors.senior },
              ...riders.map((rider) => ({ id: rider.id, lat: rider.lat, lng: rider.lng, label: rider.firstName.slice(0, 5), color: colors.rider })),
            ]}
          />
          {riders.length === 0 ? (
            <Text style={styles.hint}>No riders are available nearby right now.</Text>
          ) : (
            riders.map((rider) => (
              <View key={rider.id} style={styles.row}>
                <Text style={styles.strong}>{rider.firstName}</Text>
                <Text style={styles.hint}>{formatDistance(rider.distanceMeters)} away</Text>
              </View>
            ))
          )}
        </>
      ) : null}
    </Card>
  );
}

const styles = themed(() => StyleSheet.create({
  map: {
    width: MAP_SIZE,
    height: MAP_SIZE,
    alignSelf: 'center',
    borderRadius: rd(16),
    backgroundColor: colors.blueSoft,
    borderWidth: 1,
    borderColor: colors.border,
    marginVertical: 8,
  },
  seniorDot: {
    position: 'absolute',
    left: MAP_SIZE / 2 - 8,
    top: MAP_SIZE / 2 - 8,
    width: 16,
    height: 16,
    borderRadius: rd(8),
    backgroundColor: colors.navy,
  },
  seniorLabel: {
    position: 'absolute',
    left: MAP_SIZE / 2 + 10,
    top: MAP_SIZE / 2 - 8,
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  riderDot: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: rd(6),
    backgroundColor: colors.green,
  },
  riderLabel: {
    position: 'absolute',
    fontSize: 13,
    fontWeight: '700',
    color: colors.green,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  strong: { fontSize: 16, fontWeight: '700', color: colors.text },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
}));
