import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { PERMISSIONS, type Role } from '@eldercare/shared';
import { db, type AccountRecord, type PendingSignup } from '../db.js';
import { createAccount, findAccountByEmail, hasAdmin, hashPassword, insertAccount, validateEmail, validatePassword, verifyPassword } from '../auth/accounts.js';
import { authenticate } from '../auth/middleware.js';
import { formatCode, generateCode, hashCode, isExpired, MAX_FAILED_ATTEMPTS, normaliseCode, SIGNUP_CODE_MINUTES } from '../auth/onboarding.js';
import { assertNotLimited, noteFailure } from '../auth/attemptLimit.js';
import { issueToken, verifyToken } from '../auth/token.js';
import { sendEmail, smtpConfigured } from '../integrations/email.js';
import { HttpError, requiredString, route, timestamp } from '../http.js';
import { store } from '../store.js';
import { activeInvite, createSeniorProfile } from './seniors.js';
import { accountRoleFor, circlesFor, redeemCircleInvite } from '../auth/circle.js';
import { sessionUserOf } from '../auth/middleware.js';

export const authRouter = Router();

/** How long the sign-up token stays valid: the code's lifetime plus a little time to type it. */
const SIGNUP_TOKEN_SECONDS = (SIGNUP_CODE_MINUTES + 5) * 60;
const SIGNUP_PREFIX = 'sig:';

function permissionsFor(role: Role) {
  return PERMISSIONS.filter((item) =>
    role === 'admin' || role === 'senior' || role === 'rider' ? true : item[role],
  ).map((item) => item.key);
}

function publicUser(account: AccountRecord) {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    seniorIds: account.seniorIds,
    riderId: account.riderId,
    photo: account.photo,
  };
}

function sessionFor(account: AccountRecord) {
  return {
    token: issueToken(account.id),
    user: publicUser(account),
    permissions: permissionsFor(account.role),
    circles: circlesFor(sessionUserOf(account)),
  };
}

/** Whether the web console still needs its first admin. */
authRouter.get(
  '/setup-status',
  route((_req, res) => {
    res.json({ adminExists: hasAdmin() });
  }),
);

/** First-run only: creates the first administrator. Refused once any admin exists. */
authRouter.post(
  '/setup-admin',
  route((req, res) => {
    if (hasAdmin()) throw new HttpError(409, 'An administrator already exists. Ask them to create your account.');
    const name = requiredString(req.body?.name, 'Name');
    const email = validateEmail(requiredString(req.body?.email, 'Email'));
    const password = requiredString(req.body?.password, 'Password');
    const account = createAccount({ name, email, password, role: 'admin' });
    res.status(201).json(sessionFor(account));
  }),
);

/** Sign in with the account's own email and password. The role comes from the account. */
authRouter.post(
  '/login',
  route((req, res) => {
    const email = requiredString(req.body?.email, 'Email');
    const password = requiredString(req.body?.password, 'Password');
    const address = req.ip ?? 'unknown';
    assertNotLimited(address);
    const account = findAccountByEmail(email);
    if (!account || !verifyPassword(password, account.passwordHash)) {
      noteFailure(address);
      throw new HttpError(401, 'Email or password is not right');
    }
    if (account.disabled) throw new HttpError(403, 'This account is suspended. Contact an administrator.');
    res.json(sessionFor(account));
  }),
);

/**
 * Step 1 of sign-up: the person enters their own details. Everything is checked first, then a one-time code is
 * emailed to the address they typed. No account exists until that code is confirmed.
 * Administrator accounts are not offered here; the first administrator is created on the web console.
 */
authRouter.post(
  '/signup',
  route(async (req, res) => {
    const accountType = String(req.body?.accountType ?? '');
    if (!['caregiver', 'parent', 'rider'].includes(accountType)) {
      throw new HttpError(400, 'Choose caregiver or family, parent or senior, or rider');
    }
    const name = requiredString(req.body?.fullName ?? req.body?.name, 'Full name');
    const email = validateEmail(requiredString(req.body?.email, 'Email'));
    const password = requiredString(req.body?.password, 'Password');
    validatePassword(password);
    if (req.body?.acceptTerms !== true) throw new HttpError(400, 'Please accept the terms to continue');
    if (findAccountByEmail(email)) throw new HttpError(409, 'An account with this email already exists');

    const phone = String(req.body?.phone ?? '').trim();
    if (phone && !/^\+?[0-9 ()\-]{7,20}$/.test(phone)) throw new HttpError(400, 'Enter a valid phone number');
    if (accountType === 'rider' && !phone) throw new HttpError(400, 'Riders need a phone number the dispatch team can reach');

    const inviteCode = String(req.body?.inviteCode ?? '').trim();
    if (inviteCode && accountType !== 'rider') {
      const invite = activeInvite(inviteCode);
      if (!invite) throw new HttpError(400, 'This invite code is not valid or has expired');
      if (accountType === 'parent' && invite.role !== 'parent') {
        throw new HttpError(400, 'This code is for a family member or caregiver, not a senior login');
      }
      if (accountType === 'caregiver' && invite.role !== 'caregiver') {
        throw new HttpError(400, 'This code is for a senior login. Choose Parent or senior to use it');
      }
    }

    if (!smtpConfigured()) {
      throw new HttpError(503, 'Sign-up by email is not set up yet. Ask your administrator to add the email settings.');
    }

    const code = generateCode();
    const now = Date.now();
    const record: PendingSignup = {
      id: `sig-${randomBytes(5).toString('hex')}`,
      codeHash: hashCode(code),
      email,
      accountType: accountType as PendingSignup['accountType'],
      name,
      passwordHash: hashPassword(password),
      phone,
      dateOfBirth: req.body?.dateOfBirth ? String(req.body.dateOfBirth) : undefined,
      inviteCode: inviteCode || undefined,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SIGNUP_CODE_MINUTES * 60 * 1000).toISOString(),
      failedAttempts: 0,
      status: 'active',
    };

    // Only the newest code for an address works, so starting again replaces the earlier sign-up.
    db.pendingSignups = db.pendingSignups.filter((item) => item.email !== email);
    db.pendingSignups.push(record);
    try {
      await sendEmail({
        to: email,
        subject: 'Your ElderCare verification code',
        text: [
          `Hello ${name},`,
          '',
          `Your ElderCare verification code is: ${formatCode(code)}`,
          `It expires in ${SIGNUP_CODE_MINUTES} minutes and works once.`,
          '',
          'Enter it in the app to finish creating your account.',
          '',
          'If you did not try to create an account, you can ignore this email.',
        ].join('\n'),
      });
    } catch (error) {
      db.pendingSignups = db.pendingSignups.filter((item) => item.id !== record.id);
      throw error;
    }

    const token = issueToken(`${SIGNUP_PREFIX}${record.id}`, SIGNUP_TOKEN_SECONDS);
    res.status(201).json({ signupToken: token, email, expiresAt: record.expiresAt });
  }),
);

/** Looks up the sign-up behind a token. Only tokens from /auth/signup are accepted. */
function pendingFromToken(token: string | undefined): PendingSignup {
  const payload = token ? verifyToken(token) : null;
  if (!payload || !payload.sub.startsWith(SIGNUP_PREFIX)) {
    throw new HttpError(401, 'Your sign-up has expired. Start again.');
  }
  const record = db.pendingSignups.find((item) => item.id === payload.sub.slice(SIGNUP_PREFIX.length));
  if (!record || record.status !== 'active') throw new HttpError(400, 'This sign-up is no longer valid. Start again.');
  if (isExpired(record)) throw new HttpError(400, 'This code has expired. Start again to get a new one.');
  return record;
}

/** Creates the account from the details the person entered in step 1. */
function createAccountFromSignup(record: PendingSignup): AccountRecord {
  const { name, email, passwordHash } = record;
  if (record.accountType === 'caregiver') {
    const invite = record.inviteCode ? activeInvite(record.inviteCode) : undefined;
    if (record.inviteCode && !invite) throw new HttpError(400, 'This invite code has expired. Start again.');
    const account = insertAccount({ name, email, passwordHash, role: invite ? accountRoleFor(invite.circleRole ?? 'family') : 'payer' });
    if (invite) redeemCircleInvite(invite, account.id);
    return account;
  }
  if (record.accountType === 'parent') {
    const invite = record.inviteCode ? activeInvite(record.inviteCode) : undefined;
    if (record.inviteCode && !invite) {
      throw new HttpError(400, 'This family invite code has expired. Start again and leave it empty to get your own profile.');
    }
    const seniorId = invite ? invite.seniorId : createSeniorProfile({ name, relation: 'Senior', dateOfBirth: record.dateOfBirth }).id;
    const account = insertAccount({ name, email, passwordHash, role: 'senior', seniorIds: [seniorId] });
    if (invite) invite.usedBy = account.id;
    return account;
  }

  const riderId = `rider-${db.state.riders.length + 1}-${Date.now().toString(36)}`;
  const account = insertAccount({ name, email, passwordHash, role: 'rider', riderId });
  db.state.riders.push({
    id: riderId,
    name,
    initials: name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0]!.toUpperCase())
      .slice(0, 2)
      .join(''),
    phone: record.phone,
    status: 'offline',
    clearanceLimit: 0,
    clearanceStatus: 'pending',
    rating: 0,
    jobsCompleted: 0,
    lat: 0,
    lng: 0,
  });
  store.addFeed({
    seniorId: '',
    category: 'rider',
    title: `New rider joined: ${name}`,
    description: `Verified by email · waiting for clearance · ${timestamp()}`,
    actor: 'Sign-up',
  });
  return account;
}

/**
 * Step 2 of sign-up: the person types the code from their email. A correct code creates the account and signs them in.
 * Wrong codes are counted; after five, the sign-up is locked. Failed attempts are also limited per device.
 */
authRouter.post(
  '/signup/verify',
  route((req, res) => {
    const record = pendingFromToken(req.body?.signupToken ? String(req.body.signupToken) : undefined);
    const address = req.ip ?? 'unknown';
    assertNotLimited(address);
    const code = requiredString(req.body?.code, 'Code');
    if (normaliseCode(code).length !== 8 || hashCode(code) !== record.codeHash) {
      noteFailure(address);
      record.failedAttempts += 1;
      if (record.failedAttempts >= MAX_FAILED_ATTEMPTS) record.status = 'locked';
      throw new HttpError(
        400,
        record.status === 'locked' ? 'Too many wrong codes. Start sign-up again.' : 'That code is not right. Check your email and try again.',
      );
    }

    const discard = () => {
      db.pendingSignups = db.pendingSignups.filter((item) => item.id !== record.id);
    };
    if (findAccountByEmail(record.email)) {
      discard();
      throw new HttpError(409, 'An account with this email already exists');
    }
    const account = createAccountFromSignup(record);
    discard();
    res.status(201).json(sessionFor(account));
  }),
);

const MAX_PHOTO_CHARS = 400_000;

/**
 * Sets or removes the signed-in person's profile picture. The picture is a small image the app has already
 * shrunk; it is also copied onto the senior or rider record this login acts as, so everyone who sees that
 * profile sees the picture.
 */
authRouter.put(
  '/me/photo',
  authenticate,
  route((req, res) => {
    const account = req.user!.account;
    const raw = req.body?.photo;
    let photo: string | undefined;
    if (raw !== null && raw !== undefined && raw !== '') {
      if (typeof raw !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
        throw new HttpError(400, 'Choose a JPG, PNG or WebP picture');
      }
      if (raw.length > MAX_PHOTO_CHARS) throw new HttpError(413, 'That picture is too large. Choose a smaller one.');
      photo = raw;
    }
    account.photo = photo;
    if (account.role === 'senior') {
      for (const id of account.seniorIds) {
        const senior = db.state.seniors.find((item) => item.id === id);
        if (senior) senior.photo = photo;
      }
    }
    if (account.riderId) {
      const rider = db.state.riders.find((item) => item.id === account.riderId);
      if (rider) rider.photo = photo;
    }
    res.json({ user: publicUser(account) });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  route((req, res) => {
    res.json({
      user: publicUser(req.user!.account),
      permissions: permissionsFor(req.user!.role),
      circles: circlesFor(req.user!),
    });
  }),
);
