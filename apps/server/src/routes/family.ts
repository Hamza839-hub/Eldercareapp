import { Router } from 'express';
import type { CircleRole } from '@eldercare/shared';
import { PERMISSIONS } from '@eldercare/shared';
import { db } from '../db.js';
import { canSeeSenior } from '../auth/access.js';
import { assertCapability, audit, can, membershipFor, redeemCircleInvite, resolveRole } from '../auth/circle.js';
import { HttpError, route } from '../http.js';
import { store } from '../store.js';
import { activeInvite, createInvite } from './seniors.js';

export const familyRouter = Router();

const CIRCLE_ROLES: CircleRole[] = ['primary', 'active_caregiver', 'family', 'provider'];

function membersForCircle(seniorId: string) {
  return db.memberships
    .filter((item) => item.seniorId === seniorId && item.status === 'active')
    .map((item) => {
      const account = db.accounts.find((candidate) => candidate.id === item.userId);
      return {
        id: item.userId,
        name: account?.name ?? 'Unknown',
        email: account?.email ?? '',
        circleRole: item.circleRole,
        isBackupSos: item.isBackupSos,
      };
    });
}

/** Senior profiles the caller can see, with the caller's own role in each circle. Member lists need manage_circle. */
familyRouter.get(
  '/circles',
  route((req, res) => {
    const user = req.user!;
    const seniors = store.state.seniors.filter((item) => canSeeSenior(user, item.id));
    const circles = seniors.map((senior) => ({
      seniorId: senior.id,
      seniorName: senior.name,
      myRole: resolveRole(user, senior.id),
      members: can(user, senior.id, 'manage_circle') ? membersForCircle(senior.id) : [],
    }));
    res.json({ seniors, circles, permissions: PERMISSIONS });
  }),
);

/** Primary caregivers invite a person to their circle. The invite code carries the circle role. */
familyRouter.post(
  '/invite',
  route((req, res) => {
    const seniorId = String(req.body?.seniorId ?? '');
    if (!seniorId) throw new HttpError(400, 'Choose a senior profile to invite someone to');
    assertCapability(req.user, seniorId, 'manage_circle');
    const circleRole = req.body?.circleRole ?? 'family';
    if (!CIRCLE_ROLES.includes(circleRole)) throw new HttpError(400, 'Choose a circle role for this invite');
    const invite = createInvite(seniorId, 'caregiver', req.user!.id, circleRole);
    audit(req.user, 'circle.invite', 'senior', seniorId, seniorId, circleRole);
    res.status(201).json({ code: invite.code, circleRole, expiresAt: invite.expiresAt });
  }),
);

/** Redeems an invite code: the person joins that senior's circle with the role the invite carries. */
familyRouter.post(
  '/join',
  route((req, res) => {
    const user = req.user!;
    if (user.role === 'rider') throw new HttpError(403, 'Riders join a care team with a rider code, from the rider app');
    const invite = activeInvite(String(req.body?.code ?? ''));
    if (!invite) throw new HttpError(400, 'This invite code is not valid or has expired');
    if (invite.role === 'parent') throw new HttpError(400, 'Senior logins are created at sign-up, not from this screen');
    if (invite.role === 'rider') throw new HttpError(400, 'This code is for a rider. Riders enter it in the rider app.');
    const membership = redeemCircleInvite(invite, user.id);
    audit(user, 'circle.join', 'senior', invite.seniorId, invite.seniorId, membership.circleRole);
    res.status(201).json({ seniorId: invite.seniorId, circleRole: membership.circleRole });
  }),
);

/** The primary caregiver makes a code for a rider they trust. The rider enters it in the rider app to join this care team. */
familyRouter.post(
  '/rider-invite',
  route((req, res) => {
    const seniorId = String(req.body?.seniorId ?? '');
    if (!seniorId) throw new HttpError(400, 'Choose a senior profile first');
    assertCapability(req.user, seniorId, 'manage_circle');
    const invite = createInvite(seniorId, 'rider', req.user!.id);
    audit(req.user, 'circle.rider_invite', 'senior', seniorId, seniorId, 'rider');
    res.status(201).json({ code: invite.code, expiresAt: invite.expiresAt });
  }),
);

/**
 * A rider enters a caregiver's code and joins that senior's care team, so they see the senior's errands and alerts.
 * A caregiver vouching for the rider is how a new rider is cleared for this team, with a small cash limit.
 */
familyRouter.post(
  '/rider-join',
  route((req, res) => {
    const user = req.user!;
    if (user.role !== 'rider' || !user.riderId) throw new HttpError(403, 'Only riders can join a care team with a rider code');
    // Spaces and dashes are ignored, so a code typed or pasted in any format still matches.
    const typed = String(req.body?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!typed) throw new HttpError(400, 'Enter the rider code from your caregiver');
    const found = db.invites.find((item) => item.code.toUpperCase().replace(/[^A-Z0-9]/g, '') === typed);
    if (!found) throw new HttpError(400, 'No code matches that. Check it with your caregiver and try again.');
    if (found.role !== 'rider') {
      throw new HttpError(400, 'That is not a rider code. Ask your caregiver to open Care circle and tap "Make a rider code".');
    }
    if (found.usedBy) throw new HttpError(400, 'This rider code was already used. Ask your caregiver for a new one.');
    if (new Date(found.expiresAt).getTime() <= Date.now()) throw new HttpError(400, 'This rider code has expired. Ask your caregiver for a new one.');
    const invite = found;
    const senior = store.state.seniors.find((item) => item.id === invite.seniorId);
    const rider = store.state.riders.find((item) => item.id === user.riderId);
    if (!senior || !rider) throw new HttpError(404, 'That care team no longer exists');
    if (!senior.riderIds.includes(rider.id)) senior.riderIds.push(rider.id);
    invite.usedBy = user.id;
    if (rider.clearanceStatus === 'pending') {
      rider.clearanceStatus = 'cleared';
      rider.clearanceLimit = Math.max(rider.clearanceLimit, 100);
    }
    store.addFeed({
      seniorId: senior.id,
      category: 'rider',
      title: `${rider.name} joined the care team as a rider`,
      description: 'Joined with a code from a caregiver.',
      actor: 'Care circle',
    });
    audit(user, 'circle.rider_join', 'senior', senior.id, senior.id, rider.id);
    res.status(201).json({ seniorId: senior.id, seniorName: senior.name, clearanceStatus: rider.clearanceStatus });
  }),
);

/** The riders on a senior's care team, for the caregiver's circle screen. */
familyRouter.get(
  '/riders',
  route((req, res) => {
    const seniorId = String(req.query.seniorId ?? '');
    assertCapability(req.user, seniorId, 'manage_circle');
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    if (!senior) throw new HttpError(404, 'Senior not found');
    const riders = store.state.riders
      .filter((rider) => senior.riderIds.includes(rider.id))
      .map((rider) => ({
        id: rider.id,
        name: rider.name,
        initials: rider.initials,
        photo: rider.photo,
        phone: rider.phone,
        status: rider.status,
        rating: rider.rating,
        jobsCompleted: rider.jobsCompleted,
      }));
    res.json({ riders });
  }),
);

/** Takes a rider off a senior's care team. Any job they already have stays with them until it ends. */
familyRouter.delete(
  '/riders/:riderId',
  route((req, res) => {
    const seniorId = String(req.query.seniorId ?? '');
    assertCapability(req.user, seniorId, 'manage_circle');
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    if (!senior) throw new HttpError(404, 'Senior not found');
    const riderId = String(req.params.riderId);
    if (!senior.riderIds.includes(riderId)) throw new HttpError(404, 'That rider is not on this care team');
    senior.riderIds = senior.riderIds.filter((item) => item !== riderId);
    audit(req.user, 'circle.rider_remove', 'senior', seniorId, seniorId, riderId);
    res.json({ seniorId, riderId });
  }),
);

/** Marks or unmarks a member as a Priority 2 backup SOS contact. */
familyRouter.post(
  '/members/:userId/backup',
  route((req, res) => {
    const seniorId = String(req.body?.seniorId ?? '');
    assertCapability(req.user, seniorId, 'manage_circle');
    const membership = membershipFor(String(req.params.userId), seniorId);
    if (!membership) throw new HttpError(404, 'That person is not an active member of this circle');
    membership.isBackupSos = Boolean(req.body?.isBackupSos);
    audit(req.user, 'circle.backup_sos', 'membership', membership.id, seniorId, String(membership.isBackupSos));
    res.json({ userId: membership.userId, isBackupSos: membership.isBackupSos });
  }),
);

/** Removes a member from the circle. The primary caregiver cannot be removed this way. */
familyRouter.delete(
  '/members/:userId',
  route((req, res) => {
    const seniorId = String(req.query.seniorId ?? '');
    assertCapability(req.user, seniorId, 'manage_circle');
    const membership = membershipFor(String(req.params.userId), seniorId);
    if (!membership) throw new HttpError(404, 'That person is not an active member of this circle');
    if (membership.userId === req.user!.id) throw new HttpError(409, 'You cannot remove yourself from the circle');
    membership.status = 'revoked';
    audit(req.user, 'circle.remove', 'membership', membership.id, seniorId, membership.circleRole);
    res.json({ removed: membership.userId });
  }),
);
