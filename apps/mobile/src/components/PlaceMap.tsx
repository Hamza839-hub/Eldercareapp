import { themed } from '../theme';
import { useEffect, useState } from 'react';
import { Modal, useWindowDimensions, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, radius, spacing, rd } from '../styles';
import { TileMap } from './TileMap';
import { useLatestFix } from '../state/location';

type Place = { lat: number; lng: number; label?: string };

let show: ((place: Place | null) => void) | null = null;

/** Opens a place on the in-app map. Replaces sending people out to Google Maps. */
export function showOnMap(place: Place) {
  show?.(place);
}

/** Mounted once near the app root; shows a full-screen working map with a pin for the chosen place. */
export function PlaceMapHost() {
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    show = setPlace;
    return () => {
      show = null;
    };
  }, []);
  const fix = useLatestFix();
  const { height: windowHeight } = useWindowDimensions();
  return (
    <Modal visible={place !== null} animationType="slide" onRequestClose={() => setPlace(null)}>
      <View style={styles.root}>
        <View style={styles.bar}>
          <TouchableOpacity style={styles.close} onPress={() => setPlace(null)} accessibilityRole="button" accessibilityLabel="Close the map">
            <MaterialIcons name="arrow-back" size={24} color={colors.blue} />
          </TouchableOpacity>
          <Text style={styles.title} numberOfLines={1}>{place?.label ?? 'Location'}</Text>
        </View>
        <View style={styles.mapWrap}>
          {place ? (
            <TileMap
              height={Math.max(300, windowHeight - 110)}
              fitZoom={16}
              style={{ borderRadius: rd(0), borderWidth: 0 }}
              routeBetween={fix ? ['me', 'place'] : undefined}
              pins={[{ id: 'place', lat: place.lat, lng: place.lng, label: 'HERE', color: colors.red }, ...(fix ? [{ id: 'me', lat: fix.lat, lng: fix.lng, label: 'YOU', color: colors.blue }] : [])]}
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.md, paddingTop: 48, paddingBottom: spacing.sm, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
  close: { width: 48, height: 48, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  title: { flex: 1, fontSize: 18, fontWeight: '800', color: colors.text },
  mapWrap: { flex: 1, overflow: 'hidden', backgroundColor: colors.blueSoft },
  pin: { position: 'absolute', width: 44, height: 44 },
  attrib: { position: 'absolute', right: 8, bottom: 8, fontSize: 11, color: '#1f2937', backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 6, borderRadius: rd(4) },
}));
