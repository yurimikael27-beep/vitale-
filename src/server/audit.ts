import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';
import type { AuthenticatedUser } from '../middleware/auth.ts';

export async function logAudit(params: {
  user?: AuthenticatedUser | null;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'EXPORT' | 'PAYMENT';
  entity: string;
  entityId?: string | number | null;
  details?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.user?.id ?? null,
      userEmail: params.user?.email ?? null,
      userRole: params.user?.role ?? null,
      action: params.action,
      entity: params.entity,
      entityId: params.entityId != null ? String(params.entityId) : null,
      details: params.details ?? {},
    });
  } catch (error) {
    console.error('Falha ao registrar log de auditoria:', error);
  }
}
