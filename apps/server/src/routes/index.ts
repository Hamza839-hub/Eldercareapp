import { Router } from 'express';
import { visibleState } from '../auth/access.js';
import { authenticate, requireRole } from '../auth/middleware.js';
import { stripeEnabled, stripeMode } from '../integrations/stripe.js';
import { twilioEnabled } from '../integrations/twilio.js';
import { adminRouter } from './admin.js';
import { adminPeopleRouter } from './adminPeople.js';
import { auditRouter } from './audit.js';
import { providerRouter } from './provider.js';
import { shiftsRouter } from './shifts.js';
import { tripsRouter } from './trips.js';
import { authRouter } from './auth.js';
import { careHubRouter } from './carehub.js';
import { conciergeRouter } from './concierge.js';
import { dispatchRouter } from './dispatch.js';
import { familyRouter } from './family.js';
import { chatRouter } from './chat.js';
import { dmRouter } from './dm.js';
import { syncBookingConnections } from '../chat/links.js';
import { aiRouter } from './ai.js';
import { orderRouter } from './order.js';
import { locationRouter } from './location.js';
import { liveRouter } from './live.js';
import { monitoringRouter } from './monitoring.js';
import { paymentsRouter } from './payments.js';
import { seniorsRouter } from './seniors.js';
import { sosRouter } from './sos.js';
import { vaultRouter } from './vault.js';

export const apiRouter = Router();

/** Public: sign-in, registration and first-run admin setup. */
apiRouter.use('/auth', authRouter);

/** Public: which integrations are live. Shows what the apps can really do; never includes keys. */
apiRouter.get('/system/status', (_req, res) => {
  res.json({
    payments: stripeEnabled() ? (stripeMode() ?? 'unknown') : 'simulated',
    calls: twilioEnabled() ? 'live' : 'simulated',
    emergencyDial: 'device',
  });
});

/**
 * Public: where Stripe Checkout sends the customer afterwards. It only shows a message (nothing from the address is
 * echoed back) and the app confirms the payment itself by asking the server to read the session from Stripe.
 */
apiRouter.get('/payments/return', (req, res) => {
  const paid = req.query.result === 'success';
  res
    .type('html')
    .set('Cache-Control', 'no-store')
    .send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ElderCare payment</title>` +
        `<body style="font-family:system-ui,sans-serif;text-align:center;padding:48px 20px;color:#17293b">` +
        `<h1 style="font-size:26px">${paid ? 'Payment received' : 'Payment not completed'}</h1>` +
        `<p style="font-size:18px;color:#35506a">${paid ? 'You can close this page and return to ElderCare. The request is being approved.' : 'No money was taken. You can close this page and try again in ElderCare.'}</p></body>`,
    );
});

/** Everything below requires a signed-in account. */
apiRouter.use(authenticate);

/** A change that assigns a rider or books a caregiver opens their chats straight away. */
apiRouter.use((req, res, next) => {
  if (req.method !== 'GET') {
    res.on('finish', () => {
      if (res.statusCode < 400) syncBookingConnections();
    });
  }
  next();
});

/** Snapshot for the signed-in account: only the records that account may see. */
apiRouter.get('/bootstrap', (req, res) => {
  res.json(visibleState(req.user!));
});

apiRouter.use('/seniors', seniorsRouter);
apiRouter.use('/family-circles', familyRouter);
apiRouter.use('/chat', chatRouter);
apiRouter.use('/dm', dmRouter);
apiRouter.use('/ai', aiRouter);
apiRouter.use('/ai/order', orderRouter);
apiRouter.use('/care-hub', careHubRouter);
apiRouter.use('/monitoring', monitoringRouter);
apiRouter.use('/vault', vaultRouter);
apiRouter.use('/concierge', conciergeRouter);
apiRouter.use('/location', locationRouter);
apiRouter.use('/live', liveRouter);
apiRouter.use('/dispatch', requireRole('admin', 'rider'), dispatchRouter);
apiRouter.use('/payments', requireRole('admin', 'payer', 'approver', 'senior', 'caregiver'), paymentsRouter);
apiRouter.use('/sos', sosRouter);
apiRouter.use('/shifts', shiftsRouter);
apiRouter.use('/trips', tripsRouter);
apiRouter.use('/provider', providerRouter);
apiRouter.use('/audit', requireRole('admin'), auditRouter);
apiRouter.use('/admin/people', requireRole('admin'), adminPeopleRouter);
apiRouter.use('/admin', requireRole('admin'), adminRouter);
