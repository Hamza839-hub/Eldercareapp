import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { DirectMessage, DmThread } from '@eldercare/shared';
import { API_BASE, apiCall, getAuthToken } from '../api/client';
import { useApp } from './AppProvider';

export type DmEvent =
  | { type: 'dm:message'; connectionId: string; message: DirectMessage; from?: string }
  | { type: 'dm:typing'; connectionId: string; userId: string; typing: boolean }
  | { type: 'dm:read'; connectionId: string; at: string }
  | { type: 'dm:presence'; userId: string; online: boolean }
  | { type: 'dm:accepted'; connectionId?: string }
  | { type: 'dm:request' };

interface DmContextValue {
  chats: DmThread[];
  requests: DmThread[];
  sent: DmThread[];
  unreadCount: number;
  pendingRequestCount: number;
  refresh: () => Promise<void>;
  /** The conversation a screen asked to open; the Chat tab shows it. */
  openId: string | null;
  openNonce: number;
  openChat: (connectionId: string) => void;
  closeChat: () => void;
  subscribe: (listener: (event: DmEvent) => void) => () => void;
}

const empty: DmContextValue = {
  chats: [], requests: [], sent: [], unreadCount: 0, pendingRequestCount: 0,
  refresh: async () => undefined, openId: null, openNonce: 0, openChat: () => undefined, closeChat: () => undefined,
  subscribe: () => () => undefined,
};
const DmContext = createContext<DmContextValue>(empty);

const POLL_MS = 20000;

/** Direct chats between care-team people: lists, unread counts and the realtime /dm socket. Mount only when signed in. */
export function DmProvider({ children }: { children: ReactNode }) {
  const { session } = useApp();
  const userId = session?.id;
  const [lists, setLists] = useState<{ chats: DmThread[]; requests: DmThread[]; sent: DmThread[]; unread: number }>({ chats: [], requests: [], sent: [], unread: 0 });
  const [open, setOpen] = useState<{ id: string | null; nonce: number }>({ id: null, nonce: 0 });
  const listeners = useRef(new Set<(event: DmEvent) => void>());

  const refresh = useCallback(async () => {
    const result = await apiCall<{ chats: DmThread[]; requests: DmThread[]; sent: DmThread[]; unread: number }>('GET', '/dm/threads');
    if (result.data) setLists({ chats: result.data.chats ?? [], requests: result.data.requests ?? [], sent: result.data.sent ?? [], unread: result.data.unread ?? 0 });
  }, []);

  useEffect(() => {
    if (!userId) return;
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    const socket: Socket = io(`${API_BASE}/dm`, { auth: { token: getAuthToken() }, timeout: 4000 });
    const emit = (event: DmEvent) => listeners.current.forEach((listener) => listener(event));
    socket.on('dm:request', () => { emit({ type: 'dm:request' }); void refresh(); });
    socket.on('dm:accepted', (payload: { connectionId?: string } | undefined) => { emit({ type: 'dm:accepted', connectionId: payload?.connectionId }); void refresh(); });
    socket.on('dm:message', (payload: { connectionId: string; message: DirectMessage; from?: string }) => { emit({ type: 'dm:message', ...payload }); void refresh(); });
    socket.on('dm:typing', (payload: { connectionId: string; userId: string; typing: boolean }) => emit({ type: 'dm:typing', ...payload }));
    socket.on('dm:read', (payload: { connectionId: string; at: string }) => { emit({ type: 'dm:read', ...payload }); void refresh(); });
    socket.on('dm:presence', (payload: { userId: string; online: boolean }) => { emit({ type: 'dm:presence', ...payload }); void refresh(); });
    socket.on('dm:threads', () => void refresh());
    return () => { clearInterval(timer); socket.disconnect(); };
  }, [userId, refresh]);

  const openChat = useCallback((id: string) => setOpen((current) => ({ id, nonce: current.nonce + 1 })), []);
  const closeChat = useCallback(() => setOpen((current) => ({ id: null, nonce: current.nonce })), []);
  const subscribe = useCallback((listener: (event: DmEvent) => void) => {
    listeners.current.add(listener);
    return () => { listeners.current.delete(listener); };
  }, []);

  const value = useMemo<DmContextValue>(() => ({
    chats: lists.chats, requests: lists.requests, sent: lists.sent,
    unreadCount: lists.unread, pendingRequestCount: lists.requests.length,
    refresh, openId: open.id, openNonce: open.nonce, openChat, closeChat, subscribe,
  }), [lists, open, refresh, openChat, closeChat, subscribe]);

  return <DmContext.Provider value={value}>{children}</DmContext.Provider>;
}

export function useDm(): DmContextValue {
  return useContext(DmContext);
}

/** Portals call this so a MessageButton anywhere switches to the Chat tab. */
export function useShowChatOnOpen(show: () => void) {
  const { openNonce, openId } = useDm();
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => { if (openId) showRef.current(); }, [openNonce, openId]);
}
