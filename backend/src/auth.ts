import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';

/**
 * Login for the API.
 *
 * Two shared passwords, both set on the server:
 *   STATION_PASSWORD  crews: read, submit and validate reports
 *   ADMIN_PASSWORD    staff: passes this check for every other method. Optional.
 *                     Since the form began sharing the archive's database, the routes behind
 *                     this check refuse every change and delete themselves (routes/responses.ts),
 *                     so the admin password no longer unlocks anything.
 *
 * Logging in returns a signed token that lasts 12 hours. The signing key is made when the
 * server starts, so a restart (or a password change, which needs one) ends every session.
 */

export type Role = 'crew' | 'admin';

const SESSION_MS = 12 * 60 * 60 * 1000;
const MIN_LENGTH = 12;
// Published in this repository's history, so it can never be used again.
const PUBLISHED_PASSWORD = 'hanksville';

export interface AuthOptions {
  stationPassword?: string;
  adminPassword?: string;
  now?: () => number;
}

const digest = (s: string) => crypto.createHash('sha256').update(s).digest();
const same = (a: string, b: string) => crypto.timingSafeEqual(digest(a), digest(b));

function checkPassword(name: string, value: string): void {
  if (value.length < MIN_LENGTH) throw new Error(`${name} must be at least ${MIN_LENGTH} characters`);
  if (value.toLowerCase().includes(PUBLISHED_PASSWORD)) throw new Error(`${name} must not contain the old published password`);
}

export function createAuth(options: AuthOptions) {
  const { stationPassword, adminPassword, now = Date.now } = options;
  if (!stationPassword) throw new Error('STATION_PASSWORD is not set');
  checkPassword('STATION_PASSWORD', stationPassword);
  if (adminPassword) {
    checkPassword('ADMIN_PASSWORD', adminPassword);
    if (adminPassword === stationPassword) throw new Error('ADMIN_PASSWORD must differ from STATION_PASSWORD');
  }

  const key = crypto.randomBytes(32);
  const sign = (body: string) => crypto.createHmac('sha256', key).update(body).digest('base64url');

  function issue(role: Role): { token: string; expiresAt: number } {
    const expiresAt = now() + SESSION_MS;
    const body = `${role}.${expiresAt}`;
    return { token: `${body}.${sign(body)}`, expiresAt };
  }

  function verify(token: string): Role | null {
    const [role, expiresAt, signature, ...rest] = token.split('.');
    if (!signature || rest.length || !same(signature, sign(`${role}.${expiresAt}`))) return null;
    return Number(expiresAt) > now() ? (role as Role) : null;
  }

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true, // a whole crew can share one address
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many attempts. Try again in 15 minutes.' },
  });

  const login = [
    limiter,
    express.json({ limit: '1kb' }),
    (req: Request, res: Response) => {
      const password = req.body?.password;
      const role: Role | null = typeof password !== 'string' ? null
        : adminPassword && same(password, adminPassword) ? 'admin'
        : same(password, stationPassword) ? 'crew' : null;
      if (!role) return res.status(401).json({ success: false, message: 'Incorrect password' });
      res.json({ success: true, role, ...issue(role) });
    },
  ];

  /** Mount on /api, after login. Anything not listed for crews needs the admin password. */
  function requireLogin(req: Request, res: Response, next: NextFunction) {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    const role = scheme === 'Bearer' && token ? verify(token) : null;
    if (!role) {
      return res.status(401).json({
        success: false,
        message: 'Please log in again. Nothing you have typed has been lost.',
      });
    }
    const read = req.method === 'GET' || req.method === 'HEAD';
    const submit = req.method === 'POST' && /^\/(reports|validate)(\/|$)/i.test(req.path);
    if (role !== 'admin' && !read && !submit) {
      return res.status(403).json({ success: false, message: 'This action needs the admin password' });
    }
    next();
  }

  return { login, requireLogin };
}
