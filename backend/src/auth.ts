import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';

/**
 * Login check for the API.
 *
 * Two shared passwords, both set in the environment and never in code:
 *   STATION_PASSWORD  crews: file reports, read reports filed through this form
 *   ADMIN_PASSWORD    optional: also delete form reports and edit crews, members and equipment
 *   SESSION_SECRET    signs the session token, at least 32 characters
 *
 * A successful login returns a signed token. Every other /api route needs it in an
 * "Authorization: Bearer <token>" header.
 */

export type Role = 'crew' | 'admin';

const SESSION_DAYS = 14;
const MAX_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

function setting(name: string): string {
  return (process.env[name] || '').trim();
}

/** Stops the server from starting without a login configured. */
export function assertAuthConfigured(): void {
  if (setting('STATION_PASSWORD').length < 8) {
    throw new Error('STATION_PASSWORD must be set to at least 8 characters');
  }
  if (setting('SESSION_SECRET').length < 32) {
    throw new Error('SESSION_SECRET must be set to at least 32 characters');
  }
  const admin = setting('ADMIN_PASSWORD');
  if (admin && (admin.length < 12 || admin === setting('STATION_PASSWORD'))) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters and differ from STATION_PASSWORD');
  }
}

function sign(payload: string): string {
  return crypto.createHmac('sha256', setting('SESSION_SECRET')).update(payload).digest('base64url');
}

function same(a: string, b: string): boolean {
  // Compare digests so the comparison takes the same time whatever the lengths.
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
}

function issueToken(role: Role): { token: string; expiresAt: string } {
  const exp = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ role, exp })).toString('base64url');
  return { token: `${payload}.${sign(payload)}`, expiresAt: new Date(exp).toISOString() };
}

function readToken(token: string): Role | null {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  if (!same(signature, sign(payload))) return null;
  try {
    const { role, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof exp !== 'number' || exp < Date.now()) return null;
    return role === 'crew' || role === 'admin' ? role : null;
  } catch {
    return null;
  }
}

const attempts = new Map<string, { count: number; resetAt: number }>();

function tooManyAttempts(ip: string): boolean {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt < now) {
    attempts.set(ip, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
    if (attempts.size > 10000) {
      for (const [key, value] of attempts) if (value.resetAt < now) attempts.delete(key);
    }
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_ATTEMPTS;
}

export function login(req: Request, res: Response): void {
  const ip = req.ip || 'unknown';
  if (tooManyAttempts(ip)) {
    res.status(429).json({ success: false, message: 'Too many attempts. Try again in 15 minutes.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const admin = setting('ADMIN_PASSWORD');
  let role: Role | null = null;
  if (admin && same(password, admin)) role = 'admin';
  else if (same(password, setting('STATION_PASSWORD'))) role = 'crew';

  if (!role) {
    res.status(401).json({ success: false, message: 'Incorrect password' });
    return;
  }
  attempts.delete(ip);
  res.json({ success: true, role, ...issueToken(role) });
}

export function requireLogin(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const role = header.startsWith('Bearer ') ? readToken(header.slice(7)) : null;
  if (!role) {
    res.status(401).json({ success: false, message: 'Sign in to continue' });
    return;
  }
  res.locals.role = role;
  next();
}

export function requireAdmin(_req: Request, res: Response, next: NextFunction): void {
  if (res.locals.role !== 'admin') {
    res.status(403).json({ success: false, message: 'Administrator sign-in required' });
    return;
  }
  next();
}

/** Reading is open to any signed-in user. Anything that changes data needs an administrator. */
export function adminForChanges(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  requireAdmin(req, res, next);
}
