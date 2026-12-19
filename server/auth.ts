import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { db, nowIso, uuid } from './db.ts';

function resolveSessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) {
    return fromEnv;
  }
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const secretFile = path.join(dataDir, '.session-secret');
  if (fs.existsSync(secretFile)) {
    const stored = fs.readFileSync(secretFile, 'utf8').trim();
    if (stored.length >= 32) return stored;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  if (process.env.NODE_ENV === 'production') {
    console.warn('[SECURITY] SESSION_SECRET non défini dans les variables d’environnement ; un secret aléatoire local a été généré.');
  }
  return generated;
}

const SESSION_SECRET = resolveSessionSecret();
const COOKIE_NAME = 'ivoirefret_session';

export interface AuthUser {
  id: string;
  company_id: string;
  email: string;
  phone: string;
  first_name: string;
  last_name: string;
  account_type: 'INTERNAL' | 'CUSTOMER' | 'PARTNER';
  partner_id: string | null;
  customer_id: string | null;
  token_version: number;
  roles: string[];
  permissions: string[];
  allowed_menus: string[];
  agency_ids: string[];
  default_agency_id: string | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  authRevokedReason?: string;
}

function signToken(payload: object): string {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

function verifyToken(token: string): { userId: string; tv?: number; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(b64).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (!data.userId || !data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const pair of raw.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

export function computeUserEffectiveMenus(userId: string): string[] {
  const allMenus = db.prepare(`
    SELECT menu_key FROM app_menus WHERE is_active = 1 ORDER BY sort_order ASC
  `).all() as { menu_key: string }[];

  const roleMenus = new Set(
    (
      db.prepare(`
        SELECT DISTINCT rm.menu_key
        FROM role_menus rm
        JOIN user_roles ur ON ur.role_id = rm.role_id
        JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = ? AND r.is_active = 1
      `).all(userId) as { menu_key: string }[]
    ).map(m => m.menu_key)
  );

  const overrides = db.prepare(`
    SELECT menu_key, is_allowed FROM user_menu_overrides WHERE user_id = ?
  `).all(userId) as { menu_key: string; is_allowed: number }[];

  for (const ov of overrides) {
    if (ov.is_allowed === 1) {
      roleMenus.add(ov.menu_key);
    } else {
      roleMenus.delete(ov.menu_key);
    }
  }

  return allMenus.map(m => m.menu_key).filter(k => roleMenus.has(k));
}

export function loadAuthUser(userId: string): AuthUser | null {
  const row = db.prepare(`
    SELECT id, company_id, email, phone, first_name, last_name, account_type, partner_id, customer_id, is_active, token_version
    FROM users WHERE id = ?
  `).get(userId) as
    | (Omit<AuthUser, 'roles' | 'permissions' | 'allowed_menus' | 'agency_ids' | 'default_agency_id'> & { is_active: number })
    | undefined;

  if (!row || !row.is_active) return null;

  const roles = (
    db.prepare(`
      SELECT r.code FROM roles r
      JOIN user_roles ur ON ur.role_id = r.id
      WHERE ur.user_id = ? AND r.is_active = 1
    `).all(userId) as { code: string }[]
  ).map(r => r.code);

  const permissions = (
    db.prepare(`
      SELECT DISTINCT p.code FROM permissions p
      JOIN role_permissions rp ON rp.permission_id = p.id
      JOIN user_roles ur ON ur.role_id = rp.role_id
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ? AND r.is_active = 1
    `).all(userId) as { code: string }[]
  ).map(p => p.code);

  const agencies = db.prepare(`
    SELECT agency_id, is_default FROM user_agencies WHERE user_id = ?
  `).all(userId) as { agency_id: string; is_default: number }[];

  const allowed_menus = computeUserEffectiveMenus(userId);

  return {
    id: row.id,
    company_id: row.company_id,
    email: row.email,
    phone: row.phone,
    first_name: row.first_name,
    last_name: row.last_name,
    account_type: row.account_type,
    partner_id: row.partner_id,
    customer_id: row.customer_id,
    token_version: row.token_version ?? 1,
    roles,
    permissions,
    allowed_menus,
    agency_ids: agencies.map(a => a.agency_id),
    default_agency_id: agencies.find(a => a.is_default === 1)?.agency_id || agencies[0]?.agency_id || null,
  };
}

export function createSessionToken(userId: string, tokenVersion = 1): string {
  return signToken({ userId, tv: tokenVersion, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 });
}

function isHttpsRequest(req?: Request): boolean {
  if (!req) return false;
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') return proto.split(',')[0].trim() === 'https';
  return false;
}

export function setSessionCookie(res: Response, userId: string, tokenVersion = 1, req?: Request): string {
  const token = createSessionToken(userId, tokenVersion);
  const secure = isHttpsRequest(req);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
  return token;
}

export function clearSessionCookie(res: Response, req?: Request): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(COOKIE_NAME, {
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
  });
}

export function attachAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : null;

  const cookies = parseCookies(req);
  const cookieToken = cookies[COOKIE_NAME] || null;
  const token = bearerToken || cookieToken;

  if (token) {
    const parsed = verifyToken(token);
    if (parsed) {
      const statusRow = db.prepare(
        'SELECT id, is_active, token_version, force_logout_reason FROM users WHERE id = ?'
      ).get(parsed.userId) as { id: string; is_active: number; token_version: number; force_logout_reason: string | null } | undefined;

      if (!statusRow || statusRow.is_active !== 1 || (parsed.tv ?? 1) !== statusRow.token_version) {
        clearSessionCookie(res, req);
        req.authRevokedReason =
          statusRow?.force_logout_reason ||
          (statusRow?.is_active === 0
            ? 'Votre compte a été désactivé car vous ne faites plus partie des effectifs actifs.'
            : 'Votre session a été fermée à distance par un administrateur.');
      } else {
        const user = loadAuthUser(parsed.userId);
        if (user) {
          req.user = user;
        }
      }
    } else if (cookieToken && !bearerToken) {
      clearSessionCookie(res, req);
    }
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      error: req.authRevokedReason || 'Authentification requise.',
      revoked: Boolean(req.authRevokedReason),
    });
    return;
  }
  next();
}

export function requirePermission(perm: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        error: req.authRevokedReason || 'Authentification requise.',
        revoked: Boolean(req.authRevokedReason),
      });
      return;
    }
    if (req.user.roles.includes('ADMIN') || req.user.permissions.includes(perm)) {
      next();
      return;
    }
    res.status(403).json({ error: `Permission insuffisante (${perm}).` });
  };
}

export function isAdmin(user: AuthUser): boolean {
  return user.roles.includes('ADMIN');
}

export function writeAuditLog(params: {
  companyId: string;
  user?: AuthUser | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldValues?: unknown;
  newValues?: unknown;
  ipAddress?: string;
}): void {
  db.prepare(`
    INSERT INTO audit_logs (id, company_id, user_id, user_name, action, entity_type, entity_id, old_values_json, new_values_json, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    uuid(),
    params.companyId,
    params.user?.id || null,
    params.user ? `${params.user.first_name} ${params.user.last_name}` : 'Système',
    params.action,
    params.entityType,
    params.entityId || null,
    params.oldValues ? JSON.stringify(params.oldValues) : null,
    params.newValues ? JSON.stringify(params.newValues) : null,
    params.ipAddress || '127.0.0.1',
    nowIso()
  );
}
