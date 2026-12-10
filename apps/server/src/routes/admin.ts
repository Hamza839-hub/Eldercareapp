import { Router } from 'express';
import { HttpError, requiredString, route } from '../http.js';
import { store } from '../store.js';
import { db } from '../db.js';
import { validateEmail } from '../auth/accounts.js';
import { sendEmail, smtpSummary } from '../integrations/email.js';
import { audit } from '../auth/circle.js';

export const adminRouter = Router();

/** Single call used by the web portals and mobile apps to hydrate local state. */
adminRouter.get(
  '/bootstrap',
  route((_req, res) => {
    res.json(store.snapshot());
  }),
);

adminRouter.get(
  '/users',
  route((_req, res) => {
    res.json({
      users: db.accounts.map((account) => ({
        id: account.id,
        name: account.name,
        email: account.email,
        role: account.role,
        createdAt: account.createdAt,
      })),
    });
  }),
);

/** Email settings for the admin console. The password is never returned. */
adminRouter.get(
  '/email-status',
  route((_req, res) => {
    res.json(smtpSummary());
  }),
);

/** Sends a test email to check the SMTP settings. */
adminRouter.post(
  '/email-test',
  route(async (req, res) => {
    const to = validateEmail(requiredString(req.body?.to, 'Email'));
    await sendEmail({
      to,
      subject: 'ElderCare email test',
      text: 'This is a test message from ElderCare. If you received it, email is set up correctly.',
    });
    res.json({ sent: true, to });
  }),
);

const setClearance = route((req, res) => {
    const rider = store.state.riders.find((item) => item.id === req.params.id);
    if (!rider) throw new HttpError(404, 'Rider not found');
    const limit = Number(req.body?.limit ?? rider.clearanceLimit);
    const status = String(req.body?.status ?? rider.clearanceStatus);
    if (!Number.isFinite(limit) || limit < 0) throw new HttpError(400, 'Invalid cash float limit');
    if (!['cleared', 'pending', 'revoked'].includes(status)) throw new HttpError(400, 'Invalid clearance status');
    rider.clearanceLimit = limit;
    rider.clearanceStatus = status as typeof rider.clearanceStatus;
    audit(req.user, 'admin.rider_clearance', 'rider', rider.id, undefined, `${status} · float ${limit}`);
    res.json(rider);
  });

/** The admin console sends POST; PATCH stays for older callers. */
adminRouter.post('/riders/:id/clearance', setClearance);
adminRouter.patch('/riders/:id/clearance', setClearance);

adminRouter.get(
  '/metrics',
  route((_req, res) => {
    const { requests, riders, incidents, seniors } = store.state;
    res.json({
      activeJobs: requests.filter((item) => ['RIDER_ASSIGNED', 'FULFILLMENT_IN_PROGRESS'].includes(item.status)).length,
      pendingApprovals: requests.filter((item) => item.status === 'DRAFT_PENDING_APPROVAL').length,
      onlineRiders: riders.filter((item) => item.status !== 'offline').length,
      activeSos: incidents.filter((item) =>
        ['ACTIVE_SOS_TRIGGERED', 'ESCALATED_SOS_ALARM', 'FIELD_CHECK_IN_PROGRESS'].includes(item.status),
      ).length,
      monitoredSeniors: seniors.length,
    });
  }),
);

/** Sets the riders on a senior's care team. Those riders then see the profile and its live location. */
adminRouter.put(
  '/seniors/:id/riders',
  route((req, res) => {
    const senior = db.state.seniors.find((item) => item.id === String(req.params.id));
    if (!senior) throw new HttpError(404, 'Senior not found');
    if (!Array.isArray(req.body?.riderIds)) throw new HttpError(400, 'Send riderIds as a list');
    const riderIds = [...new Set((req.body.riderIds as unknown[]).map((item) => String(item)))];
    for (const riderId of riderIds) {
      if (!db.state.riders.some((rider) => rider.id === riderId)) throw new HttpError(404, `Rider ${riderId} not found`);
    }
    senior.riderIds = riderIds;
    res.json({ seniorId: senior.id, riderIds: senior.riderIds });
  }),
);

/** Estimated price per concierge service type, in dollars. Requests cannot be created for a type without a price. */
adminRouter.get(
  '/service-prices',
  route((_req, res) => {
    res.json({ prices: db.servicePrices });
  }),
);

adminRouter.put(
  '/service-prices',
  route((req, res) => {
    const body = req.body?.prices;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Send prices as an object of service type to amount');
    const allowed = ['errand', 'grocery', 'bill', 'ride'];
    for (const [type, amount] of Object.entries(body)) {
      if (!allowed.includes(type)) throw new HttpError(400, `Unknown service type: ${type}`);
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) throw new HttpError(400, `Price for ${type} must be a number of 0 or more`);
    }
    db.servicePrices = { ...db.servicePrices, ...(body as Record<string, number>) };
    res.json({ prices: db.servicePrices });
  }),
);
