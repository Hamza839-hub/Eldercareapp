import { useEffect, useState } from 'react';
import { apiCall } from '../../api/client';
import { Card, SectionTitle, colors } from '../../components/mui';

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
const PADDING = 22;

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
  const scaleMeters = Math.max(1000, ...riders.map((rider) => rider.distanceMeters));
  const half = MAP_SIZE / 2 - PADDING;

  /** Places a rider on the map: east/west from longitude, north/south from latitude, scaled to the farthest rider. */
  const placeOnMap = (rider: NearbyRider) => {
    if (!origin) return { left: MAP_SIZE / 2, top: MAP_SIZE / 2 };
    const eastMeters = (rider.lng - origin.lng) * 111_320 * Math.cos((origin.lat * Math.PI) / 180);
    const northMeters = (rider.lat - origin.lat) * 110_540;
    const left = MAP_SIZE / 2 + (eastMeters / scaleMeters) * half;
    const top = MAP_SIZE / 2 - (northMeters / scaleMeters) * half;
    return {
      left: Math.min(MAP_SIZE - PADDING / 2, Math.max(PADDING / 2, left)),
      top: Math.min(MAP_SIZE - PADDING / 2, Math.max(PADDING / 2, top)),
    };
  };

  return (
    <Card>
      <SectionTitle title="Nearby riders" hint="Available now, within a few kilometres" />
      {problem ? <p className="m-hint">{problem}</p> : null}
      {!data && !problem ? <p className="m-hint">Looking for nearby riders…</p> : null}
      {data && !origin ? <p className="m-hint">{data.note ?? 'Nearby riders appear once the senior’s phone has shared its location.'}</p> : null}
      {data && origin ? (
        <>
          <div style={{ position: 'relative', width: MAP_SIZE, height: MAP_SIZE, margin: '8px auto', borderRadius: 16, background: colors.blueSoft, border: `1px solid ${colors.border}` }}>
            <span style={{ position: 'absolute', left: MAP_SIZE / 2 - 8, top: MAP_SIZE / 2 - 8, width: 16, height: 16, borderRadius: 8, background: colors.navy }} />
            <span style={{ position: 'absolute', left: MAP_SIZE / 2 + 10, top: MAP_SIZE / 2 - 8, fontSize: 13, fontWeight: 700, color: colors.navy }}>Senior</span>
            {riders.map((rider) => {
              const { left, top } = placeOnMap(rider);
              return (
                <div key={rider.id} style={{ pointerEvents: 'none' }}>
                  <span style={{ position: 'absolute', left: left - 6, top: top - 6, width: 12, height: 12, borderRadius: 6, background: colors.green }} />
                  <span style={{ position: 'absolute', left: left + 8, top: top - 8, fontSize: 13, fontWeight: 700, color: colors.green }}>{rider.firstName}</span>
                </div>
              );
            })}
          </div>
          {riders.length === 0 ? (
            <p className="m-hint">No riders are available nearby right now.</p>
          ) : (
            riders.map((rider) => (
              <div key={rider.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
                <strong style={{ fontSize: 16, color: colors.text }}>{rider.firstName}</strong>
                <span className="m-hint">{formatDistance(rider.distanceMeters)} away</span>
              </div>
            ))
          )}
        </>
      ) : null}
    </Card>
  );
}
