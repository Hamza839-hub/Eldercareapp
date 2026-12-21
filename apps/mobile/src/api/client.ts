import AsyncStorage from '@react-native-async-storage/async-storage';

declare const process: { env: Record<string, string | undefined> };

export const API_BASE = process.env.EXPO_PUBLIC_API_BASE ?? 'http://localhost:4000';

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
  /** Custom profile picture (small image data URL), if the person added one. */
  photo?: string;
}

export interface AuthResult {
  ok: boolean;
  error?: string;
  token?: string;
  user?: AccountUser;
}

async function authPost(path: string, body: unknown): Promise<AuthResult> {
  try {
    const response = await fetch(`${API_BASE}/api/v1${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      token?: string;
      user?: AccountUser;
      error?: { message?: string };
    };
    if (!response.ok || !payload.token || !payload.user) {
      return { ok: false, error: payload.error?.message ?? 'Something went wrong. Try again.' };
    }
    return { ok: true, token: payload.token, user: payload.user };
  } catch {
    return {
      ok: false,
      error: `Cannot reach the API at ${API_BASE}. Start it with npm run dev:server and keep that terminal open. On a phone, set EXPO_PUBLIC_API_BASE to your PC's Wi-Fi address (see README).`,
    };
  }
}

export function signIn(email: string, password: string): Promise<AuthResult> {
  return authPost('/auth/login', { email, password });
}

/** Step 1 of sign-up: sends the person's own details. The server emails a one-time code to the address they typed. */
export async function startSignup(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; signupToken?: string; email?: string }> {
  try {
    const response = await fetch(`${API_BASE}/api/v1/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      signupToken?: string;
      email?: string;
      error?: { message?: string };
    };
    if (!response.ok || !payload.signupToken) {
      return { ok: false, error: payload.error?.message ?? 'Could not send the code. Try again.' };
    }
    return { ok: true, signupToken: payload.signupToken, email: payload.email };
  } catch {
    return { ok: false, error: `Cannot reach the API at ${API_BASE}. Start it with npm run dev:server.` };
  }
}

/** Step 2 of sign-up: the code from the email. A correct code creates the account and signs the person in. */
export function confirmSignup(signupToken: string, code: string): Promise<AuthResult> {
  return authPost('/auth/signup/verify', { signupToken, code });
}

/** Checks a saved token and returns the account it belongs to. */
export async function accountFor(token: string): Promise<AuthResult> {
  try {
    const response = await fetch(`${API_BASE}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return { ok: false, error: 'Signed out' };
    const payload = (await response.json()) as { user?: AccountUser };
    return payload.user ? { ok: true, token, user: payload.user } : { ok: false };
  } catch {
    return { ok: false, error: 'offline' };
  }
}

/** Every call returns null on failure. Screens show their own empty or offline states. */
export async function apiRequest<T>(method: string, path: string, body?: unknown): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE}/api/v1${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) return null;
    const text = await response.text();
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
  try {
    const response = await fetch(`${API_BASE}/api/v1${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const payload = (text ? JSON.parse(text) : {}) as T & { error?: { message?: string } };
    if (!response.ok) return { error: payload.error?.message ?? `Request failed (${response.status})` };
    return { data: payload };
  } catch {
    return { error: `Cannot reach the API at ${API_BASE}. Make sure npm run dev:server is running.` };
  }
}

/** Fetches a plain-text response (for example the health report). Returns null when unreachable. */
export async function apiText(path: string): Promise<string | null> {
  try {
    const response = await fetch(`${API_BASE}/api/v1${path}`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}
