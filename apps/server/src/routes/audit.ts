import { Router } from 'express';
import { db } from '../db.js';
import { route } from '../http.js';

/** Read-only view of the audit trail. There are no routes that edit or delete entries. */
export const auditRouter = Router();

auditRouter.get(
  '/',
  route((req, res) => {
    const seniorId = req.query.seniorId ? String(req.query.seniorId) : null;
    const entries = db.audit
      .filter((item) => !seniorId || item.seniorId === seniorId)
      .slice(-500)
      .reverse();
    res.json({ entries, total: db.audit.length });
  }),
);
