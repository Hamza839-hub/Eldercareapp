import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import type { ProviderSuggestion } from '@eldercare/shared';
import { db } from '../db.js';
import { HttpError, requiredString, route, timestamp } from '../http.js';
import { store } from '../store.js';
import { requireSeniorId } from '../auth/access.js';
import { assertCapability, audit, can } from '../auth/circle.js';

/**
 * Healthcare provider review queue. A provider (doctor or pharmacist) submits suggestions. Nothing changes the
 * care plan until the primary caregiver approves or rejects the suggestion.
 */
export const providerRouter = Router();

const KINDS: ProviderSuggestion['kind'][] = ['dose_change', 'prescription', 'note'];

providerRouter.get(
  '/suggestions',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.query.seniorId);
    let suggestions: ProviderSuggestion[];
    if (can(req.user, seniorId, 'review_suggestion')) {
      suggestions = db.suggestions.filter((item) => item.seniorId === seniorId);
    } else {
      assertCapability(req.user, seniorId, 'suggest_care');
      suggestions = db.suggestions.filter((item) => item.seniorId === seniorId && item.providerUserId === req.user!.id);
    }
    res.json({ suggestions });
  }),
);

providerRouter.post(
  '/suggestions',
  route((req, res) => {
    const seniorId = requireSeniorId(req.user, req.body?.seniorId);
    assertCapability(req.user, seniorId, 'suggest_care');
    const kind = String(req.body?.kind ?? 'note') as ProviderSuggestion['kind'];
    if (!KINDS.includes(kind)) throw new HttpError(400, 'Choose dose change, prescription or note');
    const detail = requiredString(req.body?.detail, 'Suggestion');
    const suggestion: ProviderSuggestion = {
      id: `sug-${randomBytes(5).toString('hex')}`,
      seniorId,
      providerUserId: req.user!.id,
      kind,
      detail,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    db.suggestions.push(suggestion);
    audit(req.user, 'provider.suggest', 'suggestion', suggestion.id, seniorId, kind);
    res.status(201).json(suggestion);
  }),
);

/** The primary caregiver approves or rejects. Approval is recorded; the care plan itself is still changed by the primary. */
providerRouter.post(
  '/suggestions/:id/decide',
  route((req, res) => {
    const suggestion = db.suggestions.find((item) => item.id === req.params.id);
    if (!suggestion) throw new HttpError(404, 'Suggestion not found');
    assertCapability(req.user, suggestion.seniorId, 'review_suggestion');
    if (suggestion.status !== 'pending') throw new HttpError(409, `This suggestion is already ${suggestion.status}`);
    const decision = String(req.body?.decision ?? '');
    if (decision !== 'approve' && decision !== 'reject') throw new HttpError(400, 'Decision must be approve or reject');
    suggestion.status = decision === 'approve' ? 'approved' : 'rejected';
    suggestion.decidedByUserId = req.user!.id;
    suggestion.decidedAt = new Date().toISOString();
    audit(req.user, `provider.${suggestion.status}`, 'suggestion', suggestion.id, suggestion.seniorId, suggestion.kind);
    store.addFeed({
      seniorId: suggestion.seniorId,
      category: 'medications',
      title: `Provider suggestion ${suggestion.status}`,
      description: `${suggestion.kind.replace('_', ' ')} · ${timestamp()}`,
      actor: req.user!.name,
    });
    res.json(suggestion);
  }),
);
