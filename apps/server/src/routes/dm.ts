import { Router } from 'express';
import type { DirectMessage, DmConnection, DmPerson, DmRole, DmThread } from '@eldercare/shared';
import { db, type AccountRecord } from '../db.js';
import { HttpError, route } from '../http.js';
import { emitToUser, isUserOnline } from '../emitter.js';
import { onCallGate, onCallPush, onDmPresence } from '../realtime.js';
import { registerPushToken, sendPush } from '../integrations/push.js';
import { store } from '../store.js';
import { requireRole } from '../auth/middleware.js';
import { audit } from '../auth/circle.js';

/**
 * Direct chat between two people on the same care team, with a request step first (like Messenger or X).
 * One connection table serves every pair of roles: caregiver and senior, caregiver and rider, senior and rider.
 */
export const dmRouter = Router();

const MAX_TEXT = 500;
const OPEN_JOB = (status: string) => !['CLOSED_COMPLETED', 'CANCELED_REFUNDED'].includes(status);

/** The three roles that can chat. Admin and the hidden family roles are not part of this. */
function dmRoleOf(account: AccountRecord): DmRole | null {
  if (account.role === 'senior') return 'senior';
  if (account.role === 'rider') return 'rider';
  if (account.role === 'payer') return 'caregiver';
  return null;
}

let counter = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter += 1)}`;

/** Every senior this account is on the team of: its own links and active caregiver memberships, or for a rider the seniors that listed it. */
function seniorsOf(account: AccountRecord): string[] {
  if (account.role === 'rider') return store.state.seniors.filter((item) => item.riderIds?.includes(account.riderId ?? '')).map((item) => item.id);
  const linked = db.memberships
    .filter((item) => item.userId === account.id && item.status === 'active' && (item.circleRole === 'primary' || item.circleRole === 'active_caregiver'))
    .map((item) => item.seniorId);
  return [...new Set([...account.seniorIds, ...linked])];
}

/** People on the same care team as this account, with the senior that links them. */
function teamMates(me: AccountRecord): Map<string, { account: AccountRecord; seniorName: string }> {
  const found = new Map<string, { account: AccountRecord; seniorName: string }>();
  for (const seniorId of seniorsOf(me)) {
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    const add = (account: AccountRecord | undefined) => {
      if (!account || account.id === me.id || account.disabled || !dmRoleOf(account)) return;
      if (!found.has(account.id)) found.set(account.id, { account, seniorName: senior?.name ?? '' });
    };
    for (const account of db.accounts) if (account.role === 'senior' && account.seniorIds.includes(seniorId)) add(account);
    for (const member of db.memberships.filter((item) => item.seniorId === seniorId && item.status === 'active')) {
      if (member.circleRole === 'primary' || member.circleRole === 'active_caregiver') add(db.accounts.find((item) => item.id === member.userId));
    }
    for (const riderId of senior?.riderIds ?? []) add(db.accounts.find((item) => item.role === 'rider' && item.riderId === riderId));
  }
  return found;
}

function connectionBetween(a: string, b: string): DmConnection | undefined {
  return db.connections.find((item) => (item.senderId === a && item.receiverId === b) || (item.senderId === b && item.receiverId === a));
}

/** A rider and a caregiver or senior who have an open errand or emergency together skip the request step. */
function hasActiveBooking(a: AccountRecord, b: AccountRecord): boolean {
  const rider = [a, b].find((item) => item.role === 'rider');
  const other = [a, b].find((item) => item.role !== 'rider');
  if (!rider?.riderId || !other) return false;
  const seniors = new Set(seniorsOf(other));
  const job = store.state.requests.some((item) => item.riderId === rider.riderId && seniors.has(item.seniorId) && OPEN_JOB(item.status) && item.status !== 'DRAFT_PENDING_APPROVAL');
  const alert = store.state.incidents.some((item) => item.riderId === rider.riderId && seniors.has(item.seniorId) && !item.resolvedAt);
  return job || alert;
}

function accountById(id: string): AccountRecord | undefined {
  return db.accounts.find((item) => item.id === id);
}

function mustOwn(userId: string, connectionId: string): { connection: DmConnection; otherId: string } {
  const connection = db.connections.find((item) => item.id === connectionId);
  if (!connection || (connection.senderId !== userId && connection.receiverId !== userId)) throw new HttpError(404, 'Conversation not found');
  return { connection, otherId: connection.senderId === userId ? connection.receiverId : connection.senderId };
}

function textOf(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) throw new HttpError(400, 'Write a message first');
  if (text.length > MAX_TEXT) throw new HttpError(400, `Messages can be up to ${MAX_TEXT} characters`);
  return text;
}

function addMessage(connection: DmConnection, senderId: string, text: string): DirectMessage {
  const message: DirectMessage = { id: newId('dm'), connectionId: connection.id, senderId, text, at: new Date().toISOString() };
  const receiverId = senderId === connection.senderId ? connection.receiverId : connection.senderId;
  if (isUserOnline(receiverId)) message.deliveredAt = message.at;
  db.dms.push(message);
  if (db.dms.length > 20000) db.dms.splice(0, 2000);
  return message;
}

function threadFor(connection: DmConnection, myId: string): DmThread | null {
  // The receiver never sees a request they declined; the sender is not told it was declined.
  if (connection.status === 'declined' && connection.receiverId === myId) return null;
  const otherId = connection.senderId === myId ? connection.receiverId : connection.senderId;
  const other = accountById(otherId);
  const role = other ? dmRoleOf(other) : null;
  if (!other || !role) return null;
  const messages = db.dms.filter((item) => item.connectionId === connection.id);
  const last = messages[messages.length - 1];
  return {
    connectionId: connection.id,
    status: connection.status === 'declined' ? 'pending' : connection.status,
    direction: connection.receiverId === myId ? 'incoming' : 'outgoing',
    other: { id: other.id, name: other.name, role, online: isUserOnline(other.id), photo: other.photo },
    lastMessage: last ? { text: last.text, at: last.at, fromMe: last.senderId === myId } : undefined,
    unread: messages.filter((item) => item.senderId !== myId && !item.readAt).length,
    auto: connection.auto,
  };
}

/** Tells the other people on a person's accepted chats when they come online or go offline. */
/** Anyone on the same care team may call each other; no chat request is needed first. */
onCallGate((callerId, calleeId) => {
  const caller = accountById(callerId);
  const callee = accountById(calleeId);
  if (!caller || !callee || caller.disabled || callee.disabled || !dmRoleOf(caller) || !dmRoleOf(callee)) return null;
  if (!teamMates(caller).has(calleeId)) return null;
  const connection = connectionBetween(callerId, calleeId);
  if (connection?.status === 'blocked') return null;
  return { callerName: caller.name, callerRole: dmRoleOf(caller) ?? 'caregiver' };
});
onCallPush((calleeId, callerName, video, callId) => {
  sendPush(calleeId, `${callerName} is calling`, `Open ElderCare to answer the ${video ? 'video' : 'voice'} call`, { type: 'call', callId });
});

onDmPresence((userId, online) => {
  for (const connection of db.connections) {
    if (connection.status !== 'accepted') continue;
    if (connection.senderId === userId) emitToUser(connection.receiverId, 'dm:presence', { userId, online });
    else if (connection.receiverId === userId) emitToUser(connection.senderId, 'dm:presence', { userId, online });
  }
});

/** People on the same care team, with any existing connection. This is who the Message button can reach. */
dmRouter.get(
  '/people',
  route((req, res) => {
    const me = req.user!.account;
    const people: DmPerson[] = [];
    for (const { account, seniorName } of teamMates(me).values()) {
      const role = dmRoleOf(account)!;
      const connection = connectionBetween(me.id, account.id);
      if (connection?.status === 'blocked') continue;
      people.push({
        id: account.id,
        name: account.name,
        role,
        context: role === 'caregiver' ? `Caregiver for ${seniorName}` : role === 'rider' ? `Rider for ${seniorName}` : seniorName,
        connectionId: connection?.id,
        status: connection ? (connection.status === 'declined' ? 'pending' : connection.status) : undefined,
        online: isUserOnline(account.id),
        photo: account.photo,
      });
    }
    res.json({ people });
  }),
);

/** The chat list: accepted chats, plus the requests inbox (incoming) and requests sent (outgoing). */
dmRouter.get(
  '/threads',
  route((req, res) => {
    const myId = req.user!.id;
    const threads = db.connections
      .filter((item) => (item.senderId === myId || item.receiverId === myId) && item.status !== 'blocked')
      .map((item) => threadFor(item, myId))
      .filter((item): item is DmThread => item !== null)
      .sort((a, b) => (b.lastMessage?.at ?? '').localeCompare(a.lastMessage?.at ?? ''));
    res.json({
      chats: threads.filter((item) => item.status === 'accepted'),
      requests: threads.filter((item) => item.status === 'pending' && item.direction === 'incoming'),
      sent: threads.filter((item) => item.status === 'pending' && item.direction === 'outgoing'),
      unread: threads.filter((item) => item.status === 'accepted').reduce((sum, item) => sum + item.unread, 0),
    });
  }),
);

/** Sends a chat request with a first message. Two people with an active booking together are connected at once. */
dmRouter.post(
  '/requests',
  route((req, res) => {
    const me = req.user!.account;
    const myRole = dmRoleOf(me);
    if (!myRole) throw new HttpError(403, 'Your account type cannot use chat');
    const other = accountById(String(req.body?.receiverId ?? ''));
    const mates = teamMates(me);
    if (!other || !mates.has(other.id)) throw new HttpError(403, 'You can only message people on your care team');
    const text = textOf(req.body?.text);

    const existing = connectionBetween(me.id, other.id);
    if (existing?.status === 'blocked') throw new HttpError(403, 'You cannot message this person');
    if (existing?.status === 'accepted') return void res.json({ connectionId: existing.id, status: 'accepted' });
    // A declined request quietly looks the same as a pending one, so it cannot be used to pester.
    if (existing) return void res.json({ connectionId: existing.id, status: 'pending' });

    const auto = hasActiveBooking(me, other);
    const connection: DmConnection = {
      id: newId('con'),
      senderId: me.id,
      senderRole: myRole,
      receiverId: other.id,
      receiverRole: dmRoleOf(other)!,
      status: auto ? 'accepted' : 'pending',
      auto: auto || undefined,
      createdAt: new Date().toISOString(),
      respondedAt: auto ? new Date().toISOString() : undefined,
    };
    db.connections.push(connection);
    const message = addMessage(connection, me.id, text);

    const label = `${myRole === 'caregiver' ? 'Caregiver' : myRole === 'senior' ? 'Senior' : 'Rider'} ${me.name}`;
    emitToUser(other.id, auto ? 'dm:message' : 'dm:request', { connectionId: connection.id, message, from: { id: me.id, name: me.name, role: myRole } });
    emitToUser(me.id, 'dm:threads', {});
    sendPush(other.id, auto ? me.name : 'New message request', auto ? text : `${label} sent you a message request`, { type: auto ? 'dm' : 'dm-request', connectionId: connection.id });
    res.status(201).json({ connectionId: connection.id, status: connection.status, message });
  }),
);

function respond(action: 'accept' | 'decline' | 'block') {
  return route((req, res) => {
    const me = req.user!;
    const { connection, otherId } = mustOwn(me.id, String(req.params.id));
    if (action === 'block') {
      connection.status = 'blocked';
      connection.blockedBy = me.id;
    } else {
      if (connection.receiverId !== me.id) throw new HttpError(403, 'Only the person who received the request can answer it');
      if (connection.status !== 'pending') throw new HttpError(409, 'This request has already been answered');
      connection.status = action === 'accept' ? 'accepted' : 'declined';
    }
    connection.respondedAt = new Date().toISOString();
    if (action === 'accept') {
      emitToUser(otherId, 'dm:accepted', { connectionId: connection.id, by: { id: me.id, name: me.name } });
      sendPush(otherId, 'Message request accepted', `${me.name} accepted your message request`, { type: 'dm-accepted', connectionId: connection.id });
    }
    emitToUser(me.id, 'dm:threads', {});
    emitToUser(otherId, 'dm:threads', {});
    res.json({ ok: true, status: connection.status });
  });
}
dmRouter.post('/connections/:id/accept', respond('accept'));
dmRouter.post('/connections/:id/decline', respond('decline'));
dmRouter.post('/connections/:id/block', respond('block'));

/** Messages in one conversation, oldest first. Reading them marks the other person's messages as seen. */
dmRouter.get(
  '/connections/:id/messages',
  route((req, res) => {
    const me = req.user!.id;
    const { connection, otherId } = mustOwn(me, String(req.params.id));
    if (connection.status === 'blocked') throw new HttpError(403, 'You cannot message this person');
    const thread = threadFor(connection, me);
    const messages = db.dms.filter((item) => item.connectionId === connection.id).slice(-200);
    const other = accountById(otherId);
    res.json({
      messages,
      status: thread?.status ?? connection.status,
      direction: connection.receiverId === me ? 'incoming' : 'outgoing',
      other: other ? { id: other.id, name: other.name, role: dmRoleOf(other), online: isUserOnline(other.id) } : null,
    });
  }),
);

dmRouter.post(
  '/connections/:id/read',
  route((req, res) => {
    const me = req.user!.id;
    const { connection, otherId } = mustOwn(me, String(req.params.id));
    const now = new Date().toISOString();
    let changed = false;
    for (const message of db.dms) {
      if (message.connectionId === connection.id && message.senderId !== me && !message.readAt) {
        message.readAt = now;
        message.deliveredAt ??= now;
        changed = true;
      }
    }
    if (changed) emitToUser(otherId, 'dm:read', { connectionId: connection.id, at: now });
    emitToUser(me, 'dm:threads', {});
    res.json({ ok: true });
  }),
);

/** Full messaging opens only once the request is accepted. Until then the sender has just their first message. */
dmRouter.post(
  '/connections/:id/messages',
  route((req, res) => {
    const me = req.user!;
    const { connection, otherId } = mustOwn(me.id, String(req.params.id));
    if (connection.status === 'blocked') throw new HttpError(403, 'You cannot message this person');
    if (connection.status !== 'accepted') throw new HttpError(409, 'Messaging opens once the request is accepted');
    const message = addMessage(connection, me.id, textOf(req.body?.text));
    emitToUser(otherId, 'dm:message', { connectionId: connection.id, message, from: { id: me.id, name: me.name, role: dmRoleOf(me.account) } });
    emitToUser(me.id, 'dm:threads', {});
    if (!isUserOnline(otherId)) sendPush(otherId, me.name, message.text, { type: 'dm', connectionId: connection.id });
    res.status(201).json({ message });
  }),
);

dmRouter.post(
  '/connections/:id/typing',
  route((req, res) => {
    const me = req.user!.id;
    const { connection, otherId } = mustOwn(me, String(req.params.id));
    if (connection.status === 'accepted') emitToUser(otherId, 'dm:typing', { connectionId: connection.id, userId: me, typing: req.body?.typing === true });
    res.json({ ok: true });
  }),
);

/** The phone registers its push token so it can be notified when the app is closed. */
dmRouter.post(
  '/push-token',
  route((req, res) => {
    registerPushToken(req.user!.id, String(req.body?.token ?? ''), String(req.body?.platform ?? 'unknown'));
    res.json({ ok: true });
  }),
);

/**
 * Administrator monitoring: every direct conversation (whatever its status) and every senior's team chat.
 * Read-only. Opening a conversation is written to the audit log so oversight itself can be reviewed.
 */
const personOf = (id: string) => {
  const account = accountById(id);
  return { id, name: account?.name ?? 'Removed account', role: account ? dmRoleOf(account) ?? account.role : 'unknown' };
};

dmRouter.get(
  '/admin/overview',
  requireRole('admin'),
  route((_req, res) => {
    const direct = db.connections
      .map((connection) => {
        const messages = db.dms.filter((item) => item.connectionId === connection.id);
        const last = messages[messages.length - 1];
        return {
          id: connection.id,
          from: personOf(connection.senderId),
          to: personOf(connection.receiverId),
          status: connection.status,
          auto: connection.auto ?? false,
          messageCount: messages.length,
          lastText: last?.text ?? '',
          lastAt: last?.at ?? connection.createdAt,
          createdAt: connection.createdAt,
        };
      })
      .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
    const team = store.state.seniors.map((senior) => {
      const messages = db.chat.filter((item) => item.seniorId === senior.id);
      const last = messages[messages.length - 1];
      return { seniorId: senior.id, seniorName: senior.name, messageCount: messages.length, lastText: last ? `${last.senderName}: ${last.text}` : '', lastAt: last?.at ?? '' };
    });
    res.json({ direct, team });
  }),
);

dmRouter.get(
  '/admin/connections/:id/messages',
  requireRole('admin'),
  route((req, res) => {
    const connection = db.connections.find((item) => item.id === String(req.params.id));
    if (!connection) throw new HttpError(404, 'Conversation not found');
    audit(req.user, 'chat.admin_view', 'direct_chat', connection.id, undefined, `${connection.senderId} and ${connection.receiverId}`);
    const people = { [connection.senderId]: personOf(connection.senderId), [connection.receiverId]: personOf(connection.receiverId) };
    res.json({
      status: connection.status,
      people,
      messages: db.dms.filter((item) => item.connectionId === connection.id).slice(-500).map((item) => ({ ...item, senderName: people[item.senderId]?.name ?? '' })),
    });
  }),
);
