import { useState, type FormEvent } from 'react';
import { ThemeToggle } from '../components/ThemeToggle';
import { Link, Navigate } from 'react-router-dom';
import { Bike, Check, HeartHandshake, UserRound } from 'lucide-react';
import { useApp, homePath } from '../state/AppProvider';
import { Button, Field } from '../components/ui';
import { Logo } from '../components/Logo';
import { SystemStatus } from '../components/SystemStatus';
import { TEST_ACCOUNTS, type TestAccount } from './testAccounts';

/** Sign in for the caregiver, the senior they care for, and the riders caregivers send out. */
export function Login() {
  const { login, session, restoring, notice, clearNotice } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void attempt(email.trim(), password);
  };

  return (
    <div className="auth-page">
      <div className="theme-float"><ThemeToggle /></div>
      <div className="auth-art">
        <div className="brand">
          <Logo size={44} tone="light" />
          <div><strong>ElderCare</strong><small>Care platform</small></div>
        </div>
        <div>
          <h1>Caring for someone you love, made simpler.</h1>
          <p>Medicines, errands, tasks and emergencies for the person you look after, in one place you both can use.</p>
        </div>
        <div className="auth-who">
          <div>
            <HeartHandshake size={22} aria-hidden="true" />
            <p><strong>Caregivers</strong><span>Follow medicines, approve errands, answer an emergency alert, and keep the care circle in step.</span></p>
          </div>
          <div>
            <UserRound size={22} aria-hidden="true" />
            <p><strong>Seniors</strong><span>Ask for help with one big button, check in each morning, and confirm medicines.</span></p>
          </div>
          <div>
            <Bike size={22} aria-hidden="true" />
            <p><strong>Riders</strong><span>Take errands and emergency checks that a caregiver sends you, and confirm each handover.</span></p>
          </div>
        </div>
      </div>

      <form className="auth-form" onSubmit={submit}>
        <h2>Sign in</h2>
        <p>Use your ElderCare email and password.</p>

        <Field label="Email">
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required />
        </Field>
        <Field label="Password">
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
        </Field>

        <label className="tick-row">
          <input type="checkbox" className="tick-input" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          <span className="tick-box" aria-hidden="true"><Check size={12} strokeWidth={3.5} /></span>
          <span>Keep me signed in on this computer</span>
        </label>

        {notice && !error ? <p role="status">{notice}</p> : null}
        {error ? <p role="alert">{error}</p> : null}

        <Button type="submit" disabled={busy} className="btn-block" onClick={clearNotice}>
          {busy ? 'Please wait…' : 'Sign in'}
        </Button>

        <p className="hint">New here? <Link to="/register">Create an account</Link></p>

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
        <p className="hint"><SystemStatus /></p>
      </form>
    </div>
  );
}
