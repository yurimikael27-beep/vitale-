import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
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
  Appointment,
  AuthUser,
  ClinicSettings,
  Dentist,
  Patient,
  Procedure,
  Treatment,
} from '../types/clinic.ts';
import {
  EmptyState,
  FeedbackBanner,
  LoadingRows,
  Modal,
} from '../components/UI.tsx';

interface ItemDraft {
  procedureId: string;
  executingDentistId: string;
  quantity: number;
  priceInput: string;
}

export function TreatmentsPage({
  user,
  clinic,
  prefillAppointment,
  onClearPrefill,
}: {
  user: AuthUser;
  clinic: ClinicSettings | null;
  prefillAppointment: Appointment | null;
  onClearPrefill: () => void;
}) {
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [patientId, setPatientId] = useState('');
  const [appointmentId, setAppointmentId] = useState('');
  const [executingDentistId, setExecutingDentistId] = useState('');
  const [treatmentDate, setTreatmentDate] = useState(getTodayIso());
  const [attendanceType, setAttendanceType] = useState<'particular' | 'convenio'>('particular');
  const [insurancePlan, setInsurancePlan] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Pix');
  const [installments, setInstallments] = useState(1);
  const [initialPaymentInput, setInitialPaymentInput] = useState('0,00');
  const [firstDueDate, setFirstDueDate] = useState(getTodayIso());
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<ItemDraft[]>([]);
  const [listFilter, setListFilter] = useState<'todos' | 'particular' | 'convenio'>('todos');

  const particularProcedures = useMemo(
    () => procedures.filter((p) => (p.billingScope || 'particular') === 'particular'),
    [procedures]
  );
  const convenioProcedures = useMemo(
    () => procedures.filter((p) => p.billingScope === 'convenio'),
    [procedures]
  );

  const basePaymentMethods = clinic?.paymentMethods?.length
    ? clinic.paymentMethods
    : ['Pix', 'Cartão de Crédito', 'Cartão de Débito', 'Dinheiro', 'Transferência'];
  const paymentMethods = basePaymentMethods.some((m) =>
    m.toLowerCase().includes('hapvida')
  )
    ? basePaymentMethods
    : [...basePaymentMethods, 'Convênio Hapvida'];

  const getProcedureUnitCents = (
    proc: Procedure | undefined,
    mode: 'particular' | 'convenio'
  ) => {
    if (!proc) return 0;
    if (mode === 'convenio' && proc.convenioPriceCents && proc.convenioPriceCents > 0) {
      return proc.convenioPriceCents;
    }
    return proc.defaultPriceCents;
  };

  const applyAttendanceMode = (nextMode: 'particular' | 'convenio', nextPlan?: string) => {
    setAttendanceType(nextMode);
    setInsurancePlan(nextMode === 'convenio' ? nextPlan || 'hapvida' : '');
    if (nextMode === 'convenio') {
      setPaymentMethod('Convênio Hapvida');
    } else if (
      paymentMethod
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .includes('convenio') ||
      paymentMethod.toLowerCase().includes('hapvida')
    ) {
      setPaymentMethod(paymentMethods[0] || 'Pix');
    }
    const targetList =
      nextMode === 'convenio' ? convenioProcedures : particularProcedures;
    setItems((prev) =>
      prev.map((it) => {
        const currentProc = targetList.find((p) => String(p.id) === it.procedureId);
        const proc = currentProc || targetList[0];
        if (!proc) return it;
        const unitCents = getProcedureUnitCents(proc, nextMode);
        return {
          ...it,
          procedureId: String(proc.id),
          priceInput: centsToInput(unitCents * it.quantity),
        };
      })
    );
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [trRes, pRes, dRes, prRes, apRes] = await Promise.all([
        authFetch('/api/treatments'),
        authFetch('/api/patients'),
        authFetch('/api/dentists'),
        authFetch('/api/procedures'),
        authFetch('/api/appointments'),
      ]);
      const [trJ, pJ, dJ, prJ, apJ] = await Promise.all([
        trRes.json(),
        pRes.json(),
        dRes.json(),
        prRes.json(),
        apRes.json(),
      ]);
      setTreatments(trJ.treatments || []);
      setPatients((pJ.patients || []).filter((p: Patient) => p.active));
      setDentists((dJ.dentists || []).filter((d: Dentist) => d.active));
      setProcedures((prJ.procedures || []).filter((p: Procedure) => p.active));
      setAppointments(apJ.appointments || []);
    } catch {
      setBanner({ type: 'error', text: 'Erro ao carregar atendimentos.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Open pre-filled modal when coming from Agenda "Atender"
  useEffect(() => {
    if (prefillAppointment && procedures.length > 0 && dentists.length > 0) {
      const proc = procedures.find((p) => p.id === prefillAppointment.procedureId);
      const defaultDent =
        user.role === 'dentista' && user.dentistId
          ? String(user.dentistId)
          : String(prefillAppointment.dentistId);
      const mode: 'particular' | 'convenio' =
        prefillAppointment.attendanceType === 'convenio' ? 'convenio' : 'particular';

      setPatientId(String(prefillAppointment.patientId));
      setAppointmentId(String(prefillAppointment.id));
      setExecutingDentistId(defaultDent);
      setTreatmentDate(getTodayIso());
      setFirstDueDate(getTodayIso());
      setAttendanceType(mode);
      setInsurancePlan(
        mode === 'convenio' ? prefillAppointment.insurancePlan || 'hapvida' : ''
      );
      setPaymentMethod(mode === 'convenio' ? 'Convênio Hapvida' : paymentMethods[0]);
      setInstallments(1);
      setInitialPaymentInput('0,00');
      setNotes('');
      const scopedList =
        mode === 'convenio' ? convenioProcedures : particularProcedures;
      const chosenProc =
        (proc && (proc.billingScope || 'particular') === mode ? proc : null) ||
        scopedList[0] ||
        procedures[0];
      const unitCents =
        mode === 'convenio' &&
        chosenProc.convenioPriceCents &&
        chosenProc.convenioPriceCents > 0
          ? chosenProc.convenioPriceCents
          : chosenProc.defaultPriceCents;
      setItems([
        {
          procedureId: String(chosenProc.id),
          executingDentistId: defaultDent,
          quantity: 1,
          priceInput: centsToInput(unitCents),
        },
      ]);
      setFormError('');
      setModalOpen(true);
      onClearPrefill();
    }
  }, [
    prefillAppointment,
    procedures,
    particularProcedures,
    convenioProcedures,
    dentists,
    user,
    onClearPrefill,
    paymentMethods,
  ]);

  const openNewModal = () => {
    const defaultDent =
      user.role === 'dentista' && user.dentistId
        ? String(user.dentistId)
        : dentists[0]?.id
        ? String(dentists[0].id)
        : '';
    const firstProc = particularProcedures[0] || procedures[0];
    setPatientId(patients[0]?.id ? String(patients[0].id) : '');
    setAppointmentId('');
    setExecutingDentistId(defaultDent);
    setTreatmentDate(getTodayIso());
    setFirstDueDate(getTodayIso());
    setAttendanceType('particular');
    setInsurancePlan('');
    setPaymentMethod(paymentMethods[0]);
    setInstallments(1);
    setInitialPaymentInput('0,00');
    setNotes('');
    setItems(
      firstProc
        ? [
            {
              procedureId: String(firstProc.id),
              executingDentistId: defaultDent,
              quantity: 1,
              priceInput: centsToInput(firstProc.defaultPriceCents),
            },
          ]
        : []
    );
    setFormError('');
    setModalOpen(true);
  };

  const totalCents = items.reduce(
    (sum, it) => sum + parseCurrencyToCents(it.priceInput),
    0
  );

  const isConvenioActive =
    attendanceType === 'convenio' ||
    paymentMethod
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .includes('convenio') ||
    paymentMethod.toLowerCase().includes('hapvida');

  const activeModalProcedures = isConvenioActive
    ? convenioProcedures
    : particularProcedures;

  const dentistShareCents = Math.round(totalCents * 0.5);
  const clinicShareCents = totalCents - dentistShareCents;

  const handleAddItem = () => {
    const firstProc = activeModalProcedures[0] || procedures[0];
    if (!firstProc) return;
    const unitCents = getProcedureUnitCents(
      firstProc,
      isConvenioActive ? 'convenio' : 'particular'
    );
    setItems([
      ...items,
      {
        procedureId: String(firstProc.id),
        executingDentistId: executingDentistId || (dentists[0]?.id ? String(dentists[0].id) : ''),
        quantity: 1,
        priceInput: centsToInput(unitCents),
      },
    ]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const initialPaymentCents = parseCurrencyToCents(initialPaymentInput);
      const res = await authFetch('/api/treatments', {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(patientId),
          executingDentistId: Number(executingDentistId),
          appointmentId: appointmentId ? Number(appointmentId) : null,
          treatmentDate,
          attendanceType: isConvenioActive ? 'convenio' : 'particular',
          insurancePlan: isConvenioActive ? insurancePlan || 'hapvida' : null,
          paymentMethod,
          installments: Number(installments),
          initialPaymentCents,
          firstDueDate,
          notes,
          items: items.map((it) => ({
            procedureId: Number(it.procedureId),
            executingDentistId: Number(it.executingDentistId || executingDentistId),
            quantity: Number(it.quantity),
            chargedCents: parseCurrencyToCents(it.priceInput),
          })),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFormError(data.error || 'Erro ao registrar atendimento.');
        return;
      }
      setModalOpen(false);
      setBanner({
        type: 'success',
        text: 'Atendimento registrado e integrado ao financeiro e comissões.',
      });
      await loadAll();
    } catch {
      setFormError('Erro ao salvar atendimento.');
    } finally {
      setSaving(false);
    }
  };

  const openAppointments = appointments.filter((a) =>
    ['agendada', 'confirmada', 'em_atendimento'].includes(a.status)
  );

  const particularTreatments = treatments.filter(
    (t) => (t.attendanceType || 'particular') !== 'convenio'
  );
  const convenioTreatments = treatments.filter(
    (t) => t.attendanceType === 'convenio'
  );
  const particularTotalCents = particularTreatments.reduce(
    (sum, t) => sum + t.totalCents,
    0
  );
  const convenioTotalCents = convenioTreatments.reduce(
    (sum, t) => sum + t.totalCents,
    0
  );
  const visibleTreatments =
    listFilter === 'particular'
      ? particularTreatments
      : listFilter === 'convenio'
      ? convenioTreatments
      : treatments;

  return (
    <div className="space-y-5">
      {banner && (
        <FeedbackBanner
          type={banner.type}
          message={banner.text}
          onClose={() => setBanner(null)}
        />
      )}

      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3F5F2] rounded-lg">
            {(
              [
                ['todos', `Todos (${treatments.length})`],
                ['particular', `Particular (${particularTreatments.length})`],
                ['convenio', `Convênio Hapvida (${convenioTreatments.length})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setListFilter(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  listFilter === k
                    ? 'bg-white text-[#11221C] shadow-sm'
                    : 'text-[#52635D] hover:text-[#11221C]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Registrar Atendimento
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EEF1EF] text-xs">
          <p className="text-[#52635D]">
            Produção e comissão pertencem ao{' '}
            <strong className="text-[#11221C]">dentista executante</strong>.
          </p>
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="text-[#0F4C3A] font-medium">
              Particular: <strong className="font-mono">{formatCurrency(particularTotalCents)}</strong>
            </span>
            <span className="text-[#9D7929] font-medium">
              Convênio Hapvida:{' '}
              <strong className="font-mono">{formatCurrency(convenioTotalCents)}</strong>
            </span>
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingRows rows={5} />
      ) : visibleTreatments.length === 0 ? (
        <EmptyState
          title="Nenhum atendimento registrado"
          description="Registre os procedimentos executados para gerar lançamentos financeiros e comissões proporcionais."
          actionLabel="Registrar Primeiro Atendimento"
          onAction={openNewModal}
        />
      ) : (
        <div className="space-y-3">
          {visibleTreatments.map((t) => {
            const st = FINANCE_STATUS_META[t.paymentStatus] || {
              label: t.paymentStatus,
              textClass: 'text-slate-700',
            };
            return (
              <div
                key={t.id}
                className="bg-white border border-[#E4E8E5] rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-[#11221C]">
                        {t.patientName}
                      </span>
                      <span className="text-xs text-[#6B7B75]">·</span>
                      <span className="font-mono text-xs text-[#52635D]">
                        {formatDateBr(t.treatmentDate)}
                      </span>
                      <span className="text-xs text-[#6B7B75]">·</span>
                      <span className={`text-xs font-semibold ${st.textClass}`}>
                        {st.label}
                      </span>
                    </div>
                    <p className="text-xs text-[#52635D] mt-0.5">
                      Executante principal: {t.executingDentistName} · {t.paymentMethod} (
                      {t.installments}x) ·{' '}
                      <span className="font-medium text-[#0B3B2E]">
                        {t.attendanceType === 'convenio'
                          ? `Convênio: ${
                              t.insurancePlan === 'hapvida'
                                ? 'Hapvida'
                                : t.insurancePlan || 'Hapvida'
                            } (50% dentista / 50% clínica)`
                          : 'Particular'}
                      </span>
                    </p>
                  </div>

                  <div className="text-right tabular-nums">
                    <p className="text-base font-semibold text-[#11221C]">
                      {formatCurrency(t.totalCents)}
                    </p>
                    <p className="text-xs text-[#0F4C3A]">
                      Recebido: {formatCurrency(t.paidCents)} · Pendente:{' '}
                      {formatCurrency(t.pendingCents)}
                    </p>
                  </div>
                </div>

                <div className="border-t border-[#EEF1EF] pt-2.5 divide-y divide-[#F3F5F2]">
                  {t.items.map((it) => (
                    <div
                      key={it.id}
                      className="py-1.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-medium text-[#11221C]">
                          {it.quantity}x {it.procedureName}
                        </span>
                        <span className="text-[#52635D] ml-2">
                          (Executado por {it.executingDentistName} · Comissão{' '}
                          {Number(it.commissionRateSnapshot)}%)
                        </span>
                      </div>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(it.chargedCents)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Registrar Atendimento */}
      <Modal
        open={modalOpen}
        title="Registrar Atendimento Realizado"
        subtitle="Informe o profissional que efetivamente executou cada procedimento."
        maxWidth="max-w-3xl"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-5">
          {formError && <FeedbackBanner type="error" message={formError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Paciente *</label>
              <select
                required
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                <option value="">Selecione o paciente</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Consulta vinculada (opcional)
              </label>
              <select
                value={appointmentId}
                onChange={(e) => {
                  const id = e.target.value;
                  setAppointmentId(id);
                  const ap = openAppointments.find((a) => String(a.id) === id);
                  if (ap) {
                    setPatientId(String(ap.patientId));
                    const mode =
                      ap.attendanceType === 'convenio' ? 'convenio' : 'particular';
                    applyAttendanceMode(mode, ap.insurancePlan || undefined);
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                <option value="">Sem consulta vinculada</option>
                {openAppointments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatDateBr(a.date)} {a.startTime} — {a.patientName} (
                    {a.attendanceType === 'convenio' ? 'Hapvida' : 'Particular'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Dentista que executou o atendimento *
              </label>
              <select
                required
                disabled={user.role === 'dentista'}
                value={executingDentistId}
                onChange={(e) => setExecutingDentistId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white disabled:bg-[#F3F5F2]"
              >
                <option value="">Selecione o executante</option>
                {dentists.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Data do atendimento *
              </label>
              <input
                type="date"
                required
                value={treatmentDate}
                onChange={(e) => setTreatmentDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#11221C] mb-1.5">
                  Tipo de Atendimento *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => applyAttendanceMode('particular')}
                    className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors ${
                      !isConvenioActive
                        ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                        : 'bg-white text-[#11221C] border-[#E4E8E5] hover:bg-[#F7F8F6]'
                    }`}
                  >
                    Particular
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAttendanceMode('convenio', 'hapvida')}
                    className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors ${
                      isConvenioActive
                        ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                        : 'bg-white text-[#11221C] border-[#E4E8E5] hover:bg-[#F7F8F6]'
                    }`}
                  >
                    Convênio
                  </button>
                </div>
              </div>

              {isConvenioActive && (
                <div>
                  <label className="block text-xs font-medium text-[#11221C] mb-1.5">
                    Convênio *
                  </label>
                  <select
                    required
                    value={insurancePlan || 'hapvida'}
                    onChange={(e) => setInsurancePlan(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
                  >
                    <option value="hapvida">Hapvida</option>
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Procedimentos Executados */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#11221C]">
                Procedimentos Executados ({items.length})
              </span>
              <button
                type="button"
                onClick={handleAddItem}
                className="text-xs font-medium text-[#0F4C3A] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar procedimento
              </button>
            </div>

            <div className="space-y-2.5">
              {items.map((it, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 bg-[#F7F8F6] border border-[#E4E8E5] rounded-lg items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] text-[#52635D] mb-1">
                      {isConvenioActive
                        ? 'Procedimento (Tabela Hapvida)'
                        : 'Procedimento (Tabela Particular)'}
                    </label>
                    <select
                      value={it.procedureId}
                      onChange={(e) => {
                        const proc = activeModalProcedures.find(
                          (p) => String(p.id) === e.target.value
                        );
                        const unitCents = getProcedureUnitCents(
                          proc,
                          isConvenioActive ? 'convenio' : 'particular'
                        );
                        const next = [...items];
                        next[idx] = {
                          ...it,
                          procedureId: e.target.value,
                          priceInput: proc
                            ? centsToInput(unitCents * it.quantity)
                            : it.priceInput,
                        };
                        setItems(next);
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#E4E8E5] rounded bg-white"
                    >
                      {activeModalProcedures.map((p) => {
                        const unit = getProcedureUnitCents(
                          p,
                          isConvenioActive ? 'convenio' : 'particular'
                        );
                        return (
                          <option key={p.id} value={p.id}>
                            {p.tussCode ? `[${p.tussCode}] ` : ''}
                            {p.name} — {formatCurrency(unit)}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-[11px] text-[#52635D] mb-1">
                      Dentista Executante
                    </label>
                    <select
                      disabled={user.role === 'dentista'}
                      value={it.executingDentistId}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx] = { ...it, executingDentistId: e.target.value };
                        setItems(next);
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#E4E8E5] rounded bg-white disabled:bg-[#EFF2F0]"
                    >
                      {dentists.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-1">
                    <label className="block text-[11px] text-[#52635D] mb-1">
                      Qtd
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={it.quantity}
                      onChange={(e) => {
                        const qty = Math.max(1, Number(e.target.value));
                        const proc = procedures.find(
                          (p) => String(p.id) === it.procedureId
                        );
                        const unitCents = getProcedureUnitCents(
                          proc,
                          isConvenioActive ? 'convenio' : 'particular'
                        );
                        const next = [...items];
                        next[idx] = {
                          ...it,
                          quantity: qty,
                          priceInput: proc
                            ? centsToInput(unitCents * qty)
                            : it.priceInput,
                        };
                        setItems(next);
                      }}
                      className="w-full px-2 py-1.5 text-xs border border-[#E4E8E5] rounded bg-white font-mono"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-[#52635D] mb-1">
                      Cobrado (R$)
                    </label>
                    <input
                      type="text"
                      value={it.priceInput}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx] = { ...it, priceInput: e.target.value };
                        setItems(next);
                      }}
                      className="w-full px-2 py-1.5 text-xs border border-[#E4E8E5] rounded bg-white font-mono"
                    />
                  </div>

                  <div className="sm:col-span-1 flex justify-end">
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems(items.filter((_, i) => i !== idx))}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                        title="Remover item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Condições Financeiras */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[#E4E8E5]">
            <div>
              <label className="block text-xs font-medium mb-1">
                Forma de pagamento
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  const nextMethod = e.target.value;
                  setPaymentMethod(nextMethod);
                  const norm = nextMethod
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '');
                  if (norm.includes('convenio') || norm.includes('hapvida')) {
                    applyAttendanceMode('convenio', 'hapvida');
                  } else if (attendanceType === 'convenio') {
                    applyAttendanceMode('particular');
                  }
                }}
                className="w-full px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-white"
              >
                {paymentMethods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Parcelas</label>
              <input
                type="number"
                min={1}
                max={24}
                value={installments}
                onChange={(e) => setInstallments(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                1º Vencimento
              </label>
              <input
                type="date"
                value={firstDueDate}
                onChange={(e) => setFirstDueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Pago agora (R$)
              </label>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={initialPaymentInput}
                  onChange={(e) => setInitialPaymentInput(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-[#E4E8E5] rounded-lg font-mono"
                />
                <button
                  type="button"
                  onClick={() => setInitialPaymentInput(centsToInput(totalCents))}
                  className="px-2 py-1 text-[11px] font-medium bg-[#EEF5F2] text-[#0F4C3A] rounded"
                  title="Pagar integralmente agora"
                >
                  Total
                </button>
              </div>
            </div>
          </div>

          {isConvenioActive && (
            <div className="p-3.5 rounded-lg border border-[#C6DDD4] bg-[#F7FAF8] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-semibold text-[#0B3B2E]">
                  Rateio Automático Convênio (50% / 50%)
                </p>
                <p className="text-[#52635D]">
                  Pagamentos em convênio dividem automaticamente metade para o dentista e metade para a clínica.
                </p>
              </div>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <div>
                  <span className="text-[#6B7B75] block">Dentista (50%)</span>
                  <span className="font-semibold text-[#0F4C3A]">
                    {formatCurrency(dentistShareCents)}
                  </span>
                </div>
                <div>
                  <span className="text-[#6B7B75] block">Clínica (50%)</span>
                  <span className="font-semibold text-[#9D7929]">
                    {formatCurrency(clinicShareCents)}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">
              Observações do atendimento
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
            />
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-[#E4E8E5]">
            <div className="text-sm">
              Total do atendimento:{' '}
              <span className="font-semibold text-[#0F4C3A] font-mono tabular-nums">
                {formatCurrency(totalCents)}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-sm text-[#52635D]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || items.length === 0}
                className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg disabled:opacity-60"
              >
                {saving ? 'Registrando...' : 'Salvar Atendimento'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
