import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Edit2, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  centsToInput,
  formatCurrency,
  parseCurrencyToCents,
} from '../lib/formatters.ts';
import type { AuthUser, Procedure } from '../types/clinic.ts';
import {
  EmptyState,
  FeedbackBanner,
  LoadingRows,
  Modal,
} from '../components/UI.tsx';

const PARTICULAR_CATEGORIES = [
  'Clínica Geral',
  'Prevenção',
  'Dentística',
  'Endodontia',
  'Periodontia',
  'Implantodontia',
  'Prótese',
  'Ortodontia',
  'Harmonização Orofacial',
  'Cirurgia',
];

const HAPVIDA_CATEGORIES = [
  'Consulta Inicial',
  'Endodontia',
  'Odontologia Clínica',
  'Odontopediatria',
  'Ortodontia',
  'Prevenção',
  'Radiologia',
];

export function ProceduresPage({ user }: { user: AuthUser }) {
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [activeScope, setActiveScope] = useState<'particular' | 'convenio'>('particular');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [modalScope, setModalScope] = useState<'particular' | 'convenio'>('particular');
  const [editing, setEditing] = useState<Procedure | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    category: 'Clínica Geral',
    tussCode: '',
    region: 'ASAI',
    preApproved: true,
    requirements: '-',
    longevity: 'U',
    description: '',
    priceInput: '250,00',
    estimatedDurationMin: 45,
    commissionPercentOverride: '',
    active: true,
  });

  const isAdmin = user.role === 'admin';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/procedures');
      const data = (await res.json()) as { procedures?: Procedure[] };
      setProcedures(data.procedures || []);
    } catch {
      setBanner({ type: 'error', text: 'Erro ao carregar procedimentos.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const particularList = useMemo(
    () => procedures.filter((p) => (p.billingScope || 'particular') === 'particular'),
    [procedures]
  );

  const convenioList = useMemo(
    () => procedures.filter((p) => p.billingScope === 'convenio'),
    [procedures]
  );

  const availableCategories = useMemo(() => {
    const base = activeScope === 'convenio' ? convenioList : particularList;
    return Array.from(new Set(base.map((p) => p.category))).sort((a, b) =>
      a.localeCompare(b, 'pt-BR')
    );
  }, [activeScope, convenioList, particularList]);

  const filtered = useMemo(() => {
    const base = activeScope === 'convenio' ? convenioList : particularList;
    const q = search.trim().toLowerCase();
    return base.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.tussCode || '').toLowerCase().includes(q)
      );
    });
  }, [activeScope, convenioList, particularList, categoryFilter, search]);

  const openNew = () => {
    const scope = activeScope;
    setEditing(null);
    setModalScope(scope);
    setFormError('');
    setForm({
      name: '',
      category: scope === 'convenio' ? 'Odontologia Clínica' : 'Clínica Geral',
      tussCode: '',
      region: 'ASAI',
      preApproved: false,
      requirements: '-',
      longevity: 'U',
      description: '',
      priceInput: scope === 'convenio' ? '31,00' : '250,00',
      estimatedDurationMin: scope === 'convenio' ? 30 : 45,
      commissionPercentOverride: scope === 'convenio' ? '50' : '',
      active: true,
    });
    setModalOpen(true);
  };

  const openEdit = (p: Procedure) => {
    const scope: 'particular' | 'convenio' =
      p.billingScope === 'convenio' ? 'convenio' : 'particular';
    setEditing(p);
    setModalScope(scope);
    setFormError('');
    setForm({
      name: p.name,
      category: p.category,
      tussCode: p.tussCode || '',
      region: p.region || 'ASAI',
      preApproved: Boolean(p.preApproved),
      requirements: p.requirements || '-',
      longevity: p.longevity || 'U',
      description: p.description || '',
      priceInput: centsToInput(
        scope === 'convenio' && p.convenioPriceCents
          ? p.convenioPriceCents
          : p.defaultPriceCents
      ),
      estimatedDurationMin: p.estimatedDurationMin,
      commissionPercentOverride:
        scope === 'convenio'
          ? '50'
          : p.commissionPercentOverride
          ? String(Number(p.commissionPercentOverride))
          : '',
      active: p.active,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const priceCents = parseCurrencyToCents(form.priceInput);
      const res = await authFetch(
        editing ? `/api/procedures/${editing.id}` : '/api/procedures',
        {
          method: editing ? 'PUT' : 'POST',
          body: JSON.stringify({
            name: form.name,
            category: form.category,
            billingScope: modalScope,
            insurancePlan: modalScope === 'convenio' ? 'hapvida' : null,
            tussCode: modalScope === 'convenio' ? form.tussCode.trim() || null : null,
            region: modalScope === 'convenio' ? form.region.trim() || null : null,
            preApproved: modalScope === 'convenio' ? form.preApproved : null,
            requirements: modalScope === 'convenio' ? form.requirements.trim() || null : null,
            longevity: modalScope === 'convenio' ? form.longevity.trim() || null : null,
            description: form.description,
            defaultPriceCents: priceCents,
            convenioPriceCents: modalScope === 'convenio' ? priceCents : null,
            estimatedDurationMin: Number(form.estimatedDurationMin),
            commissionPercentOverride:
              modalScope === 'convenio'
                ? 50
                : form.commissionPercentOverride.trim() !== ''
                ? Number(form.commissionPercentOverride)
                : null,
            active: form.active,
          }),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFormError(data.error || 'Erro ao salvar procedimento.');
        return;
      }
      setModalOpen(false);
      setBanner({
        type: 'success',
        text: editing ? 'Procedimento atualizado.' : 'Procedimento cadastrado.',
      });
      await load();
    } catch {
      setFormError('Erro ao salvar procedimento.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    const res = await authFetch(`/api/procedures/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { deactivated?: boolean };
    setBanner({
      type: 'success',
      text: data.deactivated
        ? 'Procedimento vinculado a atendimentos foi inativado.'
        : 'Procedimento excluído.',
    });
    await load();
  };

  const handleSyncHapvida = async () => {
    setSyncing(true);
    try {
      const res = await authFetch('/api/procedures/sync-hapvida', { method: 'POST' });
      const data = (await res.json()) as {
        insertedCount?: number;
        totalCatalog?: number;
        error?: string;
      };
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Erro ao sincronizar tabela.' });
        return;
      }
      setBanner({
        type: 'success',
        text:
          data.insertedCount && data.insertedCount > 0
            ? `${data.insertedCount} procedimento(s) Hapvida adicionados.`
            : `Catálogo Hapvida completo e atualizado (${data.totalCatalog ?? 138} procedimentos).`,
      });
      await load();
    } catch {
      setBanner({ type: 'error', text: 'Falha ao sincronizar tabela Hapvida.' });
    } finally {
      setSyncing(false);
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

      {/* Separated Price Table Tabs */}
      <div className="bg-white border border-[#E4E8E5] rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF1EF] pb-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3F5F2] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setActiveScope('particular');
                setCategoryFilter('');
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                activeScope === 'particular'
                  ? 'bg-[#0F4C3A] text-white shadow-sm'
                  : 'text-[#52635D] hover:text-[#11221C]'
              }`}
            >
              Tabela Particular ({particularList.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveScope('convenio');
                setCategoryFilter('');
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                activeScope === 'convenio'
                  ? 'bg-[#9D7929] text-white shadow-sm'
                  : 'text-[#52635D] hover:text-[#11221C]'
              }`}
            >
              Tabela Convênio — Hapvida +odonto ({convenioList.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && activeScope === 'convenio' && (
              <button
                type="button"
                disabled={syncing}
                onClick={handleSyncHapvida}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#52635D] border border-[#E4E8E5] hover:bg-[#F7F8F6] rounded-lg disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Sincronizando...' : 'Validar Catálogo Hapvida'}
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={openNew}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg"
              >
                <Plus className="w-4 h-4" />
                {activeScope === 'convenio'
                  ? 'Novo Procedimento Hapvida'
                  : 'Novo Procedimento Particular'}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-[#6B7B75] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  activeScope === 'convenio'
                    ? 'Buscar por código TUSS, nome ou especialidade Hapvida...'
                    : 'Filtrar procedimentos particulares por nome ou categoria...'
                }
                className="w-full pl-9 pr-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-[#E4E8E5] rounded-lg bg-white"
            >
              <option value="">Todas as categorias ({availableCategories.length})</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <p className="text-xs text-[#52635D]">
            {activeScope === 'convenio'
              ? 'Valores oficiais da tabela Hapvida +odonto (rateio fixo 50% dentista / 50% clínica)'
              : 'Tabela particular da clínica — separada dos valores de convênio'}
          </p>
        </div>
      </div>

      {loading ? (
        <LoadingRows rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={
            activeScope === 'convenio'
              ? 'Nenhum procedimento Hapvida encontrado'
              : 'Tabela particular sem procedimentos'
          }
          description={
            activeScope === 'convenio'
              ? 'Ajuste os filtros ou valide o catálogo oficial Hapvida +odonto.'
              : 'Cadastre os procedimentos particulares da clínica com valores e duração padrão.'
          }
          actionLabel={isAdmin ? 'Cadastrar Procedimento' : undefined}
          onAction={isAdmin ? openNew : undefined}
        />
      ) : activeScope === 'particular' ? (
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Procedimento Particular</th>
                <th className="px-4 py-3 font-medium">Categoria</th>
                <th className="px-4 py-3 font-medium text-right">Duração</th>
                <th className="px-4 py-3 font-medium text-right">Comissão Esp.</th>
                <th className="px-4 py-3 font-medium text-right">Valor Particular</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {isAdmin && <th className="px-4 py-3 font-medium text-right">Ações</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1EF]">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-[#FAFBF9]">
                  <td className="px-4 py-3">
                    <span className="font-medium text-[#11221C]">{p.name}</span>
                    {p.description && (
                      <span className="block text-xs text-[#6B7B75] truncate max-w-sm">
                        {p.description}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#52635D]">{p.category}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                    {p.estimatedDurationMin} min
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                    {p.commissionPercentOverride
                      ? `${Number(p.commissionPercentOverride)}%`
                      : 'Padrão dentista'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-[#0F4C3A] tabular-nums">
                    {formatCurrency(p.defaultPriceCents)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {p.active ? 'Ativo' : 'Inativo'}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="p-1.5 border border-[#E4E8E5] rounded-lg hover:bg-[#F3F5F2]"
                        title="Editar"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p.id)}
                        className="p-1.5 text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                        title="Excluir / Inativar"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-white border border-[#E4E8E5] rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F7F8F6] border-b border-[#E4E8E5] text-xs text-[#52635D] text-left">
              <tr>
                <th className="px-4 py-3 font-medium">TUSS</th>
                <th className="px-4 py-3 font-medium">Procedimento Hapvida +odonto</th>
                <th className="px-4 py-3 font-medium">Categoria</th>
                <th className="px-4 py-3 font-medium">Região / Req.</th>
                <th className="px-4 py-3 font-medium">Pré-Aprovado</th>
                <th className="px-4 py-3 font-medium text-right">Long.</th>
                <th className="px-4 py-3 font-medium text-right">Valor Convênio</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {isAdmin && <th className="px-4 py-3 font-medium text-right">Ações</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1EF]">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-[#FAFBF9]">
                  <td className="px-4 py-3 font-mono text-xs text-[#52635D] tabular-nums whitespace-nowrap">
                    {p.tussCode || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium text-[#11221C]">{p.name}</span>
                    {p.description && (
                      <span className="block text-xs text-[#6B7B75] truncate max-w-md">
                        {p.description}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#52635D] whitespace-nowrap">
                    {p.category}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#52635D] whitespace-nowrap">
                    <span>{p.region || '—'}</span>
                    {p.requirements && p.requirements !== '-' && (
                      <span className="text-[#8C9B95]"> · Req: {p.requirements}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    <span
                      className={
                        p.preApproved
                          ? 'text-[#0F4C3A] font-medium'
                          : 'text-[#6B7B75]'
                      }
                    >
                      {p.preApproved === true ? 'Sim' : p.preApproved === false ? 'Não' : '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-[#52635D] tabular-nums">
                    {p.longevity || '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-[#9D7929] tabular-nums whitespace-nowrap">
                    {formatCurrency(p.convenioPriceCents || p.defaultPriceCents)}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    {p.active ? 'Ativo' : 'Inativo'}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="p-1.5 border border-[#E4E8E5] rounded-lg hover:bg-[#F3F5F2]"
                        title="Editar"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p.id)}
                        className="p-1.5 text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50"
                        title="Excluir / Inativar"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={modalOpen}
        title={
          editing
            ? modalScope === 'convenio'
              ? 'Editar Procedimento — Convênio Hapvida'
              : 'Editar Procedimento Particular'
            : modalScope === 'convenio'
            ? 'Cadastrar Procedimento — Convênio Hapvida'
            : 'Cadastrar Procedimento Particular'
        }
        subtitle={
          modalScope === 'convenio'
            ? 'Tabela separada do convênio Hapvida +odonto (rateio 50% dentista / 50% clínica).'
            : 'Tabela particular da clínica (não interfere nos valores do convênio).'
        }
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && <FeedbackBanner type="error" message={formError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {modalScope === 'convenio' && (
              <div>
                <label className="block text-xs font-medium mb-1">Código TUSS *</label>
                <input
                  type="text"
                  required
                  value={form.tussCode}
                  onChange={(e) => setForm({ ...form, tussCode: e.target.value })}
                  placeholder="Ex: 85100196"
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
                />
              </div>
            )}

            <div className={modalScope === 'convenio' ? 'sm:col-span-1' : 'sm:col-span-2'}>
              <label className="block text-xs font-medium mb-1">
                Nome do procedimento *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={
                  modalScope === 'convenio'
                    ? 'Ex: Restauração em resina fotopolimerizável 1 face'
                    : 'Ex: Profilaxia e Raspagem'
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Categoria *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg bg-white"
              >
                {(modalScope === 'convenio' ? HAPVIDA_CATEGORIES : PARTICULAR_CATEGORIES).map(
                  (cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  )
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                {modalScope === 'convenio'
                  ? 'Valor Convênio Hapvida (R$) *'
                  : 'Valor Particular (R$) *'}
              </label>
              <input
                type="text"
                required
                value={form.priceInput}
                onChange={(e) => setForm({ ...form, priceInput: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>

            {modalScope === 'convenio' ? (
              <>
                <div>
                  <label className="block text-xs font-medium mb-1">Local / Região</label>
                  <input
                    type="text"
                    value={form.region}
                    onChange={(e) => setForm({ ...form, region: e.target.value })}
                    placeholder="ASAI, AS/AI, D, Sx..."
                    className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Requisitos</label>
                  <input
                    type="text"
                    value={form.requirements}
                    onChange={(e) => setForm({ ...form, requirements: e.target.value })}
                    placeholder="RX I F, F I, L, Doc..."
                    className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Longevidade</label>
                  <input
                    type="text"
                    value={form.longevity}
                    onChange={(e) => setForm({ ...form, longevity: e.target.value })}
                    placeholder="U, 6M, 1A, 2A, 5A..."
                    className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
                  />
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Comissão específica (%) — opcional
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={form.commissionPercentOverride}
                  onChange={(e) =>
                    setForm({ ...form, commissionPercentOverride: e.target.value })
                  }
                  placeholder="Deixe vazio para usar % do dentista"
                  className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">
                Duração estimada (min) *
              </label>
              <input
                type="number"
                min={10}
                max={360}
                required
                value={form.estimatedDurationMin}
                onChange={(e) =>
                  setForm({ ...form, estimatedDurationMin: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">
                {modalScope === 'convenio' ? 'Normas Técnicas e Observações' : 'Descrição'}
              </label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4E8E5] rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            {modalScope === 'convenio' && (
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={form.preApproved}
                  onChange={(e) => setForm({ ...form, preApproved: e.target.checked })}
                />
                Pré-aprovado Hapvida
              </label>
            )}
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Procedimento ativo
            </label>
          </div>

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
              {saving ? 'Salvando...' : 'Salvar Procedimento'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
