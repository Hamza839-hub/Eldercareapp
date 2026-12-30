import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import type { DmThread } from '@eldercare/shared';
import { API_BASE, apiRequest, getAuthToken, onApiProblem } from '../api/client';
import { useMobile } from './AppProvider';

interface Threads {
  chats: DmThread[];
  requests: DmThread[];
  sent: DmThread[];
  unread: number;
}

const EMPTY: Threads = { chats: [], requests: [], sent: [], unread: 0 };
const POLL_MS = 20000;

type Listener = (event: string, payload: any) => void;

interface DmContextValue extends Threads {
  unreadCount: number;
  pendingRequestCount: number;
  refreshThreads: () => Promise<void>;
  /** True while the live (websocket) connection is up. */
  connected: boolean;
  /** Plain-words reason chat may be stale (offline, reconnecting, signed out). Empty when all is well. */
  problem: string;
  /** Forces a reconnect and a fresh load. Used by pull-to-refresh. */
  reconnect: () => Promise<void>;
  /** The open direct conversation, if any. The Chat tab shows it. */
  activeConnectionId: string | null;
  /** Opens a conversation and asks the portal to switch to its Chat tab. */
  openChat: (connectionId: string) => void;
  closeChat: () => void;
  /** True while the Find & Connect directory is showing in the Chat tab. */
  finding: boolean;
  /** Shows the directory and asks the portal to switch to its Chat tab. */
  openFind: () => void;
  closeFind: () => void;
  /** Goes up by one each time something asks for the Chat tab, so a portal can switch to it. */
  chatNonce: number;
  /** Subscribe to raw realtime events (typing, message, read, presence). Returns an unsubscribe. */
  subscribe: (listener: Listener) => () => void;
  /** Sends an event on the realtime socket. The optional ack gets the server's reply. Returns false when the socket is not connected. */
  emit: (event: string, payload: unknown, ack?: (result: any) => void) => boolean;
}

const DmContext = createContext<DmContextValue | null>(null);

const EVENTS = ['notify', 'dm:request', 'dm:accepted', 'dm:message', 'dm:typing', 'dm:read', 'dm:presence', 'dm:threads', 'care:changed', 'call:incoming', 'call:accepted', 'call:ended', 'call:signal', 'order:offer', 'order:offer-ended', 'order:update'];

/** Connects the /dm socket while signed in, keeps the chat lists fresh and registers for push notifications. */
async function showInBar(notice: { title?: string; body?: string; type?: string; connectionId?: string }): Promise<void> {
  if (notice.type === 'call' || !notice.title) return;
  try {
    const Notifications = await import('expo-notifications');
    await Notifications.scheduleNotificationAsync({
      content: { title: notice.title, body: notice.body ?? '', data: notice.connectionId ? { connectionId: notice.connectionId } : {}, sound: 'default' },
      trigger: Platform.OS === 'android' ? { channelId: 'default' } : null,
    });
  } catch {
    // No permission, or Expo Go: the banner inside the app still shows.
  }
}

export function DmProvider({ children }: { children: ReactNode }) {
  const { user, refresh } = useMobile();
  const userId = user?.id ?? null;
  const [threads, setThreads] = useState<Threads>(EMPTY);
  const [activeConnectionId, setActive] = useState<string | null>(null);
  const [chatNonce, setNonce] = useState(0);
  const [finding, setFinding] = useState(false);
  const listeners = useRef(new Set<Listener>());
  const hasPush = useRef(false);
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [socketProblem, setSocketProblem] = useState('');
  const [apiProblem, setApiProblem] = useState('');
  const emit = useCallback((event: string, payload: unknown, ack?: (result: any) => void) => {
    const socket = socketRef.current;
    if (!socket?.connected) return false;
    if (ack) socket.emit(event, payload, ack);
    else socket.emit(event, payload);
    return true;
  }, []);

  const refreshThreads = useCallback(async () => {
    const result = await apiRequest<Threads>('GET', '/dm/threads');
    if (result) setThreads({ chats: result.chats ?? [], requests: result.requests ?? [], sent: result.sent ?? [], unread: result.unread ?? 0 });
  }, []);

  const reconnect = useCallback(async () => {
    const socket = socketRef.current;
    if (socket && !socket.connected) socket.connect();
    await refreshThreads();
  }, [refreshThreads]);

  useEffect(() => onApiProblem((next) => setApiProblem(next?.message ?? '')), []);

  const openChat = useCallback((connectionId: string) => {
    setActive(connectionId);
    setNonce((value) => value + 1);
  }, []);
  const closeChat = useCallback(() => setActive(null), []);
  const openFind = useCallback(() => {
    setActive(null);
    setFinding(true);
    setNonce((value) => value + 1);
  }, []);
  const closeFind = useCallback(() => setFinding(false), []);

  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!userId) {
      setThreads(EMPTY);
      setActive(null);
      setFinding(false);
      return;
    }
    void refreshThreads();
    const timer = setInterval(() => void refreshThreads(), POLL_MS);
    let socket: Socket | null = null;
    try {
      // The auth callback runs on every (re)connect, so a reconnect always presents the current token.
      socket = io(`${API_BASE}/dm`, {
        path: '/socket.io',
        auth: (give) => give({ token: getAuthToken() }),
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 10000,
        timeout: 15000,
      });
      socketRef.current = socket;
      for (const name of EVENTS) {
        socket.on(name, (payload: unknown) => {
          listeners.current.forEach((listener) => listener(name, payload));
          // Without push set up, the app itself puts each notice in the phone's notification bar while it is running.
          if (name === 'notify' && Platform.OS !== 'web' && !hasPush.current) void showInBar(payload as { title?: string; body?: string; type?: string; connectionId?: string });
          // Added to or removed from a care team: reload what this account may see.
          if (name === 'care:changed' || name === 'notify') void refresh();
          if (name !== 'dm:typing' && name !== 'dm:presence' && !name.startsWith('call:') && !name.startsWith('order:')) void refreshThreads();
        });
      }
      socket.on('connect', () => {
        setConnected(true);
        setSocketProblem('');
        void refreshThreads();
        // Anything missed while offline is reloaded by open screens.
        listeners.current.forEach((listener) => listener('socket:connected', {}));
      });
      socket.on('disconnect', (reason) => {
        setConnected(false);
        setSocketProblem('Live updates paused. Reconnecting...');
        // The server closed us (for example after a restart): socket.io will not retry by itself.
        if (reason === 'io server disconnect') socket?.connect();
      });
      socket.on('connect_error', (error) => {
        setConnected(false);
        setSocketProblem(/sign in/i.test(error.message) ? 'Live chat could not sign in. Sign out and back in if this stays.' : 'Cannot reach live chat. Retrying...');
      });
    } catch {
      setSocketProblem('Live chat is unavailable. Messages refresh every 20 seconds.');
    }
    // Phones freeze sockets in the background: reconnect and reload the moment the app is opened again.
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (socket && !socket.connected) socket.connect();
      void refreshThreads();
      listeners.current.forEach((listener) => listener('socket:connected', {}));
    });
    return () => {
      clearInterval(timer);
      appState.remove();
      socket?.removeAllListeners();
      socket?.disconnect();
      socketRef.current = null;
      setConnected(false);
      setSocketProblem('');
    };
  }, [userId, refreshThreads, refresh]);

  // Push notifications: ask permission, register the token, open the Chat tab when a notification is tapped.
  useEffect(() => {
    if (!userId || Platform.OS === 'web') return;
    let remove: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const Notifications = await import('expo-notifications');
        const Device = await import('expo-device');
        Notifications.setNotificationHandler({
          handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
        });
        const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
          const data = response.notification.request.content.data as { connectionId?: string } | undefined;
          if (data?.connectionId) openChat(data.connectionId);
          else setNonce((value) => value + 1);
        });
        remove = () => subscription.remove();
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', { name: 'Messages', importance: Notifications.AndroidImportance.HIGH });
        }
        if (!Device.isDevice) return;
        const existing = await Notifications.getPermissionsAsync();
        let status = existing.status;
        if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
        if (status !== 'granted' || cancelled) return;
        let projectId: string | undefined;
        try {
          const Constants = (await import('expo-constants')).default;
          projectId = (Constants.expoConfig?.extra as any)?.eas?.projectId ?? (Constants as any).easConfig?.projectId;
        } catch {
          projectId = undefined;
        }
        const token = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
        if (token.data) hasPush.current = true;
        if (token.data && !cancelled) await apiRequest('POST', '/dm/push-token', { token: token.data, platform: Platform.OS });
      } catch {
        // Expo Go, simulators and denied permission just skip push.
      }
    })();
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [userId, openChat]);

  const value = useMemo<DmContextValue>(
    () => ({
      ...threads,
      unreadCount: threads.unread,
      pendingRequestCount: threads.requests.length,
      refreshThreads,
      connected,
      problem: apiProblem || socketProblem,
      reconnect,
      activeConnectionId,
      openChat,
      closeChat,
      finding,
      openFind,
      closeFind,
      chatNonce,
      subscribe,
      emit,
    }),
    [threads, refreshThreads, connected, apiProblem, socketProblem, reconnect, activeConnectionId, openChat, closeChat, finding, openFind, closeFind, chatNonce, subscribe, emit],
  );
  return <DmContext.Provider value={value}>{children}</DmContext.Provider>;
}

export function useDm(): DmContextValue {
  const value = useContext(DmContext);
  if (!value) throw new Error('useDm must be used inside DmProvider');
  return value;
}

/** What each portal needs: the Chat tab badge values, and a counter that rises when something asks for the Chat tab. */
export function useChatTabState(): { badge: number; alert: boolean; chatNonce: number } {
  const { unreadCount, pendingRequestCount, chatNonce } = useDm();
  return { badge: unreadCount, alert: pendingRequestCount > 0, chatNonce };
}
