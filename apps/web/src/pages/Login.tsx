import { useEffect, useState, type FormEvent } from 'react';
import { ThemeToggle } from '../components/ThemeToggle';
import { DesignButton, DesignPickerHost } from '../components/DesignPicker';
import { Navigate } from 'react-router-dom';
import { Check, MapPinned, Siren, Users } from 'lucide-react';
import { useApp, homePath } from '../state/AppProvider';
import { Button, Field } from '../components/ui';
import { Logo } from '../components/Logo';
import { createFirstAdmin, setupStatus } from '../api/client';
import { TEST_ACCOUNTS, type TestAccount } from './testAccounts';

/** Sign in to the operations console. Administrators only. A new install creates the first one here. */
export function Login() {
  const { login, adoptSession, session, restoring, notice, clearNotice } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [firstRun, setFirstRun] = useState(false);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState('');

  // Offer to create the first administrator only when the server says there is none.
  useEffect(() => {
    void setupStatus().then((status) => setFirstRun(status.ok && status.adminExists === false));
  }, []);

  if (session) return <Navigate to={homePath(session)} replace />;
  if (restoring) return null;

  const attempt = async (address: string, secret: string) => {
    setError('');
    setBusy(true);
    try {
      await login(address, secret, remember);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  /** Development shortcut: signs in with one of the seeded test accounts. */
  const quickSignIn = (account: TestAccount) => {
    setEmail(account.email);
    setPassword(account.password);
    void attempt(account.email, account.password);
  };

  const createAdmin = async () => {
    setError('');
    if (password !== confirm) {
      setError('The two passwords do not match. Type them again.');
      return;
    }
    setBusy(true);
    const result = await createFirstAdmin(name.trim(), email.trim(), password);
    if (result.ok && result.token && result.user) {
      adoptSession(result.token, result.user, remember);
      return;
    }
    setError(result.error ?? 'The administrator account was not created. Try again.');
    // Someone else may have created it in the meantime; then this page goes back to signing in.
    const status = await setupStatus();
    if (status.ok && status.adminExists) setFirstRun(false);
    setBusy(false);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (firstRun) void createAdmin();
    else void attempt(email.trim(), password);
  };

  return (
    <div className="auth-page">
      <DesignPickerHost />
      <div className="theme-float"><DesignButton /><ThemeToggle /></div>
      <div className="auth-art">
        <div className="brand">
          <Logo size={44} tone="light" />
          <div><strong>ElderCare</strong><small>Operations console</small></div>
        </div>
        <div>
          <h1>Every errand, rider and alert in one place.</h1>
          <p>Run care operations for seniors, caregivers and riders from a single console.</p>
        </div>
        <div className="auth-who">
          <div>
            <Users size={22} aria-hidden="true" />
            <p><strong>People</strong><span>Manage caregivers, seniors and riders, their links, and their access.</span></p>
          </div>
          <div>
            <MapPinned size={22} aria-hidden="true" />
            <p><strong>Dispatch</strong><span>Watch the live map, review requests, and assign or cancel jobs.</span></p>
          </div>
          <div>
            <Siren size={22} aria-hidden="true" />
            <p><strong>Safety</strong><span>Answer emergency alerts, clear riders for dispatch, and audit every payment.</span></p>
          </div>
        </div>
      </div>

      <form className="auth-form" onSubmit={submit}>
        <h2>{firstRun ? 'Create the first administrator' : 'Sign in'}</h2>
        <p>
          {firstRun
            ? 'No administrator exists yet. This account will manage the whole console.'
            : 'Use your administrator email and password.'}
        </p>

        {firstRun ? (
          <Field label="Your name">
            <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required />
          </Field>
        ) : null}

        <Field label="Email">
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required />
        </Field>
        <Field label="Password">
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={firstRun ? 'new-password' : 'current-password'} minLength={firstRun ? 8 : undefined} required />
        </Field>
        {firstRun ? (
          <Field label="Repeat password (at least 8 characters)">
            <input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" required />
          </Field>
        ) : null}

        <label className="tick-row">
          <input type="checkbox" className="tick-input" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          <span className="tick-box" aria-hidden="true"><Check size={12} strokeWidth={3.5} /></span>
          <span>Keep me signed in on this computer</span>
        </label>

        {notice && !error ? <p role="status">{notice}</p> : null}
        {error ? <p role="alert">{error}</p> : null}

        <Button type="submit" disabled={busy} className="btn-block" onClick={clearNotice}>
          {busy ? 'Please wait…' : firstRun ? 'Create administrator' : 'Sign in'}
        </Button>

        {import.meta.env.DEV && (
          <div className="test-accounts" aria-label="Test accounts">
            <p className="hint">Test accounts (development only)</p>
            <div className="test-account-grid">
              {TEST_ACCOUNTS.map((account) => (
                <Button key={account.email} type="button" variant="secondary" size="sm" disabled={busy} onClick={() => quickSignIn(account)}>
                  {account.label}
                </Button>
              ))}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
