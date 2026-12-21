import { themed } from '../../theme';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { Senior } from '@eldercare/shared';
import { showOnMap } from '../../components/PlaceMap';
import { colors, rd } from '../../styles';

/** Directions to the senior's door, and a call to their main contact, for whoever is on the job. */
export function Reach({ senior }: { senior?: Senior }) {
  if (!senior) return null;
  const destination = senior.position ?? null;
  const contact = senior.emergencyContacts[0];
  return (
    <View style={styles.row}>
      {destination ? (
        <TouchableOpacity
          style={styles.btn}
          accessibilityRole="button"
          onPress={() => showOnMap({ lat: destination.lat, lng: destination.lng, label: senior.name })}
        >
          <MaterialIcons name="navigation" size={18} color={colors.blue} />
          <Text style={styles.text}>Show on map</Text>
        </TouchableOpacity>
      ) : null}
      {contact ? (
        <TouchableOpacity style={styles.btn} accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${contact.phone.replace(/[^+0-9]/g, '')}`)}>
          <MaterialIcons name="call" size={18} color={colors.blue} />
          <Text style={styles.text}>Call {contact.name.split(' ')[0]} ({contact.relation})</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: rd(12), borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  text: { fontSize: 15, fontWeight: '700', color: colors.blue },
}));
