import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import type { DmThread } from '@eldercare/shared';
import { API_BASE, apiRequest, getAuthToken } from '../api/client';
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
  /** The open direct conversation, if any. The Chat tab shows it. */
  activeConnectionId: string | null;
  /** Opens a conversation and asks the portal to switch to its Chat tab. */
  openChat: (connectionId: string) => void;
  closeChat: () => void;
  /** Goes up by one each time something asks for the Chat tab, so a portal can switch to it. */
  chatNonce: number;
  /** Subscribe to raw realtime events (typing, message, read, presence). Returns an unsubscribe. */
  subscribe: (listener: Listener) => () => void;
  /** Sends an event on the realtime socket. The optional ack gets the server's reply. Returns false when the socket is not connected. */
  emit: (event: string, payload: unknown, ack?: (result: any) => void) => boolean;
}

const DmContext = createContext<DmContextValue | null>(null);

const EVENTS = ['dm:request', 'dm:accepted', 'dm:message', 'dm:typing', 'dm:read', 'dm:presence', 'dm:threads', 'call:incoming', 'call:accepted', 'call:ended', 'call:signal', 'order:offer', 'order:offer-ended', 'order:update'];

/** Connects the /dm socket while signed in, keeps the chat lists fresh and registers for push notifications. */
export function DmProvider({ children }: { children: ReactNode }) {
  const { user } = useMobile();
  const userId = user?.id ?? null;
  const [threads, setThreads] = useState<Threads>(EMPTY);
  const [activeConnectionId, setActive] = useState<string | null>(null);
  const [chatNonce, setNonce] = useState(0);
  const listeners = useRef(new Set<Listener>());
  const socketRef = useRef<Socket | null>(null);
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

  const openChat = useCallback((connectionId: string) => {
    setActive(connectionId);
    setNonce((value) => value + 1);
  }, []);
  const closeChat = useCallback(() => setActive(null), []);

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
      return;
    }
    void refreshThreads();
    const timer = setInterval(() => void refreshThreads(), POLL_MS);
    let socket: Socket | null = null;
    try {
      socket = io(`${API_BASE}/dm`, { path: '/socket.io', auth: { token: getAuthToken() }, transports: ['websocket'], reconnection: true });
      socketRef.current = socket;
      for (const name of EVENTS) {
        socket.on(name, (payload: unknown) => {
          listeners.current.forEach((listener) => listener(name, payload));
          if (name !== 'dm:typing' && name !== 'dm:presence' && !name.startsWith('call:') && !name.startsWith('order:')) void refreshThreads();
        });
      }
      socket.on('connect', () => void refreshThreads());
      socket.on('connect_error', () => undefined);
    } catch {
      // The 20 second polling above keeps the lists fresh without a socket.
    }
    return () => {
      clearInterval(timer);
      socket?.removeAllListeners();
      socket?.disconnect();
      socketRef.current = null;
    };
  }, [userId, refreshThreads]);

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
      activeConnectionId,
      openChat,
      closeChat,
      chatNonce,
      subscribe,
      emit,
    }),
    [threads, refreshThreads, activeConnectionId, openChat, closeChat, chatNonce, subscribe, emit],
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
