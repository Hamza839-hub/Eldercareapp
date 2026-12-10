import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { sessionFromToken, type SessionUser } from './auth/middleware.js';
import { db } from './db.js';

/** Senior rooms a socket joins: linked caregivers and seniors use their own seniorIds; riders use their care team. */
function seniorIdsFor(user: SessionUser): string[] {
  if (user.role === 'rider') return db.state.seniors.filter((item) => item.riderIds?.includes(user.riderId ?? '')).map((item) => item.id);
  return user.seniorIds;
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

  dm.on('connection', (socket) => {
    const user = socket.data.user as SessionUser;
    socket.join(`user:${user.id}`);
    online.set(user.id, (online.get(user.id) ?? 0) + 1);
    if (online.get(user.id) === 1) dmPresenceListener?.(user.id, true);
    socket.on('disconnect', () => {
      const left = (online.get(user.id) ?? 1) - 1;
      if (left <= 0) {
        online.delete(user.id);
        dmPresenceListener?.(user.id, false);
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

export type Realtime = ReturnType<typeof createRealtime>;
