import React, { useEffect, useState } from 'react';
import { AlertTriangle, Calendar, ArrowRight, Info } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  APPOINTMENT_STATUS_META,
  formatCurrency,
  formatDateBr,
} from '../lib/formatters.ts';
import type { AuthUser, NavSection } from '../types/clinic.ts';
import { FeedbackBanner, LoadingRows, StatTile } from '../components/UI.tsx';

interface DashboardPayload {
  kpis: {
    dayRevenueCents: number;
    particularDayRevenueCents: number;
    convenioDayRevenueCents: number;
    monthRevenueCents: number;
    particularMonthRevenueCents: number;
    convenioMonthRevenueCents: number;
    monthExpensesCents: number;
    estimatedProfitCents: number;
    completedConsultationsCount: number;
    scheduledConsultationsCount: number;
    cancelledConsultationsCount: number;
    activePatientsCount: number;
    pendingReceivablesCents: number;
    particularPendingReceivablesCents: number;
    convenioPendingReceivablesCents: number;
    pendingPayablesCents: number;
  };
  monthlySeries: {
    month: string;
    revenueCents: number;
    particularRevenueCents: number;
    convenioRevenueCents: number;
    expensesCents: number;
    profitCents: number;
  }[];
  topProcedures: { name: string; count: number; totalCents: number }[];
  productionByDentist: {
    dentistId: number;
    name: string;
    totalCents: number;
    count: number;
  }[];
  upcomingAppointments: {
    id: number;
    date: string;
    startTime: string;
    endTime: string;
    status: string;
    patientName: string;
    dentistName: string;
    procedureName: string;
  }[];
  alerts: {
    id: string;
    level: 'info' | 'warning' | 'danger';
    title: string;
    detail: string;
  }[];
}

export function DashboardPage({
  user,
  onNavigate,
}: {
  user: AuthUser;
  onNavigate: (sec: NavSection) => void;
}) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/dashboard');
      const json = (await res.json()) as DashboardPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Erro ao carregar indicadores.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading) return <LoadingRows rows={6} />;
  if (error) return <FeedbackBanner type="error" message={error} />;
  if (!data) return null;

  const { kpis, monthlySeries, topProcedures, productionByDentist, upcomingAppointments, alerts } =
    data;
  const isDentist = user.role === 'dentista';

  const maxMonthlyVal = Math.max(
    100,
    ...monthlySeries.flatMap((m) => [
      m.revenueCents,
      m.expensesCents,
      Math.max(0, m.profitCents),
    ])
  );

  const maxProcCount = Math.max(1, ...topProcedures.map((p) => p.count));
  const maxDentistCents = Math.max(1, ...productionByDentist.map((d) => d.totalCents));

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {!isDentist ? (
          <>
            <StatTile
              label="Faturamento do dia"
              value={formatCurrency(kpis.dayRevenueCents)}
              subtext={`Part.: ${formatCurrency(kpis.particularDayRevenueCents)} · Conv.: ${formatCurrency(kpis.convenioDayRevenueCents)}`}
              tone="primary"
            />
            <StatTile
              label="Faturamento do mês"
              value={formatCurrency(kpis.monthRevenueCents)}
              subtext={`Part.: ${formatCurrency(kpis.particularMonthRevenueCents)} · Conv.: ${formatCurrency(kpis.convenioMonthRevenueCents)}`}
              tone="primary"
            />
            <StatTile
              label="Despesas do mês"
              value={formatCurrency(kpis.monthExpensesCents)}
              subtext="Contas e comissões pagas"
            />
            <StatTile
              label="Lucro estimado (mês)"
              value={formatCurrency(kpis.estimatedProfitCents)}
              subtext="Receitas menos despesas"
              tone={kpis.estimatedProfitCents >= 0 ? 'gold' : 'danger'}
            />
            <StatTile
              label="A receber (pendente)"
              value={formatCurrency(kpis.pendingReceivablesCents)}
              subtext={`Part.: ${formatCurrency(kpis.particularPendingReceivablesCents)} · Conv.: ${formatCurrency(kpis.convenioPendingReceivablesCents)}`}
              tone="gold"
            />
          </>
        ) : (
          <>
            <StatTile
              label="Produção recebida (mês)"
              value={formatCurrency(kpis.monthRevenueCents)}
              subtext={`Part.: ${formatCurrency(kpis.particularMonthRevenueCents)} · Conv.: ${formatCurrency(kpis.convenioMonthRevenueCents)}`}
              tone="primary"
            />
            <StatTile
              label="Comissões pendentes"
              value={formatCurrency(kpis.pendingReceivablesCents)}
              subtext="Aguardando repasse"
              tone="gold"
            />
            <StatTile
              label="Consultas realizadas"
              value={String(kpis.completedConsultationsCount)}
              subtext="Neste mês"
            />
            <StatTile
              label="Consultas agendadas"
              value={String(kpis.scheduledConsultationsCount)}
              subtext="Confirmadas e pendentes"
            />
            <StatTile
              label="Meus pacientes"
              value={String(kpis.activePatientsCount)}
              subtext="Pacientes atendidos/agendados"
            />
          </>
        )}
      </div>

      {!isDentist && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#52635D]">
                Receita Particular (Mês Atual)
              </p>
              <p className="text-lg font-semibold text-[#0F4C3A] font-mono tabular-nums mt-0.5">
                {formatCurrency(kpis.particularMonthRevenueCents)}
              </p>
            </div>
            <div className="text-right text-xs text-[#52635D] tabular-nums">
              <span>Hoje: {formatCurrency(kpis.particularDayRevenueCents)}</span>
              <span className="block">
                A receber: {formatCurrency(kpis.particularPendingReceivablesCents)}
              </span>
            </div>
          </div>
          <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#52635D]">
                Receita Convênio — Hapvida +odonto (Mês Atual)
              </p>
              <p className="text-lg font-semibold text-[#9D7929] font-mono tabular-nums mt-0.5">
                {formatCurrency(kpis.convenioMonthRevenueCents)}
              </p>
            </div>
            <div className="text-right text-xs text-[#52635D] tabular-nums">
              <span>Hoje: {formatCurrency(kpis.convenioDayRevenueCents)}</span>
              <span className="block">
                A receber: {formatCurrency(kpis.convenioPendingReceivablesCents)}
              </span>
            </div>
          </div>
        </div>
      )}

      {!isDentist && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <StatTile
            label="Consultas realizadas (mês)"
            value={String(kpis.completedConsultationsCount)}
          />
          <StatTile
            label="Consultas agendadas"
            value={String(kpis.scheduledConsultationsCount)}
          />
          <StatTile
            label="Cancelamentos / Faltas (mês)"
            value={String(kpis.cancelledConsultationsCount)}
          />
          <StatTile
            label="Pacientes cadastrados"
            value={String(kpis.activePatientsCount)}
          />
        </div>
      )}

      {/* Charts + Alerts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {!isDentist && (
          <div className="lg:col-span-8 bg-white border border-[#E4E8E5] rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
              <div>
                <h2 className="text-base font-semibold text-[#11221C]">
                  Faturamento, Despesas e Lucro Mensal
                </h2>
                <p className="text-xs text-[#52635D] mt-0.5">
                  Movimentações reais registradas nos últimos 6 meses
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#52635D]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0F4C3A]" />
                  Faturamento
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#CBD5D0]" />
                  Despesas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-[#C59B43]" />
                  Lucro
                </span>
              </div>
            </div>

            <div className="relative">
              <svg viewBox="0 0 640 220" className="w-full h-56 overflow-visible">
                {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                  const y = 180 - step * 150;
                  return (
                    <g key={step}>
                      <line
                        x1="40"
                        y1={y}
                        x2="620"
                        y2={y}
                        stroke="#EDF0EE"
                        strokeWidth="1"
                      />
                    </g>
                  );
                })}

                {monthlySeries.map((m, idx) => {
                  const groupX = 64 + idx * 92;
                  const revH = (m.revenueCents / maxMonthlyVal) * 145;
                  const expH = (m.expensesCents / maxMonthlyVal) * 145;
                  const barW = 22;
                  return (
                    <g
                      key={m.month}
                      onMouseEnter={() => setHoveredMonthIdx(idx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={groupX}
                        y={180 - revH}
                        width={barW}
                        height={Math.max(2, revH)}
                        rx="3"
                        fill="#0F4C3A"
                        opacity={hoveredMonthIdx === idx ? 1 : 0.9}
                      />
                      <rect
                        x={groupX + barW + 4}
                        y={180 - expH}
                        width={barW}
                        height={Math.max(2, expH)}
                        rx="3"
                        fill="#CBD5D0"
                      />
                      <text
                        x={groupX + barW + 2}
                        y={202}
                        textAnchor="middle"
                        fontSize="11"
                        fill="#52635D"
                      >
                        {m.month}
                      </text>
                    </g>
                  );
                })}

                {/* Profit Trend Line */}
                {monthlySeries.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#C59B43"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={monthlySeries
                      .map((m, idx) => {
                        const x = 64 + idx * 92 + 24;
                        const clamped = Math.max(0, m.profitCents);
                        const y = 180 - (clamped / maxMonthlyVal) * 145;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                )}
                {monthlySeries.map((m, idx) => {
                  const x = 64 + idx * 92 + 24;
                  const clamped = Math.max(0, m.profitCents);
                  const y = 180 - (clamped / maxMonthlyVal) * 145;
                  return (
                    <circle
                      key={`pt-${m.month}`}
                      cx={x}
                      cy={y}
                      r="3.5"
                      fill="#C59B43"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                  );
                })}
              </svg>

              {hoveredMonthIdx !== null && monthlySeries[hoveredMonthIdx] && (
                <div className="mt-2 px-3 py-2 bg-[#F7F8F6] border border-[#E4E8E5] rounded-lg flex flex-wrap items-center gap-4 text-xs tabular-nums">
                  <span className="font-semibold text-[#11221C]">
                    {monthlySeries[hoveredMonthIdx].month}
                  </span>
                  <span className="text-[#0F4C3A]">
                    Total: {formatCurrency(monthlySeries[hoveredMonthIdx].revenueCents)}
                  </span>
                  <span className="text-[#0F4C3A]">
                    Particular:{' '}
                    {formatCurrency(monthlySeries[hoveredMonthIdx].particularRevenueCents)}
                  </span>
                  <span className="text-[#9D7929]">
                    Convênio:{' '}
                    {formatCurrency(monthlySeries[hoveredMonthIdx].convenioRevenueCents)}
                  </span>
                  <span className="text-[#52635D]">
                    Despesas: {formatCurrency(monthlySeries[hoveredMonthIdx].expensesCents)}
                  </span>
                  <span className="text-[#9D7929] font-medium">
                    Lucro: {formatCurrency(monthlySeries[hoveredMonthIdx].profitCents)}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Alerts */}
        <div
          className={`${
            isDentist ? 'lg:col-span-12' : 'lg:col-span-4'
          } bg-white border border-[#E4E8E5] rounded-xl p-6 flex flex-col`}
        >
          <h2 className="text-base font-semibold text-[#11221C] mb-1">
            Alertas Importantes
          </h2>
          <p className="text-xs text-[#52635D] mb-4">
            Pendências operacionais e financeiras em tempo real
          </p>

          {alerts.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center py-8 text-sm text-[#52635D]">
              Nenhum alerta pendente no momento.
            </div>
          ) : (
            <div className="space-y-3">
              {alerts.map((al) => (
                <div
                  key={al.id}
                  className={`p-3.5 rounded-lg border text-xs ${
                    al.level === 'danger'
                      ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                      : al.level === 'warning'
                      ? 'bg-[#FBF7EE] border-[#E8D8B0] text-[#6D5218]'
                      : 'bg-[#F3F5F2] border-[#E4E8E5] text-[#11221C]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {al.level === 'info' ? (
                      <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#0F4C3A]" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-semibold">{al.title}</p>
                      <p className="mt-0.5 opacity-85 leading-relaxed">{al.detail}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Analytical Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top Procedures */}
        <div className="lg:col-span-4 bg-white border border-[#E4E8E5] rounded-xl p-6">
          <h2 className="text-base font-semibold text-[#11221C]">
            Procedimentos Mais Realizados
          </h2>
          <p className="text-xs text-[#52635D] mt-0.5 mb-4">
            Baseado nos atendimentos registrados
          </p>

          {topProcedures.length === 0 ? (
            <p className="text-sm text-[#6B7B75] py-6">
              Nenhum atendimento registrado até o momento.
            </p>
          ) : (
            <div className="space-y-3.5">
              {topProcedures.map((proc) => (
                <div key={proc.name}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-[#11221C] truncate pr-2">
                      {proc.name}
                    </span>
                    <span className="text-[#52635D] tabular-nums shrink-0">
                      {proc.count}x · {formatCurrency(proc.totalCents)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EFF2F0] overflow-hidden">
                    <div
                      className="h-full bg-[#0F4C3A] rounded-full"
                      style={{ width: `${(proc.count / maxProcCount) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Production by Dentist */}
        <div className="lg:col-span-4 bg-white border border-[#E4E8E5] rounded-xl p-6">
          <h2 className="text-base font-semibold text-[#11221C]">
            Produção por Dentista Executante
          </h2>
          <p className="text-xs text-[#52635D] mt-0.5 mb-4">
            Valor executado pelo profissional responsável
          </p>

          {productionByDentist.length === 0 ? (
            <p className="text-sm text-[#6B7B75] py-6">
              Sem produção registrada até o momento.
            </p>
          ) : (
            <div className="space-y-3.5">
              {productionByDentist.map((d) => (
                <div key={d.dentistId}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-[#11221C] truncate pr-2">
                      {d.name}
                    </span>
                    <span className="text-[#9D7929] font-medium tabular-nums shrink-0">
                      {formatCurrency(d.totalCents)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EFF2F0] overflow-hidden">
                    <div
                      className="h-full bg-[#C59B43] rounded-full"
                      style={{ width: `${(d.totalCents / maxDentistCents) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming Appointments */}
        <div className="lg:col-span-4 bg-white border border-[#E4E8E5] rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-[#11221C]">
                Próximas Consultas
              </h2>
              <p className="text-xs text-[#52635D] mt-0.5">
                Agenda a partir de hoje
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('agenda')}
              className="text-xs font-medium text-[#0F4C3A] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              Ver agenda
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {upcomingAppointments.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#6B7B75]">
              <Calendar className="w-6 h-6 mx-auto mb-2 opacity-50" />
              Nenhuma consulta futura agendada.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF1EF]">
              {upcomingAppointments.map((appt) => {
                const st = APPOINTMENT_STATUS_META[appt.status] || {
                  label: appt.status,
                  textClass: 'text-slate-700',
                  dotClass: 'bg-slate-400',
                };
                return (
                  <div key={appt.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#11221C] truncate">
                        {appt.patientName}
                      </p>
                      <p className="text-xs text-[#52635D] truncate">
                        {appt.procedureName} · {appt.dentistName}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-mono font-medium text-[#11221C] tabular-nums">
                        {formatDateBr(appt.date)} {appt.startTime}
                      </p>
                      <p className={`text-[11px] font-medium ${st.textClass}`}>
                        {st.label}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
