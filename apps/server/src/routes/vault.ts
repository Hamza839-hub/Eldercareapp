import { Router } from 'express';
import { HttpError, route } from '../http.js';
import { emitFeed } from '../emitter.js';
import { store } from '../store.js';
import { requireSeniorId } from '../auth/access.js';
import { assertCapability, audit } from '../auth/circle.js';

export const vaultRouter = Router();

/** Documents for a senior that have not been revoked. Revoked documents stay in the audit trail, not in lists. */
function activeDocuments(seniorId: string) {
  return store.state.documents.filter((item) => item.seniorId === seniorId && !item.revokedAt);
}

function emergencyCard(seniorId: string) {
  const senior = store.state.seniors.find((item) => item.id === seniorId);
  if (!senior) throw new HttpError(404, 'Senior not found');
  return {
    name: senior.name,
    bloodType: senior.bloodType,
    allergies: senior.allergies,
    conditions: senior.conditions,
    medications: store.state.medications
      .filter((item) => item.seniorId === senior.id && item.lifecycle !== 'completed')
      .map((item) => `${item.name} ${item.strength ?? item.dose}`),
    physician: senior.physician,
    emergencyContacts: senior.emergencyContacts,
  };
}

/** Lists documents. Needs vault_read: primary caregiver, approver and provider. */
vaultRouter.get(
  '/documents',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.query.seniorId);
    assertCapability(req.user, seniorId, 'vault_read');
    audit(req.user, 'vault.list', 'senior', seniorId, seniorId);
    res.json({ documents: activeDocuments(seniorId) });
  }),
);

vaultRouter.post(
  '/upload',
  route((req, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) throw new HttpError(400, 'Document name is required');
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'vault_write');
    const document = {
      id: `doc-${Date.now()}`,
      seniorId,
      name,
      size: req.body?.size ? String(req.body.size) : null,
      addedAt: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      critical: Boolean(req.body?.critical),
      kind: (name.endsWith('.png') || name.endsWith('.jpg') ? 'image' : 'pdf') as 'image' | 'pdf',
    };
    store.state.documents.unshift(document);
    audit(req.user, 'vault.upload', 'document', document.id, seniorId, name);
    res.status(201).json(document);
  }),
);

/** Revokes a document. The record and its audit trail are kept; it disappears from every list. */
function revoke(req: import('express').Request, res: import('express').Response) {
  const document = store.state.documents.find((item) => item.id === req.params.id && !item.revokedAt);
  if (!document) throw new HttpError(404, 'Document not found');
  assertCapability(req.user, document.seniorId, 'vault_write');
  document.revokedAt = new Date().toISOString();
  audit(req.user, 'vault.revoke', 'document', document.id, document.seniorId, document.name);
  res.json({ id: document.id, revokedAt: document.revokedAt });
}

vaultRouter.post('/documents/:id/revoke', route(revoke));
vaultRouter.delete('/documents/:id', route(revoke));

/**
 * Break-glass: an active caregiver in an emergency reads the medical ID and critical documents.
 * Every access is audited, and the primary caregiver gets a safety alert in the feed.
 */
vaultRouter.get(
  '/break-glass',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.query.seniorId);
    assertCapability(req.user, seniorId, 'break_glass');
    const card = emergencyCard(seniorId);
    const critical = activeDocuments(seniorId).filter((item) => item.critical);
    audit(req.user, 'vault.break_glass', 'senior', seniorId, seniorId, `${critical.length} critical documents`);
    const senior = store.state.seniors.find((item) => item.id === seniorId);
    const title = `Break-glass access by ${req.user!.name}`;
    store.addFeed({
      seniorId,
      category: 'safety',
      title,
      description: `Emergency medical ID opened for ${senior?.name ?? 'the senior'}. Review the audit log.`,
      actor: req.user!.name,
    });
    emitFeed({ seniorId, category: 'safety', title });
    res.json({ card, criticalDocuments: critical });
  }),
);

/** Offline emergency card cache for the senior and primary caregiver. Caregivers use break-glass instead. */
vaultRouter.get(
  '/er-card',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.query.seniorId);
    assertCapability(req.user, seniorId, 'view_phi');
    audit(req.user, 'vault.er_card', 'senior', seniorId, seniorId);
    res.json({ cacheKey: 'er_card_offline_payload', payload: emergencyCard(seniorId), encrypted: false });
  }),
);
