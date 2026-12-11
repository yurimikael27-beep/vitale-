import React, { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { authFetch } from '../lib/firebase.ts';
import {
  APPOINTMENT_STATUS_META,
  formatCurrency,
  formatDateBr,
} from '../lib/formatters.ts';
import type { AuthUser, Dentist } from '../types/clinic.ts';
import {
  FeedbackBanner,
  LoadingRows,
  StatTile,
} from '../components/UI.tsx';

interface ReportsPayload {
  financialSummary: {
    revenueCents: number;
    particularRevenueCents: number;
    convenioRevenueCents: number;
    expensesCents: number;
    profitCents: number;
  };
  appointmentsSummary: {
    total: number;
    completed: number;
    cancelled: number;
    noShow: number;
  };
  appointments: {
    id: number;
    date: string;
    startTime: string;
    patientName: string;
    dentistName: string;
    procedureName: string;
    attendanceType: string;
    insurancePlan: string | null;
    status: string;
  }[];
  proceduresExecuted: {
    procedureName: string;
    billingScope: string;
    quantity: number;
    totalCents: number;
  }[];
  productionByDentist: {
    dentistName: string;
    proceduresCount: number;
    particularCents: number;
    convenioCents: number;
    totalCents: number;
  }[];
  commissions: {
    id: number;
    dentistName: string;
    baseReceivedCents: number;
    commissionRate: string;
    commissionAmountCents: number;
    attendanceType: string;
    status: string;
    paidDate: string | null;
  }[];
  receivables: {
    id: number;
    patientName: string;
    description: string;
    billingType: string;
    totalCents: number;
    paidCents: number;
    pendingCents: number;
    dueDate: string;
    status: string;
  }[];
  payables: {
    id: number;
    description: string;
    supplier: string;
    category: string;
    amountCents: number;
    dueDate: string;
    status: string;
  }[];
}

export function ReportsPage({ user }: { user: AuthUser }) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [dentistId, setDentistId] = useState('');
  const [billingType, setBillingType] = useState<'' | 'particular' | 'convenio'>('');
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<
    'producao' | 'consultas' | 'procedimentos' | 'comissoes' | 'receber' | 'pagar'
  >('producao');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      if (dentistId) params.set('dentistId', dentistId);
      if (billingType) params.set('billingType', billingType);

      const [repRes, dRes] = await Promise.all([
        authFetch(`/api/reports?${params.toString()}`),
        authFetch('/api/dentists'),
      ]);
      const repJson = (await repRes.json()) as ReportsPayload & { error?: string };
      const dJson = await dRes.json();
      if (!repRes.ok) throw new Error(repJson.error || 'Sem acesso aos relatórios.');
      setData(repJson);
      setDentists(dJson.dentists || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar relatórios.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, dentistId, billingType]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportExcel = () => {
    if (!data) return;
    const wb = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.productionByDentist.map((d) => ({
          Dentista: d.dentistName,
          Procedimentos: d.proceduresCount,
          'Particular (R$)': (d.particularCents / 100).toFixed(2),
          'Convênio Hapvida (R$)': (d.convenioCents / 100).toFixed(2),
          'Total Produzido (R$)': (d.totalCents / 100).toFixed(2),
        }))
      ),
      'Produção Dentistas'
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.proceduresExecuted.map((p) => ({
          Procedimento: p.procedureName,
          Tabela: p.billingScope === 'convenio' ? 'Convênio Hapvida' : 'Particular',
          Quantidade: p.quantity,
          'Total (R$)': (p.totalCents / 100).toFixed(2),
        }))
      ),
      'Procedimentos'
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.appointments.map((a) => ({
          Data: formatDateBr(a.date),
          Horário: a.startTime,
          Paciente: a.patientName,
          Dentista: a.dentistName,
          Procedimento: a.procedureName,
          Modalidade: a.attendanceType === 'convenio' ? 'Convênio Hapvida' : 'Particular',
          Status: APPOINTMENT_STATUS_META[a.status]?.label || a.status,
        }))
      ),
      'Consultas'
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.commissions.map((c) => ({
          Dentista: c.dentistName,
          Modalidade: c.attendanceType === 'convenio' ? 'Convênio Hapvida' : 'Particular',
          'Base Recebida (R$)': (c.baseReceivedCents / 100).toFixed(2),
          'Taxa (%)': c.commissionRate,
          'Comissão (R$)': (c.commissionAmountCents / 100).toFixed(2),
          Status: c.status,
          'Data Pagamento': formatDateBr(c.paidDate),
        }))
      ),
      'Comissões'
    );

    if (user.role !== 'dentista') {
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          data.receivables.map((r) => ({
            Paciente: r.patientName,
            Modalidade: r.billingType === 'convenio' ? 'Convênio Hapvida' : 'Particular',
            Descrição: r.description,
            Vencimento: formatDateBr(r.dueDate),
            'Total (R$)': (r.totalCents / 100).toFixed(2),
            'Pago (R$)': (r.paidCents / 100).toFixed(2),
            'Pendente (R$)': (r.pendingCents / 100).toFixed(2),
            Status: r.status,
          }))
        ),
        'Contas a Receber'
      );

      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          data.payables.map((p) => ({
            Descrição: p.description,
            Fornecedor: p.supplier,
            Categoria: p.category,
            Vencimento: formatDateBr(p.dueDate),
            'Valor (R$)': (p.amountCents / 100).toFixed(2),
            Status: p.status,
          }))
        ),
        'Contas a Pagar'
      );
    }

    XLSX.writeFile(wb, 'vitale-relatorios-clinicos.xlsx');
  };

  const exportPdf = () => {
    if (!data) return;
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.setTextColor(11, 59, 46);
    doc.text('Vitale Clínica Integrada — Relatório Gerencial', 14, 18);

    doc.setFontSize(10);
    doc.setTextColor(80, 95, 90);
    doc.text(
      `Período: ${startDate ? formatDateBr(startDate) : 'Início'} até ${
        endDate ? formatDateBr(endDate) : 'Hoje'
      }`,
      14,
      25
    );

    if (user.role !== 'dentista') {
      autoTable(doc, {
        startY: 32,
        head: [['Indicador Financeiro', 'Valor']],
        body: [
          ['Faturamento Total (Recebido)', formatCurrency(data.financialSummary.revenueCents)],
          ['  Receita Particular', formatCurrency(data.financialSummary.particularRevenueCents)],
          ['  Receita Convênio Hapvida', formatCurrency(data.financialSummary.convenioRevenueCents)],
          ['Despesas (Pagas)', formatCurrency(data.financialSummary.expensesCents)],
          ['Lucro Líquido', formatCurrency(data.financialSummary.profitCents)],
        ],
        headStyles: { fillColor: [15, 76, 58] },
      });
    }

    autoTable(doc, {
      startY: ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 32) + 8,
      head: [['Dentista Executante', 'Qtd', 'Particular', 'Convênio', 'Produção Total']],
      body: data.productionByDentist.map((d) => [
        d.dentistName,
        String(d.proceduresCount),
        formatCurrency(d.particularCents),
        formatCurrency(d.convenioCents),
        formatCurrency(d.totalCents),
      ]),
      headStyles: { fillColor: [15, 76, 58] },
    });

    autoTable(doc, {
      startY: ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 70) + 8,
      head: [['Procedimento', 'Tabela', 'Qtd', 'Valor Total']],
      body: data.proceduresExecuted.map((p) => [
        p.procedureName,
        p.billingScope === 'convenio' ? 'Hapvida' : 'Particular',
        String(p.quantity),
        formatCurrency(p.totalCents),
      ]),
      headStyles: { fillColor: [15, 76, 58] },
    });

    doc.save('vitale-relatorio-gerencial.pdf');
  };

  if (error) return <FeedbackBanner type="error" message={error} />;

  return (
    <div className="space-y-5">
      {/* Filter & Export Bar */}
      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-[#52635D]">De:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 border border-[#E4E8E5] rounded-lg"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[#52635D]">Até:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 border border-[#E4E8E5] rounded-lg"
            />
          </div>
          {user.role !== 'dentista' && (
            <select
              value={dentistId}
              onChange={(e) => setDentistId(e.target.value)}
              className="px-3 py-1.5 border border-[#E4E8E5] rounded-lg bg-white"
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
            value={billingType}
            onChange={(e) =>
              setBillingType(e.target.value as '' | 'particular' | 'convenio')
            }
            className="px-3 py-1.5 border border-[#E4E8E5] rounded-lg bg-white"
          >
            <option value="">Particular + Convênio</option>
            <option value="particular">Somente Particular</option>
            <option value="convenio">Somente Convênio (Hapvida)</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!data}
            onClick={exportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#E4E8E5] rounded-lg hover:bg-[#F3F5F2]"
          >
            <FileText className="w-4 h-4 text-rose-700" />
            Exportar PDF
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={exportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Exportar Excel (.xlsx)
          </button>
        </div>
      </div>

      {loading || !data ? (
        <LoadingRows rows={6} />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {user.role !== 'dentista' && (
              <>
                <StatTile
                  label="Faturamento no período"
                  value={formatCurrency(data.financialSummary.revenueCents)}
                  subtext={`Part.: ${formatCurrency(data.financialSummary.particularRevenueCents)} · Conv. Hapvida: ${formatCurrency(data.financialSummary.convenioRevenueCents)}`}
                  tone="primary"
                />
                <StatTile
                  label="Despesas no período"
                  value={formatCurrency(data.financialSummary.expensesCents)}
                  tone="danger"
                />
                <StatTile
                  label="Lucro no período"
                  value={formatCurrency(data.financialSummary.profitCents)}
                  tone="gold"
                />
              </>
            )}
            <StatTile
              label="Consultas (Concl. / Canc. / Faltas)"
              value={`${data.appointmentsSummary.total} total`}
              subtext={`${data.appointmentsSummary.completed} concl. · ${data.appointmentsSummary.cancelled} canc. · ${data.appointmentsSummary.noShow} faltas`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EAEFEC] rounded-lg w-fit">
            {(
              [
                ['producao', 'Produção por Dentista'],
                ['procedimentos', 'Procedimentos'],
                ['consultas', 'Consultas & Faltas'],
                ['comissoes', 'Comissões'],
                ...(user.role !== 'dentista'
                  ? [
                      ['receber', 'Contas a Receber'],
                      ['pagar', 'Contas a Pagar'],
                    ]
                  : []),
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveTab(k as typeof activeTab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTab === k
                    ? 'bg-white text-[#11221C] shadow-sm'
                    : 'text-[#52635D] hover:text-[#11221C]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
            {activeTab === 'producao' && (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Dentista Executante</th>
                    <th className="px-4 py-3 font-medium text-right">Procedimentos</th>
                    <th className="px-4 py-3 font-medium text-right">Particular</th>
                    <th className="px-4 py-3 font-medium text-right">Convênio Hapvida</th>
                    <th className="px-4 py-3 font-medium text-right">Produção Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1EF]">
                  {data.productionByDentist.map((d) => (
                    <tr key={d.dentistName}>
                      <td className="px-4 py-3 font-medium">{d.dentistName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {d.proceduresCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#0F4C3A] tabular-nums">
                        {formatCurrency(d.particularCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#9D7929] tabular-nums">
                        {formatCurrency(d.convenioCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#11221C] tabular-nums">
                        {formatCurrency(d.totalCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'procedimentos' && (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Procedimento</th>
                    <th className="px-4 py-3 font-medium">Tabela</th>
                    <th className="px-4 py-3 font-medium text-right">Quantidade</th>
                    <th className="px-4 py-3 font-medium text-right">Valor Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1EF]">
                  {data.proceduresExecuted.map((p, i) => (
                    <tr key={`${p.procedureName}-${p.billingScope}-${i}`}>
                      <td className="px-4 py-3 font-medium">{p.procedureName}</td>
                      <td className="px-4 py-3 text-xs">
                        {p.billingScope === 'convenio' ? (
                          <span className="text-[#9D7929] font-medium">Convênio Hapvida</span>
                        ) : (
                          <span className="text-[#0F4C3A] font-medium">Particular</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {p.quantity}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatCurrency(p.totalCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'consultas' && (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Data</th>
                    <th className="px-4 py-3 font-medium">Paciente</th>
                    <th className="px-4 py-3 font-medium">Dentista</th>
                    <th className="px-4 py-3 font-medium">Modalidade</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1EF]">
                  {data.appointments.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">
                        {formatDateBr(a.date)} {a.startTime}
                      </td>
                      <td className="px-4 py-3">{a.patientName}</td>
                      <td className="px-4 py-3 text-xs text-[#52635D]">{a.dentistName}</td>
                      <td className="px-4 py-3 text-xs">
                        {a.attendanceType === 'convenio' ? 'Convênio Hapvida' : 'Particular'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {APPOINTMENT_STATUS_META[a.status]?.label || a.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'comissoes' && (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Dentista</th>
                    <th className="px-4 py-3 font-medium">Modalidade</th>
                    <th className="px-4 py-3 font-medium text-right">Base Recebida</th>
                    <th className="px-4 py-3 font-medium text-right">Taxa</th>
                    <th className="px-4 py-3 font-medium text-right">Comissão</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1EF]">
                  {data.commissions.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-medium">{c.dentistName}</td>
                      <td className="px-4 py-3 text-xs">
                        {c.attendanceType === 'convenio' ? 'Convênio (50/50)' : 'Particular'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {formatCurrency(c.baseReceivedCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {Number(c.commissionRate)}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatCurrency(c.commissionAmountCents)}
                      </td>
                      <td className="px-4 py-3 text-xs capitalize">{c.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'receber' && (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Paciente</th>
                    <th className="px-4 py-3 font-medium">Modalidade</th>
                    <th className="px-4 py-3 font-medium">Descrição</th>
                    <th className="px-4 py-3 font-medium">Vencimento</th>
                    <th className="px-4 py-3 font-medium text-right">Pago</th>
                    <th className="px-4 py-3 font-medium text-right">Pendente</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1EF]">
                  {data.receivables.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-medium">{r.patientName}</td>
                      <td className="px-4 py-3 text-xs">
                        {r.billingType === 'convenio' ? (
                          <span className="text-[#9D7929] font-medium">Convênio Hapvida</span>
                        ) : (
                          <span className="text-[#0F4C3A] font-medium">Particular</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#52635D]">{r.description}</td>
                      <td className="px-4 py-3 font-mono text-xs">{formatDateBr(r.dueDate)}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#0F4C3A]">
                        {formatCurrency(r.paidCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-rose-700">
                        {formatCurrency(r.pendingCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'pagar' && (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Descrição</th>
                    <th className="px-4 py-3 font-medium">Fornecedor</th>
                    <th className="px-4 py-3 font-medium">Vencimento</th>
                    <th className="px-4 py-3 font-medium text-right">Valor</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1EF]">
                  {data.payables.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 font-medium">{p.description}</td>
                      <td className="px-4 py-3 text-xs text-[#52635D]">{p.supplier}</td>
                      <td className="px-4 py-3 font-mono text-xs">{formatDateBr(p.dueDate)}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs">
                        {formatCurrency(p.amountCents)}
                      </td>
                      <td className="px-4 py-3 text-xs capitalize">{p.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
