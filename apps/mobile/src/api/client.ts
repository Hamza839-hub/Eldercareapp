import AsyncStorage from '@react-native-async-storage/async-storage';

declare const process: { env: Record<string, string | undefined> };
declare const __DEV__: boolean;

/**
 * The hosted API. EAS builds set EXPO_PUBLIC_API_BASE (see eas.json); this is the fallback if it is missing.
 * Release builds never use a local address, so a stale setting cannot leave an APK pointing at a dead server.
 */
const HOSTED_API = 'https://warm-lime.boxd.sh';
const CONFIGURED = (process.env.EXPO_PUBLIC_API_BASE ?? '').trim().replace(/\/+$/, '');
/** A local, LAN or temporary-tunnel address is never valid in a release build. */
const STALE = /localhost|127\.0\.0\.1|10\.0\.2\.2|\b192\.168\.|\b10\.\d+\.\d+\.\d+|trycloudflare\.com|ngrok|loca\.lt|fly\.dev/i;
export const API_BASE = __DEV__ ? CONFIGURED || 'http://localhost:4000' : CONFIGURED && !STALE.test(CONFIGURED) ? CONFIGURED : HOSTED_API;

/**
 * offline  = this phone has no route to the server
 * timeout  = the server did not answer in time
 * waking   = a free-tier server is starting up (can take up to a minute); the app keeps trying
 * server   = the server answered with an error (5xx)
 * auth     = the saved sign-in is no longer valid
 */
export type ApiProblemKind = 'offline' | 'auth' | 'server' | 'timeout' | 'waking';
export interface ApiProblem {
  kind: ApiProblemKind;
  message: string;
}
type ProblemListener = (problem: ApiProblem | null) => void;
const problemListeners = new Set<ProblemListener>();
let currentProblem: ApiProblem | null = null;

/** Hears about failed requests (no network, slow server, signed out, server down) so the UI can say so instead of failing silently. */
export function onApiProblem(listener: ProblemListener): () => void {
  problemListeners.add(listener);
  return () => {
    problemListeners.delete(listener);
  };
}

/** The problem being shown right now, if any (used by the status banner when it first appears). */
export function currentApiProblem(): ApiProblem | null {
  return currentProblem;
}

function reportProblem(problem: ApiProblem | null): void {
  currentProblem = problem;
  problemListeners.forEach((listener) => listener(problem));
}

const WAKING_MESSAGE = 'Waking up the server, please wait… this can take up to a minute the first time.';
const OFFLINE_MESSAGE = 'Cannot reach ElderCare. Check that Wi-Fi or mobile data is on, then try again.';
const TIMEOUT_MESSAGE = 'Cannot reach ElderCare: the server took too long to answer. It may still be starting up. Wait a moment and try again.';

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

interface Profile {
  attempts: number;
  timeoutMs: number;
  delays: number[];
}
/** Everyday calls: fail fairly quickly. Patient calls (sign-in, sign-up, wake-up) ride out a free server starting. */
const NORMAL: Profile = { attempts: 3, timeoutMs: 20_000, delays: [1500, 3000] };
const PATIENT: Profile = { attempts: 6, timeoutMs: 30_000, delays: [2000, 4000, 6000, 8000, 10000] };

type Failure = { kind: 'offline' } | { kind: 'timeout' } | { kind: 'status'; response: Response };

/**
 * One request with a timeout and retries. Retries only what is safe:
 *  - a dropped connection or 502/503/504 (the request never reached the app) for any method;
 *  - a timeout only for reads and repeatable calls (`repeatable`), so a payment or message is never sent twice.
 * While retrying, the app tells the person the server is waking up.
 */
async function send(
  method: string,
  path: string,
  options: { body?: unknown; token?: string | null; profile?: Profile; repeatable?: boolean; raw?: boolean } = {},
): Promise<Failure> {
  const profile = options.profile ?? NORMAL;
  const repeatable = options.repeatable ?? method === 'GET';
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = options.token === undefined ? authToken : options.token;
  if (token) headers.Authorization = `Bearer ${token}`;

  let last: Failure = { kind: 'offline' };
  // After a few seconds of silence, say what is happening instead of leaving a frozen screen.
  const slowTimer = profile === PATIENT ? setTimeout(() => reportProblem({ kind: 'waking', message: WAKING_MESSAGE }), 6000) : undefined;
  try {
    for (let attempt = 0; attempt < profile.attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), profile.timeoutMs);
      try {
        const response = await fetch(`${API_BASE}/api/v1${path}`, {
          method,
          headers,
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (![502, 503, 504].includes(response.status)) return { kind: 'status', response };
        last = { kind: 'status', response };
      } catch (error) {
        clearTimeout(timer);
        const aborted = controller.signal.aborted || (error as { name?: string } | null)?.name === 'AbortError';
        last = { kind: aborted ? 'timeout' : 'offline' };
        if (aborted && !repeatable) return last;
      }
      if (attempt < profile.attempts - 1) {
        reportProblem({ kind: 'waking', message: WAKING_MESSAGE });
        await wait(profile.delays[Math.min(attempt, profile.delays.length - 1)]!);
      }
    }
    return last;
  } finally {
    if (slowTimer) clearTimeout(slowTimer);
  }
}

/** Updates the status banner from a finished request. */
function settle(result: Failure): void {
  if (result.kind === 'offline') reportProblem({ kind: 'offline', message: OFFLINE_MESSAGE });
  else if (result.kind === 'timeout') reportProblem({ kind: 'timeout', message: TIMEOUT_MESSAGE });
  else noteResponse(result.response);
}

/** Classifies a response: 401 means the sign-in expired, 5xx means the server is struggling; other 4xx are normal answers. */
function noteResponse(response: Response): void {
  if (response.status === 401) reportProblem({ kind: 'auth', message: 'Your sign-in expired. Please sign in again.' });
  else if (response.status >= 500) reportProblem({ kind: 'server', message: `The ElderCare server had a problem (error ${response.status}). Please try again shortly.` });
  else reportProblem(null);
}

/** The words for a failure that never produced a usable answer. Always starts with "Cannot reach" for network trouble. */
function failureMessage(result: Failure): string {
  if (result.kind === 'offline') return OFFLINE_MESSAGE;
  if (result.kind === 'timeout') return TIMEOUT_MESSAGE;
  const status = result.response.status;
  if ([502, 503, 504].includes(status)) {
    return 'The ElderCare server is not responding (it may be down or restarting). Wait a minute and try again.';
  }
  if (status === 404) {
    return `Cannot reach ElderCare: no server answers at ${API_BASE} (error 404). The server is not deployed yet or this app was built with the wrong address.`;
  }
  return `The ElderCare server had a problem (error ${status}). Please try again shortly.`;
}

async function readError(response: Response): Promise<{ message?: string; payload: Record<string, unknown> }> {
  const text = await response.text().catch(() => '');
  let payload: Record<string, unknown> = {};
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // Not JSON: a proxy error page, for example.
  }
  const error = payload.error as { message?: string } | string | undefined;
  return { message: typeof error === 'string' ? error : error?.message, payload };
}

/**
 * Wakes a sleeping free-tier server. Safe to call at any time: it asks /health until the server answers.
 * Returns true once the server is up.
 */
export async function wakeServer(): Promise<boolean> {
  const result = await send('GET', '/health', { profile: PATIENT, token: null });
  if (result.kind === 'status' && result.response.ok) {
    reportProblem(null);
    return true;
  }
  settle(result);
  return false;
}

const TOKEN_KEY = 'eldercare.token';
let authToken: string | null = null;

/** Sets the signed-in token for every request. Pass null to sign out. Remember = keep it on this phone. */
export function setAuthToken(token: string | null, remember = true): void {
  authToken = token;
  if (token && remember) void AsyncStorage.setItem(TOKEN_KEY, token).catch(() => undefined);
  if (!token) void AsyncStorage.removeItem(TOKEN_KEY).catch(() => undefined);
}

/** The current signed-in token, for the realtime socket handshake. */
export function getAuthToken(): string | null {
  return authToken;
}

/** The token saved on this phone, if the user chose to stay signed in. */
export async function loadSavedToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export interface AccountUser {
  id: string;
  name: string;
  email: string;
  role: string;
  seniorIds: string[];
  riderId?: string;
  /** City or area shown in Find & Connect. */
  city?: string;
  /** Custom profile picture (small image data URL), if the person added one. */
  photo?: string;
}

export interface AuthResult {
  ok: boolean;
  error?: string;
  token?: string;
  user?: AccountUser;
}

async function authPost(path: string, body: unknown, repeatable: boolean): Promise<AuthResult> {
  const result = await send('POST', path, { body, token: null, profile: PATIENT, repeatable });
  if (result.kind !== 'status') {
    settle(result);
    return { ok: false, error: failureMessage(result) };
  }
  reportProblem(null);
  const { message, payload } = await readError(result.response);
  const data = payload as { token?: string; user?: AccountUser };
  if (!result.response.ok || !data.token || !data.user) {
    return { ok: false, error: message ?? failureMessage(result) };
  }
  return { ok: true, token: data.token, user: data.user };
}

/** Signs in with email and password. The account decides the role. */
export function signIn(email: string, password: string): Promise<AuthResult> {
  return authPost('/auth/login', { email, password }, true);
}

/** Step 1 of sign-up: sends the person's own details. The server emails a one-time code to the address they typed. */
export async function startSignup(
  body: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string; signupToken?: string; email?: string; devCode?: string }> {
  const result = await send('POST', '/auth/signup', { body, token: null, profile: PATIENT, repeatable: true });
  if (result.kind !== 'status') {
    settle(result);
    return { ok: false, error: failureMessage(result) };
  }
  reportProblem(null);
  const { message, payload } = await readError(result.response);
  const data = payload as { signupToken?: string; email?: string; devCode?: string };
  if (!result.response.ok || !data.signupToken) return { ok: false, error: message ?? failureMessage(result) };
  return { ok: true, signupToken: data.signupToken, email: data.email, devCode: data.devCode };
}

/** Step 2 of sign-up: the code from the email. A correct code creates the account and signs the person in. */
export function confirmSignup(signupToken: string, code: string): Promise<AuthResult> {
  return authPost('/auth/signup/verify', { signupToken, code }, false);
}

/** Checks a saved token. `error` is 'Signed out' only when the server says the token is invalid; any other failure is 'offline'. */
export async function accountFor(token: string): Promise<AuthResult> {
  const result = await send('GET', '/auth/me', { token, profile: PATIENT });
  if (result.kind !== 'status') {
    settle(result);
    return { ok: false, error: 'offline' };
  }
  if (result.response.status === 401 || result.response.status === 403) return { ok: false, error: 'Signed out' };
  if (!result.response.ok) {
    noteResponse(result.response);
    return { ok: false, error: 'offline' };
  }
  reportProblem(null);
  const payload = (await result.response.json().catch(() => ({}))) as { user?: AccountUser };
  return payload.user ? { ok: true, token, user: payload.user } : { ok: false, error: 'offline' };
}

/** Every call returns null on failure. Screens show their own empty or offline states. */
export async function apiRequest<T>(method: string, path: string, body?: unknown): Promise<T | null> {
  const result = await send(method, path, { body });
  if (result.kind !== 'status') {
    settle(result);
    return null;
  }
  noteResponse(result.response);
  if (!result.response.ok) return null;
  const text = await result.response.text().catch(() => '');
  try {
    return text ? (JSON.parse(text) as T) : ({} as T);
  } catch {
    return null;
  }
}

export interface ApiResult<T> {
  data?: T;
  error?: string;
}

/** Like apiRequest, but keeps the server's error message so screens can show it. */
export async function apiCall<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  const result = await send(method, path, { body });
  if (result.kind !== 'status') {
    settle(result);
    return { error: failureMessage(result) };
  }
  noteResponse(result.response);
  const { message, payload } = await readError(result.response);
  if (!result.response.ok) return { error: message ?? failureMessage(result) };
  return { data: payload as T };
}

/** Fetches a plain-text response (for example the health report). Returns null when unreachable. */
export async function apiText(path: string): Promise<string | null> {
  const result = await send('GET', path);
  if (result.kind !== 'status' || !result.response.ok) return null;
  return result.response.text().catch(() => null);
}
