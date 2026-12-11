import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  accountsPayable,
  accountsReceivable,
  appointments,
  auditLogs,
  clinicSettings,
  commissions,
  dentists,
  financialTransactions,
  integrationLogs,
  patientBudgets,
  patients,
  payments,
  procedures,
  treatmentItems,
  treatments,
  users,
  whatsappMessages,
} from '../../db/schema.ts';
import { hashPassword } from '../../lib/security.ts';
import {
  requireAuth,
  requireRoles,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { logAudit } from '../audit.ts';
import {
  dispatchMetaWhatsAppMessage,
  getWhatsAppConfigStatus,
  processInboundWhatsAppReply,
  renderReminderTemplate,
} from '../whatsapp.ts';

export const analyticsRouter = Router();

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function getLastNMonths(n: number): { key: string; label: string }[] {
  const monthsPt = [
    'Jan',
    'Fev',
    'Mar',
    'Abr',
    'Mai',
    'Jun',
    'Jul',
    'Ago',
    'Set',
    'Out',
    'Nov',
    'Dez',
  ];
  const now = new Date();
  const list: { key: string; label: string }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const label = `${monthsPt[dt.getMonth()]}/${String(dt.getFullYear()).slice(-2)}`;
    list.push({ key, label });
  }
  return list;
}

// ==================== DASHBOARD ====================

analyticsRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const today = getTodayIso();
    const currentMonth = getMonthKey(today);

    const [
      allPatients,
      allDentists,
      allProcs,
      allAppts,
      allTreats,
      allItems,
      allReceivables,
      allPayables,
      allTransactions,
      allCommissions,
      waStatus,
    ] = await Promise.all([
      db.select().from(patients),
      db.select().from(dentists),
      db.select().from(procedures),
      db.select().from(appointments),
      db.select().from(treatments),
      db.select().from(treatmentItems),
      db.select().from(accountsReceivable),
      db.select().from(accountsPayable),
      db.select().from(financialTransactions),
      db.select().from(commissions),
      getWhatsAppConfigStatus(),
    ]);

    const patientMap = new Map(allPatients.map((p) => [p.id, p]));
    const dentistMap = new Map(allDentists.map((d) => [d.id, d]));
    const procMap = new Map(allProcs.map((p) => [p.id, p]));

    const isDentist = user.role === 'dentista';
    const dentistId = user.dentistId;

    const scopedAppts = isDentist
      ? allAppts.filter((a) => a.dentistId === dentistId)
      : allAppts;

    const scopedItems = isDentist
      ? allItems.filter((it) => it.executingDentistId === dentistId)
      : allItems;

    const scopedCommissions = isDentist
      ? allCommissions.filter((c) => c.dentistId === dentistId)
      : allCommissions;

    const treatMapAll = new Map(allTreats.map((t) => [t.id, t]));
    const recMapAll = new Map(allReceivables.map((r) => [r.id, r]));
    const payTxList = await db.select().from(payments);
    const payMapAll = new Map(payTxList.map((p) => [p.id, p]));

    const getTxBillingType = (t: (typeof allTransactions)[number]): 'particular' | 'convenio' => {
      if (t.billingType === 'convenio') return 'convenio';
      const p = t.paymentId ? payMapAll.get(t.paymentId) : null;
      const r = p ? recMapAll.get(p.receivableId) : null;
      if (r?.billingType === 'convenio') return 'convenio';
      if (
        (t.paymentMethod || '').toLowerCase().includes('hapvida') ||
        (t.paymentMethod || '').toLowerCase().includes('conv')
      ) {
        return 'convenio';
      }
      return 'particular';
    };

    // Revenue & expenses calculated ONLY from real financialTransactions / payments
    const dayEntryTxs = isDentist
      ? []
      : allTransactions.filter((t) => t.type === 'entrada' && t.transactionDate === today);
    const dayRevenueCents = dayEntryTxs.reduce((sum, t) => sum + t.amountCents, 0);
    const particularDayRevenueCents = dayEntryTxs
      .filter((t) => getTxBillingType(t) === 'particular')
      .reduce((sum, t) => sum + t.amountCents, 0);
    const convenioDayRevenueCents = dayEntryTxs
      .filter((t) => getTxBillingType(t) === 'convenio')
      .reduce((sum, t) => sum + t.amountCents, 0);

    const monthEntryTxs = isDentist
      ? []
      : allTransactions.filter(
          (t) => t.type === 'entrada' && getMonthKey(t.transactionDate) === currentMonth
        );

    const monthRevenueCents = isDentist
      ? scopedCommissions
          .filter((c) => c.createdAt.toISOString().slice(0, 7) === currentMonth)
          .reduce((sum, c) => sum + c.baseReceivedCents, 0)
      : monthEntryTxs.reduce((sum, t) => sum + t.amountCents, 0);

    const particularMonthRevenueCents = isDentist
      ? scopedCommissions
          .filter((c) => {
            const tr = treatMapAll.get(c.treatmentId);
            return (
              c.createdAt.toISOString().slice(0, 7) === currentMonth &&
              (tr?.attendanceType || 'particular') === 'particular'
            );
          })
          .reduce((sum, c) => sum + c.baseReceivedCents, 0)
      : monthEntryTxs
          .filter((t) => getTxBillingType(t) === 'particular')
          .reduce((sum, t) => sum + t.amountCents, 0);

    const convenioMonthRevenueCents = isDentist
      ? scopedCommissions
          .filter((c) => {
            const tr = treatMapAll.get(c.treatmentId);
            return (
              c.createdAt.toISOString().slice(0, 7) === currentMonth &&
              tr?.attendanceType === 'convenio'
            );
          })
          .reduce((sum, c) => sum + c.baseReceivedCents, 0)
      : monthEntryTxs
          .filter((t) => getTxBillingType(t) === 'convenio')
          .reduce((sum, t) => sum + t.amountCents, 0);

    const monthExpensesCents = isDentist
      ? 0
      : allTransactions
          .filter(
            (t) => t.type === 'saida' && getMonthKey(t.transactionDate) === currentMonth
          )
          .reduce((sum, t) => sum + t.amountCents, 0);

    const estimatedProfitCents = monthRevenueCents - monthExpensesCents;

    const completedConsultationsCount = scopedAppts.filter(
      (a) => a.status === 'concluida' && getMonthKey(a.date) === currentMonth
    ).length;

    const scheduledConsultationsCount = scopedAppts.filter((a) =>
      ['agendada', 'confirmada', 'em_atendimento'].includes(a.status)
    ).length;

    const cancelledConsultationsCount = scopedAppts.filter(
      (a) =>
        ['cancelada', 'nao_compareceu'].includes(a.status) &&
        getMonthKey(a.date) === currentMonth
    ).length;

    const activePatientsCount = isDentist
      ? new Set([
          ...scopedAppts.map((a) => a.patientId),
          ...allTreats
            .filter((t) => t.executingDentistId === dentistId)
            .map((t) => t.patientId),
        ]).size
      : allPatients.filter((p) => p.active).length;

    const activeReceivables = allReceivables.filter((r) => r.status !== 'cancelado');
    const pendingReceivablesCents = isDentist
      ? scopedCommissions
          .filter((c) => c.status === 'pendente')
          .reduce((sum, c) => sum + c.commissionAmountCents, 0)
      : activeReceivables.reduce((sum, r) => sum + r.pendingCents, 0);

    const particularPendingReceivablesCents = isDentist
      ? 0
      : activeReceivables
          .filter((r) => (r.billingType || 'particular') === 'particular')
          .reduce((sum, r) => sum + r.pendingCents, 0);

    const convenioPendingReceivablesCents = isDentist
      ? 0
      : activeReceivables
          .filter((r) => r.billingType === 'convenio')
          .reduce((sum, r) => sum + r.pendingCents, 0);

    const pendingPayablesCents = isDentist
      ? 0
      : allPayables
          .filter((p) => p.status === 'pendente' || p.status === 'atrasado')
          .reduce((sum, p) => sum + p.amountCents, 0);

    // Monthly series (6 months)
    const months = getLastNMonths(6);
    const monthlySeries = months.map((m) => {
      const mEntries = isDentist
        ? []
        : allTransactions.filter(
            (t) => t.type === 'entrada' && getMonthKey(t.transactionDate) === m.key
          );
      const revenue = mEntries.reduce((sum, t) => sum + t.amountCents, 0);
      const particularRevenue = mEntries
        .filter((t) => getTxBillingType(t) === 'particular')
        .reduce((sum, t) => sum + t.amountCents, 0);
      const convenioRevenue = mEntries
        .filter((t) => getTxBillingType(t) === 'convenio')
        .reduce((sum, t) => sum + t.amountCents, 0);
      const expenses = isDentist
        ? 0
        : allTransactions
            .filter((t) => t.type === 'saida' && getMonthKey(t.transactionDate) === m.key)
            .reduce((sum, t) => sum + t.amountCents, 0);
      return {
        month: m.label,
        revenueCents: revenue,
        particularRevenueCents: particularRevenue,
        convenioRevenueCents: convenioRevenue,
        expensesCents: expenses,
        profitCents: revenue - expenses,
      };
    });

    // Top procedures
    const procCounts = new Map<string, { name: string; count: number; totalCents: number }>();
    for (const item of scopedItems) {
      const name = procMap.get(item.procedureId)?.name || 'Procedimento';
      const cur = procCounts.get(name) || { name, count: 0, totalCents: 0 };
      cur.count += item.quantity;
      cur.totalCents += item.chargedCents;
      procCounts.set(name, cur);
    }
    const topProcedures = Array.from(procCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    // Production by executing dentist
    const dentProdMap = new Map<
      number,
      { dentistId: number; name: string; totalCents: number; count: number }
    >();
    for (const item of scopedItems) {
      const dentName = dentistMap.get(item.executingDentistId)?.fullName || 'Dentista';
      const cur = dentProdMap.get(item.executingDentistId) || {
        dentistId: item.executingDentistId,
        name: dentName,
        totalCents: 0,
        count: 0,
      };
      cur.totalCents += item.chargedCents;
      cur.count += item.quantity;
      dentProdMap.set(item.executingDentistId, cur);
    }
    const productionByDentist = Array.from(dentProdMap.values()).sort(
      (a, b) => b.totalCents - a.totalCents
    );

    // Upcoming appointments
    const upcomingAppointments = scopedAppts
      .filter(
        (a) =>
          a.date >= today &&
          ['agendada', 'confirmada', 'em_atendimento'].includes(a.status)
      )
      .sort((a, b) =>
        a.date === b.date
          ? a.startTime.localeCompare(b.startTime)
          : a.date.localeCompare(b.date)
      )
      .slice(0, 8)
      .map((a) => ({
        ...a,
        patientName: patientMap.get(a.patientId)?.fullName || 'Paciente',
        dentistName: dentistMap.get(a.dentistId)?.fullName || 'Dentista',
        procedureName: a.procedureId
          ? procMap.get(a.procedureId)?.name || 'Procedimento'
          : 'Avaliação',
      }));

    // Real system alerts
    const alerts: { id: string; level: 'info' | 'warning' | 'danger'; title: string; detail: string }[] = [];

    const unconfirmedSoon = scopedAppts.filter(
      (a) => a.date >= today && a.status === 'agendada'
    ).length;
    if (unconfirmedSoon > 0) {
      alerts.push({
        id: 'unconfirmed-appts',
        level: 'warning',
        title: `${unconfirmedSoon} consulta(s) aguardando confirmação`,
        detail: 'Acompanhe na Agenda ou Central WhatsApp para reduzir faltas.',
      });
    }

    if (!isDentist) {
      const overdueReceivables = allReceivables.filter(
        (r) => r.pendingCents > 0 && r.status !== 'cancelado' && r.dueDate < today
      );
      if (overdueReceivables.length > 0) {
        alerts.push({
          id: 'overdue-rec',
          level: 'danger',
          title: `${overdueReceivables.length} conta(s) a receber vencida(s)`,
          detail: 'Verifique os recebimentos pendentes no módulo Financeiro.',
        });
      }

      const overduePayables = allPayables.filter(
        (p) => p.status === 'pendente' && p.dueDate < today
      );
      if (overduePayables.length > 0) {
        alerts.push({
          id: 'overdue-pay',
          level: 'danger',
          title: `${overduePayables.length} conta(s) a pagar vencida(s)`,
          detail: 'Existem despesas com vencimento anterior à data atual.',
        });
      }

      if (!waStatus.configured) {
        alerts.push({
          id: 'wa-unconfigured',
          level: 'info',
          title: 'Central WhatsApp: Integração não configurada',
          detail:
            'Configure as credenciais oficiais da Meta Cloud API e valide a coexistência antes de ativar envios.',
        });
      }
    }

    res.json({
      kpis: {
        dayRevenueCents,
        particularDayRevenueCents,
        convenioDayRevenueCents,
        monthRevenueCents,
        particularMonthRevenueCents,
        convenioMonthRevenueCents,
        monthExpensesCents,
        estimatedProfitCents,
        completedConsultationsCount,
        scheduledConsultationsCount,
        cancelledConsultationsCount,
        activePatientsCount,
        pendingReceivablesCents,
        particularPendingReceivablesCents,
        convenioPendingReceivablesCents,
        pendingPayablesCents,
      },
      monthlySeries,
      topProcedures,
      productionByDentist,
      upcomingAppointments,
      alerts,
    });
  } catch (error) {
    console.error('Erro ao carregar dashboard:', error);
    res.status(500).json({ error: 'Erro ao carregar indicadores do dashboard.' });
  }
});

// ==================== RELATÓRIOS ====================

analyticsRouter.get('/reports', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    if (user.role === 'recepcao' && !user.permissions.viewReports) {
      res.status(403).json({ error: 'Sem permissão para acessar relatórios gerenciais.' });
      return;
    }

    const startDate = String(req.query['startDate'] ?? '').trim();
    const endDate = String(req.query['endDate'] ?? '').trim();
    const billingTypeFilter = String(req.query['billingType'] ?? '').trim().toLowerCase();
    const dentistIdParam = req.query['dentistId'] ? Number(req.query['dentistId']) : null;
    const effectiveDentistId =
      user.role === 'dentista' ? user.dentistId : dentistIdParam;

    const [
      allTransactions,
      allAppts,
      allItems,
      allTreats,
      allComms,
      allRecs,
      allPays,
      allDentists,
      allPatients,
      allProcs,
    ] = await Promise.all([
      db.select().from(financialTransactions),
      db.select().from(appointments),
      db.select().from(treatmentItems),
      db.select().from(treatments),
      db.select().from(commissions),
      db.select().from(accountsReceivable),
      db.select().from(accountsPayable),
      db.select().from(dentists),
      db.select().from(patients),
      db.select().from(procedures),
    ]);

    const dentistMap = new Map(allDentists.map((d) => [d.id, d.fullName]));
    const patientMap = new Map(allPatients.map((p) => [p.id, p.fullName]));
    const procMap = new Map(allProcs.map((p) => [p.id, p.name]));
    const treatMap = new Map(allTreats.map((t) => [t.id, t]));

    const inRange = (d: string) => {
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    };

    const matchesBilling = (bt?: string | null) => {
      if (billingTypeFilter !== 'particular' && billingTypeFilter !== 'convenio') return true;
      return (bt || 'particular') === billingTypeFilter;
    };

    const filteredAppts = allAppts.filter(
      (a) =>
        inRange(a.date) &&
        (!effectiveDentistId || a.dentistId === effectiveDentistId) &&
        matchesBilling(a.attendanceType)
    );

    const filteredItems = allItems.filter((it) => {
      const treat = treatMap.get(it.treatmentId);
      if (!treat || !inRange(treat.treatmentDate)) return false;
      if (effectiveDentistId && it.executingDentistId !== effectiveDentistId) return false;
      if (!matchesBilling(treat.attendanceType)) return false;
      return true;
    });

    const filteredComms = allComms.filter((c) => {
      const dt = c.createdAt.toISOString().slice(0, 10);
      if (!inRange(dt)) return false;
      if (effectiveDentistId && c.dentistId !== effectiveDentistId) return false;
      const treat = treatMap.get(c.treatmentId);
      if (!matchesBilling(treat?.attendanceType)) return false;
      return true;
    });

    const isDentist = user.role === 'dentista';
    const rangeTx = isDentist
      ? []
      : allTransactions.filter((t) => inRange(t.transactionDate));

    const entryTx = rangeTx.filter((t) => t.type === 'entrada');
    const particularRevenueCents = entryTx
      .filter((t) => (t.billingType || 'particular') === 'particular')
      .reduce((s, t) => s + t.amountCents, 0);
    const convenioRevenueCents = entryTx
      .filter((t) => t.billingType === 'convenio')
      .reduce((s, t) => s + t.amountCents, 0);

    const filteredEntryTx = entryTx.filter((t) => matchesBilling(t.billingType));
    const revenueCents = filteredEntryTx.reduce((s, t) => s + t.amountCents, 0);
    const expensesCents = rangeTx
      .filter((t) => t.type === 'saida')
      .reduce((s, t) => s + t.amountCents, 0);

    const productionMap = new Map<
      number,
      {
        dentistName: string;
        proceduresCount: number;
        totalCents: number;
        particularCents: number;
        convenioCents: number;
      }
    >();
    for (const it of filteredItems) {
      const treat = treatMap.get(it.treatmentId);
      const isConv = treat?.attendanceType === 'convenio';
      const cur = productionMap.get(it.executingDentistId) || {
        dentistName: dentistMap.get(it.executingDentistId) || 'Dentista',
        proceduresCount: 0,
        totalCents: 0,
        particularCents: 0,
        convenioCents: 0,
      };
      cur.proceduresCount += it.quantity;
      cur.totalCents += it.chargedCents;
      if (isConv) cur.convenioCents += it.chargedCents;
      else cur.particularCents += it.chargedCents;
      productionMap.set(it.executingDentistId, cur);
    }

    const proceduresAggMap = new Map<
      number,
      {
        procedureName: string;
        billingScope: string;
        quantity: number;
        totalCents: number;
      }
    >();
    const procFullMap = new Map(allProcs.map((p) => [p.id, p]));
    for (const it of filteredItems) {
      const p = procFullMap.get(it.procedureId);
      const cur = proceduresAggMap.get(it.procedureId) || {
        procedureName: p?.name || 'Procedimento',
        billingScope: p?.billingScope || 'particular',
        quantity: 0,
        totalCents: 0,
      };
      cur.quantity += it.quantity;
      cur.totalCents += it.chargedCents;
      proceduresAggMap.set(it.procedureId, cur);
    }

    res.json({
      financialSummary: {
        revenueCents,
        particularRevenueCents,
        convenioRevenueCents,
        expensesCents,
        profitCents: revenueCents - expensesCents,
      },
      appointmentsSummary: {
        total: filteredAppts.length,
        completed: filteredAppts.filter((a) => a.status === 'concluida').length,
        cancelled: filteredAppts.filter((a) => a.status === 'cancelada').length,
        noShow: filteredAppts.filter((a) => a.status === 'nao_compareceu').length,
      },
      appointments: filteredAppts.map((a) => ({
        id: a.id,
        date: a.date,
        startTime: a.startTime,
        patientName: patientMap.get(a.patientId) || 'Paciente',
        dentistName: dentistMap.get(a.dentistId) || 'Dentista',
        procedureName: a.procedureId
          ? procMap.get(a.procedureId) || 'Procedimento'
          : 'Avaliação',
        attendanceType: a.attendanceType || 'particular',
        insurancePlan: a.insurancePlan || null,
        status: a.status,
      })),
      proceduresExecuted: Array.from(proceduresAggMap.values()).sort(
        (a, b) => b.totalCents - a.totalCents
      ),
      productionByDentist: Array.from(productionMap.values()).sort(
        (a, b) => b.totalCents - a.totalCents
      ),
      commissions: filteredComms.map((c) => {
        const treat = treatMap.get(c.treatmentId);
        return {
          id: c.id,
          dentistName: dentistMap.get(c.dentistId) || 'Dentista',
          baseReceivedCents: c.baseReceivedCents,
          commissionRate: c.commissionRate,
          commissionAmountCents: c.commissionAmountCents,
          attendanceType: treat?.attendanceType || 'particular',
          status: c.status,
          paidDate: c.paidDate,
        };
      }),
      receivables: isDentist
        ? []
        : allRecs
            .filter((r) => inRange(r.dueDate) && matchesBilling(r.billingType))
            .map((r) => ({
              ...r,
              patientName: patientMap.get(r.patientId) || 'Paciente',
            })),
      payables: isDentist
        ? []
        : allPays.filter((p) => inRange(p.dueDate)),
    });
  } catch (error) {
    console.error('Erro ao gerar relatórios:', error);
    res.status(500).json({ error: 'Erro ao gerar relatórios.' });
  }
});

// ==================== CENTRAL WHATSAPP ====================

analyticsRouter.get(
  '/whatsapp/status',
  requireRoles('admin', 'recepcao'),
  async (_req, res) => {
    try {
      const [config, messages, logs, allPatients, allAppts] = await Promise.all([
        getWhatsAppConfigStatus(),
        db.select().from(whatsappMessages).orderBy(desc(whatsappMessages.createdAt)),
        db.select().from(integrationLogs).orderBy(desc(integrationLogs.createdAt)).limit(50),
        db.select().from(patients),
        db.select().from(appointments),
      ]);

      const patientMap = new Map(allPatients.map((p) => [p.id, p]));
      const apptMap = new Map(allAppts.map((a) => [a.id, a]));

      const enrichedMessages = messages.map((m) => {
        const p = patientMap.get(m.patientId);
        const a = m.appointmentId ? apptMap.get(m.appointmentId) : null;
        return {
          ...m,
          patientName: p?.fullName || 'Paciente',
          appointmentDate: a?.date || null,
          appointmentTime: a?.startTime || null,
          appointmentStatus: a?.status || null,
        };
      });

      const unconfirmedAppointments = allAppts
        .filter((a) => a.status === 'agendada')
        .map((a) => ({
          ...a,
          patientName: patientMap.get(a.patientId)?.fullName || 'Paciente',
          patientPhone:
            patientMap.get(a.patientId)?.whatsapp ||
            patientMap.get(a.patientId)?.phone ||
            '',
        }));

      res.json({
        config,
        summary: {
          sent: enrichedMessages.filter((m) =>
            ['enviada', 'entregue', 'lida'].includes(m.status)
          ).length,
          confirmed: enrichedMessages.filter((m) => m.status === 'confirmada').length,
          declined: enrichedMessages.filter((m) => m.status === 'recusada').length,
          pending: enrichedMessages.filter((m) =>
            ['pendente', 'pendente_configuracao'].includes(m.status)
          ).length,
          failed: enrichedMessages.filter((m) => m.status === 'falha').length,
        },
        messages: enrichedMessages,
        unconfirmedAppointments,
        integrationLogs: logs,
      });
    } catch (error) {
      console.error('Erro na central WhatsApp:', error);
      res.status(500).json({ error: 'Erro ao carregar Central WhatsApp.' });
    }
  }
);

analyticsRouter.post(
  '/whatsapp/queue-reminders',
  requireRoles('admin', 'recepcao'),
  async (req: AuthRequest, res) => {
    try {
      const reminderType = req.body?.reminderType === '2h' ? '2h' : '24h';
      const [config, [settings], appts, allPatients, existingMessages] = await Promise.all([
        getWhatsAppConfigStatus(),
        db.select().from(clinicSettings).limit(1),
        db.select().from(appointments),
        db.select().from(patients),
        db.select().from(whatsappMessages),
      ]);

      const patientMap = new Map(allPatients.map((p) => [p.id, p]));
      const today = getTodayIso();

      const candidates = appts.filter(
        (a) => a.status === 'agendada' && a.date >= today
      );

      let queuedCount = 0;
      let skippedDuplicates = 0;

      for (const appt of candidates) {
        const alreadyExists = existingMessages.some(
          (m) =>
            m.appointmentId === appt.id &&
            m.reminderType === reminderType &&
            m.direction === 'outbound'
        );
        if (alreadyExists) {
          skippedDuplicates++;
          continue;
        }

        const patient = patientMap.get(appt.patientId);
        if (!patient) continue;

        const template =
          reminderType === '24h'
            ? settings?.reminderTemplateFirst ||
              'Olá, [NOME DO PACIENTE]! Tudo bem? Estamos passando para lembrar que você tem uma consulta na Vitale Clínica Integrada.\n\nData: [DATA]\nHorário: [HORÁRIO]\n\nPor favor, confirme sua presença.'
            : settings?.reminderTemplateSecond ||
              'Olá, [NOME DO PACIENTE]! Sua consulta na Vitale Clínica Integrada é hoje às [HORÁRIO]. Confirma sua presença?';

        const body = renderReminderTemplate(
          template,
          patient.fullName,
          appt.date,
          appt.startTime
        );
        const targetPhone = patient.whatsapp || patient.phone;

        if (config.configured) {
          const sendRes = await dispatchMetaWhatsAppMessage({
            toPhone: targetPhone,
            bodyText: body,
          });
          await db.insert(whatsappMessages).values({
            appointmentId: appt.id,
            patientId: patient.id,
            phone: targetPhone,
            direction: 'outbound',
            reminderType,
            messageBody: body,
            status: sendRes.ok ? 'enviada' : 'falha',
            providerMessageId: sendRes.providerMessageId ?? null,
            errorMessage: sendRes.error ?? null,
            sentAt: sendRes.ok ? new Date() : null,
          });
        } else {
          await db.insert(whatsappMessages).values({
            appointmentId: appt.id,
            patientId: patient.id,
            phone: targetPhone,
            direction: 'outbound',
            reminderType,
            messageBody: body,
            status: 'pendente_configuracao',
            errorMessage:
              'Integração Meta WhatsApp Cloud API não configurada. Envio real aguardando credenciais e validação de coexistência.',
          });
        }
        queuedCount++;
      }

      await db.insert(integrationLogs).values({
        integration: 'whatsapp_cloud_api',
        eventType: 'queue_reminders',
        status: config.configured ? 'dispatched' : 'blocked_unconfigured',
        payload: { reminderType, queuedCount, skippedDuplicates },
      });

      res.json({
        configured: config.configured,
        queuedCount,
        skippedDuplicates,
      });
    } catch (error) {
      console.error('Erro ao enfileirar lembretes:', error);
      res.status(500).json({ error: 'Erro ao processar fila de lembretes WhatsApp.' });
    }
  }
);

analyticsRouter.post(
  '/whatsapp/retry/:id',
  requireRoles('admin', 'recepcao'),
  async (req, res) => {
    try {
      const id = Number(req.params['id']);
      const config = await getWhatsAppConfigStatus();
      const [msg] = await db
        .select()
        .from(whatsappMessages)
        .where(eq(whatsappMessages.id, id))
        .limit(1);

      if (!msg) {
        res.status(404).json({ error: 'Mensagem não encontrada.' });
        return;
      }
      if (msg.retryCount >= 3) {
        res.status(400).json({ error: 'Limite máximo de 3 tentativas atingido para esta mensagem.' });
        return;
      }

      if (!config.configured) {
        res.status(400).json({
          error:
            'Integração WhatsApp Business Cloud API não está configurada. Configure as credenciais da Meta antes de reenviar.',
        });
        return;
      }

      const sendRes = await dispatchMetaWhatsAppMessage({
        toPhone: msg.phone,
        bodyText: msg.messageBody,
      });

      const [updated] = await db
        .update(whatsappMessages)
        .set({
          retryCount: msg.retryCount + 1,
          status: sendRes.ok ? 'enviada' : 'falha',
          providerMessageId: sendRes.providerMessageId ?? msg.providerMessageId,
          errorMessage: sendRes.error ?? null,
          sentAt: sendRes.ok ? new Date() : msg.sentAt,
        })
        .where(eq(whatsappMessages.id, id))
        .returning();

      res.json({ message: updated });
    } catch (error) {
      console.error('Erro no reenvio WhatsApp:', error);
      res.status(500).json({ error: 'Erro ao tentar reenviar mensagem.' });
    }
  }
);

// Official Meta Webhook verification + inbound delivery/reply endpoint
analyticsRouter.get('/whatsapp/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const verifyToken = process.env['WHATSAPP_WEBHOOK_VERIFY_TOKEN']?.trim();

  if (mode === 'subscribe' && verifyToken && token === verifyToken) {
    res.status(200).send(challenge);
    return;
  }
  res.status(403).json({ error: 'Webhook verification failed.' });
});

analyticsRouter.post('/whatsapp/webhook', async (req, res) => {
  try {
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0]?.value;
    const inbound = change?.messages?.[0];

    if (inbound) {
      const fromPhone = String(inbound.from ?? '');
      const text =
        inbound.interactive?.button_reply?.title ||
        inbound.text?.body ||
        '';
      if (fromPhone && text) {
        await processInboundWhatsAppReply({ phone: fromPhone, text });
      }
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error('Erro no webhook WhatsApp:', error);
    res.status(500).json({ error: 'Webhook error' });
  }
});

// ==================== CONFIGURAÇÕES, USUÁRIOS, AUDITORIA & BACKUP ====================

analyticsRouter.get('/settings', requireAuth, async (_req, res) => {
  try {
    let [settings] = await db.select().from(clinicSettings).limit(1);
    if (!settings) {
      [settings] = await db
        .insert(clinicSettings)
        .values({ clinicName: 'Vitale Clínica Integrada' })
        .returning();
    }
    const waStatus = await getWhatsAppConfigStatus();
    res.json({ settings, whatsappStatus: waStatus });
  } catch (error) {
    console.error('Erro ao carregar configurações:', error);
    res.status(500).json({ error: 'Erro ao carregar configurações.' });
  }
});

analyticsRouter.put(
  '/settings',
  requireRoles('admin'),
  async (req: AuthRequest, res) => {
    try {
      let [existing] = await db.select().from(clinicSettings).limit(1);
      if (!existing) {
        [existing] = await db
          .insert(clinicSettings)
          .values({ clinicName: 'Vitale Clínica Integrada' })
          .returning();
      }

      const [updated] = await db
        .update(clinicSettings)
        .set({
          clinicName: String(req.body?.clinicName ?? existing.clinicName),
          cnpj: String(req.body?.cnpj ?? existing.cnpj ?? ''),
          phone: String(req.body?.phone ?? existing.phone ?? ''),
          whatsappNumber: String(req.body?.whatsappNumber ?? existing.whatsappNumber ?? ''),
          email: String(req.body?.email ?? existing.email ?? ''),
          address: String(req.body?.address ?? existing.address ?? ''),
          openingHours: Array.isArray(req.body?.openingHours)
            ? req.body.openingHours
            : existing.openingHours,
          paymentMethods: Array.isArray(req.body?.paymentMethods)
            ? req.body.paymentMethods
            : existing.paymentMethods,
          reminderFirstHours: Number(
            req.body?.reminderFirstHours ?? existing.reminderFirstHours
          ),
          reminderSecondHours: Number(
            req.body?.reminderSecondHours ?? existing.reminderSecondHours
          ),
          reminderTemplateFirst: String(
            req.body?.reminderTemplateFirst ?? existing.reminderTemplateFirst
          ),
          reminderTemplateSecond: String(
            req.body?.reminderTemplateSecond ?? existing.reminderTemplateSecond
          ),
          declineStatusTarget: String(
            req.body?.declineStatusTarget ?? existing.declineStatusTarget
          ),
          whatsappCoexistenceVerified: Boolean(
            req.body?.whatsappCoexistenceVerified ?? existing.whatsappCoexistenceVerified
          ),
          updatedAt: new Date(),
        })
        .where(eq(clinicSettings.id, existing.id))
        .returning();

      await logAudit({
        user: req.authUser,
        action: 'UPDATE',
        entity: 'clinic_settings',
        entityId: updated.id,
      });

      res.json({ settings: updated });
    } catch (error) {
      console.error('Erro ao salvar configurações:', error);
      res.status(500).json({ error: 'Erro ao salvar configurações da clínica.' });
    }
  }
);

analyticsRouter.get('/users', requireRoles('admin'), async (_req, res) => {
  try {
    const list = await db
      .select({
        id: users.id,
        uid: users.uid,
        name: users.name,
        email: users.email,
        role: users.role,
        permissions: users.permissions,
        dentistId: users.dentistId,
        active: users.active,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(users.name);
    res.json({ users: list });
  } catch (error) {
    console.error('Erro ao listar usuários:', error);
    res.status(500).json({ error: 'Erro ao carregar usuários.' });
  }
});

analyticsRouter.post('/users', requireRoles('admin'), async (req: AuthRequest, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = req.body?.password ? String(req.body.password) : '';
    const role = (req.body?.role || 'recepcao') as 'admin' | 'recepcao' | 'dentista';
    const dentistId = req.body?.dentistId ? Number(req.body.dentistId) : null;

    if (!name || !email) {
      res.status(400).json({ error: 'Nome e e-mail são obrigatórios.' });
      return;
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing[0]) {
      res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
      return;
    }

    const [created] = await db
      .insert(users)
      .values({
        name,
        email,
        passwordHash: password ? hashPassword(password) : null,
        role,
        permissions: req.body?.permissions || {},
        dentistId: role === 'dentista' ? dentistId : null,
        active: req.body?.active !== false,
      })
      .returning({
        id: users.id,
        uid: users.uid,
        name: users.name,
        email: users.email,
        role: users.role,
        permissions: users.permissions,
        dentistId: users.dentistId,
        active: users.active,
        createdAt: users.createdAt,
      });

    await logAudit({
      user: req.authUser,
      action: 'CREATE',
      entity: 'users',
      entityId: created.id,
      details: { email: created.email, role: created.role },
    });

    res.status(201).json({ user: created });
  } catch (error) {
    console.error('Erro ao criar usuário:', error);
    res.status(500).json({ error: 'Erro ao cadastrar usuário.' });
  }
});

analyticsRouter.put('/users/:id', requireRoles('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const name = String(req.body?.name ?? '').trim();
    const role = (req.body?.role || 'recepcao') as 'admin' | 'recepcao' | 'dentista';
    const dentistId = req.body?.dentistId ? Number(req.body.dentistId) : null;
    const password = req.body?.password ? String(req.body.password) : '';

    const updateValues: Partial<typeof users.$inferInsert> = {
      name,
      role,
      permissions: req.body?.permissions || {},
      dentistId: role === 'dentista' ? dentistId : null,
      active: req.body?.active !== false,
      updatedAt: new Date(),
    };
    if (password) {
      updateValues.passwordHash = hashPassword(password);
    }

    const [updated] = await db
      .update(users)
      .set(updateValues)
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        uid: users.uid,
        name: users.name,
        email: users.email,
        role: users.role,
        permissions: users.permissions,
        dentistId: users.dentistId,
        active: users.active,
        createdAt: users.createdAt,
      });

    await logAudit({
      user: req.authUser,
      action: 'UPDATE',
      entity: 'users',
      entityId: id,
      details: { role, active: updated.active },
    });

    res.json({ user: updated });
  } catch (error) {
    console.error('Erro ao atualizar usuário:', error);
    res.status(500).json({ error: 'Erro ao atualizar usuário.' });
  }
});

analyticsRouter.get('/audit', requireRoles('admin'), async (_req, res) => {
  try {
    const logs = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    res.json({ logs });
  } catch (error) {
    console.error('Erro ao carregar auditoria:', error);
    res.status(500).json({ error: 'Erro ao carregar logs de auditoria.' });
  }
});

analyticsRouter.get('/backup/export', requireRoles('admin'), async (req: AuthRequest, res) => {
  try {
    const [
      settingsData,
      dentistsData,
      patientsData,
      proceduresData,
      appointmentsData,
      budgetsData,
      treatmentsData,
      itemsData,
      receivablesData,
      paymentsData,
      payablesData,
      commissionsData,
      transactionsData,
    ] = await Promise.all([
      db.select().from(clinicSettings),
      db.select().from(dentists),
      db.select().from(patients),
      db.select().from(procedures),
      db.select().from(appointments),
      db.select().from(patientBudgets),
      db.select().from(treatments),
      db.select().from(treatmentItems),
      db.select().from(accountsReceivable),
      db.select().from(payments),
      db.select().from(accountsPayable),
      db.select().from(commissions),
      db.select().from(financialTransactions),
    ]);

    await logAudit({
      user: req.authUser,
      action: 'EXPORT',
      entity: 'full_backup',
    });

    res.json({
      exportedAt: new Date().toISOString(),
      clinic: 'Vitale Clínica Integrada',
      data: {
        clinicSettings: settingsData,
        dentists: dentistsData,
        patients: patientsData,
        procedures: proceduresData,
        appointments: appointmentsData,
        budgets: budgetsData,
        treatments: treatmentsData,
        treatmentItems: itemsData,
        accountsReceivable: receivablesData,
        payments: paymentsData,
        accountsPayable: payablesData,
        commissions: commissionsData,
        financialTransactions: transactionsData,
      },
    });
  } catch (error) {
    console.error('Erro ao gerar backup:', error);
    res.status(500).json({ error: 'Erro ao exportar backup.' });
  }
});
