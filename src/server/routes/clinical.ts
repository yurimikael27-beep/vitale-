import { Router } from 'express';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  accountsReceivable,
  appointments,
  dentists,
  patientBudgets,
  patients,
  payments,
  procedures,
  treatmentItems,
  treatments,
} from '../../db/schema.ts';
import { requireRoles, type AuthRequest } from '../../middleware/auth.ts';
import { logAudit } from '../audit.ts';

export const clinicalRouter = Router();

function addMinutesToTime(startTime: string, durationMin: number): string {
  const [hStr, mStr] = startTime.split(':');
  const total = Number(hStr) * 60 + Number(mStr) + durationMin;
  const hh = Math.floor(total / 60)
    .toString()
    .padStart(2, '0');
  const mm = (total % 60).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

function toMinutes(timeStr: string): number {
  const [hStr, mStr] = timeStr.split(':');
  return Number(hStr) * 60 + Number(mStr);
}

// ==================== PACIENTES ====================

clinicalRouter.get('/patients', async (req: AuthRequest, res) => {
  try {
    const q = String(req.query['q'] ?? '').trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const user = req.authUser!;

    let list = await db.select().from(patients).orderBy(desc(patients.createdAt));

    if (user.role === 'dentista') {
      if (!user.dentistId) {
        res.json({ patients: [] });
        return;
      }
      const myAppts = await db
        .select({ patientId: appointments.patientId })
        .from(appointments)
        .where(eq(appointments.dentistId, user.dentistId));
      const myTreatments = await db
        .select({ patientId: treatments.patientId })
        .from(treatments)
        .where(eq(treatments.executingDentistId, user.dentistId));
      const allowedIds = new Set([
        ...myAppts.map((a) => a.patientId),
        ...myTreatments.map((t) => t.patientId),
      ]);
      list = list.filter((p) => allowedIds.has(p.id));
    }

    if (q) {
      list = list.filter((p) => {
        const nameMatch = p.fullName.toLowerCase().includes(q);
        const cpfClean = p.cpf.replace(/\D/g, '');
        const phoneClean = p.phone.replace(/\D/g, '');
        const whatsappClean = (p.whatsapp || '').replace(/\D/g, '');
        const cpfMatch = qDigits ? cpfClean.includes(qDigits) : p.cpf.includes(q);
        const phoneMatch = qDigits
          ? phoneClean.includes(qDigits) || whatsappClean.includes(qDigits)
          : p.phone.includes(q);
        return nameMatch || cpfMatch || phoneMatch;
      });
    }

    res.json({ patients: list });
  } catch (error) {
    console.error('Erro ao listar pacientes:', error);
    res.status(500).json({ error: 'Erro ao carregar lista de pacientes.' });
  }
});

clinicalRouter.get('/patients/:id', async (req: AuthRequest, res) => {
  try {
    const patientId = Number(req.params['id']);
    if (!Number.isInteger(patientId)) {
      res.status(400).json({ error: 'ID de paciente inválido.' });
      return;
    }

    const user = req.authUser!;
    const [patient] = await db
      .select()
      .from(patients)
      .where(eq(patients.id, patientId))
      .limit(1);

    if (!patient) {
      res.status(404).json({ error: 'Paciente não encontrado.' });
      return;
    }

    if (user.role === 'dentista') {
      if (!user.dentistId) {
        res.status(403).json({ error: 'Perfil de dentista não vinculado.' });
        return;
      }
      const hasAppt = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.patientId, patientId),
            eq(appointments.dentistId, user.dentistId)
          )
        )
        .limit(1);
      const hasTreat = await db
        .select({ id: treatments.id })
        .from(treatments)
        .where(
          and(
            eq(treatments.patientId, patientId),
            eq(treatments.executingDentistId, user.dentistId)
          )
        )
        .limit(1);
      if (!hasAppt[0] && !hasTreat[0]) {
        res.status(403).json({ error: 'Acesso restrito aos seus pacientes atendidos ou agendados.' });
        return;
      }
    }

    const [patientAppts, patientTreats, patientBudgetsList, receivablesList, paymentsList, allDentists, allProcs] =
      await Promise.all([
        db
          .select()
          .from(appointments)
          .where(eq(appointments.patientId, patientId))
          .orderBy(desc(appointments.date), desc(appointments.startTime)),
        db
          .select()
          .from(treatments)
          .where(eq(treatments.patientId, patientId))
          .orderBy(desc(treatments.treatmentDate)),
        db
          .select()
          .from(patientBudgets)
          .where(eq(patientBudgets.patientId, patientId))
          .orderBy(desc(patientBudgets.createdAt)),
        user.role === 'dentista'
          ? Promise.resolve([])
          : db
              .select()
              .from(accountsReceivable)
              .where(eq(accountsReceivable.patientId, patientId))
              .orderBy(desc(accountsReceivable.createdAt)),
        user.role === 'dentista'
          ? Promise.resolve([])
          : db
              .select()
              .from(payments)
              .where(eq(payments.patientId, patientId))
              .orderBy(desc(payments.paymentDate)),
        db.select().from(dentists),
        db.select().from(procedures),
      ]);

    const dentistMap = new Map(allDentists.map((d) => [d.id, d.fullName]));
    const procMap = new Map(allProcs.map((p) => [p.id, p.name]));

    const treatIds = patientTreats.map((t) => t.id);
    const items = treatIds.length
      ? await db
          .select()
          .from(treatmentItems)
          .where(inArray(treatmentItems.treatmentId, treatIds))
      : [];

    const enrichedTreatments = patientTreats.map((t) => ({
      ...t,
      executingDentistName: dentistMap.get(t.executingDentistId) || 'Não identificado',
      items: items
        .filter((item) => item.treatmentId === t.id)
        .map((item) => ({
          ...item,
          procedureName: procMap.get(item.procedureId) || 'Procedimento',
          executingDentistName: dentistMap.get(item.executingDentistId) || 'Não identificado',
        })),
    }));

    const enrichedAppts = patientAppts.map((a) => ({
      ...a,
      dentistName: dentistMap.get(a.dentistId) || 'Dentista',
      procedureName: a.procedureId ? procMap.get(a.procedureId) || 'Procedimento' : 'Avaliação',
    }));

    const totalPendingCents = receivablesList.reduce(
      (acc, r) => (r.status !== 'cancelado' ? acc + r.pendingCents : acc),
      0
    );

    res.json({
      patient,
      appointments: enrichedAppts,
      treatments: enrichedTreatments,
      budgets: patientBudgetsList.map((b) => ({
        ...b,
        dentistName: dentistMap.get(b.dentistId) || 'Dentista',
      })),
      receivables: receivablesList,
      payments: paymentsList,
      totalPendingCents,
    });
  } catch (error) {
    console.error('Erro ao buscar ficha do paciente:', error);
    res.status(500).json({ error: 'Erro ao carregar ficha do paciente.' });
  }
});

clinicalRouter.post(
  '/patients',
  requireRoles('admin', 'recepcao'),
  async (req: AuthRequest, res) => {
    try {
      const fullName = String(req.body?.fullName ?? '').trim();
      const cpf = String(req.body?.cpf ?? '').trim();
      const phone = String(req.body?.phone ?? '').trim();

      if (!fullName || !cpf || !phone) {
        res.status(400).json({ error: 'Nome completo, CPF e telefone são obrigatórios.' });
        return;
      }

      const cleanCpf = cpf.replace(/\D/g, '');
      const existingAll = await db.select({ id: patients.id, cpf: patients.cpf }).from(patients);
      if (existingAll.some((p) => p.cpf.replace(/\D/g, '') === cleanCpf)) {
        res.status(409).json({ error: 'Já existe um paciente cadastrado com este CPF.' });
        return;
      }

      const [created] = await db
        .insert(patients)
        .values({
          fullName,
          cpf,
          birthDate: req.body?.birthDate || null,
          phone,
          whatsapp: req.body?.whatsapp || phone,
          email: req.body?.email || null,
          address: req.body?.address || null,
          allergies: req.body?.allergies || null,
          notes: req.body?.notes || null,
          active: true,
        })
        .returning();

      await logAudit({
        user: req.authUser,
        action: 'CREATE',
        entity: 'patients',
        entityId: created.id,
        details: { fullName: created.fullName },
      });

      res.status(201).json({ patient: created });
    } catch (error) {
      console.error('Erro ao cadastrar paciente:', error);
      res.status(500).json({ error: 'Erro ao cadastrar paciente.' });
    }
  }
);

clinicalRouter.put(
  '/patients/:id',
  requireRoles('admin', 'recepcao'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const fullName = String(req.body?.fullName ?? '').trim();
      const cpf = String(req.body?.cpf ?? '').trim();
      const phone = String(req.body?.phone ?? '').trim();

      if (!fullName || !cpf || !phone) {
        res.status(400).json({ error: 'Nome completo, CPF e telefone são obrigatórios.' });
        return;
      }

      const cleanCpf = cpf.replace(/\D/g, '');
      const others = await db
        .select({ id: patients.id, cpf: patients.cpf })
        .from(patients)
        .where(ne(patients.id, id));
      if (others.some((p) => p.cpf.replace(/\D/g, '') === cleanCpf)) {
        res.status(409).json({ error: 'Outro paciente já utiliza este CPF.' });
        return;
      }

      const [updated] = await db
        .update(patients)
        .set({
          fullName,
          cpf,
          birthDate: req.body?.birthDate || null,
          phone,
          whatsapp: req.body?.whatsapp || phone,
          email: req.body?.email || null,
          address: req.body?.address || null,
          allergies: req.body?.allergies || null,
          notes: req.body?.notes || null,
          updatedAt: new Date(),
        })
        .where(eq(patients.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Paciente não encontrado.' });
        return;
      }

      await logAudit({
        user: req.authUser,
        action: 'UPDATE',
        entity: 'patients',
        entityId: id,
        details: { fullName: updated.fullName },
      });

      res.json({ patient: updated });
    } catch (error) {
      console.error('Erro ao atualizar paciente:', error);
      res.status(500).json({ error: 'Erro ao atualizar paciente.' });
    }
  }
);

clinicalRouter.delete(
  '/patients/:id',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const hasRefs = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(eq(appointments.patientId, id))
        .limit(1);

      if (hasRefs[0]) {
        const [deactivated] = await db
          .update(patients)
          .set({ active: false, updatedAt: new Date() })
          .where(eq(patients.id, id))
          .returning();
        await logAudit({
          user: req.authUser,
          action: 'UPDATE',
          entity: 'patients',
          entityId: id,
          details: { action: 'deactivated_due_to_history' },
        });
        res.json({ patient: deactivated, deactivated: true });
        return;
      }

      await db.delete(patients).where(eq(patients.id, id));
      await logAudit({
        user: req.authUser,
        action: 'DELETE',
        entity: 'patients',
        entityId: id,
      });
      res.json({ deleted: true });
    } catch (error) {
      console.error('Erro ao excluir paciente:', error);
      res.status(500).json({ error: 'Erro ao excluir paciente.' });
    }
  }
);

clinicalRouter.post(
  '/patients/:id/budgets',
  requireRoles('admin', 'recepcao', 'dentista'),
  async (req: AuthRequest, res) => {
    try {
      const patientId = Number(req.params['id']);
      const dentistId = Number(req.body?.dentistId);
      const title = String(req.body?.title ?? '').trim();
      const items = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!title || !dentistId || items.length === 0) {
        res.status(400).json({ error: 'Título, dentista e ao menos um procedimento são obrigatórios.' });
        return;
      }

      const totalCents = items.reduce(
        (sum: number, it: { quantity: number; unitPriceCents: number }) =>
          sum + Number(it.quantity || 1) * Number(it.unitPriceCents || 0),
        0
      );

      const [budget] = await db
        .insert(patientBudgets)
        .values({
          patientId,
          dentistId,
          title,
          items,
          totalCents,
          status: 'pendente',
          notes: req.body?.notes || null,
        })
        .returning();

      await logAudit({
        user: req.authUser,
        action: 'CREATE',
        entity: 'patient_budgets',
        entityId: budget.id,
        details: { patientId, totalCents },
      });

      res.status(201).json({ budget });
    } catch (error) {
      console.error('Erro ao criar orçamento:', error);
      res.status(500).json({ error: 'Erro ao salvar orçamento.' });
    }
  }
);

clinicalRouter.patch(
  '/patients/budgets/:budgetId',
  requireRoles('admin', 'recepcao', 'dentista'),
  async (req: AuthRequest, res) => {
    try {
      const budgetId = Number(req.params['budgetId']);
      const status = String(req.body?.status ?? '');
      if (!['pendente', 'aprovado', 'recusado', 'concluido'].includes(status)) {
        res.status(400).json({ error: 'Status de orçamento inválido.' });
        return;
      }
      const [budget] = await db
        .update(patientBudgets)
        .set({ status })
        .where(eq(patientBudgets.id, budgetId))
        .returning();
      res.json({ budget });
    } catch (error) {
      console.error('Erro ao atualizar orçamento:', error);
      res.status(500).json({ error: 'Erro ao atualizar orçamento.' });
    }
  }
);

clinicalRouter.get(
  '/patients/:id/export',
  requireRoles('admin', 'recepcao'),
  async (req: AuthRequest, res) => {
    try {
      const patientId = Number(req.params['id']);
      const [patient] = await db
        .select()
        .from(patients)
        .where(eq(patients.id, patientId))
        .limit(1);
      if (!patient) {
        res.status(404).json({ error: 'Paciente não encontrado.' });
        return;
      }
      const [appts, treats, recs] = await Promise.all([
        db.select().from(appointments).where(eq(appointments.patientId, patientId)),
        db.select().from(treatments).where(eq(treatments.patientId, patientId)),
        db.select().from(accountsReceivable).where(eq(accountsReceivable.patientId, patientId)),
      ]);
      await logAudit({
        user: req.authUser,
        action: 'EXPORT',
        entity: 'patients_lgpd',
        entityId: patientId,
      });
      res.json({
        exportedAt: new Date().toISOString(),
        lgpdNotice: 'Exportação autorizada de dados pessoais e clínicos (LGPD).',
        patient,
        appointments: appts,
        treatments: treats,
        financial: recs,
      });
    } catch (error) {
      console.error('Erro na exportação LGPD:', error);
      res.status(500).json({ error: 'Erro ao exportar dados do paciente.' });
    }
  }
);

// ==================== DENTISTAS ====================

clinicalRouter.get('/dentists', async (req: AuthRequest, res) => {
  try {
    const list = await db.select().from(dentists).orderBy(dentists.fullName);
    res.json({ dentists: list });
  } catch (error) {
    console.error('Erro ao listar dentistas:', error);
    res.status(500).json({ error: 'Erro ao carregar dentistas.' });
  }
});

clinicalRouter.get('/dentists/:id', async (req: AuthRequest, res) => {
  try {
    const dentistId = Number(req.params['id']);
    const user = req.authUser!;

    if (user.role === 'dentista' && user.dentistId !== dentistId) {
      res.status(403).json({ error: 'Acesso restrito ao seu próprio perfil profissional.' });
      return;
    }

    const [dentist] = await db
      .select()
      .from(dentists)
      .where(eq(dentists.id, dentistId))
      .limit(1);

    if (!dentist) {
      res.status(404).json({ error: 'Dentista não encontrado.' });
      return;
    }

    const [appts, execItems, allPatients, allProcs, allTreats] = await Promise.all([
      db
        .select()
        .from(appointments)
        .where(eq(appointments.dentistId, dentistId))
        .orderBy(desc(appointments.date), desc(appointments.startTime)),
      db
        .select()
        .from(treatmentItems)
        .where(eq(treatmentItems.executingDentistId, dentistId)),
      db.select({ id: patients.id, fullName: patients.fullName }).from(patients),
      db.select({ id: procedures.id, name: procedures.name }).from(procedures),
      db.select().from(treatments).orderBy(desc(treatments.treatmentDate)),
    ]);

    const patientMap = new Map(allPatients.map((p) => [p.id, p.fullName]));
    const procMap = new Map(allProcs.map((p) => [p.id, p.name]));
    const treatMap = new Map(allTreats.map((t) => [t.id, t]));

    const { commissions: commissionsTable } = await import('../../db/schema.ts');
    const dentistCommissions = await db
      .select()
      .from(commissionsTable)
      .where(eq(commissionsTable.dentistId, dentistId))
      .orderBy(desc(commissionsTable.createdAt));

    const totalProductionCents = execItems.reduce((sum, it) => sum + it.chargedCents, 0);
    const totalCommissionPendingCents = dentistCommissions
      .filter((c) => c.status === 'pendente')
      .reduce((sum, c) => sum + c.commissionAmountCents, 0);
    const totalCommissionPaidCents = dentistCommissions
      .filter((c) => c.status === 'pago')
      .reduce((sum, c) => sum + c.commissionAmountCents, 0);

    const proceduresSummaryMap = new Map<string, { name: string; count: number; totalCents: number }>();
    for (const item of execItems) {
      const pName = procMap.get(item.procedureId) || 'Procedimento';
      const cur = proceduresSummaryMap.get(pName) || { name: pName, count: 0, totalCents: 0 };
      cur.count += item.quantity;
      cur.totalCents += item.chargedCents;
      proceduresSummaryMap.set(pName, cur);
    }

    const productionHistory = execItems
      .map((item) => {
        const treat = treatMap.get(item.treatmentId);
        return {
          id: item.id,
          treatmentId: item.treatmentId,
          date: treat?.treatmentDate || '',
          patientName: treat ? patientMap.get(treat.patientId) || 'Paciente' : 'Paciente',
          procedureName: procMap.get(item.procedureId) || 'Procedimento',
          quantity: item.quantity,
          chargedCents: item.chargedCents,
          commissionRate: item.commissionRateSnapshot,
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    res.json({
      dentist,
      appointments: appts.map((a) => ({
        ...a,
        patientName: patientMap.get(a.patientId) || 'Paciente',
        procedureName: a.procedureId ? procMap.get(a.procedureId) || 'Procedimento' : 'Avaliação',
      })),
      totalTreatmentsCount: new Set(execItems.map((i) => i.treatmentId)).size,
      totalProceduresCount: execItems.reduce((sum, i) => sum + i.quantity, 0),
      totalProductionCents,
      totalCommissionPendingCents,
      totalCommissionPaidCents,
      proceduresSummary: Array.from(proceduresSummaryMap.values()),
      productionHistory,
      commissions: dentistCommissions,
    });
  } catch (error) {
    console.error('Erro ao carregar página do dentista:', error);
    res.status(500).json({ error: 'Erro ao carregar dados do dentista.' });
  }
});

clinicalRouter.post(
  '/dentists',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const fullName = String(req.body?.fullName ?? '').trim();
      const cpf = String(req.body?.cpf ?? '').trim();
      const cro = String(req.body?.cro ?? '').trim();
      const specialty = String(req.body?.specialty ?? '').trim();
      const phone = String(req.body?.phone ?? '').trim();

      if (!fullName || !cpf || !cro || !specialty || !phone) {
        res
          .status(400)
          .json({ error: 'Nome, CPF, CRO, especialidade e telefone são obrigatórios.' });
        return;
      }

      const existing = await db.select().from(dentists);
      const cleanCpf = cpf.replace(/\D/g, '');
      if (existing.some((d) => d.cpf.replace(/\D/g, '') === cleanCpf)) {
        res.status(409).json({ error: 'Já existe um dentista cadastrado com este CPF.' });
        return;
      }
      if (existing.some((d) => d.cro.trim().toLowerCase() === cro.toLowerCase())) {
        res.status(409).json({ error: 'Já existe um dentista cadastrado com este CRO.' });
        return;
      }

      const [created] = await db
        .insert(dentists)
        .values({
          fullName,
          cpf,
          cro,
          specialty,
          phone,
          email: req.body?.email || null,
          workSchedule: Array.isArray(req.body?.workSchedule) ? req.body.workSchedule : [],
          commissionPercent: String(Number(req.body?.commissionPercent ?? 40).toFixed(2)),
          active: req.body?.active !== false,
        })
        .returning();

      await logAudit({
        user: req.authUser,
        action: 'CREATE',
        entity: 'dentists',
        entityId: created.id,
        details: { fullName: created.fullName, cro: created.cro },
      });

      res.status(201).json({ dentist: created });
    } catch (error) {
      console.error('Erro ao cadastrar dentista:', error);
      res.status(500).json({ error: 'Erro ao cadastrar dentista.' });
    }
  }
);

clinicalRouter.put(
  '/dentists/:id',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const fullName = String(req.body?.fullName ?? '').trim();
      const cpf = String(req.body?.cpf ?? '').trim();
      const cro = String(req.body?.cro ?? '').trim();
      const specialty = String(req.body?.specialty ?? '').trim();
      const phone = String(req.body?.phone ?? '').trim();

      if (!fullName || !cpf || !cro || !specialty || !phone) {
        res
          .status(400)
          .json({ error: 'Nome, CPF, CRO, especialidade e telefone são obrigatórios.' });
        return;
      }

      const others = await db.select().from(dentists).where(ne(dentists.id, id));
      const cleanCpf = cpf.replace(/\D/g, '');
      if (others.some((d) => d.cpf.replace(/\D/g, '') === cleanCpf)) {
        res.status(409).json({ error: 'Outro dentista já utiliza este CPF.' });
        return;
      }
      if (others.some((d) => d.cro.trim().toLowerCase() === cro.toLowerCase())) {
        res.status(409).json({ error: 'Outro dentista já utiliza este CRO.' });
        return;
      }

      const [updated] = await db
        .update(dentists)
        .set({
          fullName,
          cpf,
          cro,
          specialty,
          phone,
          email: req.body?.email || null,
          workSchedule: Array.isArray(req.body?.workSchedule) ? req.body.workSchedule : [],
          commissionPercent: String(Number(req.body?.commissionPercent ?? 40).toFixed(2)),
          active: req.body?.active !== false,
          updatedAt: new Date(),
        })
        .where(eq(dentists.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Dentista não encontrado.' });
        return;
      }

      await logAudit({
        user: req.authUser,
        action: 'UPDATE',
        entity: 'dentists',
        entityId: id,
        details: { fullName: updated.fullName },
      });

      res.json({ dentist: updated });
    } catch (error) {
      console.error('Erro ao atualizar dentista:', error);
      res.status(500).json({ error: 'Erro ao atualizar dentista.' });
    }
  }
);

clinicalRouter.delete(
  '/dentists/:id',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const [deactivated] = await db
        .update(dentists)
        .set({ active: false, updatedAt: new Date() })
        .where(eq(dentists.id, id))
        .returning();
      await logAudit({
        user: req.authUser,
        action: 'UPDATE',
        entity: 'dentists',
        entityId: id,
        details: { active: false },
      });
      res.json({ dentist: deactivated });
    } catch (error) {
      console.error('Erro ao desativar dentista:', error);
      res.status(500).json({ error: 'Erro ao desativar dentista.' });
    }
  }
);

// ==================== PROCEDIMENTOS ====================

clinicalRouter.get('/procedures', async (req, res) => {
  try {
    const scopeFilter = String(req.query['billingScope'] ?? '').trim().toLowerCase();
    const planFilter = String(req.query['insurancePlan'] ?? '').trim().toLowerCase();

    let list = await db.select().from(procedures).orderBy(procedures.category, procedures.name);
    if (scopeFilter === 'particular' || scopeFilter === 'convenio') {
      list = list.filter((p) => (p.billingScope || 'particular') === scopeFilter);
    }
    if (planFilter) {
      list = list.filter((p) => (p.insurancePlan || '').toLowerCase() === planFilter);
    }
    res.json({ procedures: list });
  } catch (error) {
    console.error('Erro ao listar procedimentos:', error);
    res.status(500).json({ error: 'Erro ao carregar procedimentos.' });
  }
});

clinicalRouter.post(
  '/procedures/sync-hapvida',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const { HAPVIDA_PROCEDURES } = await import('../hapvida-catalog.ts');
      const existing = await db
        .select()
        .from(procedures)
        .where(eq(procedures.billingScope, 'convenio'));

      const existingByTuss = new Set(
        existing
          .filter((p) => (p.insurancePlan || '').toLowerCase() === 'hapvida' && p.tussCode)
          .map((p) => p.tussCode!)
      );
      const existingByName = new Set(
        existing
          .filter((p) => (p.insurancePlan || '').toLowerCase() === 'hapvida')
          .map((p) => p.name.trim().toLowerCase())
      );

      let insertedCount = 0;
      for (const item of HAPVIDA_PROCEDURES) {
        if (existingByTuss.has(item.tussCode) || existingByName.has(item.name.trim().toLowerCase())) {
          continue;
        }
        await db.insert(procedures).values({
          name: item.name,
          category: item.category,
          billingScope: 'convenio',
          insurancePlan: 'hapvida',
          tussCode: item.tussCode,
          region: item.region,
          preApproved: item.preApproved,
          requirements: item.requirements,
          longevity: item.longevity,
          description: item.description,
          defaultPriceCents: item.priceCents,
          convenioPriceCents: item.priceCents,
          estimatedDurationMin: item.estimatedDurationMin,
          commissionPercentOverride: '50.00',
          active: true,
        });
        insertedCount++;
      }

      await logAudit({
        user: req.authUser,
        action: 'CREATE',
        entity: 'procedures_hapvida_sync',
        entityId: 'hapvida',
        details: { insertedCount, totalCatalog: HAPVIDA_PROCEDURES.length },
      });

      res.json({ insertedCount, totalCatalog: HAPVIDA_PROCEDURES.length });
    } catch (error) {
      console.error('Erro ao sincronizar tabela Hapvida:', error);
      res.status(500).json({ error: 'Erro ao sincronizar procedimentos Hapvida.' });
    }
  }
);

clinicalRouter.post(
  '/procedures',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const category = String(req.body?.category ?? '').trim();
      const rawScope = String(req.body?.billingScope ?? 'particular').trim().toLowerCase();
      const billingScope: 'particular' | 'convenio' =
        rawScope === 'convenio' ? 'convenio' : 'particular';
      const insurancePlan =
        billingScope === 'convenio'
          ? String(req.body?.insurancePlan || 'hapvida').trim().toLowerCase() || 'hapvida'
          : null;
      const tussCode = req.body?.tussCode ? String(req.body.tussCode).trim() : null;
      const defaultPriceCents = Number(req.body?.defaultPriceCents ?? 0);
      const estimatedDurationMin = Number(req.body?.estimatedDurationMin ?? 45);

      if (!name || !category || defaultPriceCents <= 0) {
        res
          .status(400)
          .json({ error: 'Nome, categoria e valor positivo são obrigatórios.' });
        return;
      }

      const existing = await db.select().from(procedures);
      const duplicate = existing.some(
        (p) =>
          (p.billingScope || 'particular') === billingScope &&
          (p.insurancePlan || null) === insurancePlan &&
          (p.name.trim().toLowerCase() === name.toLowerCase() ||
            (tussCode && p.tussCode && p.tussCode.trim() === tussCode))
      );
      if (duplicate) {
        res.status(409).json({
          error:
            billingScope === 'convenio'
              ? 'Já existe um procedimento neste convênio com este nome ou código TUSS.'
              : 'Já existe um procedimento particular cadastrado com este nome.',
        });
        return;
      }

      const override =
        billingScope === 'convenio'
          ? '50.00'
          : req.body?.commissionPercentOverride !== undefined &&
            req.body?.commissionPercentOverride !== null &&
            req.body?.commissionPercentOverride !== ''
          ? String(Number(req.body.commissionPercentOverride).toFixed(2))
          : null;

      const roundedPrice = Math.round(defaultPriceCents);
      const convenioPriceCents = billingScope === 'convenio' ? roundedPrice : null;

      const [created] = await db
        .insert(procedures)
        .values({
          name,
          category,
          billingScope,
          insurancePlan,
          tussCode,
          region: req.body?.region ? String(req.body.region).trim() : null,
          preApproved:
            typeof req.body?.preApproved === 'boolean' ? req.body.preApproved : null,
          requirements: req.body?.requirements ? String(req.body.requirements).trim() : null,
          longevity: req.body?.longevity ? String(req.body.longevity).trim() : null,
          description: req.body?.description || null,
          defaultPriceCents: roundedPrice,
          convenioPriceCents,
          estimatedDurationMin: Math.max(10, Math.round(estimatedDurationMin)),
          commissionPercentOverride: override,
          active: req.body?.active !== false,
        })
        .returning();

      await logAudit({
        user: req.authUser,
        action: 'CREATE',
        entity: 'procedures',
        entityId: created.id,
        details: { name: created.name, billingScope, insurancePlan, tussCode },
      });

      res.status(201).json({ procedure: created });
    } catch (error) {
      console.error('Erro ao cadastrar procedimento:', error);
      res.status(500).json({ error: 'Erro ao cadastrar procedimento.' });
    }
  }
);

clinicalRouter.put(
  '/procedures/:id',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const [current] = await db
        .select()
        .from(procedures)
        .where(eq(procedures.id, id))
        .limit(1);

      if (!current) {
        res.status(404).json({ error: 'Procedimento não encontrado.' });
        return;
      }

      const name = String(req.body?.name ?? '').trim();
      const category = String(req.body?.category ?? '').trim();
      const rawScope = String(req.body?.billingScope ?? current.billingScope ?? 'particular')
        .trim()
        .toLowerCase();
      const billingScope: 'particular' | 'convenio' =
        rawScope === 'convenio' ? 'convenio' : 'particular';
      const insurancePlan =
        billingScope === 'convenio'
          ? String(req.body?.insurancePlan ?? current.insurancePlan ?? 'hapvida')
              .trim()
              .toLowerCase() || 'hapvida'
          : null;
      const tussCode =
        req.body?.tussCode !== undefined
          ? req.body.tussCode
            ? String(req.body.tussCode).trim()
            : null
          : current.tussCode;
      const defaultPriceCents = Number(req.body?.defaultPriceCents ?? 0);
      const estimatedDurationMin = Number(req.body?.estimatedDurationMin ?? 45);

      if (!name || !category || defaultPriceCents <= 0) {
        res
          .status(400)
          .json({ error: 'Nome, categoria e valor positivo são obrigatórios.' });
        return;
      }

      const others = await db
        .select()
        .from(procedures)
        .where(ne(procedures.id, id));
      const duplicate = others.some(
        (p) =>
          (p.billingScope || 'particular') === billingScope &&
          (p.insurancePlan || null) === insurancePlan &&
          (p.name.trim().toLowerCase() === name.toLowerCase() ||
            (tussCode && p.tussCode && p.tussCode.trim() === tussCode))
      );
      if (duplicate) {
        res.status(409).json({
          error:
            billingScope === 'convenio'
              ? 'Outro procedimento deste convênio já utiliza este nome ou código TUSS.'
              : 'Outro procedimento particular já utiliza este nome.',
        });
        return;
      }

      const override =
        billingScope === 'convenio'
          ? '50.00'
          : req.body?.commissionPercentOverride !== undefined &&
            req.body?.commissionPercentOverride !== null &&
            req.body?.commissionPercentOverride !== ''
          ? String(Number(req.body.commissionPercentOverride).toFixed(2))
          : null;

      const roundedPrice = Math.round(defaultPriceCents);
      const convenioPriceCents = billingScope === 'convenio' ? roundedPrice : null;

      const [updated] = await db
        .update(procedures)
        .set({
          name,
          category,
          billingScope,
          insurancePlan,
          tussCode,
          region:
            req.body?.region !== undefined
              ? req.body.region
                ? String(req.body.region).trim()
                : null
              : current.region,
          preApproved:
            req.body?.preApproved !== undefined
              ? typeof req.body.preApproved === 'boolean'
                ? req.body.preApproved
                : null
              : current.preApproved,
          requirements:
            req.body?.requirements !== undefined
              ? req.body.requirements
                ? String(req.body.requirements).trim()
                : null
              : current.requirements,
          longevity:
            req.body?.longevity !== undefined
              ? req.body.longevity
                ? String(req.body.longevity).trim()
                : null
              : current.longevity,
          description: req.body?.description || null,
          defaultPriceCents: roundedPrice,
          convenioPriceCents,
          estimatedDurationMin: Math.max(10, Math.round(estimatedDurationMin)),
          commissionPercentOverride: override,
          active: req.body?.active !== false,
          updatedAt: new Date(),
        })
        .where(eq(procedures.id, id))
        .returning();

      await logAudit({
        user: req.authUser,
        action: 'UPDATE',
        entity: 'procedures',
        entityId: id,
        details: { name: updated.name, billingScope, insurancePlan },
      });

      res.json({ procedure: updated });
    } catch (error) {
      console.error('Erro ao atualizar procedimento:', error);
      res.status(500).json({ error: 'Erro ao atualizar procedimento.' });
    }
  }
);

clinicalRouter.delete(
  '/procedures/:id',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const used = await db
        .select({ id: treatmentItems.id })
        .from(treatmentItems)
        .where(eq(treatmentItems.procedureId, id))
        .limit(1);

      if (used[0]) {
        const [deactivated] = await db
          .update(procedures)
          .set({ active: false, updatedAt: new Date() })
          .where(eq(procedures.id, id))
          .returning();
        res.json({ procedure: deactivated, deactivated: true });
        return;
      }

      await db.delete(procedures).where(eq(procedures.id, id));
      await logAudit({
        user: req.authUser,
        action: 'DELETE',
        entity: 'procedures',
        entityId: id,
      });
      res.json({ deleted: true });
    } catch (error) {
      console.error('Erro ao excluir procedimento:', error);
      res.status(500).json({ error: 'Erro ao excluir procedimento.' });
    }
  }
);

// ==================== AGENDA / CONSULTAS ====================

clinicalRouter.get('/appointments', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const date = String(req.query['date'] ?? '').trim();
    const startDate = String(req.query['startDate'] ?? '').trim();
    const endDate = String(req.query['endDate'] ?? '').trim();
    const dentistFilter = req.query['dentistId'] ? Number(req.query['dentistId']) : null;
    const procedureFilter = req.query['procedureId'] ? Number(req.query['procedureId']) : null;
    const statusFilter = String(req.query['status'] ?? '').trim();

    let rows = await db
      .select()
      .from(appointments)
      .orderBy(appointments.date, appointments.startTime);

    if (user.role === 'dentista') {
      if (!user.dentistId) {
        res.json({ appointments: [] });
        return;
      }
      rows = rows.filter((a) => a.dentistId === user.dentistId);
    } else if (dentistFilter) {
      rows = rows.filter((a) => a.dentistId === dentistFilter);
    }

    if (date) rows = rows.filter((a) => a.date === date);
    if (startDate) rows = rows.filter((a) => a.date >= startDate);
    if (endDate) rows = rows.filter((a) => a.date <= endDate);
    if (procedureFilter) rows = rows.filter((a) => a.procedureId === procedureFilter);
    if (statusFilter) rows = rows.filter((a) => a.status === statusFilter);

    const [allPatients, allDentists, allProcedures] = await Promise.all([
      db.select().from(patients),
      db.select().from(dentists),
      db.select().from(procedures),
    ]);

    const patientMap = new Map(allPatients.map((p) => [p.id, p]));
    const dentistMap = new Map(allDentists.map((d) => [d.id, d]));
    const procMap = new Map(allProcedures.map((p) => [p.id, p]));

    const enriched = rows.map((a) => {
      const p = patientMap.get(a.patientId);
      const d = dentistMap.get(a.dentistId);
      const pr = a.procedureId ? procMap.get(a.procedureId) : null;
      return {
        ...a,
        patientName: p?.fullName || 'Paciente',
        patientPhone: p?.whatsapp || p?.phone || '',
        dentistName: d?.fullName || 'Dentista',
        dentistSpecialty: d?.specialty || '',
        procedureName: pr?.name || 'Avaliação Clínica',
      };
    });

    res.json({ appointments: enriched });
  } catch (error) {
    console.error('Erro ao listar agenda:', error);
    res.status(500).json({ error: 'Erro ao carregar agenda.' });
  }
});

async function checkDentistConflict(params: {
  dentistId: number;
  date: string;
  startTime: string;
  endTime: string;
  excludeId?: number;
}) {
  const existing = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.dentistId, params.dentistId), eq(appointments.date, params.date)));

  const newStart = toMinutes(params.startTime);
  const newEnd = toMinutes(params.endTime);

  const inactiveStatuses = new Set(['cancelada', 'nao_compareceu', 'aguardando_remarcacao']);

  for (const row of existing) {
    if (params.excludeId && row.id === params.excludeId) continue;
    if (inactiveStatuses.has(row.status)) continue;

    const exStart = toMinutes(row.startTime);
    const exEnd = toMinutes(row.endTime);

    if (newStart < exEnd && newEnd > exStart) {
      return row;
    }
  }
  return null;
}

clinicalRouter.post(
  '/appointments',
  requireRoles('admin', 'recepcao', 'dentista'),
  async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const patientId = Number(req.body?.patientId);
      const dentistId =
        user.role === 'dentista' && user.dentistId
          ? user.dentistId
          : Number(req.body?.dentistId);
      const procedureId = req.body?.procedureId ? Number(req.body.procedureId) : null;
      const date = String(req.body?.date ?? '').trim();
      const startTime = String(req.body?.startTime ?? '').trim();
      const durationMin = Math.max(10, Number(req.body?.durationMin ?? 45));
      const status = String(req.body?.status ?? 'agendada').trim();
      const rawAttendanceType = String(req.body?.attendanceType ?? 'particular')
        .trim()
        .toLowerCase();

      if (!['particular', 'convenio'].includes(rawAttendanceType)) {
        res.status(400).json({ error: 'Tipo de atendimento inválido. Use Particular ou Convênio.' });
        return;
      }

      const attendanceType = rawAttendanceType as 'particular' | 'convenio';
      let insurancePlan: string | null = null;
      if (attendanceType === 'convenio') {
        const rawPlan = String(req.body?.insurancePlan ?? 'hapvida')
          .trim()
          .toLowerCase();
        if (rawPlan !== 'hapvida') {
          res.status(400).json({ error: 'Selecione um convênio válido (Hapvida).' });
          return;
        }
        insurancePlan = rawPlan;
      }

      if (!patientId || !dentistId || !date || !startTime) {
        res
          .status(400)
          .json({ error: 'Paciente, dentista, data e horário inicial são obrigatórios.' });
        return;
      }

      const endTime = addMinutesToTime(startTime, durationMin);

      if (!['cancelada', 'nao_compareceu', 'aguardando_remarcacao'].includes(status)) {
        const conflict = await checkDentistConflict({
          dentistId,
          date,
          startTime,
          endTime,
        });
        if (conflict) {
          res.status(409).json({
            error: `Conflito de horário: este profissional já possui consulta das ${conflict.startTime} às ${conflict.endTime} nesta data.`,
          });
          return;
        }
      }

      const [created] = await db
        .insert(appointments)
        .values({
          patientId,
          dentistId,
          procedureId,
          date,
          startTime,
          endTime,
          durationMin,
          status,
          attendanceType,
          insurancePlan,
          notes: req.body?.notes || null,
          confirmedAt: status === 'confirmada' ? new Date() : null,
          confirmationSource: status === 'confirmada' ? 'manual' : null,
          createdByUserId: user.id,
        })
        .returning();

      await logAudit({
        user,
        action: 'CREATE',
        entity: 'appointments',
        entityId: created.id,
        details: { patientId, dentistId, date, startTime, attendanceType, insurancePlan },
      });

      res.status(201).json({ appointment: created });
    } catch (error) {
      console.error('Erro ao agendar consulta:', error);
      res.status(500).json({ error: 'Erro ao criar agendamento.' });
    }
  }
);

clinicalRouter.put(
  '/appointments/:id',
  requireRoles('admin', 'recepcao', 'dentista'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const user = req.authUser!;

      const [existing] = await db
        .select()
        .from(appointments)
        .where(eq(appointments.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Consulta não encontrada.' });
        return;
      }

      if (user.role === 'dentista' && existing.dentistId !== user.dentistId) {
        res.status(403).json({ error: 'Você só pode editar consultas da sua própria agenda.' });
        return;
      }

      const patientId = Number(req.body?.patientId ?? existing.patientId);
      const dentistId =
        user.role === 'dentista' && user.dentistId
          ? user.dentistId
          : Number(req.body?.dentistId ?? existing.dentistId);
      const procedureId =
        req.body?.procedureId !== undefined
          ? req.body.procedureId
            ? Number(req.body.procedureId)
            : null
          : existing.procedureId;
      const date = String(req.body?.date ?? existing.date);
      const startTime = String(req.body?.startTime ?? existing.startTime);
      const durationMin = Math.max(10, Number(req.body?.durationMin ?? existing.durationMin));
      const status = String(req.body?.status ?? existing.status);
      const rawAttendanceType = String(
        req.body?.attendanceType ?? existing.attendanceType ?? 'particular'
      )
        .trim()
        .toLowerCase();

      if (!['particular', 'convenio'].includes(rawAttendanceType)) {
        res.status(400).json({ error: 'Tipo de atendimento inválido. Use Particular ou Convênio.' });
        return;
      }

      const attendanceType = rawAttendanceType as 'particular' | 'convenio';
      let insurancePlan: string | null = null;
      if (attendanceType === 'convenio') {
        const rawPlan = String(req.body?.insurancePlan ?? existing.insurancePlan ?? 'hapvida')
          .trim()
          .toLowerCase();
        if (rawPlan !== 'hapvida') {
          res.status(400).json({ error: 'Selecione um convênio válido (Hapvida).' });
          return;
        }
        insurancePlan = rawPlan;
      }

      const endTime = addMinutesToTime(startTime, durationMin);

      if (!['cancelada', 'nao_compareceu', 'aguardando_remarcacao'].includes(status)) {
        const conflict = await checkDentistConflict({
          dentistId,
          date,
          startTime,
          endTime,
          excludeId: id,
        });
        if (conflict) {
          res.status(409).json({
            error: `Conflito de horário: este profissional já possui consulta das ${conflict.startTime} às ${conflict.endTime} nesta data.`,
          });
          return;
        }
      }

      const [updated] = await db
        .update(appointments)
        .set({
          patientId,
          dentistId,
          procedureId,
          date,
          startTime,
          endTime,
          durationMin,
          status,
          attendanceType,
          insurancePlan,
          notes: req.body?.notes !== undefined ? req.body.notes : existing.notes,
          confirmedAt:
            status === 'confirmada' && !existing.confirmedAt
              ? new Date()
              : existing.confirmedAt,
          confirmationSource:
            status === 'confirmada' && !existing.confirmationSource
              ? 'manual'
              : existing.confirmationSource,
          updatedAt: new Date(),
        })
        .where(eq(appointments.id, id))
        .returning();

      await logAudit({
        user,
        action: 'UPDATE',
        entity: 'appointments',
        entityId: id,
        details: { status, date, startTime, attendanceType, insurancePlan },
      });

      res.json({ appointment: updated });
    } catch (error) {
      console.error('Erro ao editar consulta:', error);
      res.status(500).json({ error: 'Erro ao atualizar consulta.' });
    }
  }
);

clinicalRouter.patch(
  '/appointments/:id/status',
  requireRoles('admin', 'recepcao', 'dentista'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const status = String(req.body?.status ?? '').trim();
      const user = req.authUser!;

      if (
        ![
          'agendada',
          'confirmada',
          'em_atendimento',
          'concluida',
          'cancelada',
          'nao_compareceu',
          'aguardando_remarcacao',
        ].includes(status)
      ) {
        res.status(400).json({ error: 'Status de consulta inválido.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(appointments)
        .where(eq(appointments.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Consulta não encontrada.' });
        return;
      }

      if (user.role === 'dentista' && existing.dentistId !== user.dentistId) {
        res.status(403).json({ error: 'Você só pode atualizar consultas da sua própria agenda.' });
        return;
      }

      const [updated] = await db
        .update(appointments)
        .set({
          status,
          confirmedAt: status === 'confirmada' ? new Date() : existing.confirmedAt,
          confirmationSource:
            status === 'confirmada' ? existing.confirmationSource || 'manual' : existing.confirmationSource,
          updatedAt: new Date(),
        })
        .where(eq(appointments.id, id))
        .returning();

      await logAudit({
        user,
        action: 'UPDATE',
        entity: 'appointments',
        entityId: id,
        details: { status },
      });

      res.json({ appointment: updated });
    } catch (error) {
      console.error('Erro ao alterar status da consulta:', error);
      res.status(500).json({ error: 'Erro ao atualizar status da consulta.' });
    }
  }
);
