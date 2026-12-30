import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { sessionFromToken, type SessionUser } from './auth/middleware.js';
import { db } from './db.js';
import { linkedSeniorIds } from './auth/access.js';

/** Senior rooms a socket joins: linked caregivers and seniors use their own seniorIds; riders use their care team. Circle members count, not only account links. */
function seniorIdsFor(user: SessionUser): string[] {
  if (user.role === 'rider') return db.state.seniors.filter((item) => item.riderIds?.includes(user.riderId ?? '')).map((item) => item.id);
  return linkedSeniorIds(user);
}

/**
 * Socket.io namespaces. Every connection must present a valid session token, and each event is sent
 * only to the rooms that may see it:
 *  - admin:          everything
 *  - rider:          the fleet (rider positions)
 *  - family/parent:  their own senior profiles only
 */
export function createRealtime(server: HttpServer) {
  const io = new SocketServer(server, {
    cors: { origin: process.env.CORS_ORIGIN ?? '*' },
    path: '/socket.io',
  });

  const requireSignIn: Parameters<typeof io.use>[0] = (socket, next) => {
    const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
    const user = sessionFromToken(token);
    if (!user) return next(new Error('Sign in to connect'));
    socket.data.user = user;
    next();
  };

  const tracking = io.of('/tracking');
  const sosWarRoom = io.of('/sos-war-room');
  const careFeed = io.of('/care-feed');
  const dm = io.of('/dm');
  /** How many sockets each signed-in account has open, so "online" survives a phone and a browser at once. */
  const online = new Map<string, number>();

  for (const namespace of [tracking, sosWarRoom, careFeed, dm]) {
    namespace.use(requireSignIn);
  }

  const joinRooms = (socket: { join: (room: string) => void; data: { user?: SessionUser } }, rooms: string[]) => {
    const user = socket.data.user;
    if (!user) return;
    if (user.role === 'admin') rooms.forEach((room) => socket.join(room));
  };

  tracking.on('connection', (socket) => {
    const user = socket.data.user as SessionUser;
    if (user.role === 'admin') socket.join('fleet');
    if (user.role === 'rider' && user.riderId) socket.join(`rider:${user.riderId}`);
    if (user.role === 'admin') socket.join('admin');
    for (const seniorId of seniorIdsFor(user)) socket.join(`senior:${seniorId}`);
    socket.on('rider:location_update', (payload) => {
      // Riders stream their location through POST /api/v1/location/rider; this socket event is only accepted from riders.
      if (user.role !== 'rider') return;
      tracking.to('fleet').emit('rider:location_update', { ...payload, riderId: user.riderId });
    });
  });

  sosWarRoom.on('connection', (socket) => {
    joinRooms(socket, ['war-room']);
  });

  careFeed.on('connection', (socket) => {
    const user = socket.data.user as SessionUser;
    if (user.role === 'admin') socket.join('admin');
    for (const seniorId of seniorIdsFor(user)) socket.join(`senior:${seniorId}`);
  });

  /** Calls in progress or ringing. A person can be in one call at a time. */
  const calls = new Map<string, { callerId: string; calleeId: string; state: 'ringing' | 'active'; video: boolean; timer?: NodeJS.Timeout }>();
  const callOf = (userId: string) => [...calls.entries()].find(([, call]) => call.callerId === userId || call.calleeId === userId);
  const endCall = (callId: string, reason: string, notify: string[]) => {
    const call = calls.get(callId);
    if (!call) return;
    clearTimeout(call.timer);
    calls.delete(callId);
    for (const id of notify) dm.to(`user:${id}`).emit('call:ended', { callId, reason });
  };
  const RING_MS = 45000;

  dm.on('connection', (socket) => {
    const user = socket.data.user as SessionUser;
    socket.join(`user:${user.id}`);

    socket.on('call:invite', (payload: { to?: string; callId?: string; video?: boolean }, ack?: (result: { ok: boolean; reason?: string }) => void) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      const to = String(payload?.to ?? '');
      const callId = String(payload?.callId ?? '');
      if (!to || !callId || to === user.id || calls.has(callId)) return reply({ ok: false, reason: 'invalid' });
      const person = callGate?.(user.id, to);
      if (!person) return reply({ ok: false, reason: 'not-allowed' });
      if (callOf(user.id)) return reply({ ok: false, reason: 'busy-self' });
      if (!online.has(to)) {
        callPushListener?.(to, person.callerName, Boolean(payload.video), callId);
        return reply({ ok: false, reason: 'offline' });
      }
      if (callOf(to)) return reply({ ok: false, reason: 'busy' });
      const timer = setTimeout(() => endCall(callId, 'missed', [user.id, to]), RING_MS);
      calls.set(callId, { callerId: user.id, calleeId: to, state: 'ringing', video: Boolean(payload.video), timer });
      dm.to(`user:${to}`).emit('call:incoming', { callId, video: Boolean(payload.video), from: { id: user.id, name: person.callerName, role: person.callerRole } });
      reply({ ok: true });
    });

    /** accept, decline, cancel, end and signal all act on a call this account is part of. */
    const mine = (callId: unknown) => {
      const call = calls.get(String(callId));
      if (!call || (call.callerId !== user.id && call.calleeId !== user.id)) return null;
      return { id: String(callId), call, otherId: call.callerId === user.id ? call.calleeId : call.callerId };
    };
    socket.on('call:accept', (payload: { callId?: string }) => {
      const found = mine(payload?.callId);
      if (!found || found.call.calleeId !== user.id || found.call.state !== 'ringing') return;
      clearTimeout(found.call.timer);
      found.call.state = 'active';
      dm.to(`user:${found.otherId}`).emit('call:accepted', { callId: found.id });
      // Other devices of the same account stop ringing.
      socket.to(`user:${user.id}`).emit('call:ended', { callId: found.id, reason: 'answered-elsewhere' });
    });
    socket.on('call:decline', (payload: { callId?: string }) => {
      const found = mine(payload?.callId);
      if (found && found.call.calleeId === user.id) endCall(found.id, 'declined', [found.otherId]);
    });
    socket.on('call:end', (payload: { callId?: string }) => {
      const found = mine(payload?.callId);
      if (found) endCall(found.id, found.call.state === 'ringing' ? 'canceled' : 'ended', [found.otherId]);
    });
    socket.on('call:signal', (payload: { callId?: string; data?: unknown }) => {
      const found = mine(payload?.callId);
      if (found) dm.to(`user:${found.otherId}`).emit('call:signal', { callId: found.id, data: payload.data });
    });

    online.set(user.id, (online.get(user.id) ?? 0) + 1);
    if (online.get(user.id) === 1) dmPresenceListener?.(user.id, true);
    socket.on('disconnect', () => {
      const left = (online.get(user.id) ?? 1) - 1;
      if (left <= 0) {
        online.delete(user.id);
        dmPresenceListener?.(user.id, false);
        const active = callOf(user.id);
        if (active) endCall(active[0], 'dropped', [active[1].callerId === user.id ? active[1].calleeId : active[1].callerId]);
      } else online.set(user.id, left);
    });
  });

  return {
    io,
    isOnline(userId: string) {
      return online.has(userId);
    },
    emitToUser(userId: string, event: string, payload: Record<string, unknown>) {
      dm.to(`user:${userId}`).emit(event, payload);
    },
    emitLocation(payload: Record<string, unknown>) {
      tracking.to('fleet').emit('rider:location_update', payload);
    },
    emitSeniorLocation(payload: Record<string, unknown>) {
      const seniorId = String(payload.seniorId ?? '');
      tracking.to(['admin', `senior:${seniorId}`]).emit('senior:location', payload);
    },
    emitSos(payload: Record<string, unknown>) {
      sosWarRoom.to('war-room').emit('sos:alert_raised', payload);
    },
    emitRiderAlert(payload: Record<string, unknown>) {
      // Full details go only to the rider assigned to the job. Other riders learn only that a job is waiting.
      const riderId = String(payload.riderId ?? '');
      if (riderId) tracking.to(`rider:${riderId}`).emit('sos:rider_alert', payload);
      else tracking.to('fleet').emit('sos:rider_alert', { id: payload.id, dispatchPending: true });
    },
    emitFeed(payload: Record<string, unknown>) {
      const seniorId = String(payload.seniorId ?? '');
      const rooms = ['admin', ...(seniorId ? [`senior:${seniorId}`] : [])];
      careFeed.to(rooms).emit('feed:new_entry', payload);
    },
  };
}

/** Set by the chat routes: told when someone comes online or goes offline. */
let dmPresenceListener: ((userId: string, online: boolean) => void) | null = null;
export function onDmPresence(listener: (userId: string, online: boolean) => void): void {
  dmPresenceListener = listener;
}

/** Set by the chat routes: says whether one account may call another, and how to show the caller. */
let callGate: ((callerId: string, calleeId: string) => { callerName: string; callerRole: string } | null) | null = null;
export function onCallGate(gate: NonNullable<typeof callGate>): void {
  callGate = gate;
}
/** Set by the chat routes: sends a push when the person being called is not connected. */
let callPushListener: ((calleeId: string, callerName: string, video: boolean, callId: string) => void) | null = null;
export function onCallPush(listener: NonNullable<typeof callPushListener>): void {
  callPushListener = listener;
}

export type Realtime = ReturnType<typeof createRealtime>;
