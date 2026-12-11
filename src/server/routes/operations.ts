import { Router } from 'express';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  accountsPayable,
  accountsReceivable,
  appointments,
  commissions,
  dentists,
  financialTransactions,
  patients,
  payments,
  procedures,
  receivableInstallments,
  treatmentItems,
  treatments,
} from '../../db/schema.ts';
import {
  requirePermission,
  requireRoles,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { logAudit } from '../audit.ts';

export const operationsRouter = Router();

function addMonthsIso(baseDateStr: string, monthsToAdd: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + monthsToAdd, d || 1);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function isConvenioPaymentMethod(method?: string | null): boolean {
  if (!method) return false;
  const normalized = method
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return normalized.includes('convenio') || normalized.includes('hapvida');
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function applyPaymentInTx(
  tx: DbTx,
  params: {
    receivableId: number;
    installmentId?: number | null;
    amountCents: number;
    paymentDate: string;
    paymentMethod: string;
    notes?: string | null;
    userId: number;
  }
) {
  const [rec] = await tx
    .select()
    .from(accountsReceivable)
    .where(eq(accountsReceivable.id, params.receivableId))
    .limit(1);

  if (!rec) {
    throw new Error('Conta a receber não encontrada.');
  }
  if (rec.status === 'cancelado') {
    throw new Error('Não é possível registrar pagamento para uma conta cancelada.');
  }
  if (params.amountCents <= 0 || params.amountCents > rec.pendingCents) {
    throw new Error('Valor do pagamento inválido ou superior ao saldo pendente.');
  }

  const [payment] = await tx
    .insert(payments)
    .values({
      receivableId: rec.id,
      installmentId: params.installmentId ?? null,
      patientId: rec.patientId,
      amountCents: params.amountCents,
      paymentDate: params.paymentDate,
      paymentMethod: params.paymentMethod,
      notes: params.notes ?? null,
      recordedByUserId: params.userId,
    })
    .returning();

  // Allocate payment across installments
  const installmentsList = await tx
    .select()
    .from(receivableInstallments)
    .where(eq(receivableInstallments.receivableId, rec.id))
    .orderBy(asc(receivableInstallments.installmentNumber));

  const orderedInstallments = params.installmentId
    ? [
        ...installmentsList.filter((i) => i.id === params.installmentId),
        ...installmentsList.filter((i) => i.id !== params.installmentId),
      ]
    : installmentsList;

  let remainingToApply = params.amountCents;
  for (const inst of orderedInstallments) {
    if (remainingToApply <= 0) break;
    const instPending = inst.amountCents - inst.paidCents;
    if (instPending <= 0) continue;

    const applyHere = Math.min(remainingToApply, instPending);
    const newPaid = inst.paidCents + applyHere;
    const newStatus = newPaid >= inst.amountCents ? 'pago' : 'parcial';

    await tx
      .update(receivableInstallments)
      .set({ paidCents: newPaid, status: newStatus })
      .where(eq(receivableInstallments.id, inst.id));

    remainingToApply -= applyHere;
  }

  const newRecPaid = rec.paidCents + params.amountCents;
  const newRecPending = rec.totalCents - newRecPaid;
  const newRecStatus = newRecPending <= 0 ? 'pago' : 'parcial';

  const [updatedRec] = await tx
    .update(accountsReceivable)
    .set({
      paidCents: newRecPaid,
      pendingCents: Math.max(0, newRecPending),
      status: newRecStatus,
      updatedAt: new Date(),
    })
    .where(eq(accountsReceivable.id, rec.id))
    .returning();

  const txBillingType: 'particular' | 'convenio' =
    rec.billingType === 'convenio' ||
    isConvenioPaymentMethod(params.paymentMethod) ||
    isConvenioPaymentMethod(rec.paymentMethod)
      ? 'convenio'
      : 'particular';
  const txInsurancePlan =
    txBillingType === 'convenio' ? rec.insurancePlan || 'hapvida' : null;

  // Record cash inflow ONLY for the effectively paid amount
  await tx.insert(financialTransactions).values({
    type: 'entrada',
    category:
      txBillingType === 'convenio'
        ? 'Recebimento Convênio (Hapvida)'
        : 'Recebimento Particular',
    description: `${rec.description} (${params.paymentMethod})`,
    billingType: txBillingType,
    insurancePlan: txInsurancePlan,
    amountCents: params.amountCents,
    transactionDate: params.paymentDate,
    paymentMethod: params.paymentMethod,
    paymentId: payment.id,
  });

  // Generate proportional commissions ONLY on effectively received amount,
  // attributed strictly to each treatment item's executingDentistId.
  // When paid via Convênio, split is automatically 50% dentist / 50% clinic.
  if (rec.treatmentId) {
    const [[treatmentRow], items] = await Promise.all([
      tx
        .select()
        .from(treatments)
        .where(eq(treatments.id, rec.treatmentId))
        .limit(1),
      tx
        .select()
        .from(treatmentItems)
        .where(eq(treatmentItems.treatmentId, rec.treatmentId)),
    ]);

    const isConvenioSplit =
      treatmentRow?.attendanceType === 'convenio' ||
      isConvenioPaymentMethod(params.paymentMethod) ||
      isConvenioPaymentMethod(rec.paymentMethod);

    const itemsTotal = items.reduce((sum, item) => sum + item.chargedCents, 0);

    if (items.length > 0 && itemsTotal > 0) {
      let distributedCents = 0;
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const isLast = idx === items.length - 1;
        const baseShare = isLast
          ? params.amountCents - distributedCents
          : Math.round((params.amountCents * item.chargedCents) / itemsTotal);

        distributedCents += baseShare;
        if (baseShare <= 0) continue;

        const effectiveRateSnapshot = isConvenioSplit ? '50.00' : item.commissionRateSnapshot;
        const rate = Number(effectiveRateSnapshot);
        const commissionCents = Math.round((baseShare * rate) / 100);

        await tx.insert(commissions).values({
          dentistId: item.executingDentistId,
          treatmentId: rec.treatmentId,
          treatmentItemId: item.id,
          paymentId: payment.id,
          baseReceivedCents: baseShare,
          commissionRate: effectiveRateSnapshot,
          commissionAmountCents: commissionCents,
          status: 'pendente',
          notes: isConvenioSplit ? 'Rateio automático Convênio (50% dentista / 50% clínica)' : null,
        });
      }
    }
  }

  return { payment, receivable: updatedRec };
}

// ==================== ATENDIMENTOS ====================

operationsRouter.get('/treatments', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    let list = await db
      .select()
      .from(treatments)
      .orderBy(desc(treatments.treatmentDate), desc(treatments.id));

    if (user.role === 'dentista') {
      if (!user.dentistId) {
        res.json({ treatments: [] });
        return;
      }
      const myItemTreats = await db
        .select({ treatmentId: treatmentItems.treatmentId })
        .from(treatmentItems)
        .where(eq(treatmentItems.executingDentistId, user.dentistId));
      const allowedIds = new Set(myItemTreats.map((i) => i.treatmentId));
      list = list.filter(
        (t) => t.executingDentistId === user.dentistId || allowedIds.has(t.id)
      );
    }

    const treatIds = list.map((t) => t.id);
    const [allPatients, allDentists, allProcs, allItems, allRecs] = await Promise.all([
      db.select({ id: patients.id, fullName: patients.fullName }).from(patients),
      db.select({ id: dentists.id, fullName: dentists.fullName }).from(dentists),
      db.select({ id: procedures.id, name: procedures.name }).from(procedures),
      treatIds.length
        ? db.select().from(treatmentItems).where(inArray(treatmentItems.treatmentId, treatIds))
        : Promise.resolve([]),
      treatIds.length
        ? db
            .select()
            .from(accountsReceivable)
            .where(inArray(accountsReceivable.treatmentId, treatIds))
        : Promise.resolve([]),
    ]);

    const patientMap = new Map(allPatients.map((p) => [p.id, p.fullName]));
    const dentistMap = new Map(allDentists.map((d) => [d.id, d.fullName]));
    const procMap = new Map(allProcs.map((p) => [p.id, p.name]));
    const recMap = new Map(allRecs.map((r) => [r.treatmentId, r]));

    const enriched = list.map((t) => {
      const rec = recMap.get(t.id);
      return {
        ...t,
        patientName: patientMap.get(t.patientId) || 'Paciente',
        executingDentistName: dentistMap.get(t.executingDentistId) || 'Dentista',
        receivableId: rec?.id ?? null,
        paidCents: rec?.paidCents ?? 0,
        pendingCents: rec?.pendingCents ?? t.totalCents,
        paymentStatus: rec?.status ?? 'pendente',
        items: allItems
          .filter((it) => it.treatmentId === t.id)
          .map((it) => ({
            ...it,
            procedureName: procMap.get(it.procedureId) || 'Procedimento',
            executingDentistName: dentistMap.get(it.executingDentistId) || 'Dentista',
          })),
      };
    });

    res.json({ treatments: enriched });
  } catch (error) {
    console.error('Erro ao listar atendimentos:', error);
    res.status(500).json({ error: 'Erro ao carregar atendimentos.' });
  }
});

operationsRouter.post(
  '/treatments',
  requireRoles('admin', 'recepcao', 'dentista'),
  async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const patientId = Number(req.body?.patientId);
      const appointmentId = req.body?.appointmentId ? Number(req.body.appointmentId) : null;
      const treatmentDate = String(req.body?.treatmentDate || getTodayIso()).trim();
      const paymentMethod = String(req.body?.paymentMethod || 'Pix').trim();
      const rawAttendanceType = String(req.body?.attendanceType ?? '')
        .trim()
        .toLowerCase();
      const isConvenio =
        rawAttendanceType === 'convenio' || isConvenioPaymentMethod(paymentMethod);
      const attendanceType: 'particular' | 'convenio' = isConvenio
        ? 'convenio'
        : 'particular';
      const insurancePlan =
        attendanceType === 'convenio'
          ? String(req.body?.insurancePlan || 'hapvida')
              .trim()
              .toLowerCase() || 'hapvida'
          : null;
      const installments = Math.max(1, Math.min(24, Number(req.body?.installments ?? 1)));
      const initialPaymentCents = Math.max(0, Math.round(Number(req.body?.initialPaymentCents ?? 0)));
      const firstDueDate = String(req.body?.firstDueDate || treatmentDate).trim();
      const notes = req.body?.notes ? String(req.body.notes) : null;
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!patientId || rawItems.length === 0) {
        res.status(400).json({
          error: 'Selecione o paciente e adicione pelo menos um procedimento executado.',
        });
        return;
      }

      const [allDentists, allProcs, [patient]] = await Promise.all([
        db.select().from(dentists),
        db.select().from(procedures),
        db.select().from(patients).where(eq(patients.id, patientId)).limit(1),
      ]);

      if (!patient) {
        res.status(404).json({ error: 'Paciente não encontrado.' });
        return;
      }

      const dentistMap = new Map(allDentists.map((d) => [d.id, d]));
      const procMap = new Map(allProcs.map((p) => [p.id, p]));

      const normalizedItems: {
        procedureId: number;
        executingDentistId: number;
        quantity: number;
        chargedCents: number;
        commissionRateSnapshot: string;
        notes: string | null;
      }[] = [];

      for (const raw of rawItems) {
        const procId = Number(raw.procedureId);
        const execDentistId =
          user.role === 'dentista' && user.dentistId
            ? user.dentistId
            : Number(raw.executingDentistId || req.body?.executingDentistId);
        const qty = Math.max(1, Number(raw.quantity ?? 1));
        const chargedCents = Math.max(0, Math.round(Number(raw.chargedCents ?? 0)));

        const proc = procMap.get(procId);
        const dent = dentistMap.get(execDentistId);
        if (!proc || !dent || chargedCents <= 0) {
          res.status(400).json({
            error:
              'Verifique todos os procedimentos: profissional executante e valor cobrado positivo são obrigatórios.',
          });
          return;
        }

        const rate =
          attendanceType === 'convenio'
            ? 50
            : Number(proc.commissionPercentOverride ?? dent.commissionPercent);
        normalizedItems.push({
          procedureId: procId,
          executingDentistId: execDentistId,
          quantity: qty,
          chargedCents,
          commissionRateSnapshot: String(rate.toFixed(2)),
          notes: raw.notes ? String(raw.notes) : null,
        });
      }

      const primaryExecutingDentistId =
        user.role === 'dentista' && user.dentistId
          ? user.dentistId
          : Number(req.body?.executingDentistId || normalizedItems[0].executingDentistId);

      const totalCents = normalizedItems.reduce((sum, it) => sum + it.chargedCents, 0);

      if (initialPaymentCents > totalCents) {
        res.status(400).json({
          error: 'O valor de entrada/pagamento inicial não pode exceder o total do atendimento.',
        });
        return;
      }

      const result = await db.transaction(async (tx) => {
        const [treatment] = await tx
          .insert(treatments)
          .values({
            patientId,
            executingDentistId: primaryExecutingDentistId,
            appointmentId,
            treatmentDate,
            attendanceType,
            insurancePlan,
            totalCents,
            paymentMethod,
            installments,
            notes,
            createdByUserId: user.id,
          })
          .returning();

        await tx.insert(treatmentItems).values(
          normalizedItems.map((it) => ({
            treatmentId: treatment.id,
            procedureId: it.procedureId,
            executingDentistId: it.executingDentistId,
            quantity: it.quantity,
            chargedCents: it.chargedCents,
            commissionRateSnapshot: it.commissionRateSnapshot,
            notes: it.notes,
          }))
        );

        if (appointmentId) {
          await tx
            .update(appointments)
            .set({ status: 'concluida', updatedAt: new Date() })
            .where(eq(appointments.id, appointmentId));
        }

        const procNames = normalizedItems
          .map((it) => procMap.get(it.procedureId)?.name)
          .filter(Boolean)
          .join(', ');

        const planSuffix =
          attendanceType === 'convenio'
            ? ` [Convênio: ${insurancePlan === 'hapvida' ? 'Hapvida' : insurancePlan}]`
            : '';

        const [receivable] = await tx
          .insert(accountsReceivable)
          .values({
            patientId,
            treatmentId: treatment.id,
            description: `Atendimento #${treatment.id} — ${procNames}${planSuffix}`,
            billingType: attendanceType,
            insurancePlan,
            totalCents,
            paidCents: 0,
            pendingCents: totalCents,
            dueDate: firstDueDate,
            paymentMethod,
            installmentsCount: installments,
            status: 'pendente',
          })
          .returning();

        // Create installments schedule
        const baseInstAmount = Math.floor(totalCents / installments);
        const remainder = totalCents - baseInstAmount * installments;

        for (let idx = 0; idx < installments; idx++) {
          const amount = idx === 0 ? baseInstAmount + remainder : baseInstAmount;
          await tx.insert(receivableInstallments).values({
            receivableId: receivable.id,
            installmentNumber: idx + 1,
            amountCents: amount,
            paidCents: 0,
            dueDate: addMonthsIso(firstDueDate, idx),
            status: 'pendente',
          });
        }

        let initialPaymentResult = null;
        if (initialPaymentCents > 0) {
          initialPaymentResult = await applyPaymentInTx(tx, {
            receivableId: receivable.id,
            amountCents: initialPaymentCents,
            paymentDate: treatmentDate,
            paymentMethod,
            notes: `Pagamento registrado no atendimento #${treatment.id}`,
            userId: user.id,
          });
        }

        return {
          treatment,
          receivable: initialPaymentResult?.receivable ?? receivable,
        };
      });

      await logAudit({
        user,
        action: 'CREATE',
        entity: 'treatments',
        entityId: result.treatment.id,
        details: {
          patientId,
          executingDentistId: primaryExecutingDentistId,
          attendanceType,
          insurancePlan,
          totalCents,
          initialPaymentCents,
        },
      });

      res.status(201).json(result);
    } catch (error) {
      console.error('Erro ao registrar atendimento:', error);
      res.status(500).json({
        error:
          error instanceof Error ? error.message : 'Erro ao registrar atendimento.',
      });
    }
  }
);

// ==================== FINANCEIRO ====================

operationsRouter.get(
  '/finance/receivables',
  requirePermission('viewFinancials'),
  async (_req, res) => {
    try {
      const [recs, insts, pays, allPatients] = await Promise.all([
        db.select().from(accountsReceivable).orderBy(desc(accountsReceivable.createdAt)),
        db
          .select()
          .from(receivableInstallments)
          .orderBy(asc(receivableInstallments.installmentNumber)),
        db.select().from(payments).orderBy(desc(payments.paymentDate), desc(payments.id)),
        db.select({ id: patients.id, fullName: patients.fullName, cpf: patients.cpf }).from(patients),
      ]);

      const patientMap = new Map(allPatients.map((p) => [p.id, p]));
      const today = getTodayIso();

      const enriched = recs.map((r) => {
        const p = patientMap.get(r.patientId);
        const recInsts = insts.filter((i) => i.receivableId === r.id);
        const recPays = pays.filter((py) => py.receivableId === r.id);
        const hasOverdue =
          r.pendingCents > 0 &&
          r.status !== 'cancelado' &&
          recInsts.some((i) => i.status !== 'pago' && i.dueDate < today);

        return {
          ...r,
          displayStatus: hasOverdue ? 'atrasado' : r.status,
          patientName: p?.fullName || 'Paciente',
          patientCpf: p?.cpf || '',
          installments: recInsts,
          payments: recPays,
        };
      });

      res.json({ receivables: enriched });
    } catch (error) {
      console.error('Erro ao carregar contas a receber:', error);
      res.status(500).json({ error: 'Erro ao carregar contas a receber.' });
    }
  }
);

operationsRouter.post(
  '/finance/receivables',
  requirePermission('editFinancials'),
  async (req: AuthRequest, res) => {
    try {
      const patientId = Number(req.body?.patientId);
      const description = String(req.body?.description ?? '').trim();
      const totalCents = Math.round(Number(req.body?.totalCents ?? 0));
      const dueDate = String(req.body?.dueDate || getTodayIso()).trim();
      const paymentMethod = String(req.body?.paymentMethod || 'Pix').trim();
      const installmentsCount = Math.max(1, Math.min(24, Number(req.body?.installmentsCount ?? 1)));

      if (!patientId || !description || totalCents <= 0) {
        res
          .status(400)
          .json({ error: 'Paciente, descrição e valor positivo são obrigatórios.' });
        return;
      }

      const rawBillingType = String(req.body?.billingType ?? '').trim().toLowerCase();
      const billingType: 'particular' | 'convenio' =
        rawBillingType === 'convenio' || isConvenioPaymentMethod(paymentMethod)
          ? 'convenio'
          : 'particular';
      const insurancePlan =
        billingType === 'convenio'
          ? String(req.body?.insurancePlan || 'hapvida').trim().toLowerCase() || 'hapvida'
          : null;

      const created = await db.transaction(async (tx) => {
        const [rec] = await tx
          .insert(accountsReceivable)
          .values({
            patientId,
            description,
            billingType,
            insurancePlan,
            totalCents,
            paidCents: 0,
            pendingCents: totalCents,
            dueDate,
            paymentMethod,
            installmentsCount,
            status: 'pendente',
          })
          .returning();

        const baseInst = Math.floor(totalCents / installmentsCount);
        const rem = totalCents - baseInst * installmentsCount;
        for (let idx = 0; idx < installmentsCount; idx++) {
          await tx.insert(receivableInstallments).values({
            receivableId: rec.id,
            installmentNumber: idx + 1,
            amountCents: idx === 0 ? baseInst + rem : baseInst,
            paidCents: 0,
            dueDate: addMonthsIso(dueDate, idx),
            status: 'pendente',
          });
        }
        return rec;
      });

      await logAudit({
        user: req.authUser,
        action: 'CREATE',
        entity: 'accounts_receivable',
        entityId: created.id,
        details: { patientId, totalCents },
      });

      res.status(201).json({ receivable: created });
    } catch (error) {
      console.error('Erro ao criar conta a receber:', error);
      res.status(500).json({ error: 'Erro ao criar lançamento a receber.' });
    }
  }
);

operationsRouter.post(
  '/finance/receivables/:id/pay',
  requirePermission('editFinancials'),
  async (req: AuthRequest, res) => {
    try {
      const receivableId = Number(req.params['id']);
      const amountCents = Math.round(Number(req.body?.amountCents ?? 0));
      const installmentId = req.body?.installmentId ? Number(req.body.installmentId) : null;
      const paymentDate = String(req.body?.paymentDate || getTodayIso()).trim();
      const paymentMethod = String(req.body?.paymentMethod || 'Pix').trim();
      const notes = req.body?.notes ? String(req.body.notes) : null;

      if (!amountCents || amountCents <= 0) {
        res.status(400).json({ error: 'Informe um valor de pagamento maior que zero.' });
        return;
      }

      const result = await db.transaction((tx) =>
        applyPaymentInTx(tx, {
          receivableId,
          installmentId,
          amountCents,
          paymentDate,
          paymentMethod,
          notes,
          userId: req.authUser!.id,
        })
      );

      await logAudit({
        user: req.authUser,
        action: 'PAYMENT',
        entity: 'accounts_receivable',
        entityId: receivableId,
        details: { amountCents, paymentMethod, paymentId: result.payment.id },
      });

      res.json(result);
    } catch (error) {
      console.error('Erro ao registrar pagamento:', error);
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Falha ao registrar pagamento.',
      });
    }
  }
);

operationsRouter.get(
  '/finance/payables',
  requirePermission('viewFinancials'),
  async (_req, res) => {
    try {
      const list = await db
        .select()
        .from(accountsPayable)
        .orderBy(desc(accountsPayable.dueDate), desc(accountsPayable.id));

      const today = getTodayIso();
      const enriched = list.map((p) => ({
        ...p,
        displayStatus: p.status === 'pendente' && p.dueDate < today ? 'atrasado' : p.status,
      }));
      res.json({ payables: enriched });
    } catch (error) {
      console.error('Erro ao carregar contas a pagar:', error);
      res.status(500).json({ error: 'Erro ao carregar contas a pagar.' });
    }
  }
);

operationsRouter.post(
  '/finance/payables',
  requirePermission('editFinancials'),
  async (req: AuthRequest, res) => {
    try {
      const description = String(req.body?.description ?? '').trim();
      const category = String(req.body?.category ?? '').trim();
      const supplier = String(req.body?.supplier ?? '').trim();
      const amountCents = Math.round(Number(req.body?.amountCents ?? 0));
      const dueDate = String(req.body?.dueDate || getTodayIso()).trim();
      const paidImmediately = Boolean(req.body?.paidImmediately);
      const paidDate = paidImmediately ? String(req.body?.paidDate || getTodayIso()) : null;

      if (!description || !category || !supplier || amountCents <= 0) {
        res.status(400).json({
          error: 'Descrição, categoria, fornecedor e valor positivo são obrigatórios.',
        });
        return;
      }

      const created = await db.transaction(async (tx) => {
        const [payable] = await tx
          .insert(accountsPayable)
          .values({
            description,
            category,
            supplier,
            amountCents,
            dueDate,
            paidDate,
            status: paidImmediately ? 'pago' : 'pendente',
            notes: req.body?.notes || null,
            createdByUserId: req.authUser!.id,
          })
          .returning();

        if (paidImmediately && paidDate) {
          await tx.insert(financialTransactions).values({
            type: 'saida',
            category,
            description: `${description} (${supplier})`,
            amountCents,
            transactionDate: paidDate,
            payableId: payable.id,
          });
        }
        return payable;
      });

      await logAudit({
        user: req.authUser,
        action: 'CREATE',
        entity: 'accounts_payable',
        entityId: created.id,
        details: { description, amountCents },
      });

      res.status(201).json({ payable: created });
    } catch (error) {
      console.error('Erro ao criar conta a pagar:', error);
      res.status(500).json({ error: 'Erro ao cadastrar conta a pagar.' });
    }
  }
);

operationsRouter.post(
  '/finance/payables/:id/pay',
  requirePermission('editFinancials'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const paidDate = String(req.body?.paidDate || getTodayIso()).trim();
      const paymentMethod = String(req.body?.paymentMethod || 'Transferência').trim();

      const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(accountsPayable)
          .where(eq(accountsPayable.id, id))
          .limit(1);
        if (!existing) throw new Error('Conta a pagar não encontrada.');
        if (existing.status === 'pago') throw new Error('Esta conta já foi paga.');

        const [payable] = await tx
          .update(accountsPayable)
          .set({ status: 'pago', paidDate, updatedAt: new Date() })
          .where(eq(accountsPayable.id, id))
          .returning();

        await tx.insert(financialTransactions).values({
          type: 'saida',
          category: existing.category,
          description: `${existing.description} (${existing.supplier})`,
          amountCents: existing.amountCents,
          transactionDate: paidDate,
          paymentMethod,
          payableId: existing.id,
        });

        return payable;
      });

      await logAudit({
        user: req.authUser,
        action: 'PAYMENT',
        entity: 'accounts_payable',
        entityId: id,
        details: { paidDate, amountCents: updated.amountCents },
      });

      res.json({ payable: updated });
    } catch (error) {
      console.error('Erro ao baixar conta a pagar:', error);
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Erro ao registrar pagamento da despesa.',
      });
    }
  }
);

operationsRouter.delete(
  '/finance/payables/:id',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(accountsPayable)
        .where(eq(accountsPayable.id, id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Conta não encontrada.' });
        return;
      }
      if (existing.status === 'pago') {
        res.status(400).json({ error: 'Não é possível excluir uma despesa já quitada.' });
        return;
      }
      await db.delete(accountsPayable).where(eq(accountsPayable.id, id));
      await logAudit({
        user: req.authUser,
        action: 'DELETE',
        entity: 'accounts_payable',
        entityId: id,
      });
      res.json({ deleted: true });
    } catch (error) {
      console.error('Erro ao excluir conta a pagar:', error);
      res.status(500).json({ error: 'Erro ao excluir conta a pagar.' });
    }
  }
);

operationsRouter.get(
  '/finance/cashflow',
  requirePermission('viewFinancials'),
  async (req, res) => {
    try {
      const startDate = String(req.query['startDate'] ?? '').trim();
      const endDate = String(req.query['endDate'] ?? '').trim();
      const billingTypeFilter = String(req.query['billingType'] ?? '').trim().toLowerCase();

      let rows = await db
        .select()
        .from(financialTransactions)
        .orderBy(desc(financialTransactions.transactionDate), desc(financialTransactions.id));

      if (startDate) rows = rows.filter((r) => r.transactionDate >= startDate);
      if (endDate) rows = rows.filter((r) => r.transactionDate <= endDate);

      const particularEntriesCents = rows
        .filter((r) => r.type === 'entrada' && (r.billingType || 'particular') === 'particular')
        .reduce((sum, r) => sum + r.amountCents, 0);
      const convenioEntriesCents = rows
        .filter((r) => r.type === 'entrada' && r.billingType === 'convenio')
        .reduce((sum, r) => sum + r.amountCents, 0);

      if (billingTypeFilter === 'particular' || billingTypeFilter === 'convenio') {
        rows = rows.filter(
          (r) =>
            r.type === 'saida' ||
            (r.billingType || 'particular') === billingTypeFilter
        );
      }

      const totalEntriesCents = rows
        .filter((r) => r.type === 'entrada')
        .reduce((sum, r) => sum + r.amountCents, 0);
      const totalExitsCents = rows
        .filter((r) => r.type === 'saida')
        .reduce((sum, r) => sum + r.amountCents, 0);

      res.json({
        transactions: rows,
        totalEntriesCents,
        particularEntriesCents,
        convenioEntriesCents,
        totalExitsCents,
        balanceCents: totalEntriesCents - totalExitsCents,
      });
    } catch (error) {
      console.error('Erro ao carregar fluxo de caixa:', error);
      res.status(500).json({ error: 'Erro ao carregar fluxo de caixa.' });
    }
  }
);

// ==================== COMISSÕES ====================

operationsRouter.get('/commissions', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const dentistFilter = req.query['dentistId'] ? Number(req.query['dentistId']) : null;
    const statusFilter = String(req.query['status'] ?? '').trim();

    if (user.role === 'recepcao' && !user.permissions.viewFinancials) {
      res.status(403).json({ error: 'Sem permissão para visualizar comissões.' });
      return;
    }

    let rows = await db
      .select()
      .from(commissions)
      .orderBy(desc(commissions.createdAt));

    if (user.role === 'dentista') {
      if (!user.dentistId) {
        res.json({ commissions: [], summaryByDentist: [] });
        return;
      }
      rows = rows.filter((c) => c.dentistId === user.dentistId);
    } else if (dentistFilter) {
      rows = rows.filter((c) => c.dentistId === dentistFilter);
    }

    if (statusFilter) {
      rows = rows.filter((c) => c.status === statusFilter);
    }

    const [allDentists, allTreats, allPatients, allItems, allProcs, allPayments] =
      await Promise.all([
        db.select().from(dentists),
        db.select().from(treatments),
        db.select({ id: patients.id, fullName: patients.fullName }).from(patients),
        db.select().from(treatmentItems),
        db.select({ id: procedures.id, name: procedures.name }).from(procedures),
        db.select().from(payments),
      ]);

    const dentistMap = new Map(allDentists.map((d) => [d.id, d]));
    const treatMap = new Map(allTreats.map((t) => [t.id, t]));
    const patientMap = new Map(allPatients.map((p) => [p.id, p.fullName]));
    const itemMap = new Map(allItems.map((i) => [i.id, i]));
    const procMap = new Map(allProcs.map((p) => [p.id, p.name]));
    const payMap = new Map(allPayments.map((p) => [p.id, p]));

    const enriched = rows.map((c) => {
      const dent = dentistMap.get(c.dentistId);
      const treat = treatMap.get(c.treatmentId);
      const item = c.treatmentItemId ? itemMap.get(c.treatmentItemId) : null;
      const pay = payMap.get(c.paymentId);
      return {
        ...c,
        dentistName: dent?.fullName || 'Dentista',
        patientName: treat ? patientMap.get(treat.patientId) || 'Paciente' : 'Paciente',
        procedureName: item ? procMap.get(item.procedureId) || 'Procedimento' : 'Atendimento',
        paymentDate: pay?.paymentDate || treat?.treatmentDate || '',
        paymentMethod: pay?.paymentMethod || '',
      };
    });

    const summaryMap = new Map<
      number,
      {
        dentistId: number;
        dentistName: string;
        specialty: string;
        pendingCents: number;
        paidCents: number;
        baseReceivedCents: number;
        count: number;
      }
    >();

    for (const row of enriched) {
      const dent = dentistMap.get(row.dentistId);
      const cur = summaryMap.get(row.dentistId) || {
        dentistId: row.dentistId,
        dentistName: dent?.fullName || 'Dentista',
        specialty: dent?.specialty || '',
        pendingCents: 0,
        paidCents: 0,
        baseReceivedCents: 0,
        count: 0,
      };
      if (row.status === 'pendente') cur.pendingCents += row.commissionAmountCents;
      if (row.status === 'pago') cur.paidCents += row.commissionAmountCents;
      cur.baseReceivedCents += row.baseReceivedCents;
      cur.count += 1;
      summaryMap.set(row.dentistId, cur);
    }

    res.json({
      commissions: enriched,
      summaryByDentist: Array.from(summaryMap.values()),
    });
  } catch (error) {
    console.error('Erro ao carregar comissões:', error);
    res.status(500).json({ error: 'Erro ao carregar comissões.' });
  }
});

operationsRouter.post(
  '/commissions/pay',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      const ids: number[] = Array.isArray(req.body?.commissionIds)
        ? req.body.commissionIds.map(Number).filter(Number.isInteger)
        : [];
      const paidDate = String(req.body?.paidDate || getTodayIso()).trim();
      const paymentMethod = String(req.body?.paymentMethod || 'Transferência').trim();

      if (ids.length === 0) {
        res.status(400).json({ error: 'Selecione ao menos uma comissão pendente para pagar.' });
        return;
      }

      const paidRows = await db.transaction(async (tx) => {
        const targets = await tx
          .select()
          .from(commissions)
          .where(inArray(commissions.id, ids));

        const pendingTargets = targets.filter((c) => c.status === 'pendente');
        if (pendingTargets.length === 0) {
          throw new Error('Nenhuma comissão pendente válida selecionada.');
        }

        const allDents = await tx.select().from(dentists);
        const dentMap = new Map(allDents.map((d) => [d.id, d.fullName]));

        const updatedList = [];
        for (const comm of pendingTargets) {
          const [u] = await tx
            .update(commissions)
            .set({ status: 'pago', paidDate, notes: req.body?.notes || null })
            .where(eq(commissions.id, comm.id))
            .returning();
          updatedList.push(u);

          await tx.insert(financialTransactions).values({
            type: 'saida',
            category: 'Pagamento de Comissão',
            description: `Comissão — ${dentMap.get(comm.dentistId) || 'Dentista'} (Atendimento #${comm.treatmentId})`,
            amountCents: comm.commissionAmountCents,
            transactionDate: paidDate,
            paymentMethod,
            commissionId: comm.id,
          });
        }
        return updatedList;
      });

      await logAudit({
        user: req.authUser,
        action: 'PAYMENT',
        entity: 'commissions',
        entityId: ids.join(','),
        details: { paidDate, count: paidRows.length },
      });

      res.json({ paid: paidRows });
    } catch (error) {
      console.error('Erro ao pagar comissões:', error);
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Erro ao registrar pagamento de comissão.',
      });
    }
  }
);
