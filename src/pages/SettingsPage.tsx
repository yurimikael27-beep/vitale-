import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Save, Shield, UserPlus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  DEFAULT_WEEK_SCHEDULE,
  formatDateTimeBr,
  ROLE_LABELS,
} from '../lib/formatters.ts';
import type {
  AuthUser,
  ClinicSettings,
  Dentist,
  UserRole,
  WorkDaySchedule,
} from '../types/clinic.ts';
import { FeedbackBanner, LoadingRows, Modal } from '../components/UI.tsx';

interface StaffUserRow {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  permissions: {
    viewFinancials?: boolean;
    editFinancials?: boolean;
    viewReports?: boolean;
    manageSettings?: boolean;
  };
  dentistId: number | null;
  active: boolean;
}

interface AuditLogRow {
  id: number;
  userEmail: string | null;
  userRole: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
}

export function SettingsPage({
  onClinicUpdated,
}: {
  onClinicUpdated: () => Promise<void>;
}) {
  const [tab, setTab] = useState<'clinica' | 'whatsapp' | 'usuarios' | 'lgpd'>('clinica');
  const [settings, setSettings] = useState<ClinicSettings | null>(null);
  const [users, setUsers] = useState<StaffUserRow[]>([]);
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [newMethod, setNewMethod] = useState('');

  // User modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<StaffUserRow | null>(null);
  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'recepcao' as UserRole,
    dentistId: '',
    viewFinancials: true,
    editFinancials: true,
    viewReports: false,
    active: true,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, uRes, dRes, aRes] = await Promise.all([
        authFetch('/api/settings'),
        authFetch('/api/users'),
        authFetch('/api/dentists'),
        authFetch('/api/audit'),
      ]);
      const [sJ, uJ, dJ, aJ] = await Promise.all([
        sRes.json(),
        uRes.json(),
        dRes.json(),
        aRes.json(),
      ]);
      const loadedSettings = sJ.settings as ClinicSettings;
      if (loadedSettings && (!loadedSettings.openingHours || loadedSettings.openingHours.length === 0)) {
        loadedSettings.openingHours = DEFAULT_WEEK_SCHEDULE;
      }
      setSettings(loadedSettings);
      setUsers(uJ.users || []);
      setDentists(dJ.dentists || []);
      setAuditLogs(aJ.logs || []);
    } catch {
      setBanner({ type: 'error', text: 'Erro ao carregar configurações.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        setBanner({ type: 'error', text: d.error || 'Erro ao salvar configurações.' });
        return;
      }
      setBanner({ type: 'success', text: 'Configurações da clínica atualizadas.' });
      await onClinicUpdated();
    } catch {
      setBanner({ type: 'error', text: 'Erro ao salvar configurações.' });
    } finally {
      setSaving(false);
    }
  };

  const openNewUser = () => {
    setEditingUser(null);
    setUserForm({
      name: '',
      email: '',
      password: '',
      role: 'recepcao',
      dentistId: '',
      viewFinancials: true,
      editFinancials: true,
      viewReports: false,
      active: true,
    });
    setUserModalOpen(true);
  };

  const openEditUser = (u: StaffUserRow) => {
    setEditingUser(u);
    setUserForm({
      name: u.name,
      email: u.email,
      password: '',
      role: u.role,
      dentistId: u.dentistId ? String(u.dentistId) : '',
      viewFinancials: u.permissions?.viewFinancials ?? true,
      editFinancials: u.permissions?.editFinancials ?? true,
      viewReports: u.permissions?.viewReports ?? false,
      active: u.active,
    });
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch(
        editingUser ? `/api/users/${editingUser.id}` : '/api/users',
        {
          method: editingUser ? 'PUT' : 'POST',
          body: JSON.stringify({
            name: userForm.name,
            email: userForm.email,
            password: userForm.password || undefined,
            role: userForm.role,
            dentistId: userForm.dentistId ? Number(userForm.dentistId) : null,
            permissions: {
              viewFinancials: userForm.viewFinancials,
              editFinancials: userForm.editFinancials,
              viewReports: userForm.viewReports,
              manageSettings: userForm.role === 'admin',
            },
            active: userForm.active,
          }),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Erro ao salvar usuário.' });
        return;
      }
      setUserModalOpen(false);
      setBanner({
        type: 'success',
        text: editingUser ? 'Usuário atualizado.' : 'Usuário cadastrado com sucesso.',
      });
      await loadAll();
    } catch {
      setBanner({ type: 'error', text: 'Erro ao salvar usuário.' });
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const res = await authFetch('/api/backup/export');
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vitale-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({ type: 'success', text: 'Backup completo exportado com sucesso.' });
    } catch {
      setBanner({ type: 'error', text: 'Falha ao gerar backup.' });
    }
  };

  if (loading || !settings) return <LoadingRows rows={6} />;

  return (
    <div className="space-y-5">
      {banner && (
        <FeedbackBanner
          type={banner.type}
          message={banner.text}
          onClose={() => setBanner(null)}
        />
      )}

      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EAEFEC] rounded-lg w-fit">
        {(
          [
            ['clinica', 'Dados da Clínica & Pagamentos'],
            ['whatsapp', 'WhatsApp & Lembretes'],
            ['usuarios', 'Usuários e Permissões'],
            ['lgpd', 'Auditoria & Backup LGPD'],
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

      {tab === 'clinica' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-[#E4E8E5] rounded-xl p-6 space-y-6"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Nome da clínica</label>
              <input
                type="text"
                value={settings.clinicName}
                onChange={(e) =>
                  setSettings({ ...settings, clinicName: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">CNPJ</label>
              <input
                type="text"
                value={settings.cnpj || ''}
                onChange={(e) => setSettings({ ...settings, cnpj: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Telefone</label>
              <input
                type="text"
                value={settings.phone || ''}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                WhatsApp Business oficial
              </label>
              <input
                type="text"
                value={settings.whatsappNumber || ''}
                onChange={(e) =>
                  setSettings({ ...settings, whatsappNumber: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">E-mail</label>
              <input
                type="email"
                value={settings.email || ''}
                onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Endereço</label>
              <input
                type="text"
                value={settings.address || ''}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
          </div>

          {/* Horários de Funcionamento */}
          <div>
            <h3 className="text-sm font-semibold text-[#11221C] mb-2">
              Horários de Funcionamento
            </h3>
            <div className="space-y-2 border border-[#E4E8E5] rounded-lg p-3">
              {settings.openingHours.map((day: WorkDaySchedule, idx: number) => (
                <div key={day.day} className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2 min-w-[130px]">
                    <input
                      type="checkbox"
                      checked={day.enabled}
                      onChange={(e) => {
                        const next = [...settings.openingHours];
                        next[idx] = { ...day, enabled: e.target.checked };
                        setSettings({ ...settings, openingHours: next });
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
                        const next = [...settings.openingHours];
                        next[idx] = { ...day, start: e.target.value };
                        setSettings({ ...settings, openingHours: next });
                      }}
                      className="px-2 py-1 border border-[#E4E8E5] rounded"
                    />
                    <span>às</span>
                    <input
                      type="time"
                      disabled={!day.enabled}
                      value={day.end}
                      onChange={(e) => {
                        const next = [...settings.openingHours];
                        next[idx] = { ...day, end: e.target.value };
                        setSettings({ ...settings, openingHours: next });
                      }}
                      className="px-2 py-1 border border-[#E4E8E5] rounded"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Formas de Pagamento */}
          <div>
            <h3 className="text-sm font-semibold text-[#11221C] mb-2">
              Formas de Pagamento Aceitas
            </h3>
            <div className="flex flex-wrap gap-2 mb-2">
              {settings.paymentMethods.map((m) => (
                <span
                  key={m}
                  className="inline-flex items-center gap-2 px-3 py-1.5 text-xs bg-[#F3F5F2] border border-[#E4E8E5] rounded-lg"
                >
                  {m}
                  <button
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        paymentMethods: settings.paymentMethods.filter((x) => x !== m),
                      })
                    }
                    className="text-rose-700 hover:underline"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2 max-w-sm">
              <input
                type="text"
                value={newMethod}
                onChange={(e) => setNewMethod(e.target.value)}
                placeholder="Nova forma de pagamento..."
                className="flex-1 px-3 py-1.5 text-xs border border-[#E4E8E5] rounded-lg"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newMethod.trim()) return;
                  setSettings({
                    ...settings,
                    paymentMethods: [...settings.paymentMethods, newMethod.trim()],
                  });
                  setNewMethod('');
                }}
                className="px-3 py-1.5 text-xs font-medium bg-[#EEF5F2] text-[#0F4C3A] rounded-lg"
              >
                Adicionar
              </button>
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-[#E4E8E5]">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Salvando...' : 'Salvar Configurações'}
            </button>
          </div>
        </form>
      )}

      {tab === 'whatsapp' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-[#E4E8E5] rounded-xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                1º Lembrete (horas antes)
              </label>
              <input
                type="number"
                min={1}
                value={settings.reminderFirstHours}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    reminderFirstHours: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                2º Lembrete (horas antes)
              </label>
              <input
                type="number"
                min={1}
                value={settings.reminderSecondHours}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    reminderSecondHours: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Ao paciente recusar consulta
              </label>
              <select
                value={settings.declineStatusTarget}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    declineStatusTarget: e.target.value,
                  })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                <option value="aguardando_remarcacao">Aguardando Remarcação</option>
                <option value="cancelada">Cancelada</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              Modelo de Mensagem — 1º Lembrete (24h antes)
            </label>
            <textarea
              rows={4}
              value={settings.reminderTemplateFirst}
              onChange={(e) =>
                setSettings({ ...settings, reminderTemplateFirst: e.target.value })
              }
              className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
            />
            <p className="text-[11px] text-[#6B7B75] mt-1">
              Variáveis disponíveis: [NOME DO PACIENTE], [DATA], [HORÁRIO]
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              Modelo de Mensagem — 2º Lembrete (2h antes)
            </label>
            <textarea
              rows={3}
              value={settings.reminderTemplateSecond}
              onChange={(e) =>
                setSettings({ ...settings, reminderTemplateSecond: e.target.value })
              }
              className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
            />
          </div>

          <label className="flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FBF7EE] border border-[#E8D8B0] text-xs text-[#6D5218]">
            <input
              type="checkbox"
              checked={settings.whatsappCoexistenceVerified}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  whatsappCoexistenceVerified: e.target.checked,
                })
              }
              className="mt-0.5"
            />
            <span>
              Confirmo que a compatibilidade do número WhatsApp Business existente da clínica com a modalidade de <strong>coexistência da Meta</strong> foi verificada antes de qualquer ativação ou vinculação.
            </span>
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              <Save className="w-4 h-4" />
              Salvar Modelos e Regras
            </button>
          </div>
        </form>
      )}

      {tab === 'usuarios' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-[#52635D]">
              Gerencie acessos por perfil (Administrador, Recepção e Dentista).
            </p>
            <button
              type="button"
              onClick={openNewUser}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              <UserPlus className="w-4 h-4" />
              Novo Usuário
            </button>
          </div>

          <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Nome</th>
                  <th className="px-4 py-3 font-medium">E-mail</th>
                  <th className="px-4 py-3 font-medium">Perfil</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1EF]">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">{u.name}</td>
                    <td className="px-4 py-3 text-xs font-mono">{u.email}</td>
                    <td className="px-4 py-3 text-xs">{ROLE_LABELS[u.role] || u.role}</td>
                    <td className="px-4 py-3 text-xs">
                      {u.active ? 'Ativo' : 'Inativo'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEditUser(u)}
                        className="px-2.5 py-1 text-xs border border-[#E4E8E5] rounded hover:bg-[#F3F5F2]"
                      >
                        Editar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'lgpd' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E4E8E5] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Shield className="w-5 h-5 text-[#0F4C3A] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-[#11221C]">
                  Backup Estruturado e Conformidade LGPD
                </h3>
                <p className="text-xs text-[#52635D] mt-0.5">
                  Exporte integralmente pacientes, consultas, atendimentos e lançamentos financeiros em formato estruturado.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              <Download className="w-4 h-4" />
              Exportar Backup JSON
            </button>
          </div>

          <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-[#E4E8E5]">
              <h3 className="text-sm font-semibold text-[#11221C]">
                Histórico Recente de Alterações (Auditoria)
              </h3>
            </div>
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Data / Hora</th>
                  <th className="px-4 py-2.5 font-medium">Usuário</th>
                  <th className="px-4 py-2.5 font-medium">Ação</th>
                  <th className="px-4 py-2.5 font-medium">Módulo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1EF]">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-mono text-xs tabular-nums">
                      {formatDateTimeBr(log.createdAt)}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {log.userEmail || 'Sistema'} ({log.userRole || '—'})
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">{log.action}</td>
                    <td className="px-4 py-2.5 text-xs text-[#52635D]">
                      {log.entity} {log.entityId ? `#${log.entityId}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* User Modal */}
      <Modal
        open={userModalOpen}
        title={editingUser ? 'Editar Usuário' : 'Novo Usuário da Equipe'}
        onClose={() => setUserModalOpen(false)}
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Nome *</label>
              <input
                type="text"
                required
                value={userForm.name}
                onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">E-mail *</label>
              <input
                type="email"
                required
                disabled={Boolean(editingUser)}
                value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg disabled:bg-[#F3F5F2]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Perfil *</label>
              <select
                value={userForm.role}
                onChange={(e) =>
                  setUserForm({ ...userForm, role: e.target.value as UserRole })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                <option value="admin">Administrador</option>
                <option value="recepcao">Recepção</option>
                <option value="dentista">Dentista</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {editingUser ? 'Nova senha (deixe vazio para manter)' : 'Senha de acesso (opcional para Google)'}
              </label>
              <input
                type="password"
                value={userForm.password}
                onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
          </div>

          {userForm.role === 'dentista' && (
            <div>
              <label className="block text-xs font-medium mb-1">
                Vincular ao cadastro do Dentista *
              </label>
              <select
                required
                value={userForm.dentistId}
                onChange={(e) =>
                  setUserForm({ ...userForm, dentistId: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                <option value="">Selecione o dentista</option>
                {dentists.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName} (CRO {d.cro})
                  </option>
                ))}
              </select>
            </div>
          )}

          {userForm.role === 'recepcao' && (
            <div className="space-y-2 p-3 bg-[#F7F8F6] rounded-lg border border-[#E4E8E5] text-xs">
              <p className="font-semibold text-[#11221C]">
                Permissões financeiras da Recepção:
              </p>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={userForm.viewFinancials}
                  onChange={(e) =>
                    setUserForm({ ...userForm, viewFinancials: e.target.checked })
                  }
                />
                Visualizar contas a receber e fluxo de caixa
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={userForm.editFinancials}
                  onChange={(e) =>
                    setUserForm({ ...userForm, editFinancials: e.target.checked })
                  }
                />
                Registrar pagamentos e despesas
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={userForm.viewReports}
                  onChange={(e) =>
                    setUserForm({ ...userForm, viewReports: e.target.checked })
                  }
                />
                Acessar relatórios gerenciais
              </label>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={userForm.active}
              onChange={(e) => setUserForm({ ...userForm, active: e.target.checked })}
            />
            Usuário ativo
          </label>

          <div className="flex justify-end gap-3 pt-4 border-t border-[#E4E8E5]">
            <button
              type="button"
              onClick={() => setUserModalOpen(false)}
              className="px-4 py-2 text-sm text-[#52635D]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg"
            >
              Salvar Usuário
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
