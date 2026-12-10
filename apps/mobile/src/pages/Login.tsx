import { themed } from '../theme';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { isDark } from '../theme';
import { ThemeToggle } from '../components/ThemeToggle';
import { apiRequest } from '../api/client';
import { useMobile } from '../state/AppProvider';
import { Button, Field } from '../components/ui';
import { Logo } from '../components/Logo';
import { colors } from '../styles';
import { RegisterScreen } from './Register';
import { TEST_ACCOUNTS, type TestAccount } from './testAccounts';

/** Sign-in for every account type. The account decides which workspace opens. */
export function Login() {
  const { signIn } = useMobile();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [registering, setRegistering] = useState(false);
  const [serviceStatus, setServiceStatus] = useState('Checking services…');

  useEffect(() => {
    void apiRequest<{ payments: string; calls: string }>('GET', '/system/status').then((status) => {
      if (!status) return setServiceStatus('Cannot reach the server right now');
      const payments = status.payments === 'simulated' ? 'Payments simulated' : `Stripe ${status.payments}`;
      const calls = status.calls === 'live' ? 'Emergency calls live' : 'Emergency calls simulated';
      setServiceStatus(`${payments} · ${calls}`);
    });
  }, []);

  if (registering) {
    return <RegisterScreen onDone={() => setRegistering(false)} />;
  }

  const attempt = async (address: string, secret: string) => {
    setBusy(true);
    setError('');
    const problem = await signIn(address, secret, remember);
    if (problem) setError(problem);
    setBusy(false);
  };

  const submit = () => {
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    void attempt(email.trim(), password);
  };

  /** Development shortcut: signs in with a seeded test account. */
  const quickSignIn = (account: TestAccount) => {
    setEmail(account.email);
    setPassword(account.password);
    void attempt(account.email, account.password);
  };

  return (
    <ScrollView style={styles.bg} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <StatusBar style={isDark() ? 'light' : 'dark'} />
      <View style={styles.brandRow}>
        <Logo size={48} />
        <View>
          <Text style={styles.brand}>ElderCare</Text>
          <Text style={styles.caption}>Care that stays close</Text>
        </View>
        <View style={{ marginLeft: 'auto' }}><ThemeToggle /></View>
      </View>

      <Text style={styles.title}>Sign in</Text>
      <Text style={styles.subtitle}>Use the email and password for your own account.</Text>

      <Field label="Email" value={email} onChange={setEmail} placeholder="you@example.com" />
      <Field label="Password" value={password} onChange={setPassword} secure />

      <TouchableOpacity
        activeOpacity={0.7}
        style={styles.switchRow}
        onPress={() => setRemember(!remember)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: remember }}
      >
        <View style={[styles.tick, remember && styles.tickOn]}>
          {remember ? <MaterialIcons name="check" size={14} color="#fff" /> : null}
        </View>
        <Text style={styles.switchText}>Keep me signed in on this phone</Text>
      </TouchableOpacity>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title={busy ? 'Signing in…' : 'Sign in'} onPress={submit} disabled={busy} />

      <TouchableOpacity style={styles.registerLink} onPress={() => setRegistering(true)} accessibilityRole="button">
        <Text style={styles.link}>New here? Create an account</Text>
      </TouchableOpacity>

      {__DEV__ && (
        <View style={styles.testBox}>
          <Text style={styles.testTitle}>Test accounts (development only)</Text>
          <View style={styles.testGrid}>
            {TEST_ACCOUNTS.map((account) => (
              <TouchableOpacity
                key={account.email}
                style={styles.testBtn}
                disabled={busy}
                onPress={() => quickSignIn(account)}
                accessibilityRole="button"
              >
                <Text style={styles.testText}>{account.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}
      <Text style={styles.foot}>{serviceStatus}</Text>
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  bg: { flex: 1, backgroundColor: colors.bg },
  container: { padding: 20, paddingTop: 54, paddingBottom: 40, gap: 12 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 22 },
  mark: { width: 44, height: 44, borderRadius: 13, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  markText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  brand: { fontSize: 20, fontWeight: '800', color: colors.text },
  caption: { fontSize: 14, color: colors.muted },
  title: { fontSize: 28, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 14, color: colors.muted, marginBottom: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tick: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  switchText: { color: colors.muted, fontSize: 13 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
  registerLink: { alignSelf: 'center', marginTop: 10 },
  link: { color: colors.blue, fontWeight: '700' },
  testBox: { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border, gap: 8 },
  testTitle: { color: colors.muted, fontSize: 13 },
  testGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  testBtn: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.blue, backgroundColor: colors.card },
  testText: { color: colors.blue, fontWeight: '700', fontSize: 13 },
  foot: { textAlign: 'center', color: colors.muted, fontSize: 14, marginTop: 18 },
}));
