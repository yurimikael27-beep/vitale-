import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  Edit2,
  FileText,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  APPOINTMENT_STATUS_META,
  FINANCE_STATUS_META,
  formatCurrency,
  formatDateBr,
  parseCurrencyToCents,
} from '../lib/formatters.ts';
import type {
  AuthUser,
  Dentist,
  Patient,
  Procedure,
} from '../types/clinic.ts';
import {
  EmptyState,
  FeedbackBanner,
  LoadingRows,
  Modal,
  StatTile,
} from '../components/UI.tsx';

interface PatientChartDetail {
  patient: Patient;
  appointments: {
    id: number;
    date: string;
    startTime: string;
    dentistName: string;
    procedureName: string;
    status: string;
    notes: string | null;
  }[];
  treatments: {
    id: number;
    treatmentDate: string;
    executingDentistName: string;
    totalCents: number;
    paymentMethod: string;
    notes: string | null;
    items: {
      id: number;
      procedureName: string;
      executingDentistName: string;
      quantity: number;
      chargedCents: number;
    }[];
  }[];
  budgets: {
    id: number;
    title: string;
    dentistName: string;
    totalCents: number;
    status: string;
    createdAt: string;
    items: { procedureName: string; quantity: number; unitPriceCents: number }[];
  }[];
  receivables: {
    id: number;
    description: string;
    totalCents: number;
    paidCents: number;
    pendingCents: number;
    dueDate: string;
    status: string;
  }[];
  payments: {
    id: number;
    amountCents: number;
    paymentDate: string;
    paymentMethod: string;
  }[];
  totalPendingCents: number;
}

export function PatientsPage({ user }: { user: AuthUser }) {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [selectedChart, setSelectedChart] = useState<PatientChartDetail | null>(null);
  const [chartTab, setChartTab] = useState<
    'resumo' | 'consultas' | 'procedimentos' | 'orcamentos' | 'financeiro'
  >('resumo');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    cpf: '',
    birthDate: '',
    phone: '',
    whatsapp: '',
    email: '',
    address: '',
    allergies: '',
    notes: '',
  });

  // Budget Modal
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [budgetTitle, setBudgetTitle] = useState('');
  const [budgetDentistId, setBudgetDentistId] = useState('');
  const [budgetItems, setBudgetItems] = useState<
    { procedureId: number; procedureName: string; quantity: number; unitPriceCents: number }[]
  >([]);

  const canEdit = user.role === 'admin' || user.role === 'recepcao';

  const loadPatients = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/patients?q=${encodeURIComponent(search)}`);
      const data = (await res.json()) as { patients?: Patient[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar pacientes.');
      setPatients(data.patients || []);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Falha ao buscar pacientes.',
      });
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  const openChart = async (id: number) => {
    try {
      const [chartRes, dRes, pRes] = await Promise.all([
        authFetch(`/api/patients/${id}`),
        authFetch('/api/dentists'),
        authFetch('/api/procedures'),
      ]);
      const chartData = (await chartRes.json()) as PatientChartDetail & { error?: string };
      if (!chartRes.ok) throw new Error(chartData.error || 'Erro ao abrir ficha.');
      const dJson = await dRes.json();
      const pJson = await pRes.json();
      setDentists((dJson.dentists || []).filter((d: Dentist) => d.active));
      setProcedures((pJson.procedures || []).filter((p: Procedure) => p.active));
      setSelectedChart(chartData);
      setChartTab('resumo');
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao abrir ficha do paciente.',
      });
    }
  };

  const openNew = () => {
    setEditing(null);
    setFormError('');
    setForm({
      fullName: '',
      cpf: '',
      birthDate: '',
      phone: '',
      whatsapp: '',
      email: '',
      address: '',
      allergies: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (p: Patient) => {
    setEditing(p);
    setFormError('');
    setForm({
      fullName: p.fullName,
      cpf: p.cpf,
      birthDate: p.birthDate || '',
      phone: p.phone,
      whatsapp: p.whatsapp || '',
      email: p.email || '',
      address: p.address || '',
      allergies: p.allergies || '',
      notes: p.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const res = await authFetch(
        editing ? `/api/patients/${editing.id}` : '/api/patients',
        {
          method: editing ? 'PUT' : 'POST',
          body: JSON.stringify(form),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFormError(data.error || 'Erro ao salvar paciente.');
        return;
      }
      setModalOpen(false);
      setBanner({
        type: 'success',
        text: editing
          ? 'Dados do paciente atualizados.'
          : 'Paciente cadastrado com sucesso.',
      });
      await loadPatients();
      if (selectedChart && editing && selectedChart.patient.id === editing.id) {
        await openChart(editing.id);
      }
    } catch {
      setFormError('Erro ao salvar paciente.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await authFetch(`/api/patients/${id}`, { method: 'DELETE' });
      const data = (await res.json()) as { deactivated?: boolean; error?: string };
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Erro ao excluir.' });
        return;
      }
      setBanner({
        type: 'success',
        text: data.deactivated
          ? 'Paciente possui histórico clínico e foi inativado com segurança.'
          : 'Paciente excluído.',
      });
      setSelectedChart(null);
      await loadPatients();
    } catch {
      setBanner({ type: 'error', text: 'Erro ao excluir paciente.' });
    }
  };

  const handleExportLgpd = async (id: number) => {
    try {
      const res = await authFetch(`/api/patients/${id}/export`);
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vitale-paciente-${id}-lgpd.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({ type: 'success', text: 'Dados do paciente exportados (LGPD).' });
    } catch {
      setBanner({ type: 'error', text: 'Falha ao exportar dados do paciente.' });
    }
  };

  const handleCreateBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChart || budgetItems.length === 0) return;
    try {
      const res = await authFetch(
        `/api/patients/${selectedChart.patient.id}/budgets`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: budgetTitle,
            dentistId: Number(budgetDentistId),
            items: budgetItems,
          }),
        }
      );
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        setBanner({ type: 'error', text: d.error || 'Erro ao criar orçamento.' });
        return;
      }
      setBudgetModalOpen(false);
      setBudgetTitle('');
      setBudgetItems([]);
      await openChart(selectedChart.patient.id);
      setChartTab('orcamentos');
      setBanner({ type: 'success', text: 'Orçamento salvo na ficha do paciente.' });
    } catch {
      setBanner({ type: 'error', text: 'Erro ao salvar orçamento.' });
    }
  };

  const handleBudgetStatus = async (budgetId: number, status: string) => {
    if (!selectedChart) return;
    await authFetch(`/api/patients/budgets/${budgetId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await openChart(selectedChart.patient.id);
  };

  // ==================== INDIVIDUAL PATIENT CHART VIEW ====================
  if (selectedChart) {
    const p = selectedChart.patient;
    return (
      <div className="space-y-5">
        {banner && (
          <FeedbackBanner
            type={banner.type}
            message={banner.text}
            onClose={() => setBanner(null)}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setSelectedChart(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#0F4C3A] hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar para lista de pacientes
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => handleExportLgpd(p.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#E4E8E5] bg-white rounded-lg hover:bg-[#F3F5F2]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar LGPD
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(p)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg hover:bg-[#145D47]"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Editar Cadastro
                </button>
              </>
            )}
          </div>
        </div>

        {/* Patient Header Summary */}
        <div className="bg-white border border-[#E4E8E5] rounded-xl p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-[#11221C]">{p.fullName}</h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#52635D] mt-1 font-mono tabular-nums">
                <span>CPF: {p.cpf}</span>
                <span>·</span>
                <span>Tel: {p.phone}</span>
                {p.whatsapp && (
                  <>
                    <span>·</span>
                    <span>WhatsApp: {p.whatsapp}</span>
                  </>
                )}
                <span>·</span>
                <span className="font-sans">
                  Cadastro: {formatDateBr(p.createdAt)}
                </span>
              </div>
            </div>

            {user.role !== 'dentista' && (
              <div className="text-left md:text-right">
                <p className="text-xs text-[#52635D]">Pendência Financeira</p>
                <p
                  className={`text-xl font-semibold tabular-nums ${
                    selectedChart.totalPendingCents > 0
                      ? 'text-rose-700'
                      : 'text-[#0F4C3A]'
                  }`}
                >
                  {formatCurrency(selectedChart.totalPendingCents)}
                </p>
              </div>
            )}
          </div>

          {p.allergies && (
            <div className="mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-900">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Alergias e Alertas Clínicos: </span>
                <span>{p.allergies}</span>
              </div>
            </div>
          )}
        </div>

        {/* Chart Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EAEFEC] rounded-lg w-fit">
          {(
            [
              ['resumo', 'Dados & Observações'],
              ['consultas', `Consultas (${selectedChart.appointments.length})`],
              ['procedimentos', `Atendimentos (${selectedChart.treatments.length})`],
              ['orcamentos', `Orçamentos (${selectedChart.budgets.length})`],
              ...(user.role !== 'dentista'
                ? [['financeiro', `Financeiro (${selectedChart.receivables.length})`]]
                : []),
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setChartTab(key as typeof chartTab)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                chartTab === key
                  ? 'bg-white text-[#11221C] shadow-sm'
                  : 'text-[#52635D] hover:text-[#11221C]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {chartTab === 'resumo' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E4E8E5] rounded-xl p-6 space-y-3 text-sm">
              <h3 className="font-semibold text-[#11221C] mb-3">Dados Cadastrais</h3>
              <div className="grid grid-cols-2 gap-y-2.5 text-xs">
                <span className="text-[#52635D]">Data de Nascimento</span>
                <span className="font-mono text-[#11221C]">{formatDateBr(p.birthDate)}</span>
                <span className="text-[#52635D]">E-mail</span>
                <span className="text-[#11221C]">{p.email || '—'}</span>
                <span className="text-[#52635D]">Endereço</span>
                <span className="text-[#11221C]">{p.address || '—'}</span>
                <span className="text-[#52635D]">Status</span>
                <span className="text-[#11221C]">{p.active ? 'Ativo' : 'Inativo'}</span>
              </div>
            </div>

            <div className="bg-white border border-[#E4E8E5] rounded-xl p-6 space-y-3">
              <h3 className="font-semibold text-[#11221C] text-sm">
                Observações Clínicas
              </h3>
              <p className="text-sm text-[#52635D] whitespace-pre-line leading-relaxed">
                {p.notes || 'Nenhuma observação clínica registrada.'}
              </p>
            </div>
          </div>
        )}

        {chartTab === 'consultas' && (
          <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-hidden">
            {selectedChart.appointments.length === 0 ? (
              <p className="p-8 text-sm text-[#52635D] text-center">
                Nenhuma consulta registrada para este paciente.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Data / Horário</th>
                    <th className="px-4 py-3 font-medium">Dentista</th>
                    <th className="px-4 py-3 font-medium">Procedimento</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1EF]">
                  {selectedChart.appointments.map((a) => {
                    const st = APPOINTMENT_STATUS_META[a.status];
                    return (
                      <tr key={a.id}>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">
                          {formatDateBr(a.date)} {a.startTime}
                        </td>
                        <td className="px-4 py-3">{a.dentistName}</td>
                        <td className="px-4 py-3">{a.procedureName}</td>
                        <td className={`px-4 py-3 text-xs font-medium ${st?.textClass || ''}`}>
                          {st?.label || a.status}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {chartTab === 'procedimentos' && (
          <div className="space-y-3">
            {selectedChart.treatments.length === 0 ? (
              <div className="bg-white border border-[#E4E8E5] rounded-xl p-8 text-center text-sm text-[#52635D]">
                Nenhum atendimento executado registrado até o momento.
              </div>
            ) : (
              selectedChart.treatments.map((t) => (
                <div
                  key={t.id}
                  className="bg-white border border-[#E4E8E5] rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-[#11221C]">
                      Atendimento #{t.id} ·{' '}
                      <span className="font-mono text-xs text-[#52635D]">
                        {formatDateBr(t.treatmentDate)}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-[#0F4C3A] tabular-nums">
                      {formatCurrency(t.totalCents)}
                    </div>
                  </div>
                  <div className="divide-y divide-[#EEF1EF] border-t border-[#EEF1EF] pt-2">
                    {t.items.map((it) => (
                      <div
                        key={it.id}
                        className="py-2 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-medium text-[#11221C]">
                            {it.quantity}x {it.procedureName}
                          </span>
                          <span className="text-[#52635D] ml-2">
                            Executado por {it.executingDentistName}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(it.chargedCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {t.notes && (
                    <p className="text-xs text-[#52635D] bg-[#F7F8F6] p-2.5 rounded-lg">
                      {t.notes}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {chartTab === 'orcamentos' && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setBudgetDentistId(dentists[0]?.id ? String(dentists[0].id) : '');
                  setBudgetItems([]);
                  setBudgetTitle('');
                  setBudgetModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg hover:bg-[#145D47]"
              >
                <Plus className="w-3.5 h-3.5" />
                Novo Orçamento
              </button>
            </div>
            {selectedChart.budgets.length === 0 ? (
              <div className="bg-white border border-[#E4E8E5] rounded-xl p-8 text-center text-sm text-[#52635D]">
                Nenhum orçamento cadastrado.
              </div>
            ) : (
              selectedChart.budgets.map((b) => (
                <div
                  key={b.id}
                  className="bg-white border border-[#E4E8E5] rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="font-semibold text-sm text-[#11221C]">{b.title}</h4>
                      <p className="text-xs text-[#52635D]">
                        {b.dentistName} · {formatDateBr(b.createdAt)} · Status:{' '}
                        <span className="font-semibold capitalize">{b.status}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-[#0F4C3A] tabular-nums">
                        {formatCurrency(b.totalCents)}
                      </span>
                      {b.status === 'pendente' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleBudgetStatus(b.id, 'aprovado')}
                            className="px-2.5 py-1 text-xs font-medium bg-[#EEF5F2] text-[#0F4C3A] rounded hover:bg-[#DFECE7]"
                          >
                            Aprovar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBudgetStatus(b.id, 'recusado')}
                            className="px-2.5 py-1 text-xs font-medium bg-rose-50 text-rose-700 rounded hover:bg-rose-100"
                          >
                            Recusar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {chartTab === 'financeiro' && user.role !== 'dentista' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E4E8E5] rounded-xl p-5">
              <h3 className="font-semibold text-sm text-[#11221C] mb-3">
                Contas a Receber
              </h3>
              {selectedChart.receivables.length === 0 ? (
                <p className="text-xs text-[#52635D]">Sem lançamentos.</p>
              ) : (
                <div className="divide-y divide-[#EEF1EF]">
                  {selectedChart.receivables.map((r) => (
                    <div key={r.id} className="py-3 flex justify-between text-xs">
                      <div>
                        <p className="font-medium text-[#11221C]">{r.description}</p>
                        <p className="text-[#52635D]">
                          Venc.: {formatDateBr(r.dueDate)} ·{' '}
                          {FINANCE_STATUS_META[r.status]?.label || r.status}
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="font-semibold">{formatCurrency(r.totalCents)}</p>
                        <p className="text-[#0F4C3A]">
                          Pago: {formatCurrency(r.paidCents)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-[#E4E8E5] rounded-xl p-5">
              <h3 className="font-semibold text-sm text-[#11221C] mb-3">
                Histórico de Pagamentos
              </h3>
              {selectedChart.payments.length === 0 ? (
                <p className="text-xs text-[#52635D]">Nenhum pagamento recebido.</p>
              ) : (
                <div className="divide-y divide-[#EEF1EF]">
                  {selectedChart.payments.map((py) => (
                    <div key={py.id} className="py-3 flex justify-between text-xs">
                      <div>
                        <p className="font-medium text-[#11221C]">{py.paymentMethod}</p>
                        <p className="text-[#52635D] font-mono">
                          {formatDateBr(py.paymentDate)}
                        </p>
                      </div>
                      <span className="font-semibold text-[#0F4C3A] tabular-nums">
                        {formatCurrency(py.amountCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Budget Modal */}
        <Modal
          open={budgetModalOpen}
          title="Novo Orçamento"
          onClose={() => setBudgetModalOpen(false)}
        >
          <form onSubmit={handleCreateBudget} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Título do Plano *
                </label>
                <input
                  type="text"
                  required
                  value={budgetTitle}
                  onChange={(e) => setBudgetTitle(e.target.value)}
                  placeholder="Ex: Reabilitação Oral Superior"
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Dentista Responsável *
                </label>
                <select
                  required
                  value={budgetDentistId}
                  onChange={(e) => setBudgetDentistId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
                >
                  <option value="">Selecione</option>
                  {dentists.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium">Procedimentos</span>
                <select
                  value=""
                  onChange={(e) => {
                    const proc = procedures.find((pr) => String(pr.id) === e.target.value);
                    if (!proc) return;
                    setBudgetItems([
                      ...budgetItems,
                      {
                        procedureId: proc.id,
                        procedureName: proc.name,
                        quantity: 1,
                        unitPriceCents: proc.defaultPriceCents,
                      },
                    ]);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-[#E4E8E5] rounded-lg bg-white"
                >
                  <option value="">+ Adicionar procedimento</option>
                  <optgroup label="Tabela Particular">
                    {procedures
                      .filter((pr) => (pr.billingScope || 'particular') !== 'convenio')
                      .map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.name} — {formatCurrency(pr.defaultPriceCents)}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Tabela Convênio — Hapvida">
                    {procedures
                      .filter((pr) => pr.billingScope === 'convenio')
                      .map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.tussCode ? `[${pr.tussCode}] ` : ''}
                          {pr.name} — {formatCurrency(pr.convenioPriceCents || pr.defaultPriceCents)}
                        </option>
                      ))}
                  </optgroup>
                </select>
              </div>
              <div className="space-y-2">
                {budgetItems.map((it, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-3 p-2.5 bg-[#F7F8F6] rounded-lg text-xs"
                  >
                    <span className="font-medium flex-1">{it.procedureName}</span>
                    <input
                      type="number"
                      min={1}
                      value={it.quantity}
                      onChange={(e) => {
                        const next = [...budgetItems];
                        next[idx].quantity = Math.max(1, Number(e.target.value));
                        setBudgetItems(next);
                      }}
                      className="w-16 px-2 py-1 border border-[#E4E8E5] rounded bg-white"
                    />
                    <span className="font-mono tabular-nums w-24 text-right">
                      {formatCurrency(it.quantity * it.unitPriceCents)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setBudgetItems(budgetItems.filter((_, i) => i !== idx))
                      }
                      className="text-rose-600 hover:underline"
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-[#E4E8E5]">
              <button
                type="button"
                onClick={() => setBudgetModalOpen(false)}
                className="px-4 py-2 text-sm text-[#52635D]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={budgetItems.length === 0}
                className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg disabled:opacity-50"
              >
                Salvar Orçamento
              </button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // ==================== PATIENTS LIST VIEW ====================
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
        <StatTile label="Pacientes listados" value={String(patients.length)} />
        <StatTile
          label="Pacientes ativos"
          value={String(patients.filter((p) => p.active).length)}
          tone="primary"
        />
        <StatTile
          label="Com alertas / alergias"
          value={String(patients.filter((p) => Boolean(p.allergies)).length)}
          tone="gold"
        />
      </div>

      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-[#6B7B75] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar por nome, CPF ou telefone..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-[#E4E8E5] rounded-lg focus:outline-none focus:border-[#0F4C3A]"
          />
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Paciente
          </button>
        )}
      </div>

      {loading ? (
        <LoadingRows rows={6} />
      ) : patients.length === 0 ? (
        <EmptyState
          title="Nenhum paciente encontrado"
          description="Cadastre o primeiro paciente ou ajuste os filtros de busca por nome, CPF ou telefone."
          actionLabel={canEdit ? 'Cadastrar Paciente' : undefined}
          onAction={canEdit ? openNew : undefined}
        />
      ) : (
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Paciente</th>
                <th className="px-4 py-3 font-medium">CPF</th>
                <th className="px-4 py-3 font-medium">Telefone / WhatsApp</th>
                <th className="px-4 py-3 font-medium">Cadastro</th>
                <th className="px-4 py-3 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1EF]">
              {patients.map((p) => (
                <tr key={p.id} className="hover:bg-[#FAFBF9]">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => openChart(p.id)}
                      className="font-semibold text-[#0F4C3A] hover:underline text-left"
                    >
                      {p.fullName}
                    </button>
                    {p.allergies && (
                      <span className="block text-xs text-rose-700 mt-0.5">
                        Alerta: {p.allergies}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums">{p.cpf}</td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums">
                    {p.phone}
                    {p.whatsapp && p.whatsapp !== p.phone && ` · ${p.whatsapp}`}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#52635D]">
                    {formatDateBr(p.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                    <button
                      type="button"
                      onClick={() => openChart(p.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#E4E8E5] rounded-lg hover:bg-[#F3F5F2]"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Ficha
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#E4E8E5] rounded-lg hover:bg-[#F3F5F2]"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {user.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => handleDelete(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                        title="Excluir / Inativar"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create/Edit Patient Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Editar Paciente' : 'Cadastrar Novo Paciente'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && <FeedbackBanner type="error" message={formError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Nome completo *</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">CPF *</label>
              <input
                type="text"
                required
                value={form.cpf}
                onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                placeholder="000.000.000-00"
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Data de nascimento
              </label>
              <input
                type="date"
                value={form.birthDate}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Telefone *</label>
              <input
                type="text"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="(11) 99999-9999"
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">WhatsApp</label>
              <input
                type="text"
                value={form.whatsapp}
                onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                placeholder="(11) 99999-9999"
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">E-mail</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Endereço</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1 text-rose-800">
                Alergias e informações importantes
              </label>
              <input
                type="text"
                value={form.allergies}
                onChange={(e) => setForm({ ...form, allergies: e.target.value })}
                placeholder="Ex: Alergia a dipirona, látex, hipertensão..."
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Observações</label>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-[#E4E8E5]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm text-[#52635D] hover:bg-[#F3F5F2] rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg"
            >
              {saving ? 'Salvando...' : 'Salvar Paciente'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
