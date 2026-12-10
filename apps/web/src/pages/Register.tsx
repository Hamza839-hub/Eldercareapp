import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { confirmSignup, startSignup } from '../api/client';
import { homePath, useApp } from '../state/AppProvider';
import { Logo } from '../components/Logo';
import { Button, Field, Switch, colors } from '../components/mui';

type AccountType = 'caregiver' | 'parent' | 'rider';

const TYPES: Array<{ key: AccountType; label: string }> = [
  { key: 'caregiver', label: 'Caregiver' },
  { key: 'parent', label: 'Senior (being cared for)' },
  { key: 'rider', label: 'Rider' },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()\-]{7,20}$/;

/**
 * Create your account, same fields and steps as the phone app: your details, then the one-time code
 * emailed to your own address. No administrator is needed.
 */
export function Register() {
  const { session, restoring, adoptSession } = useApp();
  const navigate = useNavigate();
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [terms, setTerms] = useState(false);
  const [signupToken, setSignupToken] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (session) return <Navigate to={homePath(session)} replace />;
  if (restoring) return null;

  const validate = (): string => {
    if (!accountType) return 'Choose the account type that fits you.';
    if (!fullName.trim()) return 'Enter your full name.';
    if (!EMAIL.test(email.trim())) return 'Enter a valid email address.';
    if (accountType === 'rider' && !PHONE.test(phone.trim())) return 'Riders need a phone number caregivers can reach.';
    if (phone.trim() && !PHONE.test(phone.trim())) return 'Enter a valid phone number, or leave it empty.';
    if (password.length < 8) return 'Password must be at least 8 characters.';
    if (password !== confirmPassword) return 'The two passwords do not match.';
    if (!terms) return 'Please accept the terms to continue.';
    return '';
  };

  /** Sends the details to the server, which emails a code to the address typed. */
  const sendCode = async () => {
    const problem = validate();
    if (problem) return setError(problem);
    setError('');
    setBusy(true);
    const body: Record<string, unknown> = {
      accountType,
      fullName: fullName.trim(),
      email: email.trim(),
      password,
      phone: phone.trim() || undefined,
      acceptTerms: true,
    };
    if (accountType === 'parent') {
      body.dateOfBirth = dateOfBirth.trim() || undefined;
      body.inviteCode = inviteCode.trim() || undefined;
    }
    const result = await startSignup(body);
    setBusy(false);
    if (!result.ok || !result.signupToken) return setError(result.error ?? 'Could not send the code. Try again.');
    setSignupToken(result.signupToken);
    setSentTo(result.email ?? email.trim());
    setCode('');
    setStep('code');
  };

  /** Checks the emailed code. A correct code creates the account and signs the person in. */
  const finish = async () => {
    if (!code.trim()) return setError('Enter the code from your email.');
    setError('');
    setBusy(true);
    const result = await confirmSignup(signupToken, code);
    setBusy(false);
    if (!result.ok || !result.token || !result.user) return setError(result.error ?? 'Could not create the account.');
    adoptSession(result.token, result.user, true);
    navigate('/circle', { replace: true });
  };

  return (
    <div className="m-app m-auth">
      <div className="m-auth-card">
        <div className="m-brand m-auth-brand">
          <Logo size={44} />
          <div><strong>ElderCare</strong><small>Care that stays close</small></div>
        </div>

        {step === 'code' ? (
          <form onSubmit={(event) => { event.preventDefault(); void finish(); }}>
            <button type="button" className="m-back" onClick={() => { setError(''); setStep('details'); }}>
              <ArrowLeft size={18} aria-hidden="true" /> Change my details
            </button>
            <h1 className="m-auth-title">Enter your code</h1>
            <p className="m-auth-sub">We emailed a one-time code to {sentTo}. It expires in 15 minutes and works once.</p>
            <Field label="One-time code" value={code} onChange={(value) => setCode(value.toUpperCase())} placeholder="ABCD-2345" />
            {error ? <p className="m-error" role="alert">{error}</p> : null}
            <Button title={busy ? 'Creating account…' : 'Create account'} onPress={() => void finish()} disabled={busy} style={{ width: '100%' }} />
            <button type="button" className="m-link" onClick={() => void sendCode()} disabled={busy}>Send me a new code</button>
            <p className="m-hint">Check your spam folder if the email does not arrive.</p>
          </form>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void sendCode(); }}>
            <Link to="/login" className="m-back"><ArrowLeft size={18} aria-hidden="true" /> Back to sign in</Link>
            <h1 className="m-auth-title">Create your account</h1>
            <p className="m-auth-sub">Fill in your own details. We email a one-time code to your address to confirm it is you.</p>

            <p className="m-auth-label">I am a</p>
            <div className="m-pills" role="radiogroup" aria-label="Account type">
              {TYPES.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="radio"
                  aria-checked={accountType === item.key}
                  className={accountType === item.key ? 'm-pill active' : 'm-pill'}
                  onClick={() => setAccountType(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <Field label="Full name" value={fullName} onChange={setFullName} placeholder="Your name" />
            <Field label="Email (the code is sent here)" value={email} onChange={setEmail} placeholder="you@example.com" />
            <Field
              label={accountType === 'rider' ? 'Phone number (required)' : 'Phone number (optional)'}
              value={phone}
              onChange={setPhone}
              placeholder="+1 415 555 0100"
            />
            {accountType === 'parent' && (
              <>
                <Field label="Date of birth (optional)" value={dateOfBirth} onChange={setDateOfBirth} placeholder="1951-03-14" />
                <Field label="Family invite code (optional)" value={inviteCode} onChange={(value) => setInviteCode(value.toUpperCase())} placeholder="ABCD2345" />
                <p className="m-hint">If a family member sent you an invite code, enter it to join their profile. Otherwise we create your own profile.</p>
              </>
            )}
            <Field label="Password (at least 8 characters)" value={password} onChange={setPassword} secure />
            <Field label="Confirm password" value={confirmPassword} onChange={setConfirmPassword} secure />

            <div className="m-terms">
              <Switch value={terms} onChange={setTerms} />
              <span>I agree to the terms of service and privacy notice, and understand that emergency features depend on the device and network working.</span>
            </div>

            {error ? <p className="m-error" role="alert">{error}</p> : null}
            <Button title={busy ? 'Sending code…' : 'Send me a code'} onPress={() => void sendCode()} disabled={busy} style={{ width: '100%' }} />
            <p className="m-auth-foot">Already have an account? <Link to="/login" style={{ color: colors.blue, fontWeight: 700 }}>Sign in</Link></p>
          </form>
        )}
      </div>
    </div>
  );
}
