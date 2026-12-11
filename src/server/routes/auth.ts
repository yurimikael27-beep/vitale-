import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { clinicSettings, users } from '../../db/schema.ts';
import { signStaffToken, verifyPassword } from '../../lib/security.ts';
import {
  requireAuth,
  resolveEffectivePermissions,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { logAudit } from '../audit.ts';

export const authRouter = Router();

authRouter.post('/login', async (req, res) => {
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!email || !password) {
      res.status(400).json({ error: 'Informe e-mail e senha para entrar.' });
      return;
    }

    const found = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const user = found[0];
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'E-mail ou senha inválidos.' });
      return;
    }

    if (!user.active) {
      res.status(403).json({ error: 'Usuário desativado. Contate o Administrador.' });
      return;
    }

    const token = signStaffToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    const authUser = {
      id: user.id,
      uid: user.uid,
      name: user.name,
      email: user.email,
      role: user.role,
      permissions: resolveEffectivePermissions(user.role, user.permissions ?? {}),
      dentistId: user.dentistId,
      active: user.active,
    };

    await logAudit({
      user: authUser,
      action: 'LOGIN',
      entity: 'users',
      entityId: user.id,
      details: { method: 'password' },
    });

    res.json({ token, user: authUser });
  } catch (error) {
    console.error('Erro no login:', error);
    res.status(500).json({ error: 'Falha ao autenticar. Tente novamente.' });
  }
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    let [settings] = await db.select().from(clinicSettings).limit(1);
    if (!settings) {
      [settings] = await db
        .insert(clinicSettings)
        .values({ clinicName: 'Vitale Clínica Integrada' })
        .returning();
    }
    res.json({
      user: req.authUser,
      clinic: settings,
    });
  } catch (error) {
    console.error('Erro ao carregar perfil:', error);
    res.status(500).json({ error: 'Erro ao carregar informações da sessão.' });
  }
});
