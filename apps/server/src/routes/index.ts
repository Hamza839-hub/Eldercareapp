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

/** Everything below requires a signed-in account. */
apiRouter.use(authenticate);

/** Snapshot for the signed-in account: only the records that account may see. */
apiRouter.get('/bootstrap', (req, res) => {
  res.json(visibleState(req.user!));
});

apiRouter.use('/seniors', seniorsRouter);
apiRouter.use('/family-circles', familyRouter);
apiRouter.use('/chat', chatRouter);
apiRouter.use('/dm', dmRouter);
apiRouter.use('/care-hub', careHubRouter);
apiRouter.use('/monitoring', monitoringRouter);
apiRouter.use('/vault', vaultRouter);
apiRouter.use('/concierge', conciergeRouter);
apiRouter.use('/location', locationRouter);
apiRouter.use('/live', liveRouter);
apiRouter.use('/dispatch', requireRole('admin', 'rider'), dispatchRouter);
apiRouter.use('/payments', requireRole('admin', 'payer', 'approver'), paymentsRouter);
apiRouter.use('/sos', sosRouter);
apiRouter.use('/shifts', shiftsRouter);
apiRouter.use('/trips', tripsRouter);
apiRouter.use('/provider', providerRouter);
apiRouter.use('/audit', requireRole('admin'), auditRouter);
apiRouter.use('/admin/people', requireRole('admin'), adminPeopleRouter);
apiRouter.use('/admin', requireRole('admin'), adminRouter);
