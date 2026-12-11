import type { NextFunction, Request, Response } from 'express';
import { count, eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifyStaffToken } from '../lib/security.ts';
import { db } from '../db/index.ts';
import { users, type UserPermissions, type UserRole } from '../db/schema.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string | null;
  name: string;
  email: string;
  role: UserRole;
  permissions: UserPermissions;
  dentistId: number | null;
  active: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

const INITIAL_ADMIN_EMAIL = 'yurimikael27@gmail.com';

export function resolveEffectivePermissions(
  role: UserRole,
  custom: UserPermissions = {}
): Required<UserPermissions> {
  if (role === 'admin') {
    return {
      viewFinancials: true,
      editFinancials: true,
      viewReports: true,
      manageSettings: true,
    };
  }
  if (role === 'recepcao') {
    return {
      viewFinancials: custom.viewFinancials ?? true,
      editFinancials: custom.editFinancials ?? true,
      viewReports: custom.viewReports ?? false,
      manageSettings: custom.manageSettings ?? false,
    };
  }
  return {
    viewFinancials: false,
    editFinancials: false,
    viewReports: false,
    manageSettings: false,
  };
}

async function resolveFirebaseUser(
  uid: string,
  email: string,
  name: string
): Promise<AuthenticatedUser | null> {
  const normalizedEmail = email.trim().toLowerCase();

  const existingByUid = await db
    .select()
    .from(users)
    .where(eq(users.uid, uid))
    .limit(1);

  if (existingByUid[0]) {
    const u = existingByUid[0];
    return {
      id: u.id,
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role,
      permissions: resolveEffectivePermissions(u.role, u.permissions ?? {}),
      dentistId: u.dentistId,
      active: u.active,
    };
  }

  const existingByEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (existingByEmail[0]) {
    const updated = await db
      .update(users)
      .set({ uid, updatedAt: new Date() })
      .where(eq(users.id, existingByEmail[0].id))
      .returning();
    const u = updated[0];
    return {
      id: u.id,
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role,
      permissions: resolveEffectivePermissions(u.role, u.permissions ?? {}),
      dentistId: u.dentistId,
      active: u.active,
    };
  }

  const [{ value: totalUsers }] = await db.select({ value: count() }).from(users);

  if (totalUsers === 0 || normalizedEmail === INITIAL_ADMIN_EMAIL) {
    const inserted = await db
      .insert(users)
      .values({
        uid,
        name: name || normalizedEmail.split('@')[0],
        email: normalizedEmail,
        role: 'admin',
        permissions: {
          viewFinancials: true,
          editFinancials: true,
          viewReports: true,
          manageSettings: true,
        },
        active: true,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: { uid, role: 'admin', updatedAt: new Date() },
      })
      .returning();

    const u = inserted[0];
    return {
      id: u.id,
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role,
      permissions: resolveEffectivePermissions(u.role, u.permissions ?? {}),
      dentistId: u.dentistId,
      active: u.active,
    };
  }

  return null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Não autorizado: token ausente.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Não autorizado: token vazio.' });
    return;
  }

  try {
    if (token.startsWith('vitale.')) {
      const payload = verifyStaffToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
        return;
      }
      const found = await db
        .select()
        .from(users)
        .where(eq(users.id, payload.userId))
        .limit(1);

      const u = found[0];
      if (!u || !u.active) {
        res.status(403).json({ error: 'Usuário inativo ou sem permissão.' });
        return;
      }

      req.authUser = {
        id: u.id,
        uid: u.uid,
        name: u.name,
        email: u.email,
        role: u.role,
        permissions: resolveEffectivePermissions(u.role, u.permissions ?? {}),
        dentistId: u.dentistId,
        active: u.active,
      };
      next();
      return;
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? '';
    if (!email) {
      res.status(401).json({ error: 'Token sem e-mail associado.' });
      return;
    }

    const resolved = await resolveFirebaseUser(
      decoded.uid,
      email,
      decoded.name ?? email.split('@')[0]
    );

    if (!resolved) {
      res.status(403).json({
        error:
          'Usuário não cadastrado na Vitale Clínica Integrada. Solicite ao Administrador o cadastro do seu e-mail.',
      });
      return;
    }

    if (!resolved.active) {
      res.status(403).json({ error: 'Sua conta está desativada. Contate o Administrador.' });
      return;
    }

    req.authUser = resolved;
    next();
  } catch (error) {
    console.error('Erro na verificação de autenticação:', error);
    res.status(401).json({ error: 'Não autorizado: falha ao validar credenciais.' });
  }
};

export const requireRoles =
  (...allowedRoles: UserRole[]) =>
  (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Não autorizado.' });
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      res.status(403).json({
        error: 'Acesso negado: seu perfil não possui permissão para esta operação.',
      });
      return;
    }
    next();
  };

export const requirePermission =
  (permission: keyof UserPermissions) =>
  (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Não autorizado.' });
      return;
    }
    if (user.role === 'admin' || user.permissions[permission]) {
      next();
      return;
    }
    res.status(403).json({
      error: 'Acesso negado: permissão insuficiente para este módulo.',
    });
  };
