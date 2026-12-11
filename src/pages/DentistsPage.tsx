import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Edit2, Plus, UserCheck } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  APPOINTMENT_STATUS_META,
  DEFAULT_WEEK_SCHEDULE,
  formatCurrency,
  formatDateBr,
} from '../lib/formatters.ts';
import type { AuthUser, Dentist, WorkDaySchedule } from '../types/clinic.ts';
import {
  EmptyState,
  FeedbackBanner,
  LoadingRows,
  Modal,
  StatTile,
} from '../components/UI.tsx';

interface DentistProfileDetail {
  dentist: Dentist;
  appointments: {
    id: number;
    date: string;
    startTime: string;
    patientName: string;
    procedureName: string;
    status: string;
  }[];
  totalTreatmentsCount: number;
  totalProceduresCount: number;
  totalProductionCents: number;
  totalCommissionPendingCents: number;
  totalCommissionPaidCents: number;
  proceduresSummary: { name: string; count: number; totalCents: number }[];
  productionHistory: {
    id: number;
    treatmentId: number;
    date: string;
    patientName: string;
    procedureName: string;
    quantity: number;
    chargedCents: number;
    commissionRate: string;
  }[];
}

export function DentistsPage({ user }: { user: AuthUser }) {
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [detail, setDetail] = useState<DentistProfileDetail | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Dentist | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    cpf: '',
    cro: '',
    specialty: '',
    phone: '',
    email: '',
    commissionPercent: '40',
    active: true,
    workSchedule: DEFAULT_WEEK_SCHEDULE as WorkDaySchedule[],
  });

  const isAdmin = user.role === 'admin';

  const loadDentists = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/dentists');
      const data = (await res.json()) as { dentists?: Dentist[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar dentistas.');
      setDentists(data.dentists || []);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao listar dentistas.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDentists();
  }, [loadDentists]);

  const openProfile = async (id: number) => {
    try {
      const res = await authFetch(`/api/dentists/${id}`);
      const json = (await res.json()) as DentistProfileDetail & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Acesso negado ao perfil.');
      setDetail(json);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao abrir página do dentista.',
      });
    }
  };

  const openNew = () => {
    setEditing(null);
    setFormError('');
    setForm({
      fullName: '',
      cpf: '',
      cro: '',
      specialty: '',
      phone: '',
      email: '',
      commissionPercent: '40',
      active: true,
      workSchedule: DEFAULT_WEEK_SCHEDULE,
    });
    setModalOpen(true);
  };

  const openEdit = (d: Dentist) => {
    setEditing(d);
    setFormError('');
    setForm({
      fullName: d.fullName,
      cpf: d.cpf,
      cro: d.cro,
      specialty: d.specialty,
      phone: d.phone,
      email: d.email || '',
      commissionPercent: String(Number(d.commissionPercent)),
      active: d.active,
      workSchedule:
        d.workSchedule && d.workSchedule.length > 0
          ? d.workSchedule
          : DEFAULT_WEEK_SCHEDULE,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const res = await authFetch(
        editing ? `/api/dentists/${editing.id}` : '/api/dentists',
        {
          method: editing ? 'PUT' : 'POST',
          body: JSON.stringify({
            ...form,
            commissionPercent: Number(form.commissionPercent),
          }),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFormError(data.error || 'Erro ao salvar dentista.');
        return;
      }
      setModalOpen(false);
      setBanner({
        type: 'success',
        text: editing ? 'Dentista atualizado.' : 'Dentista cadastrado com sucesso.',
      });
      await loadDentists();
      if (detail && editing && detail.dentist.id === editing.id) {
        await openProfile(editing.id);
      }
    } catch {
      setFormError('Erro ao salvar cadastro.');
    } finally {
      setSaving(false);
    }
  };

  if (detail) {
    const d = detail.dentist;
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setDetail(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#0F4C3A] hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar para equipe de dentistas
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => openEdit(d)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              <Edit2 className="w-3.5 h-3.5" />
              Editar Profissional
            </button>
          )}
        </div>

        <div className="bg-white border border-[#E4E8E5] rounded-xl p-6">
          <h2 className="text-xl font-semibold text-[#11221C]">{d.fullName}</h2>
          <p className="text-xs text-[#52635D] mt-1">
            {d.specialty} · <span className="font-mono">CRO {d.cro}</span> · Comissão padrão:{' '}
            <span className="font-mono font-semibold text-[#9D7929]">
              {Number(d.commissionPercent)}%
            </span>
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatTile
            label="Faturamento Produzido"
            value={formatCurrency(detail.totalProductionCents)}
            subtext={`${detail.totalTreatmentsCount} atendimentos (${detail.totalProceduresCount} proc.)`}
            tone="primary"
          />
          <StatTile
            label="Comissões Pendentes"
            value={formatCurrency(detail.totalCommissionPendingCents)}
            subtext="Sobre valores já recebidos"
            tone="gold"
          />
          <StatTile
            label="Comissões Pagas"
            value={formatCurrency(detail.totalCommissionPaidCents)}
            tone="default"
          />
          <StatTile
            label="Consultas na Agenda"
            value={String(detail.appointments.length)}
            tone="default"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-[#E4E8E5] rounded-xl p-5">
            <h3 className="text-sm font-semibold text-[#11221C] mb-3">
              Procedimentos Executados
            </h3>
            {detail.proceduresSummary.length === 0 ? (
              <p className="text-xs text-[#6B7B75]">Nenhum procedimento executado ainda.</p>
            ) : (
              <div className="divide-y divide-[#EEF1EF]">
                {detail.proceduresSummary.map((pr) => (
                  <div key={pr.name} className="py-2.5 flex justify-between text-xs">
                    <span>
                      {pr.name} ({pr.count}x)
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCurrency(pr.totalCents)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-[#E4E8E5] rounded-xl p-5">
            <h3 className="text-sm font-semibold text-[#11221C] mb-3">
              Agenda Recente do Profissional
            </h3>
            {detail.appointments.length === 0 ? (
              <p className="text-xs text-[#6B7B75]">Sem consultas registradas.</p>
            ) : (
              <div className="divide-y divide-[#EEF1EF]">
                {detail.appointments.slice(0, 8).map((a) => (
                  <div key={a.id} className="py-2.5 flex justify-between text-xs">
                    <div>
                      <p className="font-medium text-[#11221C]">{a.patientName}</p>
                      <p className="text-[#52635D]">{a.procedureName}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono tabular-nums">
                        {formatDateBr(a.date)} {a.startTime}
                      </p>
                      <p className={APPOINTMENT_STATUS_META[a.status]?.textClass || ''}>
                        {APPOINTMENT_STATUS_META[a.status]?.label || a.status}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E4E8E5]">
            <h3 className="text-sm font-semibold text-[#11221C]">
              Histórico de Produção Executada
            </h3>
          </div>
          {detail.productionHistory.length === 0 ? (
            <p className="p-6 text-xs text-[#6B7B75]">Sem histórico de produção.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Data</th>
                  <th className="px-4 py-3 font-medium">Paciente</th>
                  <th className="px-4 py-3 font-medium">Procedimento</th>
                  <th className="px-4 py-3 font-medium text-right">Comissão</th>
                  <th className="px-4 py-3 font-medium text-right">Valor Executado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1EF]">
                {detail.productionHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-3 font-mono text-xs">{formatDateBr(h.date)}</td>
                    <td className="px-4 py-3">{h.patientName}</td>
                    <td className="px-4 py-3">
                      {h.quantity}x {h.procedureName}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs">
                      {Number(h.commissionRate)}%
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {formatCurrency(h.chargedCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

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
        <div>
          <p className="text-sm text-[#52635D]">
            Corpo clínico, jornadas de atendimento e regras de comissão.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg"
          >
            <Plus className="w-4 h-4" />
            Cadastrar Dentista
          </button>
        )}
      </div>

      {loading ? (
        <LoadingRows rows={4} />
      ) : dentists.length === 0 ? (
        <EmptyState
          title="Nenhum dentista cadastrado"
          description="Cadastre os cirurgiões-dentistas da Vitale Clínica Integrada para habilitar a agenda e o cálculo automático de comissões."
          actionLabel={isAdmin ? 'Cadastrar Dentista' : undefined}
          onAction={isAdmin ? openNew : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {dentists.map((d) => {
            const canViewProfile =
              user.role !== 'dentista' || user.dentistId === d.id;
            return (
              <div
                key={d.id}
                className="bg-white border border-[#E4E8E5] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-base text-[#11221C]">
                        {d.fullName}
                      </h3>
                      <p className="text-xs text-[#52635D] mt-0.5">
                        {d.specialty} · <span className="font-mono">CRO {d.cro}</span>
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        d.active ? 'text-[#0F4C3A]' : 'text-slate-400'
                      }`}
                    >
                      {d.active ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>

                  <div className="mt-4 pt-3 border-t border-[#EEF1EF] space-y-1.5 text-xs text-[#52635D]">
                    <p className="font-mono">Tel: {d.phone}</p>
                    {d.email && <p>{d.email}</p>}
                    <p>
                      Comissão padrão:{' '}
                      <span className="font-mono font-semibold text-[#9D7929]">
                        {Number(d.commissionPercent)}%
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  {canViewProfile && (
                    <button
                      type="button"
                      onClick={() => openProfile(d.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F4C3A] bg-[#EEF5F2] hover:bg-[#DFECE7] rounded-lg"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Ver Produção & Agenda
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => openEdit(d)}
                      className="p-2 border border-[#E4E8E5] rounded-lg hover:bg-[#F3F5F2]"
                      title="Editar"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? 'Editar Dentista' : 'Cadastrar Dentista'}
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
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">CRO *</label>
              <input
                type="text"
                required
                value={form.cro}
                onChange={(e) => setForm({ ...form, cro: e.target.value })}
                placeholder="CRO-SP 00000"
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Especialidade *</label>
              <input
                type="text"
                required
                value={form.specialty}
                onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                placeholder="Implantodontia, Ortodontia, Clínica Geral..."
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Comissão padrão (%) *
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                required
                value={form.commissionPercent}
                onChange={(e) =>
                  setForm({ ...form, commissionPercent: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Telefone *</label>
              <input
                type="text"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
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
          </div>

          <div>
            <label className="block text-xs font-medium mb-2">
              Dias e horários de atendimento
            </label>
            <div className="space-y-2 border border-[#E4E8E5] rounded-lg p-3">
              {form.workSchedule.map((day, idx) => (
                <div key={day.day} className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2 min-w-[130px]">
                    <input
                      type="checkbox"
                      checked={day.enabled}
                      onChange={(e) => {
                        const next = [...form.workSchedule];
                        next[idx] = { ...day, enabled: e.target.checked };
                        setForm({ ...form, workSchedule: next });
                      }}
                    />
                    <span>{day.label}</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      disabled={!day.enabled}
                      value={day.start}
                      onChange={(e) => {
                        const next = [...form.workSchedule];
                        next[idx] = { ...day, start: e.target.value };
                        setForm({ ...form, workSchedule: next });
                      }}
                      className="px-2 py-1 border border-[#E4E8E5] rounded disabled:opacity-40"
                    />
                    <span>às</span>
                    <input
                      type="time"
                      disabled={!day.enabled}
                      value={day.end}
                      onChange={(e) => {
                        const next = [...form.workSchedule];
                        next[idx] = { ...day, end: e.target.value };
                        setForm({ ...form, workSchedule: next });
                      }}
                      className="px-2 py-1 border border-[#E4E8E5] rounded disabled:opacity-40"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />
            Profissional ativo para novos agendamentos
          </label>

          <div className="flex justify-end gap-3 pt-4 border-t border-[#E4E8E5]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm text-[#52635D]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              {saving ? 'Salvando...' : 'Salvar Dentista'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
