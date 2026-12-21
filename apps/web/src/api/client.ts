export const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:4000';

const TOKEN_KEY = 'eldercare.admin.token';

let authToken: string | null = null;

/** Sets the signed-in token for every request. Pass null to sign out. */
export function setAuthToken(token: string | null, remember = false): void {
  authToken = token;
  try {
    if (token && remember) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage can be blocked (private windows); the session then lasts for this page only.
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

/** Fired when the server rejects the signed-in token (expired, or the database was reset). */
export const SESSION_ENDED_EVENT = 'eldercare:session-ended';

function noteResponse(status: number): void {
  if (status === 401 && authToken) {
    setAuthToken(null);
    window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
  }
}

/** The token saved by "Keep me logged in", if any. */
export function savedAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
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
  /** Custom profile picture (small image data URL), if the person added one. */
  photo?: string;
}

/** One senior circle the person belongs to, with the role and capabilities the server granted. */
export interface CircleSummary {
  seniorId: string;
  seniorName: string;
  circleRole: string | null;
  capabilities: string[];
}

export interface SignInResult {
  ok: boolean;
  error?: string;
  token?: string;
  user?: AccountUser;
  circles?: CircleSummary[];
}

/** Calls an auth endpoint and returns the server's message when it fails. */
async function authCall(path: string, body?: unknown, method: 'GET' | 'POST' = 'POST'): Promise<SignInResult & { adminExists?: boolean }> {
  try {
    const response = await fetch(`${API_BASE}/api/v1${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken && method === 'GET' ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      token?: string;
      user?: AccountUser;
      circles?: CircleSummary[];
      adminExists?: boolean;
      error?: { message?: string };
    };
    if (!response.ok) return { ok: false, error: payload.error?.message ?? 'Something went wrong. Try again.' };
    return { ok: true, token: payload.token, user: payload.user, circles: payload.circles, adminExists: payload.adminExists };
  } catch {
    return {
      ok: false,
      error: `Cannot reach the API at ${API_BASE}. Start it with npm run dev:server (or npm run dev from the project root) and keep that terminal open. Check ${API_BASE}/health in your browser; it should show {"ok":true}.`,
    };
  }
}

export function signIn(email: string, password: string): Promise<SignInResult> {
  return authCall('/auth/login', { email, password });
}

export function setupStatus(): Promise<{ ok: boolean; adminExists?: boolean; error?: string }> {
  return authCall('/auth/setup-status', undefined, 'GET');
}

export function createFirstAdmin(name: string, email: string, password: string): Promise<SignInResult> {
  return authCall('/auth/setup-admin', { name, email, password });
}

/** Resolves a saved token to the account it belongs to. */
export function currentAccount(): Promise<SignInResult> {
  return authCall('/auth/me', undefined, 'GET').then((result) =>
    result.ok ? { ok: true, user: (result as unknown as { user?: AccountUser }).user, circles: result.circles } : result,
  );
}

/** All network calls return null on failure. Screens show their own empty states. */
export async function apiRequest<T>(method: string, path: string, body?: unknown): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE}/api/v1${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      noteResponse(response.status);
      return null;
    }
    const text = await response.text();
    return text ? (JSON.parse(text) as T) : ({} as T);
  } catch {
    return null;
  }
}

/** Like apiRequest, but returns the server's message so forms can show it. */
export async function apiCall<T>(method: string, path: string, body?: unknown): Promise<{ data?: T; error?: string }> {
  try {
    const response = await fetch(`${API_BASE}/api/v1${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const payload = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
    if (!response.ok) {
      noteResponse(response.status);
      return { error: payload.error?.message ?? `Request failed (${response.status})` };
    }
    return { data: payload };
  } catch {
    return { error: `Cannot reach the API at ${API_BASE}.` };
  }
}

/** Step 1 of sign-up: sends the person's own details. The server emails a one-time code to the address they typed. */
export async function startSignup(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; signupToken?: string; email?: string }> {
  try {
    const response = await fetch(`${API_BASE}/api/v1/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const payload = (await response.json().catch(() => ({}))) as { signupToken?: string; email?: string; error?: { message?: string } };
    if (!response.ok || !payload.signupToken) return { ok: false, error: payload.error?.message ?? 'Could not send the code. Try again.' };
    return { ok: true, signupToken: payload.signupToken, email: payload.email };
  } catch {
    return { ok: false, error: `Cannot reach the API at ${API_BASE}. Start it with npm run dev:server.` };
  }
}

/** Step 2 of sign-up: the code from the email. A correct code creates the account and signs the person in. */
export async function confirmSignup(signupToken: string, code: string): Promise<SignInResult> {
  try {
    const response = await fetch(`${API_BASE}/api/v1/auth/signup/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signupToken, code }),
      signal: AbortSignal.timeout(15000),
    });
    const payload = (await response.json().catch(() => ({}))) as SignInResult & { error?: { message?: string } };
    if (!response.ok || !payload.token || !payload.user) {
      return { ok: false, error: (payload.error as { message?: string } | undefined)?.message ?? 'Could not create the account.' };
    }
    return { ok: true, token: payload.token, user: payload.user, circles: payload.circles };
  } catch {
    return { ok: false, error: `Cannot reach the API at ${API_BASE}. Start it with npm run dev:server.` };
  }
}
