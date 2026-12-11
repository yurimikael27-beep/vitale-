import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  formatCurrency,
  formatDateBr,
  getTodayIso,
} from '../lib/formatters.ts';
import type {
  AuthUser,
  CommissionDentistSummary,
  CommissionRecord,
  Dentist,
} from '../types/clinic.ts';
import {
  EmptyState,
  FeedbackBanner,
  LoadingRows,
  StatTile,
} from '../components/UI.tsx';

export function CommissionsPage({ user }: { user: AuthUser }) {
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [summaryByDentist, setSummaryByDentist] = useState<CommissionDentistSummary[]>(
    []
  );
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [dentistFilter, setDentistFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modalityFilter, setModalityFilter] = useState<'' | 'particular' | 'convenio'>('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const isAdmin = user.role === 'admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (dentistFilter) params.set('dentistId', dentistFilter);
      if (statusFilter) params.set('status', statusFilter);

      const [commRes, dentRes] = await Promise.all([
        authFetch(`/api/commissions?${params.toString()}`),
        authFetch('/api/dentists'),
      ]);
      const [commJ, dentJ] = await Promise.all([commRes.json(), dentRes.json()]);
      if (!commRes.ok) throw new Error(commJ.error || 'Erro ao carregar comissões.');

      setCommissions(commJ.commissions || []);
      setSummaryByDentist(commJ.summaryByDentist || []);
      setDentists(dentJ.dentists || []);
      setSelectedIds([]);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao carregar comissões.',
      });
    } finally {
      setLoading(false);
    }
  }, [dentistFilter, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const isConvenioCommission = (c: CommissionRecord) => {
    const pm = (c.paymentMethod || '').toLowerCase();
    const notes = (c.notes || '').toLowerCase();
    return pm.includes('hapvida') || pm.includes('conv') || notes.includes('convênio');
  };

  const visibleCommissions = commissions.filter((c) => {
    if (modalityFilter === 'convenio') return isConvenioCommission(c);
    if (modalityFilter === 'particular') return !isConvenioCommission(c);
    return true;
  });

  const totalPending = visibleCommissions
    .filter((c) => c.status === 'pendente')
    .reduce((s, c) => s + c.commissionAmountCents, 0);
  const totalPaid = visibleCommissions
    .filter((c) => c.status === 'pago')
    .reduce((s, c) => s + c.commissionAmountCents, 0);
  const convenioTotalCents = commissions
    .filter(isConvenioCommission)
    .reduce((s, c) => s + c.commissionAmountCents, 0);
  const particularTotalCents = commissions
    .filter((c) => !isConvenioCommission(c))
    .reduce((s, c) => s + c.commissionAmountCents, 0);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePaySelected = async () => {
    if (selectedIds.length === 0) return;
    setPaying(true);
    try {
      const res = await authFetch('/api/commissions/pay', {
        method: 'POST',
        body: JSON.stringify({
          commissionIds: selectedIds,
          paidDate: getTodayIso(),
          paymentMethod: 'Transferência',
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Falha ao pagar comissões.' });
        return;
      }
      setBanner({
        type: 'success',
        text: `${selectedIds.length} comissão(ões) quitada(s) e lançada(s) no fluxo de caixa.`,
      });
      await loadData();
    } catch {
      setBanner({ type: 'error', text: 'Erro ao registrar pagamento de comissão.' });
    } finally {
      setPaying(false);
    }
  };

  const pendingVisibleIds = visibleCommissions
    .filter((c) => c.status === 'pendente')
    .map((c) => c.id);

  return (
    <div className="space-y-5">
      {banner && (
        <FeedbackBanner
          type={banner.type}
          message={banner.text}
          onClose={() => setBanner(null)}
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile
          label="Comissões pendentes"
          value={formatCurrency(totalPending)}
          subtext="Calculadas sobre recebimentos reais"
          tone="gold"
        />
        <StatTile
          label="Comissões pagas"
          value={formatCurrency(totalPaid)}
          tone="primary"
        />
        <StatTile
          label="Particular vs Convênio (50/50)"
          value={`${visibleCommissions.length} lançamento(s)`}
          subtext={`Part.: ${formatCurrency(particularTotalCents)} · Conv.: ${formatCurrency(convenioTotalCents)}`}
        />
      </div>

      {/* Resumo Individual por Dentista */}
      {summaryByDentist.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {summaryByDentist.map((s) => (
            <div
              key={s.dentistId}
              className="bg-white border border-[#E4E8E5] rounded-xl p-4 space-y-2"
            >
              <div>
                <h3 className="font-semibold text-sm text-[#11221C]">
                  {s.dentistName}
                </h3>
                <p className="text-xs text-[#52635D]">{s.specialty}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#EEF1EF] text-xs tabular-nums">
                <div>
                  <span className="text-[#6B7B75] block">Pendente</span>
                  <span className="font-semibold text-[#9D7929]">
                    {formatCurrency(s.pendingCents)}
                  </span>
                </div>
                <div>
                  <span className="text-[#6B7B75] block">Pago</span>
                  <span className="font-semibold text-[#0F4C3A]">
                    {formatCurrency(s.paidCents)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Filtros & Ação de Pagamento */}
      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {user.role !== 'dentista' && (
            <select
              value={dentistFilter}
              onChange={(e) => setDentistFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-white"
            >
              <option value="">Todos os dentistas</option>
              {dentists.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName}
                </option>
              ))}
            </select>
          )}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-white"
          >
            <option value="">Todos os status</option>
            <option value="pendente">Pendentes</option>
            <option value="pago">Pagas</option>
          </select>
          <select
            value={modalityFilter}
            onChange={(e) =>
              setModalityFilter(e.target.value as '' | 'particular' | 'convenio')
            }
            className="px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-white"
          >
            <option value="">Particular + Convênio</option>
            <option value="particular">Somente Particular</option>
            <option value="convenio">Somente Convênio (50/50)</option>
          </select>
        </div>

        {isAdmin && selectedIds.length > 0 && (
          <button
            type="button"
            disabled={paying}
            onClick={handlePaySelected}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg"
          >
            <CheckCircle2 className="w-4 h-4" />
            {paying
              ? 'Registrando...'
              : `Pagar ${selectedIds.length} comissão(ões)`}
          </button>
        )}
      </div>

      {loading ? (
        <LoadingRows rows={5} />
      ) : visibleCommissions.length === 0 ? (
        <EmptyState
          title="Nenhuma comissão gerada"
          description="As comissões são geradas automaticamente conforme os pagamentos dos atendimentos são efetivamente recebidos."
        />
      ) : (
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
              <tr>
                {isAdmin && (
                  <th className="px-4 py-3 w-10">
                    <input
                      type="checkbox"
                      checked={
                        pendingVisibleIds.length > 0 &&
                        pendingVisibleIds.every((id) => selectedIds.includes(id))
                      }
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? pendingVisibleIds : [])
                      }
                    />
                  </th>
                )}
                <th className="px-4 py-3 font-medium">Data Pag.</th>
                <th className="px-4 py-3 font-medium">Dentista Executante</th>
                <th className="px-4 py-3 font-medium">Paciente / Procedimento</th>
                <th className="px-4 py-3 font-medium text-right">Base Recebida</th>
                <th className="px-4 py-3 font-medium text-right">%</th>
                <th className="px-4 py-3 font-medium text-right">Comissão</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1EF]">
              {visibleCommissions.map((c) => (
                <tr key={c.id} className="hover:bg-[#FAFBF9]">
                  {isAdmin && (
                    <td className="px-4 py-3">
                      {c.status === 'pendente' && (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          onChange={() => toggleSelect(c.id)}
                        />
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3 font-mono text-xs tabular-nums">
                    {formatDateBr(c.paymentDate)}
                  </td>
                  <td className="px-4 py-3 font-medium text-[#11221C]">
                    {c.dentistName}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-medium text-[#11221C]">{c.patientName}</span>
                    <span className="block text-[#52635D]">{c.procedureName}</span>
                    {c.notes && (
                      <span className="block text-[11px] text-[#9D7929]">{c.notes}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                    {formatCurrency(c.baseReceivedCents)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                    {Number(c.commissionRate)}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-[#0F4C3A] tabular-nums">
                    {formatCurrency(c.commissionAmountCents)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {c.status === 'pago' ? (
                      <span className="text-[#0F4C3A] font-semibold">
                        Pago ({formatDateBr(c.paidDate)})
                      </span>
                    ) : (
                      <span className="text-[#9D7929] font-semibold">Pendente</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
