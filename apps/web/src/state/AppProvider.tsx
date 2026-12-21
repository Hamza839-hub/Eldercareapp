import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { SESSION_ENDED_EVENT } from '../api/client';
import { emptyState, type AppState } from '@eldercare/shared';
import {
  API_BASE,
  apiCall,
  apiRequest,
  currentAccount,
  getAuthToken,
  savedAuthToken,
  setAuthToken,
  signIn,
  type AccountUser,
  type CircleSummary,
} from '../api/client';

/** The signed-in person. The web app is the administrators' operations console. */
export interface Session {
  id: string;
  name: string;
  email: string;
  role: string;
  riderId?: string;
  photo?: string;
  circles: CircleSummary[];
}

interface AppContextValue {
  data: AppState;
  session: Session | null;
  online: boolean;
  /** Restoring a saved session on start-up. */
  restoring: boolean;
  /** Shown on the sign-in page, for example after the session ends. */
  notice: string | null;
  clearNotice: () => void;
  /** The server's reason when an action was refused, shown as a banner until dismissed. */
  problem: string | null;
  clearProblem: () => void;
  /** Throws an Error with a user-facing message when sign-in fails. */
  login: (email: string, password: string, remember: boolean) => Promise<void>;
  /** Used after the first admin is created, so the console signs in straight away. */
  adoptSession: (token: string, user: AccountUser, remember: boolean) => void;
  logout: () => void;
  update: (mutator: (draft: AppState) => void) => void;
  call: <T>(
    method: string,
    path: string,
    body?: unknown,
    local?: (draft: AppState) => void,
  ) => Promise<T | null>;
  refresh: () => Promise<void>;
  /** Re-reads the signed-in account's care circles, for example after joining one with an invite code. */
  refreshSession: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

/** Everyone who can sign in to the web app is an administrator and lands in the operations console. */
export function homePath(_session?: Pick<Session, 'role'>): string {
  return '/admin/people';
}

/** The web app is for administrators only. Caregivers, seniors and riders use the mobile app. */
export const SUPPORTED_ROLES = ['admin'];

function sessionFrom(user: AccountUser, circles: CircleSummary[] = []): Session {
  return { id: user.id, name: user.name, email: user.email, role: user.role, riderId: user.riderId, photo: user.photo, circles };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppState>(() => emptyState());
  const [session, setSession] = useState<Session | null>(null);
  const [online, setOnline] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const onEnded = () => {
      setSession(null);
      setOnline(false);
      setData(emptyState());
      setNotice('Your session has ended. Sign in again to continue.');
    };
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
  }, []);

  const refresh = useCallback(async () => {
    const snapshot = await apiRequest<AppState>('GET', '/bootstrap');
    if (snapshot) {
      setData(snapshot);
      setOnline(true);
    } else {
      setOnline(false);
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
    async <T,>(
      method: string,
      path: string,
      body?: unknown,
      local?: (draft: AppState) => void,
    ): Promise<T | null> => {
      if (local) update(local);
      const result = await apiCall<T>(method, path, body);
      // On success or failure, re-read the server's state so an optimistic change that was refused is undone.
      await refresh();
      if (result.error) {
        setProblem(result.error);
        return null;
      }
      setProblem(null);
      const payload = result.data;
      return (payload ?? ({} as T)) as T;
    },
    [refresh, update],
  );

  const refreshSession = useCallback(async () => {
    const result = await currentAccount();
    if (result.ok && result.user) {
      setSession(sessionFrom(result.user, result.circles));
      await refresh();
    }
  }, [refresh]);

  const acceptUser = useCallback(
    async (user: AccountUser, circles: CircleSummary[] = []) => {
      if (!SUPPORTED_ROLES.includes(user.role)) {
        throw new Error('The web console is for administrators. Caregivers, seniors and riders use the ElderCare mobile app.');
      }
      setSession(sessionFrom(user, circles));
      await refresh();
    },
    [refresh],
  );

  const login = useCallback(
    async (email: string, password: string, remember: boolean) => {
      setNotice(null);
      const result = await signIn(email, password);
      if (!result.ok || !result.token || !result.user) throw new Error(result.error ?? 'Sign-in failed');
      setAuthToken(result.token, remember);
      try {
        await acceptUser(result.user, result.circles);
      } catch (problem) {
        setAuthToken(null);
        throw problem;
      }
    },
    [acceptUser],
  );

  const adoptSession = useCallback(
    (token: string, user: AccountUser, remember: boolean) => {
      setAuthToken(token, remember);
      void acceptUser(user);
    },
    [acceptUser],
  );

  const logout = useCallback(() => {
    setAuthToken(null);
    setSession(null);
    setOnline(false);
    setData(emptyState());
  }, []);

  // Restore a session saved by "Keep me logged in".
  useEffect(() => {
    const saved = savedAuthToken();
    if (!saved) {
      setRestoring(false);
      return;
    }
    setAuthToken(saved, true);
    void currentAccount().then(async (result) => {
      if (result.ok && result.user && SUPPORTED_ROLES.includes(result.user.role)) {
        setSession(sessionFrom(result.user, result.circles));
        await refresh();
      } else {
        setAuthToken(null);
      }
      setRestoring(false);
    });
  }, [refresh]);

  // A caregiver should see a new alert or request within seconds, even when live updates are blocked.
  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => void refresh(), 12000);
    return () => window.clearInterval(timer);
  }, [session, refresh]);

  useEffect(() => {
    if (!online || !session) return;
    const token = getAuthToken();
    const sockets: Socket[] = ['/care-feed', '/sos-war-room', '/tracking'].map((namespace) =>
      io(`${API_BASE}${namespace}`, { reconnection: false, timeout: 2000, auth: { token } }),
    );
    sockets.forEach((socket) => socket.on('connect_error', () => socket.disconnect()));
    sockets[0].on('feed:new_entry', () => void refresh());
    sockets[1].on('sos:alert_raised', () => void refresh());
    sockets[2].on('rider:location_update', () => void refresh());
    sockets[2].on('senior:location', () => void refresh());
    return () => sockets.forEach((socket) => socket.disconnect());
  }, [online, session, refresh]);

  const value = useMemo<AppContextValue>(
    () => ({
      data, session, online, restoring, notice, clearNotice: () => setNotice(null), problem, clearProblem: () => setProblem(null),
      login, adoptSession, logout, update, call, refresh, refreshSession,
    }),
    [data, session, online, restoring, notice, problem, login, adoptSession, logout, update, call, refresh, refreshSession],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}
