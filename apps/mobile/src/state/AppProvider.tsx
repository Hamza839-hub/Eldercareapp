import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { emptyState, type AppState } from '@eldercare/shared';
import {
  accountFor,
  apiCall,
  wakeServer,
  apiRequest,
  loadSavedToken,
  onApiProblem,
  confirmSignup,
  setAuthToken,
  signIn as signInAccount,
  type AccountUser,
} from '../api/client';

/** The workspace an account opens. Admin accounts use the web console. */
export type MobileRole = 'senior' | 'caregiver' | 'rider';

/**
 * Three roles are in use for now: the caregiver, the senior they care for, and the rider caregivers send out.
 * Every other account type is hidden, not removed, so it can come back later.
 */
export function workspaceFor(user: AccountUser): MobileRole | 'hidden' {
  if (user.role === 'senior') return 'senior';
  if (user.role === 'rider') return 'rider';
  // Caregivers who joined through an invite hold a circle role (approver, caregiver, viewer); they use the same workspace.
  if (['payer', 'approver', 'caregiver', 'viewer'].includes(user.role)) return 'caregiver';
  return 'hidden';
}

interface MobileContextValue {
  data: AppState;
  user: AccountUser | null;
  role: MobileRole | null;
  /** The senior profile the screens are showing. Empty until one exists. */
  activeSeniorId: string;
  setActiveSeniorId: (id: string) => void;
  online: boolean;
  restoring: boolean;
  signIn: (email: string, password: string, remember: boolean) => Promise<string | null>;
  completeSignup: (signupToken: string, code: string) => Promise<string | null>;
  logout: () => void;
  update: (mutator: (draft: AppState) => void) => void;
  call: <T>(method: string, path: string, body?: unknown, local?: (draft: AppState) => void) => Promise<T | null>;
  refresh: () => Promise<void>;
  /** Saves (or, with null, removes) the signed-in person's profile picture. Returns an error message, or null. */
  setPhoto: (photo: string | null) => Promise<string | null>;
}

const CACHE_KEY = 'eldercare.cache.bootstrap';

const MobileContext = createContext<MobileContextValue | null>(null);

export function MobileProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppState>(() => emptyState());
  const [user, setUser] = useState<AccountUser | null>(null);
  const [selectedSeniorId, setSelectedSeniorId] = useState('');
  const [online, setOnline] = useState(false);
  const [restoring, setRestoring] = useState(true);

  const refresh = useCallback(async () => {
    const snapshot = await apiRequest<AppState>('GET', '/bootstrap');
    if (snapshot) {
      setData(snapshot);
      setOnline(true);
      // Keep the last good copy so the schedule, medicines and contacts still open with no signal.
      void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(snapshot)).catch(() => {});
    } else {
      setOnline(false);
      const saved = await AsyncStorage.getItem(CACHE_KEY).catch(() => null);
      if (saved) setData((current) => (current.seniors.length === 0 ? { ...emptyState(), ...(JSON.parse(saved) as AppState) } : current));
    }
  }, []);

  const update = useCallback((mutator: (draft: AppState) => void) => {
    setData((previous) => {
      const draft = structuredClone(previous);
      mutator(draft);
      return draft;
    });
  }, []);

  const call = useCallback(
    async <T,>(method: string, path: string, body?: unknown, local?: (draft: AppState) => void) => {
      if (local) update(local);
      const result = await apiCall<T>(method, path, body);
      // On success or failure, re-read the server's state so an optimistic change that was refused is undone.
      await refresh();
      if (result.error) {
        // A refusal from the server (wrong PIN, no permission, bad state) is told to the person. A dropped
        // connection is left to each screen, which words it for its own situation.
        if (!result.error.startsWith('Cannot reach')) Alert.alert('That did not work', result.error);
        return null;
      }
      return (result.data ?? ({} as T)) as T;
    },
    [refresh, update],
  );

  const setPhoto = useCallback(
    async (photo: string | null): Promise<string | null> => {
      const result = await apiCall<{ user?: AccountUser }>('PUT', '/auth/me/photo', { photo });
      if (result.error) return result.error;
      if (result.data?.user) setUser(result.data.user);
      await refresh();
      return null;
    },
    [refresh],
  );

  const accept = useCallback(
    async (token: string, account: AccountUser, remember: boolean): Promise<string | null> => {
      if (workspaceFor(account) === 'hidden') {
        return 'For now ElderCare is for caregivers, seniors and riders. Sign in with one of those accounts.';
      }
      setAuthToken(token, remember);
      setUser(account);
      await refresh();
      return null;
    },
    [refresh],
  );

  // Free servers sleep when idle. Start waking it now so it is ready by the time the person taps Sign in.
  useEffect(() => {
    void wakeServer();
  }, []);

  // Stay signed in when the user chose to, and the saved token is still valid.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await loadSavedToken();
      if (!saved) return;
      setAuthToken(saved, true);
      const result = await accountFor(saved);
      if (cancelled) return;
      if (result.ok && result.user && workspaceFor(result.user) !== 'hidden') {
        setUser(result.user);
        await refresh();
      } else if (result.error !== 'offline') {
        setAuthToken(null);
      }
    })().finally(() => {
      if (!cancelled) setRestoring(false);
    });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const signIn = useCallback(
    async (email: string, password: string, remember: boolean) => {
      const result = await signInAccount(email, password);
      if (!result.ok || !result.token || !result.user) return result.error ?? 'Sign-in failed';
      return accept(result.token, result.user, remember);
    },
    [accept],
  );

  const completeSignup = useCallback(
    async (signupToken: string, code: string) => {
      const result = await confirmSignup(signupToken, code);
      if (!result.ok || !result.token || !result.user) return result.error ?? 'Could not create the account';
      return accept(result.token, result.user, true);
    },
    [accept],
  );

  const logout = useCallback(() => {
    void AsyncStorage.removeItem(CACHE_KEY);
    setAuthToken(null);
    setUser(null);
    setOnline(false);
    setData(emptyState());
    setSelectedSeniorId('');
  }, []);

  // A 401 from any request means the sign-in expired (tokens last 30 days): sign out and say why, instead of every call failing silently.
  useEffect(() => {
    if (!user) return;
    return onApiProblem((problem) => {
      if (problem?.kind !== 'auth') return;
      logout();
      Alert.alert('Signed out', problem.message);
    });
  }, [user, logout]);

  const role: MobileRole | null = user && workspaceFor(user) !== 'hidden' ? (workspaceFor(user) as MobileRole) : null;

  // A parent sees their own profile; a caregiver chooses among the profiles they manage.
  const activeSeniorId = useMemo(() => {
    const known = data.seniors.map((item) => item.id);
    if (selectedSeniorId && known.includes(selectedSeniorId)) return selectedSeniorId;
    if (role === 'senior') return user?.seniorIds[0] ?? '';
    return known[0] ?? '';
  }, [data.seniors, selectedSeniorId, role, user]);

  const value = useMemo<MobileContextValue>(
    () => ({
      data,
      user,
      role,
      activeSeniorId,
      setActiveSeniorId: setSelectedSeniorId,
      online,
      restoring,
      signIn,
      completeSignup,
      logout,
      update,
      call,
      refresh,
      setPhoto,
    }),
    [data, user, role, activeSeniorId, online, restoring, signIn, completeSignup, logout, update, call, refresh, setPhoto],
  );

  return <MobileContext.Provider value={value}>{children}</MobileContext.Provider>;
}

export function useMobile(): MobileContextValue {
  const context = useContext(MobileContext);
  if (!context) throw new Error('useMobile must be used inside MobileProvider');
  return context;
}

/** The senior profile the screens are showing, shared by every screen so the choice carries across tabs. */
export function useActiveSenior(): [string, (id: string) => void] {
  const { activeSeniorId, setActiveSeniorId } = useMobile();
  return [activeSeniorId, setActiveSeniorId];
}

/** The fleet record this rider account acts as. Empty for other accounts. */
export function useRiderId(): string {
  const { user } = useMobile();
  return user?.riderId ?? '';
}
