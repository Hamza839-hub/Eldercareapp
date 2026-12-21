import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { activeDesign, DESIGN_IDS, hasChosenDesign, isDark, setDesign, subscribeTheme, themed, TOKENS, type DesignId } from '../theme';
import { PALETTES } from '../designs';
import { colors, spacing, rd } from '../styles';
import { fontFor } from '../lib/typography';
import { originalDesign, rememberOriginalDesign, setDesignPickerOpen, useDesignPickerOpen } from '../lib/designPicker';
import { ThemeToggle } from './ThemeToggle';
import { Button } from './ui';

/** What each look is for, in one plain line. The tagline sits in the design tokens; this is the longer "good for". */
const GOOD_FOR: Record<DesignId, string> = {
  premium: 'Calm, rich and easy on the eyes, especially in the evening.',
  playful: 'Bright, round and friendly, with big forgiving buttons.',
  editorial: 'Quiet and crisp, like a printed page. Lots of white space.',
};

/** A small drawing of a real screen, painted from that look's own colours, fonts and shapes (never the active ones). */
function Preview({ id }: { id: DesignId }) {
  const tokens = TOKENS[id];
  const p = PALETTES[id][isDark() ? 'dark' : 'light'];
  const r = (n: number) => (n >= 100 ? tokens.pill : Math.round(n * tokens.radiusScale));
  const heading = tokens.font === 'editorial';
  const title = { fontFamily: fontFor(tokens.font, 700, heading), color: p.text };
  const body = { fontFamily: fontFor(tokens.font, 500), color: p.body };
  return (
    <View style={[pv.frame, { backgroundColor: p.bg, borderRadius: r(18), borderColor: p.border }]}>
      <Text style={[pv.greeting, title, heading ? { fontSize: 22 } : null]}>Good morning</Text>
      <Text style={[pv.sub, body]}>Everything is fine today</Text>
      <View style={[pv.card, { backgroundColor: p.card, borderColor: p.border, borderWidth: tokens.line, borderRadius: r(16) }]}>
        <View style={[pv.dot, { backgroundColor: p.blueSoft, borderRadius: r(10) }]}><MaterialIcons name="favorite" size={16} color={p.blue} /></View>
        <View style={{ flex: 1 }}>
          <Text style={[pv.cardTitle, { fontFamily: fontFor(tokens.font, 700), color: p.text }]}>Medication</Text>
          <Text style={[pv.cardSub, body]}>Next dose at 2:00 pm</Text>
        </View>
      </View>
      <View style={[pv.button, { backgroundColor: p.blue, borderRadius: r(14) }]}>
        <Text style={[pv.buttonText, { fontFamily: fontFor(tokens.font, tokens.button.weight === '800' ? 800 : 700), color: p.onBlue }]}>Call my people</Text>
      </View>
      <View style={[pv.bar, tokens.tab === 'flat' ? { borderTopWidth: 1, borderTopColor: p.text } : { backgroundColor: p.card, borderRadius: r(18) }]}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[pv.tabIcon, i === 0 && tokens.tab !== 'flat' ? { backgroundColor: p.blueSoft, borderRadius: tokens.pill } : null]}>
            <MaterialIcons name={i === 0 ? 'home' : i === 1 ? 'chat-bubble' : 'person'} size={18} color={i === 0 ? p.blue : p.muted} />
          </View>
        ))}
      </View>
    </View>
  );
}

function Choice({ id, selected, onPick }: { id: DesignId; selected: boolean; onPick: () => void }) {
  const tokens = TOKENS[id];
  return (
    <Pressable
      onPress={onPick}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${tokens.label}. ${GOOD_FOR[id]}`}
      style={[styles.choice, selected && styles.choiceOn]}
    >
      <Preview id={id} />
      <View style={styles.choiceText}>
        <View style={styles.choiceHead}>
          <Text style={styles.choiceTitle}>{tokens.label}</Text>
          {id === 'premium' ? <Text style={styles.recommended}>Default</Text> : null}
        </View>
        <Text style={styles.choiceBody}>{GOOD_FOR[id]}</Text>
      </View>
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected ? <MaterialIcons name="check" size={18} color={colors.onBlue} /> : null}
      </View>
    </Pressable>
  );
}

/**
 * Pick one of three complete looks. A tap changes the real app behind the sheet at once; "Keep this look" saves it and
 * closing any other way puts the old look back.
 */
export function DesignPickerHost() {
  const open = useDesignPickerOpen();
  const [, redraw] = useState(0);
  const [firstRun, setFirstRun] = useState(false);

  // Sits outside the theme boundary so the sheet stays put while it previews; it redraws itself instead.
  useEffect(() => subscribeTheme(() => redraw((n) => n + 1)), []);

  // Offered once, the first time the app opens with this feature.
  useEffect(() => {
    let alive = true;
    void hasChosenDesign().then((chosen) => {
      if (alive && !chosen) {
        setFirstRun(true);
        rememberOriginalDesign(activeDesign());
        setDesignPickerOpen(true);
      }
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (open && originalDesign() === null) rememberOriginalDesign(activeDesign());
  }, [open]);

  const current = activeDesign();
  const finish = () => {
    rememberOriginalDesign(null);
    setFirstRun(false);
    setDesignPickerOpen(false);
  };
  const keep = async () => {
    await setDesign(current, true);
    finish();
  };
  const cancel = async () => {
    const before = originalDesign() as DesignId | null;
    // First time: "Not now" keeps the default so this sheet does not come back every launch.
    if (firstRun) await setDesign(before ?? current, true);
    else if (before && before !== current) await setDesign(before, false);
    finish();
  };

  return (
    <Modal visible={open} animationType="slide" onRequestClose={() => void cancel()}>
      <SafeAreaView style={styles.root}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.top}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Choose your look</Text>
              <Text style={styles.sub}>Tap one to try it. You can change it any time from your profile.</Text>
            </View>
            <ThemeToggle />
          </View>
          <View accessibilityRole="radiogroup" style={{ gap: spacing.md }}>
            {DESIGN_IDS.map((id) => <Choice key={id} id={id} selected={id === current} onPick={() => void setDesign(id, false)} />)}
          </View>
        </ScrollView>
        <View style={styles.footer}>
          <Button title="Keep this look" onPress={() => void keep()} />
          <Button title={firstRun ? 'Not now' : 'Cancel'} variant="ghost" onPress={() => void cancel()} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

// Drawn from fixed per-look values (see Preview), so these never read the live theme.
const pv = StyleSheet.create({
  frame: { padding: 12, borderWidth: 1, gap: 8, minHeight: 210 },
  greeting: { fontSize: 18 },
  sub: { fontSize: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  dot: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 13 },
  cardSub: { fontSize: 11 },
  button: { height: 36, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 13 },
  bar: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 4, marginTop: 'auto' },
  tabIcon: { width: 40, height: 24, alignItems: 'center', justifyContent: 'center' },
});

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.md, paddingBottom: spacing.lg },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: spacing.md },
  title: { fontSize: 28, fontWeight: '800', color: colors.text },
  sub: { fontSize: 16, lineHeight: 22, color: colors.body, marginTop: 4 },
  choice: { backgroundColor: colors.card, borderRadius: rd(18), borderWidth: 2, borderColor: colors.border, padding: 12, gap: 12, minHeight: 48 },
  choiceOn: { borderColor: colors.blue },
  choiceText: { paddingRight: 44 },
  choiceHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  choiceTitle: { fontSize: 19, fontWeight: '800', color: colors.text },
  recommended: { fontSize: 12, fontWeight: '700', color: colors.blueInk, backgroundColor: colors.blueSoft, paddingHorizontal: 8, paddingVertical: 2, borderRadius: rd(999), overflow: 'hidden' },
  choiceBody: { fontSize: 15, lineHeight: 21, color: colors.body, marginTop: 4 },
  radio: { position: 'absolute', right: 14, bottom: 16, width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: colors.inactive, alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  footer: { padding: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
}));
