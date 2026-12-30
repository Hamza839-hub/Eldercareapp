import { themed } from '../theme';
import { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { isDark } from '../theme';
import { startSignup } from '../api/client';
import { useMobile } from '../state/AppProvider';
import { Button, Field } from '../components/ui';
import { Logo } from '../components/Logo';
import { colors, rd } from '../styles';

type AccountType = 'caregiver' | 'parent' | 'rider';

const TYPES: Array<{ key: AccountType; label: string }> = [
  { key: 'caregiver', label: 'Caregiver' },
  { key: 'parent', label: 'Senior (being cared for)' },
  { key: 'rider', label: 'Rider' },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()\-]{7,20}$/;

/**
 * Create your account. You enter your own details, then type the one-time code we email to your own address.
 * Nothing is filled in for you, and no administrator is needed.
 */
export function RegisterScreen({ onDone }: { onDone: () => void }) {
  const { completeSignup } = useMobile();
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [city, setCity] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [terms, setTerms] = useState(false);
  const [signupToken, setSignupToken] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const back = (
    <TouchableOpacity onPress={onDone} style={styles.back} accessibilityRole="button">
      <MaterialIcons name="arrow-back" size={20} color={colors.blue} />
      <Text style={styles.backText}>Back to sign in</Text>
    </TouchableOpacity>
  );

  function validate(): string {
    if (!accountType) return 'Choose the account type that fits you.';
    if (!fullName.trim()) return 'Enter your full name.';
    if (!EMAIL.test(email.trim())) return 'Enter a valid email address.';
    if (accountType === 'rider' && !PHONE.test(phone.trim())) return 'Riders need a phone number caregivers can reach.';
    if (phone.trim() && !PHONE.test(phone.trim())) return 'Enter a valid phone number, or leave it empty.';
    if (password.length < 8) return 'Password must be at least 8 characters.';
    if (password !== confirmPassword) return 'The two passwords do not match.';
    if (!terms) return 'Please accept the terms to continue.';
    return '';
  }

  /** Sends the details to the server, which emails a code to the address typed. */
  const sendCode = async () => {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setBusy(true);
    const body: Record<string, unknown> = {
      accountType,
      fullName: fullName.trim(),
      email: email.trim(),
      password,
      phone: phone.trim() || undefined,
      city: city.trim() || undefined,
      acceptTerms: true,
    };
    if (accountType === 'parent') {
      body.dateOfBirth = dateOfBirth.trim() || undefined;
    }
    const result = await startSignup(body);
    setBusy(false);
    if (!result.ok || !result.signupToken) {
      setError(result.error ?? 'Could not send the code. Try again.');
      return;
    }
    setSignupToken(result.signupToken);
    setSentTo(result.email ?? email.trim());
    // Testing mode only: the server could not email the code, so it hands it back so nobody is stuck.
    setCode('');
    setError(result.devCode ? `Test mode: the email service is off, so your code is ${result.devCode}. Type it below.` : '');
    setStep('code');
  };

  /** Checks the emailed code. A correct code creates the account and signs the person in. */
  const finish = async () => {
    if (!code.trim()) {
      setError('Enter the code from your email.');
      return;
    }
    setError('');
    setBusy(true);
    const problem = await completeSignup(signupToken, code);
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    onDone();
  };

  if (step === 'code') {
    return (
      <ScrollView style={styles.bg} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <StatusBar style={isDark() ? 'light' : 'dark'} />
        <TouchableOpacity onPress={() => { setError(''); setStep('details'); }} style={styles.back} accessibilityRole="button">
          <MaterialIcons name="arrow-back" size={20} color={colors.blue} />
          <Text style={styles.backText}>Change my details</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Enter your code</Text>
        <Text style={styles.subtitle}>
          We emailed a one-time code to {sentTo}. It expires in 15 minutes and works once.
        </Text>
        <Field label="One-time code" value={code} onChange={(value) => setCode(value.toUpperCase())} placeholder="ABCD-2345" />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button title={busy ? 'Creating account…' : 'Create account'} onPress={() => void finish()} disabled={busy} />
        <TouchableOpacity onPress={() => void sendCode()} disabled={busy} accessibilityRole="button">
          <Text style={styles.link}>Send me a new code</Text>
        </TouchableOpacity>
        <Text style={styles.hint}>Check your spam folder if the email does not arrive.</Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.bg} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <StatusBar style={isDark() ? 'light' : 'dark'} />
      {back}
      <Logo size={48} />
      <Text style={styles.title}>Create your account</Text>
      <Text style={styles.subtitle}>
        Fill in your own details. We email a one-time code to your address to confirm it is you.
      </Text>

      <Text style={styles.label}>I am a</Text>
      <View style={styles.chips}>
        {TYPES.map((item) => {
          const selected = accountType === item.key;
          return (
            <TouchableOpacity
              key={item.key}
              onPress={() => setAccountType(item.key)}
              style={[styles.chip, selected && styles.chipOn]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextOn]}>{item.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Field label="Full name" value={fullName} onChange={setFullName} placeholder="Your name" />
      <Field label="Email (the code is sent here)" value={email} onChange={setEmail} placeholder="you@example.com" />
      <Field
        label={accountType === 'rider' ? 'Phone number (required)' : 'Phone number (optional)'}
        value={phone}
        onChange={setPhone}
        placeholder="+1 415 555 0100"
      />
      <Field label="City or area (optional, helps people find you)" value={city} onChange={setCity} placeholder="Gulberg, Lahore" />
      <Text style={styles.hint}>Other roles can see your name, this area and whether you are online. Never your email, phone or health details.</Text>
      {accountType === 'parent' && (
        <>
          <Field label="Date of birth (optional)" value={dateOfBirth} onChange={setDateOfBirth} placeholder="1951-03-14" />
        </>
      )}
      <Field label="Password (at least 8 characters)" value={password} onChange={setPassword} secure />
      <Field label="Confirm password" value={confirmPassword} onChange={setConfirmPassword} secure />

      <View style={styles.termsRow}>
        <Switch value={terms} onValueChange={setTerms} trackColor={{ true: colors.blue }} />
        <Text style={styles.termsText}>
          I agree to the terms of service and privacy notice, and understand that emergency features depend on the phone and network working.
        </Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title={busy ? 'Sending code…' : 'Send me a code'} onPress={() => void sendCode()} disabled={busy} />
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  bg: { flex: 1, backgroundColor: colors.bg },
  container: { padding: 20, paddingTop: 56, gap: 12, paddingBottom: 40 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  backText: { color: colors.blue, fontWeight: '700' },
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  label: { fontSize: 13, fontWeight: '700', color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.blue, borderRadius: rd(999), paddingVertical: 8, paddingHorizontal: 14 },
  chipOn: { backgroundColor: colors.blue },
  chipText: { color: colors.blue, fontWeight: '600', fontSize: 13 },
  chipTextOn: { color: '#FFFFFF' },
  link: { color: colors.blue, fontWeight: '700', textAlign: 'center', paddingVertical: 6 },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 17 },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
  termsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  termsText: { flex: 1, color: colors.muted, fontSize: 14, lineHeight: 17 },
}));
