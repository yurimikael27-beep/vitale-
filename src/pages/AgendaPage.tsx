import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Check,
  Edit2,
  XCircle,
  Stethoscope,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  APPOINTMENT_STATUS_META,
  formatCurrency,
  formatDateBr,
  getTodayIso,
} from '../lib/formatters.ts';
import type {
  Appointment,
  AuthUser,
  Dentist,
  Patient,
  Procedure,
} from '../types/clinic.ts';
import {
  FeedbackBanner,
  LoadingRows,
  Modal,
} from '../components/UI.tsx';

const WEEKDAY_NAMES_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
] as const;

const WEEKDAY_SHORT_PT = [
  'Dom',
  'Seg',
  'Ter',
  'Qua',
  'Qui',
  'Sex',
  'Sáb',
] as const;

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

const TIME_SLOTS_30M: string[] = Array.from({ length: 31 }, (_, i) => {
  const totalMin = 8 * 60 + i * 30; // 08:00 até 23:00
  const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
  const mm = String(totalMin % 60).padStart(2, '0');
  return `${hh}:${mm}`;
});

function parseIsoParts(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y: y || 2026, m: m || 1, d: d || 1 };
}

function getWeekdayIndex(iso: string): number {
  const { y, m, d } = parseIsoParts(iso);
  return new Date(y, m - 1, d).getDay();
}

function formatFullDatePt(iso: string): string {
  const { y, m, d } = parseIsoParts(iso);
  const weekday = WEEKDAY_NAMES_PT[getWeekdayIndex(iso)];
  const monthName = MONTH_NAMES_PT[(m - 1 + 12) % 12];
  return `${weekday}, ${String(d).padStart(2, '0')} de ${monthName} de ${y}`;
}

function formatMonthYearPt(iso: string): string {
  const { y, m } = parseIsoParts(iso);
  return `${MONTH_NAMES_PT[(m - 1 + 12) % 12]} de ${y}`;
}

function timeToMinutes(t: string): number {
  const [hh, mm] = t.split(':').map(Number);
  return (hh || 0) * 60 + (mm || 0);
}

function shiftDate(iso: string, days: number): string {
  const { y, m, d } = parseIsoParts(iso);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function getWeekDates(anchorIso: string): string[] {
  const dayOfWeek = getWeekdayIndex(anchorIso); // 0 = Domingo ... 6 = Sábado
  const sunday = shiftDate(anchorIso, -dayOfWeek);
  return Array.from({ length: 7 }, (_, i) => shiftDate(sunday, i));
}

function getMonthGrid(anchorIso: string): string[] {
  const { y, m } = parseIsoParts(anchorIso);
  const first = new Date(y, m - 1, 1);
  const startDay = first.getDay(); // 0 = Domingo
  const gridStart = new Date(y, m - 1, 1 - startDay);
  return Array.from({ length: 42 }, (_, i) => {
    const cur = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    return `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(
      cur.getDate()
    ).padStart(2, '0')}`;
  });
}

export function AgendaPage({
  user,
  onStartTreatmentFromAppointment,
}: {
  user: AuthUser;
  onStartTreatmentFromAppointment: (appt: Appointment) => void;
}) {
  const [viewMode, setViewMode] = useState<'dia' | 'semana' | 'mes'>('semana');
  const [selectedDate, setSelectedDate] = useState(getTodayIso());
  const [dentistFilter, setDentistFilter] = useState<string>('');
  const [procedureFilter, setProcedureFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    patientId: '',
    dentistId: '',
    procedureId: '',
    date: getTodayIso(),
    startTime: '08:00',
    durationMin: 30,
    status: 'agendada',
    attendanceType: 'particular' as 'particular' | 'convenio',
    insurancePlan: '',
    notes: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (dentistFilter) params.set('dentistId', dentistFilter);
      if (procedureFilter) params.set('procedureId', procedureFilter);
      if (statusFilter) params.set('status', statusFilter);

      const [apptsRes, patRes, dentRes, procRes] = await Promise.all([
        authFetch(`/api/appointments?${params.toString()}`),
        authFetch('/api/patients'),
        authFetch('/api/dentists'),
        authFetch('/api/procedures'),
      ]);

      const [apptsJson, patJson, dentJson, procJson] = await Promise.all([
        apptsRes.json(),
        patRes.json(),
        dentRes.json(),
        procRes.json(),
      ]);

      setAppointments(apptsJson.appointments || []);
      setPatients((patJson.patients || []).filter((p: Patient) => p.active));
      setDentists((dentJson.dentists || []).filter((d: Dentist) => d.active));
      setProcedures((procJson.procedures || []).filter((p: Procedure) => p.active));
    } catch {
      setBanner({ type: 'error', text: 'Falha ao carregar agenda.' });
    } finally {
      setLoading(false);
    }
  }, [dentistFilter, procedureFilter, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openNewModal = (datePrefill?: string, timePrefill?: string) => {
    setEditingAppt(null);
    setFormError('');
    setForm({
      patientId: patients[0]?.id ? String(patients[0].id) : '',
      dentistId:
        user.role === 'dentista' && user.dentistId
          ? String(user.dentistId)
          : dentistFilter || (dentists[0]?.id ? String(dentists[0].id) : ''),
      procedureId: '',
      date: datePrefill || selectedDate,
      startTime: timePrefill || '08:00',
      durationMin: 30,
      status: 'agendada',
      attendanceType: 'particular',
      insurancePlan: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (appt: Appointment) => {
    setEditingAppt(appt);
    setFormError('');
    setForm({
      patientId: String(appt.patientId),
      dentistId: String(appt.dentistId),
      procedureId: appt.procedureId ? String(appt.procedureId) : '',
      date: appt.date,
      startTime: appt.startTime,
      durationMin: appt.durationMin,
      status: appt.status,
      attendanceType: appt.attendanceType === 'convenio' ? 'convenio' : 'particular',
      insurancePlan: appt.attendanceType === 'convenio' ? appt.insurancePlan || 'hapvida' : '',
      notes: appt.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        patientId: Number(form.patientId),
        dentistId: Number(form.dentistId),
        procedureId: form.procedureId ? Number(form.procedureId) : null,
        date: form.date,
        startTime: form.startTime,
        durationMin: Number(form.durationMin),
        status: form.status,
        attendanceType: form.attendanceType,
        insurancePlan: form.attendanceType === 'convenio' ? form.insurancePlan || 'hapvida' : null,
        notes: form.notes,
      };
      const res = await authFetch(
        editingAppt ? `/api/appointments/${editingAppt.id}` : '/api/appointments',
        {
          method: editingAppt ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFormError(data.error || 'Não foi possível salvar a consulta.');
        return;
      }
      setModalOpen(false);
      setBanner({
        type: 'success',
        text: editingAppt
          ? 'Consulta atualizada com sucesso.'
          : 'Consulta agendada com sucesso.',
      });
      await loadData();
    } catch {
      setFormError('Erro ao salvar consulta.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (apptId: number, status: string) => {
    try {
      const res = await authFetch(`/api/appointments/${apptId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        setBanner({ type: 'error', text: d.error || 'Erro ao alterar status.' });
        return;
      }
      setBanner({ type: 'success', text: 'Status da consulta atualizado.' });
      await loadData();
    } catch {
      setBanner({ type: 'error', text: 'Erro de comunicação ao atualizar status.' });
    }
  };

  const particularProcedures = useMemo(
    () => procedures.filter((p) => (p.billingScope || 'particular') === 'particular'),
    [procedures]
  );
  const convenioProcedures = useMemo(
    () => procedures.filter((p) => p.billingScope === 'convenio'),
    [procedures]
  );
  const modalProcedures = useMemo(
    () => (form.attendanceType === 'convenio' ? convenioProcedures : particularProcedures),
    [form.attendanceType, convenioProcedures, particularProcedures]
  );

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const monthDates = useMemo(() => getMonthGrid(selectedDate), [selectedDate]);
  const currentMonthPrefix = selectedDate.slice(0, 7);

  const dayAppointments = useMemo(
    () => appointments.filter((a) => a.date === selectedDate),
    [appointments, selectedDate]
  );

  const navigateStep = (dir: -1 | 1) => {
    if (viewMode === 'dia') setSelectedDate(shiftDate(selectedDate, dir));
    else if (viewMode === 'semana') setSelectedDate(shiftDate(selectedDate, dir * 7));
    else {
      const [y, m] = selectedDate.split('-').map(Number);
      const dt = new Date(y, (m || 1) - 1 + dir, 1);
      setSelectedDate(
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-01`
      );
    }
  };

  return (
    <div className="space-y-5">
      {banner && (
        <FeedbackBanner
          type={banner.type}
          message={banner.text}
          onClose={() => setBanner(null)}
        />
      )}

      {/* Controls Bar */}
      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F3F5F2] rounded-lg">
            {(['dia', 'semana', 'mes'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors capitalize ${
                  viewMode === m
                    ? 'bg-white text-[#11221C] shadow-sm'
                    : 'text-[#52635D] hover:text-[#11221C]'
                }`}
              >
                {m === 'dia' ? 'Diária' : m === 'semana' ? 'Semanal' : 'Mensal'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => navigateStep(-1)}
              className="p-2 border border-[#E4E8E5] rounded-lg hover:bg-[#F7F8F6]"
              aria-label="Período anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono border border-[#E4E8E5] rounded-lg bg-white"
            />
            <button
              type="button"
              onClick={() => navigateStep(1)}
              className="p-2 border border-[#E4E8E5] rounded-lg hover:bg-[#F7F8F6]"
              aria-label="Próximo período"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(getTodayIso())}
              className="px-3 py-1.5 text-xs font-medium border border-[#E4E8E5] rounded-lg hover:bg-[#F7F8F6]"
            >
              Hoje
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openNewModal()}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Agendar Consulta
        </button>
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {user.role !== 'dentista' ? (
          <select
            value={dentistFilter}
            onChange={(e) => setDentistFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-white"
          >
            <option value="">Todos os dentistas (Agenda geral)</option>
            {dentists.map((d) => (
              <option key={d.id} value={d.id}>
                Agenda individual: {d.fullName}
              </option>
            ))}
          </select>
        ) : (
          <div className="px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-[#F7F8F6] text-[#52635D]">
            Visualizando sua agenda individual
          </div>
        )}

        <select
          value={procedureFilter}
          onChange={(e) => setProcedureFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-white"
        >
          <option value="">Todos os procedimentos</option>
          {particularProcedures.length > 0 && (
            <optgroup label="Tabela Particular">
              {particularProcedures.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
          {convenioProcedures.length > 0 && (
            <optgroup label="Tabela Convênio — Hapvida">
              {convenioProcedures.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.tussCode ? `[${p.tussCode}] ` : ''}
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-white"
        >
          <option value="">Todos os status</option>
          {Object.entries(APPOINTMENT_STATUS_META).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      </div>

      {/* Schedule Content */}
      {loading ? (
        <LoadingRows rows={6} />
      ) : viewMode === 'dia' ? (
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E8E5] bg-[#F7F8F6] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#11221C]">
                {formatFullDatePt(selectedDate)}
              </h2>
              <p className="text-xs text-[#52635D]">
                Grade diária de 30 em 30 minutos (08:00 às 23:00)
              </p>
            </div>
            <span className="text-xs font-mono text-[#0F4C3A] font-medium tabular-nums">
              {dayAppointments.length} consulta(s) agendada(s)
            </span>
          </div>

          <div className="divide-y divide-[#EEF1EF]">
            {TIME_SLOTS_30M.map((slot) => {
              const slotMin = timeToMinutes(slot);
              const slotEndMin = slotMin + 30;
              const startingInSlot = dayAppointments.filter((a) => {
                const startM = timeToMinutes(a.startTime);
                return startM >= slotMin && startM < slotEndMin;
              });
              const occupyingFromEarlier = dayAppointments.filter((a) => {
                const startM = timeToMinutes(a.startTime);
                const endM = timeToMinutes(a.endTime);
                return (
                  startM < slotMin &&
                  endM > slotMin &&
                  !['cancelada', 'nao_compareceu', 'aguardando_remarcacao'].includes(
                    a.status
                  )
                );
              });

              return (
                <div
                  key={slot}
                  className="flex flex-col sm:flex-row sm:items-stretch hover:bg-[#FAFBF9] transition-colors"
                >
                  <div className="sm:w-24 shrink-0 px-4 py-3 border-b sm:border-b-0 sm:border-r border-[#EEF1EF] flex items-center justify-between sm:justify-center bg-[#FAFBF9]">
                    <span className="font-mono text-xs font-semibold text-[#0F4C3A] tabular-nums">
                      {slot}
                    </span>
                  </div>

                  <div className="flex-1 px-4 py-2.5 flex flex-col justify-center gap-2 min-h-[52px]">
                    {startingInSlot.map((appt) => {
                      const st = APPOINTMENT_STATUS_META[appt.status] || {
                        label: appt.status,
                        textClass: 'text-slate-700',
                        dotClass: 'bg-slate-400',
                      };
                      return (
                        <div
                          key={appt.id}
                          className="p-3 rounded-lg border border-[#DCE4DF] bg-[#F7FAF8] flex flex-col md:flex-row md:items-center justify-between gap-3"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-[#0F4C3A] tabular-nums">
                                {appt.startTime}–{appt.endTime}
                              </span>
                              <span className="text-xs text-[#6B7B75]">·</span>
                              <span className="font-semibold text-sm text-[#11221C]">
                                {appt.patientName}
                              </span>
                              <span className="text-xs text-[#6B7B75]">·</span>
                              <span className={`text-xs font-semibold ${st.textClass}`}>
                                {st.label}
                              </span>
                            </div>
                            <p className="text-xs text-[#52635D] mt-0.5">
                              {appt.procedureName} · {appt.dentistName} ({appt.durationMin}{' '}
                              min) ·{' '}
                              <span className="font-medium text-[#0B3B2E]">
                                {appt.attendanceType === 'convenio'
                                  ? `Convênio: ${
                                      appt.insurancePlan === 'hapvida'
                                        ? 'Hapvida'
                                        : appt.insurancePlan || 'Hapvida'
                                    }`
                                  : 'Particular'}
                              </span>
                            </p>
                            {appt.notes && (
                              <p className="text-xs text-[#6B7B75] mt-1">{appt.notes}</p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {appt.status === 'agendada' && (
                              <button
                                type="button"
                                onClick={() => handleQuickStatus(appt.id, 'confirmada')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#C6DDD4] text-[#0F4C3A] bg-white rounded-lg hover:bg-[#EEF5F2]"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Confirmar
                              </button>
                            )}
                            {['agendada', 'confirmada', 'em_atendimento'].includes(
                              appt.status
                            ) && (
                              <button
                                type="button"
                                onClick={() => onStartTreatmentFromAppointment(appt)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg hover:bg-[#145D47]"
                              >
                                <Stethoscope className="w-3.5 h-3.5" />
                                Atender
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(appt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-[#E4E8E5] rounded-lg hover:bg-[#F3F5F2]"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              Editar
                            </button>
                            {!['cancelada', 'concluida'].includes(appt.status) && (
                              <button
                                type="button"
                                onClick={() => handleQuickStatus(appt.id, 'cancelada')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Cancelar
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {occupyingFromEarlier.length > 0 && startingInSlot.length === 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7B75]">
                        <span>
                          Em andamento:{' '}
                          {occupyingFromEarlier
                            .map((a) => `${a.patientName} (${a.dentistName} até ${a.endTime})`)
                            .join(', ')}
                        </span>
                        <button
                          type="button"
                          onClick={() => openNewModal(selectedDate, slot)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F4C3A] hover:bg-[#EEF5F2] rounded-lg"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Agendar às {slot}
                        </button>
                      </div>
                    )}

                    {startingInSlot.length === 0 && occupyingFromEarlier.length === 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-[#8C9B95]">Horário disponível</span>
                        <button
                          type="button"
                          onClick={() => openNewModal(selectedDate, slot)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F4C3A] hover:bg-[#EEF5F2] rounded-lg transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Agendar às {slot}
                        </button>
                      </div>
                    )}

                    {startingInSlot.length > 0 && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => openNewModal(selectedDate, slot)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F4C3A] hover:underline"
                        >
                          <Plus className="w-3 h-3" />
                          Novo encaixe / outro dentista às {slot}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : viewMode === 'semana' ? (
        <div className="space-y-3">
          <div className="bg-white border border-[#E4E8E5] rounded-xl px-4 py-2.5 flex items-center justify-between text-xs text-[#52635D]">
            <span className="font-semibold text-[#11221C]">
              Semana de {formatDateBr(weekDates[0])} a {formatDateBr(weekDates[6])}
            </span>
            <span>Domingo a Sábado</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-7 gap-3">
            {weekDates.map((dIso) => {
              const list = appointments.filter((a) => a.date === dIso);
              const isToday = dIso === getTodayIso();
              const weekdayLabel = WEEKDAY_NAMES_PT[getWeekdayIndex(dIso)];
              return (
                <div
                  key={dIso}
                  className={`bg-white border rounded-xl flex flex-col min-h-[280px] ${
                    isToday ? 'border-[#0F4C3A]' : 'border-[#E4E8E5]'
                  }`}
                >
                  <div className="px-3 py-2.5 border-b border-[#E4E8E5] flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold text-[#11221C]">
                        {weekdayLabel}
                      </p>
                      <p className="text-[11px] font-mono text-[#6B7B75] tabular-nums">
                        {formatDateBr(dIso)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openNewModal(dIso)}
                      className="p-1 text-[#0F4C3A] hover:bg-[#EEF5F2] rounded"
                      title="Agendar neste dia"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-2.5 space-y-2 flex-1">
                    {list.length === 0 ? (
                      <p className="text-xs text-[#8C9B95] text-center py-6">Livre</p>
                    ) : (
                      list.map((a) => {
                        const st = APPOINTMENT_STATUS_META[a.status] || {
                          label: a.status,
                          textClass: 'text-slate-700',
                          dotClass: 'bg-slate-400',
                        };
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => openEditModal(a)}
                            className="w-full text-left p-2.5 rounded-lg border border-[#E4E8E5] hover:border-[#0F4C3A] bg-[#FAFBF9] transition-colors"
                          >
                            <div className="flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                              <span className="font-semibold text-[#0F4C3A]">
                                {a.startTime}–{a.endTime}
                              </span>
                              <span className={`font-sans font-medium ${st.textClass}`}>
                                {st.label}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-[#11221C] truncate mt-1">
                              {a.patientName}
                            </p>
                            <p className="text-[11px] text-[#52635D] truncate">
                              {a.procedureName}
                            </p>
                            <p className="text-[11px] text-[#6B7B75] truncate">
                              {a.dentistName} ·{' '}
                              {a.attendanceType === 'convenio' ? 'Hapvida' : 'Particular'}
                            </p>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Monthly Grid */
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E8E5] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#11221C]">
              {formatMonthYearPt(selectedDate)}
            </h2>
            <span className="text-xs text-[#52635D]">
              Clique no dia para abrir a grade de 30 min
            </span>
          </div>
          <div className="grid grid-cols-7 border-b border-[#E4E8E5] bg-[#F7F8F6] text-center text-xs font-semibold text-[#52635D] py-2.5">
            {WEEKDAY_NAMES_PT.map((w, idx) => (
              <div key={w}>
                <span className="hidden md:inline">{w}</span>
                <span className="md:hidden">{WEEKDAY_SHORT_PT[idx]}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-[#EEF1EF]">
            {monthDates.map((dIso) => {
              const dayList = appointments.filter((a) => a.date === dIso);
              const inMonth = dIso.startsWith(currentMonthPrefix);
              return (
                <div
                  key={dIso}
                  className={`min-h-[104px] p-2 ${inMonth ? 'bg-white' : 'bg-[#FAFBF9] opacity-55'}`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(dIso);
                        setViewMode('dia');
                      }}
                      className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded ${
                        dIso === getTodayIso()
                          ? 'bg-[#0F4C3A] text-white font-semibold'
                          : 'text-[#11221C] hover:bg-[#F3F5F2]'
                      }`}
                    >
                      {dIso.slice(8, 10)}
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewModal(dIso)}
                      className="text-[#6B7B75] hover:text-[#0F4C3A]"
                      title="Novo agendamento"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="space-y-1">
                    {dayList.slice(0, 3).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => openEditModal(a)}
                        className="w-full text-left px-1.5 py-1 text-[11px] rounded bg-[#EEF5F2] text-[#0B3B2E] truncate hover:bg-[#DFECE7]"
                      >
                        <span className="font-mono">{a.startTime}</span> {a.patientName}
                      </button>
                    ))}
                    {dayList.length > 3 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDate(dIso);
                          setViewMode('dia');
                        }}
                        className="text-[11px] text-[#9D7929] font-medium pl-1"
                      >
                        +{dayList.length - 3} consultas
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Agendar / Editar */}
      <Modal
        open={modalOpen}
        title={editingAppt ? 'Editar Consulta' : 'Agendar Nova Consulta'}
        subtitle="O sistema valida automaticamente conflitos de horário para o dentista."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && <FeedbackBanner type="error" message={formError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#11221C] mb-1">
                Paciente *
              </label>
              <select
                required
                value={form.patientId}
                onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                <option value="">Selecione o paciente</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.cpf})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#11221C] mb-1">
                Dentista *
              </label>
              <select
                required
                disabled={user.role === 'dentista'}
                value={form.dentistId}
                onChange={(e) => setForm({ ...form, dentistId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white disabled:bg-[#F3F5F2]"
              >
                <option value="">Selecione o profissional</option>
                {dentists.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName} — {d.specialty}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#11221C] mb-1.5">
                  Tipo de Atendimento *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const keepProc = particularProcedures.some(
                        (p) => String(p.id) === form.procedureId
                      );
                      setForm({
                        ...form,
                        attendanceType: 'particular',
                        insurancePlan: '',
                        procedureId: keepProc ? form.procedureId : '',
                      });
                    }}
                    className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors ${
                      form.attendanceType === 'particular'
                        ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                        : 'bg-white text-[#11221C] border-[#E4E8E5] hover:bg-[#F7F8F6]'
                    }`}
                  >
                    Particular
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const keepProc = convenioProcedures.some(
                        (p) => String(p.id) === form.procedureId
                      );
                      setForm({
                        ...form,
                        attendanceType: 'convenio',
                        insurancePlan: form.insurancePlan || 'hapvida',
                        procedureId: keepProc ? form.procedureId : '',
                      });
                    }}
                    className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors ${
                      form.attendanceType === 'convenio'
                        ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                        : 'bg-white text-[#11221C] border-[#E4E8E5] hover:bg-[#F7F8F6]'
                    }`}
                  >
                    Convênio
                  </button>
                </div>
              </div>

              {form.attendanceType === 'convenio' && (
                <div>
                  <label className="block text-xs font-medium text-[#11221C] mb-1.5">
                    Convênio *
                  </label>
                  <select
                    required
                    value={form.insurancePlan || 'hapvida'}
                    onChange={(e) =>
                      setForm({ ...form, insurancePlan: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
                  >
                    <option value="hapvida">Hapvida</option>
                  </select>
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#11221C] mb-1">
                {form.attendanceType === 'convenio'
                  ? 'Procedimento previsto — Tabela Hapvida +odonto'
                  : 'Procedimento previsto — Tabela Particular'}
              </label>
              <select
                value={form.procedureId}
                onChange={(e) => {
                  const pId = e.target.value;
                  const proc = modalProcedures.find((p) => String(p.id) === pId);
                  setForm({
                    ...form,
                    procedureId: pId,
                    durationMin: proc ? proc.estimatedDurationMin : form.durationMin,
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                <option value="">Avaliação Clínica Geral</option>
                {modalProcedures.map((p) => {
                  const price =
                    form.attendanceType === 'convenio'
                      ? p.convenioPriceCents || p.defaultPriceCents
                      : p.defaultPriceCents;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.tussCode ? `[${p.tussCode}] ` : ''}
                      {p.name} — {formatCurrency(price)} ({p.estimatedDurationMin} min)
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#11221C] mb-1">
                Data *
              </label>
              <input
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#11221C] mb-1">
                  Horário (08:00 às 23:00) *
                </label>
                <select
                  required
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white font-mono"
                >
                  {!TIME_SLOTS_30M.includes(form.startTime) && form.startTime && (
                    <option value={form.startTime}>{form.startTime}</option>
                  )}
                  {TIME_SLOTS_30M.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#11221C] mb-1">
                  Duração (min)
                </label>
                <input
                  type="number"
                  min={10}
                  max={300}
                  required
                  value={form.durationMin}
                  onChange={(e) =>
                    setForm({ ...form, durationMin: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#11221C] mb-1">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                {Object.entries(APPOINTMENT_STATUS_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#11221C] mb-1">
                Observações
              </label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Detalhes da consulta..."
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E4E8E5]">
            {editingAppt &&
              ['agendada', 'confirmada', 'em_atendimento'].includes(editingAppt.status) && (
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    onStartTreatmentFromAppointment(editingAppt);
                  }}
                  className="mr-auto inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F4C3A] bg-[#EEF5F2] rounded-lg hover:bg-[#DFECE7]"
                >
                  <Stethoscope className="w-4 h-4" />
                  Registrar Atendimento
                </button>
              )}
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-[#52635D] hover:bg-[#F3F5F2] rounded-lg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Salvando...' : 'Salvar Consulta'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
