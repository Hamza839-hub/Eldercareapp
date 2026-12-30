import { Router } from 'express';
import { PERMISSIONS } from '@eldercare/shared';
import { db } from '../db.js';
import { canSeeSenior } from '../auth/access.js';
import { assertCapability, audit, can, membershipFor, resolveRole } from '../auth/circle.js';
import { HttpError, route } from '../http.js';
import { store } from '../store.js';

export const familyRouter = Router();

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
