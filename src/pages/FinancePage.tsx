import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  centsToInput,
  FINANCE_STATUS_META,
  formatCurrency,
  formatDateBr,
  getTodayIso,
  parseCurrencyToCents,
} from '../lib/formatters.ts';
import type {
  AccountPayable,
  AccountReceivable,
  AuthUser,
  CashflowTransaction,
  ClinicSettings,
  Patient,
} from '../types/clinic.ts';
import {
  EmptyState,
  FeedbackBanner,
  LoadingRows,
  Modal,
  StatTile,
} from '../components/UI.tsx';

export function FinancePage({
  user,
  clinic,
}: {
  user: AuthUser;
  clinic: ClinicSettings | null;
}) {
  const [tab, setTab] = useState<'receber' | 'pagar' | 'fluxo'>('receber');
  const [billingFilter, setBillingFilter] = useState<'todos' | 'particular' | 'convenio'>('todos');
  const [receivables, setReceivables] = useState<AccountReceivable[]>([]);
  const [payables, setPayables] = useState<AccountPayable[]>([]);
  const [cashflow, setCashflow] = useState<{
    transactions: CashflowTransaction[];
    totalEntriesCents: number;
    particularEntriesCents: number;
    convenioEntriesCents: number;
    totalExitsCents: number;
    balanceCents: number;
  }>({
    transactions: [],
    totalEntriesCents: 0,
    particularEntriesCents: 0,
    convenioEntriesCents: 0,
    totalExitsCents: 0,
    balanceCents: 0,
  });
  const [patients, setPatients] = useState<Patient[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Payment modal
  const [payModalRec, setPayModalRec] = useState<AccountReceivable | null>(null);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payInstallmentId, setPayInstallmentId] = useState('');
  const [payDate, setPayDate] = useState(getTodayIso());
  const [payMethod, setPayMethod] = useState('Pix');
  const [payNotes, setPayNotes] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);

  // New Receivable modal
  const [newRecOpen, setNewRecOpen] = useState(false);
  const [newRecForm, setNewRecForm] = useState({
    patientId: '',
    description: '',
    billingType: 'particular' as 'particular' | 'convenio',
    amountInput: '',
    dueDate: getTodayIso(),
    paymentMethod: 'Pix',
    installmentsCount: 1,
  });

  // New Payable modal
  const [newPayOpen, setNewPayOpen] = useState(false);
  const [newPayForm, setNewPayForm] = useState({
    description: '',
    category: 'Material Odontológico',
    supplier: '',
    amountInput: '',
    dueDate: getTodayIso(),
    paidImmediately: false,
  });

  const canEdit = user.role === 'admin' || user.permissions.editFinancials;
  const basePaymentMethods = clinic?.paymentMethods?.length
    ? clinic.paymentMethods
    : ['Pix', 'Cartão de Crédito', 'Cartão de Débito', 'Dinheiro', 'Transferência'];
  const paymentMethods = basePaymentMethods.some((m) =>
    m.toLowerCase().includes('hapvida')
  )
    ? basePaymentMethods
    : [...basePaymentMethods, 'Convênio Hapvida'];

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const cfParams = new URLSearchParams();
      if (startDate) cfParams.set('startDate', startDate);
      if (endDate) cfParams.set('endDate', endDate);
      if (billingFilter !== 'todos') cfParams.set('billingType', billingFilter);

      const [recRes, payRes, cfRes, patRes] = await Promise.all([
        authFetch('/api/finance/receivables'),
        authFetch('/api/finance/payables'),
        authFetch(`/api/finance/cashflow?${cfParams.toString()}`),
        authFetch('/api/patients'),
      ]);

      const [recJ, payJ, cfJ, patJ] = await Promise.all([
        recRes.json(),
        payRes.json(),
        cfRes.json(),
        patRes.json(),
      ]);

      if (!recRes.ok) throw new Error(recJ.error || 'Acesso negado.');
      setReceivables(recJ.receivables || []);
      setPayables(payJ.payables || []);
      setCashflow({
        transactions: cfJ.transactions || [],
        totalEntriesCents: cfJ.totalEntriesCents || 0,
        particularEntriesCents: cfJ.particularEntriesCents || 0,
        convenioEntriesCents: cfJ.convenioEntriesCents || 0,
        totalExitsCents: cfJ.totalExitsCents || 0,
        balanceCents: cfJ.balanceCents || 0,
      });
      setPatients((patJ.patients || []).filter((p: Patient) => p.active));
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao carregar módulo financeiro.',
      });
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, billingFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openPayModal = (rec: AccountReceivable, installmentId?: number, amountCents?: number) => {
    setPayModalRec(rec);
    setPayInstallmentId(installmentId ? String(installmentId) : '');
    setPayAmountInput(centsToInput(amountCents ?? rec.pendingCents));
    setPayDate(getTodayIso());
    setPayMethod(rec.paymentMethod || paymentMethods[0]);
    setPayNotes('');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalRec) return;
    setPaySubmitting(true);
    try {
      const amountCents = parseCurrencyToCents(payAmountInput);
      const res = await authFetch(`/api/finance/receivables/${payModalRec.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          amountCents,
          installmentId: payInstallmentId ? Number(payInstallmentId) : null,
          paymentDate: payDate,
          paymentMethod: payMethod,
          notes: payNotes,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Erro ao registrar recebimento.' });
        return;
      }
      setPayModalRec(null);
      setBanner({
        type: 'success',
        text: 'Pagamento registrado. Fluxo de caixa e comissões atualizados.',
      });
      await loadData();
    } catch {
      setBanner({ type: 'error', text: 'Erro ao registrar pagamento.' });
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleCreateReceivable = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalCents = parseCurrencyToCents(newRecForm.amountInput);
    const res = await authFetch('/api/finance/receivables', {
      method: 'POST',
      body: JSON.stringify({
        patientId: Number(newRecForm.patientId),
        description: newRecForm.description,
        billingType: newRecForm.billingType,
        insurancePlan: newRecForm.billingType === 'convenio' ? 'hapvida' : null,
        totalCents,
        dueDate: newRecForm.dueDate,
        paymentMethod: newRecForm.paymentMethod,
        installmentsCount: Number(newRecForm.installmentsCount),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setBanner({ type: 'error', text: data.error || 'Erro ao criar lançamento.' });
      return;
    }
    setNewRecOpen(false);
    setBanner({ type: 'success', text: 'Conta a receber cadastrada.' });
    await loadData();
  };

  const handleCreatePayable = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseCurrencyToCents(newPayForm.amountInput);
    const res = await authFetch('/api/finance/payables', {
      method: 'POST',
      body: JSON.stringify({
        description: newPayForm.description,
        category: newPayForm.category,
        supplier: newPayForm.supplier,
        amountCents,
        dueDate: newPayForm.dueDate,
        paidImmediately: newPayForm.paidImmediately,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setBanner({ type: 'error', text: data.error || 'Erro ao cadastrar despesa.' });
      return;
    }
    setNewPayOpen(false);
    setBanner({ type: 'success', text: 'Despesa registrada.' });
    await loadData();
  };

  const handlePayExpense = async (id: number) => {
    const res = await authFetch(`/api/finance/payables/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify({ paidDate: getTodayIso(), paymentMethod: 'Transferência' }),
    });
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setBanner({ type: 'error', text: d.error || 'Erro ao quitar despesa.' });
      return;
    }
    setBanner({ type: 'success', text: 'Despesa baixada no fluxo de caixa.' });
    await loadData();
  };

  const handleDeleteExpense = async (id: number) => {
    const res = await authFetch(`/api/finance/payables/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setBanner({ type: 'error', text: d.error || 'Erro ao excluir despesa.' });
      return;
    }
    setBanner({ type: 'success', text: 'Despesa excluída.' });
    await loadData();
  };

  const activeRecs = receivables.filter((r) => r.status !== 'cancelado');
  const particularPendingRec = activeRecs
    .filter((r) => (r.billingType || 'particular') !== 'convenio')
    .reduce((s, r) => s + r.pendingCents, 0);
  const convenioPendingRec = activeRecs
    .filter((r) => r.billingType === 'convenio')
    .reduce((s, r) => s + r.pendingCents, 0);
  const particularReceivedRec = receivables
    .filter((r) => (r.billingType || 'particular') !== 'convenio')
    .reduce((s, r) => s + r.paidCents, 0);
  const convenioReceivedRec = receivables
    .filter((r) => r.billingType === 'convenio')
    .reduce((s, r) => s + r.paidCents, 0);

  const visibleReceivables =
    billingFilter === 'particular'
      ? receivables.filter((r) => (r.billingType || 'particular') !== 'convenio')
      : billingFilter === 'convenio'
      ? receivables.filter((r) => r.billingType === 'convenio')
      : receivables;

  const totalPendingRec = particularPendingRec + convenioPendingRec;
  const totalReceivedRec = particularReceivedRec + convenioReceivedRec;
  const totalPendingPay = payables
    .filter((p) => p.status === 'pendente' || p.status === 'atrasado')
    .reduce((s, p) => s + p.amountCents, 0);

  return (
    <div className="space-y-5">
      {banner && (
        <FeedbackBanner
          type={banner.type}
          message={banner.text}
          onClose={() => setBanner(null)}
        />
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label="Total efetivamente recebido"
          value={formatCurrency(totalReceivedRec)}
          subtext={`Part.: ${formatCurrency(particularReceivedRec)} · Conv. Hapvida: ${formatCurrency(convenioReceivedRec)}`}
          tone="primary"
        />
        <StatTile
          label="Saldo pendente a receber"
          value={formatCurrency(totalPendingRec)}
          subtext={`Part.: ${formatCurrency(particularPendingRec)} · Conv. Hapvida: ${formatCurrency(convenioPendingRec)}`}
          tone="gold"
        />
        <StatTile
          label="Contas a pagar (abertas)"
          value={formatCurrency(totalPendingPay)}
          tone="danger"
        />
        <StatTile
          label="Saldo em caixa (período)"
          value={formatCurrency(cashflow.balanceCents)}
          subtext={`Entradas Part.: ${formatCurrency(cashflow.particularEntriesCents)} · Conv.: ${formatCurrency(cashflow.convenioEntriesCents)}`}
          tone={cashflow.balanceCents >= 0 ? 'primary' : 'danger'}
        />
      </div>

      {/* Tabs + Modality Filter + Actions */}
      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F3F5F2] rounded-lg">
            {(
              [
                ['receber', 'Contas a Receber'],
                ['pagar', 'Contas a Pagar'],
                ['fluxo', 'Fluxo de Caixa'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === k
                    ? 'bg-white text-[#11221C] shadow-sm'
                    : 'text-[#52635D] hover:text-[#11221C]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab !== 'pagar' && (
            <div className="flex items-center gap-1 p-1 bg-[#F3F5F2] rounded-lg">
              {(
                [
                  ['todos', 'Todos'],
                  ['particular', 'Particular'],
                  ['convenio', 'Convênio Hapvida'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setBillingFilter(k)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    billingFilter === k
                      ? 'bg-[#0F4C3A] text-white shadow-sm'
                      : 'text-[#52635D] hover:text-[#11221C]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {canEdit && tab === 'receber' && (
          <button
            type="button"
            onClick={() => {
              setNewRecForm({
                patientId: patients[0]?.id ? String(patients[0].id) : '',
                description: '',
                billingType: 'particular',
                amountInput: '',
                dueDate: getTodayIso(),
                paymentMethod: paymentMethods[0],
                installmentsCount: 1,
              });
              setNewRecOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg"
          >
            <Plus className="w-4 h-4" />
            Nova Conta a Receber
          </button>
        )}

        {canEdit && tab === 'pagar' && (
          <button
            type="button"
            onClick={() => {
              setNewPayForm({
                description: '',
                category: 'Material Odontológico',
                supplier: '',
                amountInput: '',
                dueDate: getTodayIso(),
                paidImmediately: false,
              });
              setNewPayOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg"
          >
            <Plus className="w-4 h-4" />
            Nova Despesa
          </button>
        )}

        {tab === 'fluxo' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 border border-[#E4E8E5] rounded-lg"
            />
            <span>até</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 border border-[#E4E8E5] rounded-lg"
            />
          </div>
        )}
      </div>

      {loading ? (
        <LoadingRows rows={5} />
      ) : tab === 'receber' ? (
        visibleReceivables.length === 0 ? (
          <EmptyState
            title="Nenhuma conta a receber"
            description="Atendimentos finalizados e lançamentos manuais aparecerão aqui."
          />
        ) : (
          <div className="space-y-3">
            {visibleReceivables.map((r) => {
              const st = FINANCE_STATUS_META[r.displayStatus] || {
                label: r.displayStatus,
                textClass: 'text-slate-700',
              };
              const isConv = r.billingType === 'convenio';
              return (
                <div
                  key={r.id}
                  className="bg-white border border-[#E4E8E5] rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-[#11221C]">
                          {r.patientName}
                        </span>
                        <span className="text-xs text-[#6B7B75]">·</span>
                        <span className={`text-xs font-semibold ${st.textClass}`}>
                          {st.label}
                        </span>
                        <span className="text-xs text-[#6B7B75]">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            isConv ? 'text-[#9D7929]' : 'text-[#0F4C3A]'
                          }`}
                        >
                          {isConv ? 'Convênio Hapvida' : 'Particular'}
                        </span>
                      </div>
                      <p className="text-xs text-[#52635D] mt-0.5">
                        {r.description} · {r.paymentMethod} ({r.installmentsCount}x) ·
                        Venc.: {formatDateBr(r.dueDate)}
                      </p>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right text-xs tabular-nums">
                        <p className="text-sm font-semibold text-[#11221C]">
                          Total: {formatCurrency(r.totalCents)}
                        </p>
                        <p className="text-[#0F4C3A]">
                          Pago: {formatCurrency(r.paidCents)} · Pendente:{' '}
                          <span className="font-semibold text-rose-700">
                            {formatCurrency(r.pendingCents)}
                          </span>
                        </p>
                      </div>
                      {canEdit && r.pendingCents > 0 && (
                        <button
                          type="button"
                          onClick={() => openPayModal(r)}
                          className="px-3 py-2 text-xs font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg whitespace-nowrap"
                        >
                          Receber Pagamento
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Parcelas */}
                  {r.installments.length > 0 && (
                    <div className="border-t border-[#EEF1EF] pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {r.installments.map((inst) => (
                        <div
                          key={inst.id}
                          className="px-3 py-2 rounded-lg bg-[#F7F8F6] border border-[#E4E8E5] flex items-center justify-between text-xs"
                        >
                          <div>
                            <span className="font-medium">
                              Parcela {inst.installmentNumber}/{r.installmentsCount}
                            </span>
                            <span className="block text-[11px] text-[#52635D] font-mono">
                              {formatDateBr(inst.dueDate)}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="font-mono font-semibold tabular-nums block">
                              {formatCurrency(inst.amountCents)}
                            </span>
                            {inst.status === 'pago' ? (
                              <span className="text-[11px] text-[#0F4C3A] font-medium">
                                Quitado
                              </span>
                            ) : (
                              canEdit && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPayModal(
                                      r,
                                      inst.id,
                                      inst.amountCents - inst.paidCents
                                    )
                                  }
                                  className="text-[11px] text-[#9D7929] font-semibold hover:underline"
                                >
                                  Pagar ({formatCurrency(inst.amountCents - inst.paidCents)})
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Histórico de recebimentos */}
                  {r.payments.length > 0 && (
                    <div className="border-t border-[#EEF1EF] pt-2.5 text-xs text-[#52635D] space-y-1">
                      <span className="font-medium text-[#11221C]">
                        Recebimentos registrados:
                      </span>
                      {r.payments.map((py) => (
                        <div key={py.id} className="flex justify-between">
                          <span>
                            {formatDateBr(py.paymentDate)} · {py.paymentMethod}
                            {py.notes ? ` (${py.notes})` : ''}
                          </span>
                          <span className="font-mono text-[#0F4C3A] font-medium tabular-nums">
                            +{formatCurrency(py.amountCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : tab === 'pagar' ? (
        payables.length === 0 ? (
          <EmptyState
            title="Nenhuma conta a pagar"
            description="Cadastre despesas operacionais, laboratórios, insumos e aluguel."
          />
        ) : (
          <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Descrição</th>
                  <th className="px-4 py-3 font-medium">Fornecedor</th>
                  <th className="px-4 py-3 font-medium">Categoria</th>
                  <th className="px-4 py-3 font-medium">Vencimento</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Valor</th>
                  <th className="px-4 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1EF]">
                {payables.map((p) => {
                  const st = FINANCE_STATUS_META[p.displayStatus];
                  return (
                    <tr key={p.id} className="hover:bg-[#FAFBF9]">
                      <td className="px-4 py-3 font-medium">{p.description}</td>
                      <td className="px-4 py-3 text-xs text-[#52635D]">{p.supplier}</td>
                      <td className="px-4 py-3 text-xs text-[#52635D]">{p.category}</td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">
                        {formatDateBr(p.dueDate)}
                      </td>
                      <td className={`px-4 py-3 text-xs font-semibold ${st?.textClass || ''}`}>
                        {st?.label || p.displayStatus}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatCurrency(p.amountCents)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        {canEdit && p.status !== 'pago' && (
                          <button
                            type="button"
                            onClick={() => handlePayExpense(p.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F4C3A] bg-[#EEF5F2] rounded hover:bg-[#DFECE7]"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                            Pagar
                          </button>
                        )}
                        {user.role === 'admin' && p.status !== 'pago' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(p.id)}
                            className="p-1 text-rose-700 hover:bg-rose-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        /* Fluxo de Caixa */
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatTile
              label="Entradas Particular"
              value={formatCurrency(cashflow.particularEntriesCents)}
              tone="primary"
            />
            <StatTile
              label="Entradas Convênio Hapvida"
              value={formatCurrency(cashflow.convenioEntriesCents)}
              tone="gold"
            />
            <StatTile
              label="Saídas no período"
              value={formatCurrency(cashflow.totalExitsCents)}
              tone="danger"
            />
            <StatTile
              label="Saldo líquido"
              value={formatCurrency(cashflow.balanceCents)}
              tone={cashflow.balanceCents >= 0 ? 'primary' : 'danger'}
            />
          </div>

          <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
            {cashflow.transactions.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#52635D]">
                Nenhuma movimentação financeira efetivada no período.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Data</th>
                    <th className="px-4 py-3 font-medium">Tipo</th>
                    <th className="px-4 py-3 font-medium">Modalidade</th>
                    <th className="px-4 py-3 font-medium">Categoria</th>
                    <th className="px-4 py-3 font-medium">Descrição</th>
                    <th className="px-4 py-3 font-medium text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1EF]">
                  {cashflow.transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">
                        {formatDateBr(tx.transactionDate)}
                      </td>
                      <td
                        className={`px-4 py-3 text-xs font-semibold ${
                          tx.type === 'entrada' ? 'text-[#0F4C3A]' : 'text-rose-700'
                        }`}
                      >
                        {tx.type === 'entrada' ? 'Entrada' : 'Saída'}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">
                        {tx.type === 'saida' ? (
                          <span className="text-[#6B7B75]">Despesa</span>
                        ) : tx.billingType === 'convenio' ? (
                          <span className="text-[#9D7929]">Convênio Hapvida</span>
                        ) : (
                          <span className="text-[#0F4C3A]">Particular</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#52635D]">{tx.category}</td>
                      <td className="px-4 py-3">{tx.description}</td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          tx.type === 'entrada' ? 'text-[#0F4C3A]' : 'text-rose-700'
                        }`}
                      >
                        {tx.type === 'entrada' ? '+' : '-'}
                        {formatCurrency(tx.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Modal Registrar Recebimento (Integral ou Parcial) */}
      <Modal
        open={Boolean(payModalRec)}
        title="Registrar Recebimento"
        subtitle={
          payModalRec
            ? `${payModalRec.patientName} — Saldo pendente: ${formatCurrency(
                payModalRec.pendingCents
              )}`
            : ''
        }
        onClose={() => setPayModalRec(null)}
      >
        {payModalRec && (
          <form onSubmit={handleRecordPayment} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Valor recebido (R$) *
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={payAmountInput}
                    onChange={(e) => setPayAmountInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPayAmountInput(centsToInput(payModalRec.pendingCents))
                    }
                    className="px-3 py-2 text-xs font-medium bg-[#EEF5F2] text-[#0F4C3A] rounded-lg whitespace-nowrap"
                  >
                    Quitar Tudo
                  </button>
                </div>
                <p className="text-[11px] text-[#6B7B75] mt-1">
                  Aceita pagamento parcial. A comissão será calculada apenas sobre este valor.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  Data do recebimento *
                </label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  Forma de pagamento
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Observações</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
                />
              </div>
            </div>

            {(payMethod
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .includes('convenio') ||
              payMethod.toLowerCase().includes('hapvida') ||
              payModalRec.description
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .includes('convenio')) && (
              <div className="p-3 rounded-lg border border-[#C6DDD4] bg-[#F7FAF8] text-xs text-[#0B3B2E]">
                Pagamento em convênio: o sistema aplicará automaticamente o rateio de{' '}
                <strong>50% para o dentista executante</strong> e{' '}
                <strong>50% para a clínica</strong>.
              </div>
            )}

            <div className="flex justify-end gap-3 pt-4 border-t border-[#E4E8E5]">
              <button
                type="button"
                onClick={() => setPayModalRec(null)}
                className="px-4 py-2 text-sm text-[#52635D]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={paySubmitting}
                className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg"
              >
                {paySubmitting ? 'Confirmando...' : 'Confirmar Recebimento'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Nova Conta a Receber */}
      <Modal
        open={newRecOpen}
        title="Nova Conta a Receber"
        onClose={() => setNewRecOpen(false)}
      >
        <form onSubmit={handleCreateReceivable} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Paciente *</label>
              <select
                required
                value={newRecForm.patientId}
                onChange={(e) =>
                  setNewRecForm({ ...newRecForm, patientId: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                <option value="">Selecione</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Descrição *</label>
              <input
                type="text"
                required
                value={newRecForm.description}
                onChange={(e) =>
                  setNewRecForm({ ...newRecForm, description: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Modalidade *</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setNewRecForm({
                      ...newRecForm,
                      billingType: 'particular',
                      paymentMethod:
                        newRecForm.paymentMethod.toLowerCase().includes('hapvida')
                          ? paymentMethods[0] || 'Pix'
                          : newRecForm.paymentMethod,
                    })
                  }
                  className={`px-3 py-2 text-xs font-semibold rounded-lg border ${
                    newRecForm.billingType === 'particular'
                      ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                      : 'bg-white text-[#11221C] border-[#E4E8E5]'
                  }`}
                >
                  Particular
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setNewRecForm({
                      ...newRecForm,
                      billingType: 'convenio',
                      paymentMethod: 'Convênio Hapvida',
                    })
                  }
                  className={`px-3 py-2 text-xs font-semibold rounded-lg border ${
                    newRecForm.billingType === 'convenio'
                      ? 'bg-[#9D7929] text-white border-[#9D7929]'
                      : 'bg-white text-[#11221C] border-[#E4E8E5]'
                  }`}
                >
                  Convênio Hapvida
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Valor total (R$) *</label>
              <input
                type="text"
                required
                value={newRecForm.amountInput}
                onChange={(e) =>
                  setNewRecForm({ ...newRecForm, amountInput: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Parcelas</label>
              <input
                type="number"
                min={1}
                max={24}
                value={newRecForm.installmentsCount}
                onChange={(e) =>
                  setNewRecForm({
                    ...newRecForm,
                    installmentsCount: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">1º Vencimento</label>
              <input
                type="date"
                required
                value={newRecForm.dueDate}
                onChange={(e) =>
                  setNewRecForm({ ...newRecForm, dueDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Forma de pagamento
              </label>
              <select
                value={newRecForm.paymentMethod}
                onChange={(e) => {
                  const m = e.target.value;
                  const isConv =
                    m.toLowerCase().includes('hapvida') ||
                    m.toLowerCase().includes('conv');
                  setNewRecForm({
                    ...newRecForm,
                    paymentMethod: m,
                    billingType: isConv ? 'convenio' : 'particular',
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                {paymentMethods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t border-[#E4E8E5]">
            <button
              type="button"
              onClick={() => setNewRecOpen(false)}
              className="px-4 py-2 text-sm text-[#52635D]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              Salvar Lançamento
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Nova Conta a Pagar */}
      <Modal
        open={newPayOpen}
        title="Nova Despesa / Conta a Pagar"
        onClose={() => setNewPayOpen(false)}
      >
        <form onSubmit={handleCreatePayable} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Descrição *</label>
              <input
                type="text"
                required
                value={newPayForm.description}
                onChange={(e) =>
                  setNewPayForm({ ...newPayForm, description: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Fornecedor *</label>
              <input
                type="text"
                required
                value={newPayForm.supplier}
                onChange={(e) =>
                  setNewPayForm({ ...newPayForm, supplier: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Categoria *</label>
              <select
                value={newPayForm.category}
                onChange={(e) =>
                  setNewPayForm({ ...newPayForm, category: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                {[
                  'Material Odontológico',
                  'Laboratório de Prótese',
                  'Aluguel e Condomínio',
                  'Energia / Água / Internet',
                  'Folha e Encargos',
                  'Marketing',
                  'Impostos e Taxas',
                  'Outros',
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Valor (R$) *</label>
              <input
                type="text"
                required
                value={newPayForm.amountInput}
                onChange={(e) =>
                  setNewPayForm({ ...newPayForm, amountInput: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Vencimento *</label>
              <input
                type="date"
                required
                value={newPayForm.dueDate}
                onChange={(e) =>
                  setNewPayForm({ ...newPayForm, dueDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={newPayForm.paidImmediately}
              onChange={(e) =>
                setNewPayForm({ ...newPayForm, paidImmediately: e.target.checked })
              }
            />
            Já foi paga hoje (lançar imediatamente no fluxo de caixa)
          </label>

          <div className="flex justify-end gap-3 pt-4 border-t border-[#E4E8E5]">
            <button
              type="button"
              onClick={() => setNewPayOpen(false)}
              className="px-4 py-2 text-sm text-[#52635D]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              Salvar Despesa
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
