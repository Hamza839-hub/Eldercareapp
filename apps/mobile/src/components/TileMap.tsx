import { themed } from '../theme';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Linking, PanResponder, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, rd } from '../styles';

export type MapPin = { id: string; lat: number; lng: number; label: string; color: string };
export type RouteInfo = { km: number; minutes: number; road: boolean };

const TILE = (z: number, x: number, y: number) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;
const world = (lat: number, lng: number, z: number) => {
  const scale = 256 * 2 ** z;
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
  return { x: ((lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
};
const PAD = 34;
const MIN_Z = 3;
const MAX_Z = 19;

/**
 * A working street map: drag to pan, +/- to zoom, a recentre button, and an optional road route
 * between two pins (OSRM, no key needed; falls back to a straight line when offline).
 */
export function TileMap({
  pins,
  height = 300,
  style,
  empty,
  routeBetween,
  onRoute,
  fitZoom = 17,
  googleTo,
}: {
  pins: MapPin[];
  height?: number;
  style?: StyleProp<ViewStyle>;
  empty?: ReactNode;
  /** Ids of two pins to draw a driving route between. */
  routeBetween?: [string, string];
  onRoute?: (info: RouteInfo | null) => void;
  fitZoom?: number;
  /** Where the Google Maps button goes. Defaults to the route's end, or the only pin. */
  googleTo?: { lat: number; lng: number } | null;
}) {
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<{ z: number; cx: number; cy: number } | null>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [path, setPath] = useState<{ lat: number; lng: number }[] | null>(null);
  const [road, setRoad] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const signature = pins.map((pin) => `${pin.id}:${pin.lat.toFixed(4)},${pin.lng.toFixed(4)}`).join('|');

  /** Fit every pin whenever the set of places changes, unless the person has moved the map. */
  const fit = useMemo(() => {
    if (pins.length === 0 || width === 0) return null;
    let z = MIN_Z;
    for (let t = fitZoom; t >= MIN_Z; t--) {
      const pts = pins.map((pin) => world(pin.lat, pin.lng, t));
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      if (Math.max(...xs) - Math.min(...xs) <= width - PAD * 2 && Math.max(...ys) - Math.min(...ys) <= height - PAD * 2) {
        z = t;
        break;
      }
    }
    const pts = pins.map((pin) => world(pin.lat, pin.lng, z));
    return { z, cx: (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2, cy: (Math.min(...pts.map((p) => p.y)) + Math.max(...pts.map((p) => p.y))) / 2 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, width, height, fitZoom]);

  useEffect(() => {
    setView(fit);
    setDrag({ x: 0, y: 0 });
  }, [fit]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => setDrag({ x: g.dx, y: g.dy }),
      onPanResponderRelease: (_e, g) => {
        const current = viewRef.current;
        if (current) setView({ ...current, cx: current.cx - g.dx, cy: current.cy - g.dy });
        setDrag({ x: 0, y: 0 });
      },
    }),
  ).current;

  const zoomBy = (delta: number) => {
    const current = viewRef.current;
    if (!current) return;
    const z = Math.min(MAX_Z, Math.max(MIN_Z, current.z + delta));
    const factor = 2 ** (z - current.z);
    setView({ z, cx: current.cx * factor, cy: current.cy * factor });
  };

  // The road route between two pins.
  const a = routeBetween ? pins.find((pin) => pin.id === routeBetween[0]) : undefined;
  const b = routeBetween ? pins.find((pin) => pin.id === routeBetween[1]) : undefined;
  const routeKey = a && b ? `${a.lat.toFixed(4)},${a.lng.toFixed(4)};${b.lat.toFixed(4)},${b.lng.toFixed(4)}` : '';
  useEffect(() => {
    if (!a || !b) {
      setPath(null);
      onRoute?.(null);
      return;
    }
    let cancelled = false;
    const straight = () => {
      const km = Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 111 * Math.cos((a.lat * Math.PI) / 180));
      setPath([a, b]);
      setRoad(false);
      onRoute?.({ km, minutes: Math.max(1, Math.round((km / 30) * 60)), road: false });
    };
    fetch(`https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`)
      .then((response) => response.json())
      .then((json: { routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] }) => {
        if (cancelled) return;
        const route = json.routes?.[0];
        if (!route) return straight();
        const coords = route.geometry.coordinates;
        const step = Math.max(1, Math.ceil(coords.length / 160));
        const sampled = coords.filter((_c, index) => index % step === 0 || index === coords.length - 1).map(([lng, lat]) => ({ lat, lng }));
        setPath(sampled);
        setRoad(true);
        onRoute?.({ km: route.distance / 1000, minutes: Math.max(1, Math.round(route.duration / 60)), road: true });
      })
      .catch(() => {
        if (!cancelled) straight();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  const target = googleTo !== undefined ? googleTo : b ?? (pins.length === 1 ? pins[0] : null);
  const openGoogle = () => {
    if (!target) return;
    const origin = a ? `&origin=${a.lat},${a.lng}` : '';
    void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}${origin}`);
  };

  const cx = view ? view.cx - drag.x : 0;
  const cy = view ? view.cy - drag.y : 0;
  const z = view?.z ?? MIN_Z;
  const at = (lat: number, lng: number) => {
    const point = world(lat, lng, z);
    return { x: width / 2 + point.x - cx, y: height / 2 + point.y - cy };
  };

  const tiles: { key: string; uri: string; left: number; top: number }[] = [];
  if (view && width > 0) {
    const limit = 2 ** z;
    for (let tx = Math.floor((cx - width / 2) / 256); tx <= Math.floor((cx + width / 2) / 256); tx++) {
      for (let ty = Math.floor((cy - height / 2) / 256); ty <= Math.floor((cy + height / 2) / 256); ty++) {
        if (ty < 0 || ty >= limit) continue;
        tiles.push({ key: `${z}/${tx}/${ty}`, uri: TILE(z, ((tx % limit) + limit) % limit, ty), left: tx * 256 - cx + width / 2, top: ty * 256 - cy + height / 2 });
      }
    }
  }

  const segments = view && path ? path.slice(1).map((to, index) => ({ from: at(path[index]!.lat, path[index]!.lng), to: at(to.lat, to.lng), key: index })) : [];

  return (
    <View style={[styles.map, { height }, style]} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} {...(pins.length > 0 ? pan.panHandlers : {})}>
      {tiles.map((tile) => (
        <Image key={tile.key} source={{ uri: tile.uri }} style={{ position: 'absolute', left: tile.left, top: tile.top, width: 256, height: 256 }} />
      ))}
      {segments.map(({ from, to, key }) => {
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        if (length < 0.5) return null;
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        return (
          <View
            key={`seg-${key}`}
            pointerEvents="none"
            style={{ position: 'absolute', height: 5, width: length + 1, borderRadius: rd(3), backgroundColor: road ? '#2563EB' : 'rgba(37,99,235,0.7)', left: (from.x + to.x) / 2 - (length + 1) / 2, top: (from.y + to.y) / 2 - 2.5, transform: [{ rotate: `${angle}rad` }] }}
          />
        );
      })}
      {width > 0 && view &&
        pins.map((pin) => {
          const spot = at(pin.lat, pin.lng);
          return (
            <View key={pin.id} pointerEvents="none" style={[styles.pin, { left: spot.x - 22, top: spot.y - 22, backgroundColor: pin.color }]}>
              <Text style={styles.pinText} numberOfLines={1}>{pin.label}</Text>
            </View>
          );
        })}
      {pins.length === 0 ? (
        <View style={styles.empty}>{empty}</View>
      ) : (
        <>
          {target ? (
            <TouchableOpacity style={styles.google} onPress={openGoogle} accessibilityRole="link" accessibilityLabel="Open in Google Maps">
              <MaterialIcons name="open-in-new" size={16} color={colors.blue} />
              <Text style={styles.googleText}>Google Maps</Text>
            </TouchableOpacity>
          ) : null}
          <View style={styles.controls}>
            <TouchableOpacity style={styles.ctl} onPress={() => zoomBy(1)} accessibilityRole="button" accessibilityLabel="Zoom in"><MaterialIcons name="add" size={24} color={colors.text} /></TouchableOpacity>
            <TouchableOpacity style={styles.ctl} onPress={() => zoomBy(-1)} accessibilityRole="button" accessibilityLabel="Zoom out"><MaterialIcons name="remove" size={24} color={colors.text} /></TouchableOpacity>
            <TouchableOpacity style={styles.ctl} onPress={() => { setView(fit); setDrag({ x: 0, y: 0 }); }} accessibilityRole="button" accessibilityLabel="Show everyone"><MaterialIcons name="my-location" size={22} color={colors.blue} /></TouchableOpacity>
          </View>
          <Text style={styles.attrib}>Map © Esri, HERE, Garmin, OpenStreetMap contributors{path ? ' · Route © OSRM' : ''}</Text>
        </>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  map: { borderRadius: rd(16), backgroundColor: colors.blueSoft, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  pin: { position: 'absolute', width: 44, height: 44, borderRadius: 22, borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pinText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  empty: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 8 },
  google: { position: 'absolute', left: 8, top: 8, height: 40, paddingHorizontal: 12, borderRadius: rd(20), backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 6, shadowColor: colors.shadow, shadowOpacity: 0.15, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  googleText: { fontSize: 13, fontWeight: '800', color: colors.blue },
  controls: { position: 'absolute', right: 8, top: 8, gap: 6 },
  ctl: { width: 44, height: 44, borderRadius: rd(12), backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', shadowColor: colors.shadow, shadowOpacity: 0.15, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  attrib: { position: 'absolute', left: 6, bottom: 4, fontSize: 10, color: '#1f2937', backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 4, borderRadius: rd(4) },
}));
