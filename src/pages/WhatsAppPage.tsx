import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateBr, formatDateTimeBr } from '../lib/formatters.ts';
import type { NavSection } from '../types/clinic.ts';
import { FeedbackBanner, LoadingRows, StatTile } from '../components/UI.tsx';

interface WhatsAppStatusPayload {
  config: {
    configured: boolean;
    hasAccessToken: boolean;
    hasPhoneNumberId: boolean;
    hasWebhookVerifyToken: boolean;
    coexistenceVerified: boolean;
    statusLabel: string;
    checklist: { id: string; label: string; ready: boolean; detail: string }[];
  };
  summary: {
    sent: number;
    confirmed: number;
    declined: number;
    pending: number;
    failed: number;
  };
  messages: {
    id: number;
    patientName: string;
    phone: string;
    direction: string;
    reminderType: string;
    messageBody: string;
    status: string;
    retryCount: number;
    errorMessage: string | null;
    appointmentDate: string | null;
    appointmentTime: string | null;
    createdAt: string;
    sentAt: string | null;
    respondedAt: string | null;
  }[];
  unconfirmedAppointments: {
    id: number;
    date: string;
    startTime: string;
    patientName: string;
    patientPhone: string;
  }[];
  integrationLogs: {
    id: number;
    eventType: string;
    status: string;
    errorMessage: string | null;
    createdAt: string;
  }[];
}

const MSG_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  pendente_configuracao: { label: 'Aguardando Config. Meta', cls: 'text-amber-800' },
  pendente: { label: 'Pendente', cls: 'text-slate-700' },
  enviada: { label: 'Enviada', cls: 'text-[#0F4C3A]' },
  entregue: { label: 'Entregue', cls: 'text-[#0F4C3A]' },
  lida: { label: 'Lida', cls: 'text-[#0F4C3A]' },
  confirmada: { label: 'Confirmada', cls: 'text-emerald-800 font-semibold' },
  recusada: { label: 'Recusada', cls: 'text-rose-700 font-semibold' },
  falha: { label: 'Falha no Envio', cls: 'text-rose-700 font-semibold' },
};

export function WhatsAppPage({
  onNavigate,
}: {
  onNavigate: (sec: NavSection) => void;
}) {
  const [data, setData] = useState<WhatsAppStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'mensagens' | 'nao_confirmadas' | 'logs'>('mensagens');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [processing, setProcessing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/whatsapp/status');
      const json = (await res.json()) as WhatsAppStatusPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Erro ao carregar Central WhatsApp.');
      setData(json);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao carregar WhatsApp.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleQueueReminders = async (reminderType: '24h' | '2h') => {
    setProcessing(true);
    setBanner(null);
    try {
      const res = await authFetch('/api/whatsapp/queue-reminders', {
        method: 'POST',
        body: JSON.stringify({ reminderType }),
      });
      const json = (await res.json()) as {
        configured: boolean;
        queuedCount: number;
        skippedDuplicates: number;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Erro ao processar lembretes.');
      setBanner({
        type: json.configured ? 'success' : 'error',
        text: json.configured
          ? `${json.queuedCount} lembrete(s) ${reminderType} processado(s). (${json.skippedDuplicates} duplicidade(s) evitada(s)).`
          : `Integração não configurada: ${json.queuedCount} registro(s) salvo(s) como "Aguardando Config. Meta" sem envio externo. (${json.skippedDuplicates} duplicidade(s) evitada(s)).`,
      });
      await load();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao enfileirar lembretes.',
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleRetry = async (id: number) => {
    try {
      const res = await authFetch(`/api/whatsapp/retry/${id}`, { method: 'POST' });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setBanner({ type: 'error', text: json.error || 'Erro ao reenviar.' });
        return;
      }
      setBanner({ type: 'success', text: 'Reenvio processado.' });
      await load();
    } catch {
      setBanner({ type: 'error', text: 'Erro de comunicação ao reenviar.' });
    }
  };

  if (loading) return <LoadingRows rows={6} />;
  if (!data) return null;

  const { config, summary, messages, unconfirmedAppointments, integrationLogs } = data;

  return (
    <div className="space-y-5">
      {banner && (
        <FeedbackBanner
          type={banner.type}
          message={banner.text}
          onClose={() => setBanner(null)}
        />
      )}

      {/* Integration Status Banner (Honest, never simulated!) */}
      <div
        className={`rounded-xl border p-5 ${
          config.configured
            ? 'bg-[#EEF5F2] border-[#C6DDD4]'
            : 'bg-[#FBF7EE] border-[#E8D8B0]'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              {config.configured ? (
                <CheckCircle2 className="w-5 h-5 text-[#0F4C3A]" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-[#9D7929]" />
              )}
              <h2 className="text-base font-semibold text-[#11221C]">
                Status da Integração WhatsApp Business Cloud (Meta):{' '}
                <span
                  className={
                    config.configured ? 'text-[#0F4C3A]' : 'text-[#9D7929]'
                  }
                >
                  {config.statusLabel}
                </span>
              </h2>
            </div>

            {!config.configured && (
              <p className="text-xs text-[#6D5218] max-w-3xl leading-relaxed">
                Enquanto as credenciais oficiais da Meta, os modelos aprovados, o webhook e a verificação de compatibilidade de coexistência não forem concluídos, nenhum envio externo é simulado. Não desconecte ou migre o número atual da clínica antes de validar a coexistência na Meta.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
              {config.checklist.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-2 text-xs bg-white/80 border border-black/5 rounded-lg p-2.5"
                >
                  {item.ready ? (
                    <CheckCircle2 className="w-4 h-4 text-[#0F4C3A] shrink-0 mt-0.5" />
                  ) : (
                    <Clock className="w-4 h-4 text-[#9D7929] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-medium text-[#11221C]">{item.label}</p>
                    <p className="text-[11px] text-[#52635D]">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('configuracoes')}
            className="px-4 py-2 text-xs font-medium text-[#0B3B2E] bg-white border border-[#D4DFDA] rounded-lg hover:bg-[#F7F8F6] whitespace-nowrap shrink-0"
          >
            Configurar Modelos e Coexistência
          </button>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <StatTile label="Enviadas" value={String(summary.sent)} tone="primary" />
        <StatTile
          label="Confirmações"
          value={String(summary.confirmed)}
          tone="primary"
        />
        <StatTile label="Recusadas" value={String(summary.declined)} tone="danger" />
        <StatTile label="Pendentes" value={String(summary.pending)} tone="gold" />
        <StatTile label="Falhas" value={String(summary.failed)} tone="danger" />
      </div>

      {/* Controls */}
      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#F3F5F2] rounded-lg">
          {(
            [
              ['mensagens', `Histórico (${messages.length})`],
              [
                'nao_confirmadas',
                `Sem Confirmação (${unconfirmedAppointments.length})`,
              ],
              ['logs', `Logs (${integrationLogs.length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === k
                  ? 'bg-white text-[#11221C] shadow-sm'
                  : 'text-[#52635D] hover:text-[#11221C]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={processing}
            onClick={() => handleQueueReminders('24h')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            Processar Lembretes 24h
          </button>
          <button
            type="button"
            disabled={processing}
            onClick={() => handleQueueReminders('2h')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#E4E8E5] rounded-lg hover:bg-[#F3F5F2] disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            Processar Lembretes 2h
          </button>
        </div>
      </div>

      {/* Content */}
      {tab === 'mensagens' && (
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
          {messages.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#52635D]">
              Nenhuma mensagem registrada ainda. Use os botões acima quando houver consultas agendadas.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Data / Hora</th>
                  <th className="px-4 py-3 font-medium">Paciente</th>
                  <th className="px-4 py-3 font-medium">Tipo</th>
                  <th className="px-4 py-3 font-medium">Mensagem</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1EF]">
                {messages.map((m) => {
                  const st = MSG_STATUS_LABELS[m.status] || {
                    label: m.status,
                    cls: 'text-slate-700',
                  };
                  return (
                    <tr key={m.id} className="hover:bg-[#FAFBF9]">
                      <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                        {formatDateTimeBr(m.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-medium text-[#11221C] block">
                          {m.patientName}
                        </span>
                        <span className="text-xs font-mono text-[#6B7B75]">
                          {m.phone}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono">{m.reminderType}</td>
                      <td className="px-4 py-3 text-xs text-[#52635D] max-w-md">
                        <p className="line-clamp-2 whitespace-pre-line">
                          {m.messageBody}
                        </p>
                        {m.errorMessage && (
                          <p className="text-[11px] text-rose-700 mt-1">
                            {m.errorMessage}
                          </p>
                        )}
                      </td>
                      <td className={`px-4 py-3 text-xs ${st.cls}`}>{st.label}</td>
                      <td className="px-4 py-3 text-right">
                        {['falha', 'pendente_configuracao'].includes(m.status) &&
                          m.retryCount < 3 && (
                            <button
                              type="button"
                              onClick={() => handleRetry(m.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-[#E4E8E5] rounded hover:bg-[#F3F5F2]"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Reenviar ({m.retryCount}/3)
                            </button>
                          )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'nao_confirmadas' && (
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
          {unconfirmedAppointments.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#52635D]">
              Todas as consultas agendadas já foram confirmadas ou encerradas.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Consulta</th>
                  <th className="px-4 py-3 font-medium">Paciente</th>
                  <th className="px-4 py-3 font-medium">Telefone / WhatsApp</th>
                  <th className="px-4 py-3 font-medium">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1EF]">
                {unconfirmedAppointments.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono text-xs">
                      {formatDateBr(a.date)} {a.startTime}
                    </td>
                    <td className="px-4 py-3 font-medium">{a.patientName}</td>
                    <td className="px-4 py-3 font-mono text-xs">{a.patientPhone}</td>
                    <td className="px-4 py-3 text-xs text-[#9D7929] inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Sem confirmação — acompanhar recepção
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'logs' && (
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
          {integrationLogs.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#52635D]">
              Nenhum evento de integração registrado.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Data / Hora</th>
                  <th className="px-4 py-3 font-medium">Evento</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1EF]">
                {integrationLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-mono text-xs">
                      {formatDateTimeBr(l.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{l.eventType}</td>
                    <td className="px-4 py-3 text-xs">{l.status}</td>
                    <td className="px-4 py-3 text-xs text-[#52635D]">
                      {l.errorMessage || 'Processado'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
