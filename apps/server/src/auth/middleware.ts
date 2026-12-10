import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@eldercare/shared';
import { db, type AccountRecord } from '../db.js';
import { HttpError } from '../http.js';
import { verifyToken } from './token.js';

/** Who is calling, resolved from the signed token and the account stored on the server. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Senior profiles this account can see. */
  seniorIds: string[];
  /** First linked senior, for parent accounts. */
  seniorId?: string;
  riderId?: string;
  account: AccountRecord;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: SessionUser;
  }
}

export function bearerToken(header: string | undefined): string | null {
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

/** Resolves a token to a session. Returns null when the token is invalid, expired or the account is gone. */
export function sessionFromToken(token: string | null): SessionUser | null {
  const payload = token ? verifyToken(token) : null;
  if (!payload) return null;
  const account = db.accounts.find((item) => item.id === payload.sub);
  if (!account || account.disabled) return null;
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    seniorIds: account.seniorIds,
    seniorId: account.seniorIds[0],
    riderId: account.riderId,
    account,
  };
}

/** Requires a valid session. */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const session = sessionFromToken(bearerToken(req.header('authorization')));
  if (!session) return next(new HttpError(401, 'Sign in to continue'));
  req.user = session;
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Sign in to continue'));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'Your account cannot perform this action'));
    next();
  };
}

/** The session shape for an account that has just signed in or was just created. */
export function sessionUserOf(account: AccountRecord): SessionUser {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    seniorIds: account.seniorIds,
    seniorId: account.seniorIds[0],
    riderId: account.riderId,
    account,
  };
}
