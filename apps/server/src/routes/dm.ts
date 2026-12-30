import { Router } from 'express';
import type { DirectMessage, DmConnection, DmPerson, DmThread } from '@eldercare/shared';
import { db, type AccountRecord } from '../db.js';
import { HttpError, route } from '../http.js';
import { emitToUser, isUserOnline } from '../emitter.js';
import { onCallGate, onCallPush, onDmPresence } from '../realtime.js';
import { registerPushToken, sendPush } from '../integrations/push.js';
import { store } from '../store.js';
import { requireRole } from '../auth/middleware.js';
import { audit, membershipFor, setMembership } from '../auth/circle.js';
import { caregiversOf, connectionBetween, dmRoleOf, linkCareTeams, newId, seniorsOf, syncBookingConnections, teamMates, unlinkCareTeams } from '../chat/links.js';

/**
 * Direct chat between two people, with a request step first (like Messenger or X). No invite code or shared care
 * team is needed: anyone can find and ask anyone in another role, and nothing opens until they accept.
 * One connection table serves every pair of roles: caregiver and senior, caregiver and rider, senior and rider.
 */
export const dmRouter = Router();

const MAX_TEXT = 500;
/** Stops one account from sending requests to the whole directory. */
const MAX_WAITING_REQUESTS = 30;
const DIRECTORY_PAGE = 50;
const OPEN_JOB = (status: string) => !['CLOSED_COMPLETED', 'CANCELED_REFUNDED'].includes(status);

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
    since: connection.respondedAt ?? connection.createdAt,
  };
}

/** Calls are open to the care team and to anyone with an accepted chat. A request alone does not allow ringing. */
onCallGate((callerId, calleeId) => {
  const caller = accountById(callerId);
  const callee = accountById(calleeId);
  if (!caller || !callee || caller.disabled || callee.disabled || !dmRoleOf(caller) || !dmRoleOf(callee)) return null;
  const connection = connectionBetween(callerId, calleeId);
  if (connection?.status === 'blocked') return null;
  if (connection?.status !== 'accepted' && !teamMates(caller).has(calleeId)) return null;
  return { callerName: caller.name, callerRole: dmRoleOf(caller) ?? 'caregiver' };
});
onCallPush((calleeId, callerName, video, callId) => {
  sendPush(calleeId, `${callerName} is calling`, `Open ElderCare to answer the ${video ? 'video' : 'voice'} call`, { type: 'call', callId });
});

/** Tells the other people on a person's accepted chats when they come online or go offline. */
onDmPresence((userId, online) => {
  for (const connection of db.connections) {
    if (connection.status !== 'accepted') continue;
    if (connection.senderId === userId) emitToUser(connection.receiverId, 'dm:presence', { userId, online });
    else if (connection.receiverId === userId) emitToUser(connection.senderId, 'dm:presence', { userId, online });
  }
});

/** Whether one account may find the other and send it a request: another role, or already on the same team. */
function canReach(me: AccountRecord, other: AccountRecord, mates: Map<string, unknown>): boolean {
  const mine = dmRoleOf(me);
  const theirs = dmRoleOf(other);
  if (!mine || !theirs || other.id === me.id || other.disabled) return false;
  return mine !== theirs || mates.has(other.id) || Boolean(connectionBetween(me.id, other.id));
}

/** What one account is shown about another. No phone, email, address or health detail is ever included. */
function personFor(me: AccountRecord, account: AccountRecord, mates: Map<string, { seniorName: string }>): DmPerson {
  const role = dmRoleOf(account)!;
  const connection = connectionBetween(me.id, account.id);
  const status = connection ? (connection.status === 'declined' ? 'pending' : connection.status) : undefined;
  const mate = mates.get(account.id);
  const context = mate?.seniorName
    ? role === 'senior'
      ? mate.seniorName
      : `${role === 'caregiver' ? 'Caregiver' : 'Rider'} for ${mate.seniorName}`
    : account.city;
  const rider = account.riderId ? store.state.riders.find((item) => item.id === account.riderId) : undefined;
  return {
    id: account.id,
    name: account.name,
    role,
    context,
    city: account.city,
    connectionId: connection?.id,
    status,
    direction: connection ? (connection.receiverId === me.id ? 'incoming' : 'outgoing') : undefined,
    online: isUserOnline(account.id),
    photo: account.photo,
    riderId: account.riderId,
    seniorIds: role === 'senior' ? account.seniorIds : undefined,
    riderCleared: rider ? rider.clearanceStatus === 'cleared' : undefined,
    canCall: Boolean(mate) || connection?.status === 'accepted',
    onMyCareTeam: me.role === 'senior' && role === 'caregiver' ? me.seniorIds.some((id) => seniorsOf(account).includes(id)) : undefined,
  };
}

/** My people: the care team, plus everyone I have a chat or a request with. The Message and Call buttons use this. */
dmRouter.get(
  '/people',
  route((req, res) => {
    const me = req.user!.account;
    const mates = teamMates(me);
    const ids = new Set(mates.keys());
    for (const item of db.connections) {
      if (item.senderId === me.id) ids.add(item.receiverId);
      else if (item.receiverId === me.id && item.status !== 'declined') ids.add(item.senderId);
    }
    const people = [...ids]
      .map((id) => accountById(id))
      .filter((account): account is AccountRecord => Boolean(account) && !account!.disabled && Boolean(dmRoleOf(account!)))
      .map((account) => personFor(me, account, mates))
      .filter((person) => person.status !== 'blocked');
    res.json({ people });
  }),
);

/**
 * Find & Connect: everyone in the other roles with a verified, active account, searchable by name, area and
 * whether they are online now.
 */
dmRouter.get(
  '/directory',
  route((req, res) => {
    const me = req.user!.account;
    const myRole = dmRoleOf(me);
    if (!myRole) throw new HttpError(403, 'Your account type cannot use chat');
    const name = String(req.query.q ?? '').trim().toLowerCase();
    const city = String(req.query.city ?? '').trim().toLowerCase();
    const role = String(req.query.role ?? '');
    const onlineOnly = req.query.online === '1';
    const mates = teamMates(me);
    const found = db.accounts
      .filter((account) => {
        const theirs = dmRoleOf(account);
        if (!theirs || theirs === myRole || account.disabled || account.id === me.id) return false;
        if (role && theirs !== role) return false;
        if (name && !account.name.toLowerCase().includes(name)) return false;
        if (city && !account.city?.toLowerCase().includes(city)) return false;
        if (onlineOnly && !isUserOnline(account.id)) return false;
        return connectionBetween(me.id, account.id)?.status !== 'blocked';
      })
      .sort((a, b) => Number(isUserOnline(b.id)) - Number(isUserOnline(a.id)) || a.name.localeCompare(b.name));
    res.json({ people: found.slice(0, DIRECTORY_PAGE).map((account) => personFor(me, account, mates)), more: found.length > DIRECTORY_PAGE });
  }),
);

/** The chat list: accepted chats, plus the requests inbox (incoming) and requests sent (outgoing). */
dmRouter.get(
  '/threads',
  route((req, res) => {
    const myId = req.user!.id;
    syncBookingConnections();
    const threads = db.connections
      .filter((item) => (item.senderId === myId || item.receiverId === myId) && item.status !== 'blocked')
      .map((item) => threadFor(item, myId))
      .filter((item): item is DmThread => item !== null)
      .sort((a, b) => (b.lastMessage?.at ?? b.since).localeCompare(a.lastMessage?.at ?? a.since));
    res.json({
      chats: threads.filter((item) => item.status === 'accepted'),
      requests: threads.filter((item) => item.status === 'pending' && item.direction === 'incoming'),
      sent: threads.filter((item) => item.status === 'pending' && item.direction === 'outgoing'),
      unread: threads.filter((item) => item.status === 'accepted').reduce((sum, item) => sum + item.unread, 0),
    });
  }),
);

/** Tells the person who asked that the answer is yes. Both chat lists refresh at once. */
function announceAccepted(connection: DmConnection, me: { id: string; name: string }, otherId: string): void {
  linkCareTeams();
  emitToUser(otherId, 'dm:accepted', { connectionId: connection.id, by: { id: me.id, name: me.name } });
  sendPush(otherId, 'Request accepted', `${me.name} accepted your request`, { type: 'dm-accepted', connectionId: connection.id });
  emitToUser(me.id, 'dm:threads', {});
  emitToUser(otherId, 'dm:threads', {});
}

/**
 * One tap sends a connection request; a first message is optional. Two people with an active booking together
 * are connected at once, and asking someone who already asked you accepts theirs.
 */
dmRouter.post(
  '/requests',
  route((req, res) => {
    const me = req.user!.account;
    const myRole = dmRoleOf(me);
    if (!myRole) throw new HttpError(403, 'Your account type cannot use chat');
    const other = accountById(String(req.body?.receiverId ?? ''));
    if (!other || !canReach(me, other, teamMates(me))) throw new HttpError(404, 'This person is not available to connect with');
    const text = String(req.body?.text ?? '').trim() ? textOf(req.body.text) : '';

    const existing = connectionBetween(me.id, other.id);
    if (existing?.status === 'blocked') throw new HttpError(403, 'You cannot message this person');
    if (existing?.status === 'accepted') return void res.json({ connectionId: existing.id, status: 'accepted' });
    if (existing && existing.receiverId === me.id) {
      existing.status = 'accepted';
      existing.respondedAt = new Date().toISOString();
      if (text) addMessage(existing, me.id, text);
      announceAccepted(existing, me, other.id);
      return void res.json({ connectionId: existing.id, status: 'accepted' });
    }
    // A declined request quietly looks the same as a pending one, so it cannot be used to pester.
    if (existing) return void res.json({ connectionId: existing.id, status: 'pending' });

    const auto = hasActiveBooking(me, other);
    // Declined ones count too, so declining does not hand the sender a fresh slot.
    if (!auto && db.connections.filter((item) => item.senderId === me.id && item.status !== 'accepted').length >= MAX_WAITING_REQUESTS) {
      throw new HttpError(429, 'You have many requests waiting. Wait for some to be answered before sending more.');
    }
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
    const message = text ? addMessage(connection, me.id, text) : undefined;

    const label = `${myRole === 'caregiver' ? 'Caregiver' : myRole === 'senior' ? 'Senior' : 'Rider'} ${me.name}`;
    emitToUser(other.id, auto ? 'dm:message' : 'dm:request', { connectionId: connection.id, message, from: { id: me.id, name: me.name, role: myRole } });
    emitToUser(me.id, 'dm:threads', {});
    sendPush(other.id, auto ? me.name : 'New connection request', auto ? text || `${label} is connected with you` : `${label} wants to connect`, { type: auto ? 'dm' : 'dm-request', connectionId: connection.id });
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
      unlinkCareTeams(connection);
    } else {
      if (connection.receiverId !== me.id) throw new HttpError(403, 'Only the person who received the request can answer it');
      if (connection.status !== 'pending') throw new HttpError(409, 'This request has already been answered');
      connection.status = action === 'accept' ? 'accepted' : 'declined';
    }
    connection.respondedAt = new Date().toISOString();
    if (action === 'accept') announceAccepted(connection, me, otherId);
    else {
      emitToUser(me.id, 'dm:threads', {});
      emitToUser(otherId, 'dm:threads', {});
    }
    res.json({ ok: true, status: connection.status });
  });
}
dmRouter.post('/connections/:id/accept', respond('accept'));
dmRouter.post('/connections/:id/decline', respond('decline'));
dmRouter.post('/connections/:id/block', respond('block'));

/**
 * The senior, and only the senior, takes a connected caregiver off their care team or puts them back. Accepting a
 * request adds them in the first place.
 */
function careTeamPair(req: { user?: { id: string; account: AccountRecord }; params: Record<string, unknown> }) {
  const me = req.user!.account;
  const seniorId = me.seniorIds[0];
  if (me.role !== 'senior' || !seniorId) throw new HttpError(403, 'Only the senior can change their care team');
  const { connection, otherId } = mustOwn(me.id, String(req.params.id));
  const other = accountById(otherId);
  if (connection.status !== 'accepted' || !other || dmRoleOf(other) !== 'caregiver') {
    throw new HttpError(409, 'Connect with a caregiver first, then add them to your care team');
  }
  return { me, seniorId, other };
}

function careTeamChanged(seniorId: string, caregiverId: string, seniorUserId: string): void {
  for (const id of [caregiverId, seniorUserId]) {
    emitToUser(id, 'care:changed', { seniorId });
    emitToUser(id, 'dm:threads', {});
  }
}

dmRouter.post(
  '/connections/:id/care-team',
  route((req, res) => {
    const { me, seniorId, other } = careTeamPair(req);
    if (!caregiversOf(seniorId).some((item) => item.id === other.id)) {
      const hasPrimary = caregiversOf(seniorId).some((item) => (membershipFor(item.id, seniorId)?.circleRole ?? 'primary') === 'primary');
      const membership = setMembership({ seniorId, userId: other.id, circleRole: hasPrimary ? 'active_caregiver' : 'primary' });
      audit(req.user, 'circle.add_by_senior', 'membership', membership.id, seniorId, membership.circleRole);
      careTeamChanged(seniorId, other.id, me.id);
    }
    res.status(201).json({ seniorId, caregiverId: other.id });
  }),
);

dmRouter.delete(
  '/connections/:id/care-team',
  route((req, res) => {
    const { me, seniorId, other } = careTeamPair(req);
    const membership = membershipFor(other.id, seniorId);
    if (!membership || other.seniorIds.includes(seniorId)) throw new HttpError(409, 'This caregiver set up your profile. Ask an administrator to remove them.');
    membership.status = 'revoked';
    audit(req.user, 'circle.remove_by_senior', 'membership', membership.id, seniorId, membership.circleRole);
    careTeamChanged(seniorId, other.id, me.id);
    res.json({ seniorId, caregiverId: other.id });
  }),
);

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
