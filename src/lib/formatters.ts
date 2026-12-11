export function formatCurrency(cents: number): string {
  const value = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

export function parseCurrencyToCents(raw: string | number): number {
  if (typeof raw === 'number') return Math.round(raw * 100);
  const cleaned = raw.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number.parseFloat(cleaned);
  if (Number.isNaN(num)) return 0;
  return Math.round(num * 100);
}

export function centsToInput(cents: number): string {
  return ((cents || 0) / 100).toFixed(2).replace('.', ',');
}

export function formatDateBr(iso?: string | null): string {
  if (!iso) return '—';
  const datePart = iso.slice(0, 10);
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function formatDateTimeBr(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

export function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export const APPOINTMENT_STATUS_META: Record<
  string,
  { label: string; textClass: string; dotClass: string }
> = {
  agendada: {
    label: 'Agendada',
    textClass: 'text-slate-700',
    dotClass: 'bg-slate-400',
  },
  confirmada: {
    label: 'Confirmada',
    textClass: 'text-[#0F4C3A]',
    dotClass: 'bg-[#0F4C3A]',
  },
  em_atendimento: {
    label: 'Em atendimento',
    textClass: 'text-[#9D7929]',
    dotClass: 'bg-[#C59B43]',
  },
  concluida: {
    label: 'Concluída',
    textClass: 'text-emerald-800',
    dotClass: 'bg-emerald-600',
  },
  cancelada: {
    label: 'Cancelada',
    textClass: 'text-rose-700',
    dotClass: 'bg-rose-600',
  },
  nao_compareceu: {
    label: 'Não compareceu',
    textClass: 'text-amber-800',
    dotClass: 'bg-amber-600',
  },
  aguardando_remarcacao: {
    label: 'Aguardando remarcação',
    textClass: 'text-amber-800',
    dotClass: 'bg-amber-500',
  },
};

export const FINANCE_STATUS_META: Record<string, { label: string; textClass: string }> = {
  pendente: { label: 'Pendente', textClass: 'text-amber-800' },
  parcial: { label: 'Parcial', textClass: 'text-[#9D7929]' },
  pago: { label: 'Pago', textClass: 'text-emerald-800' },
  atrasado: { label: 'Vencido', textClass: 'text-rose-700' },
  cancelado: { label: 'Cancelado', textClass: 'text-slate-500' },
};

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  recepcao: 'Recepção',
  dentista: 'Dentista',
};

export const DEFAULT_WEEK_SCHEDULE = [
  { day: 'seg', label: 'Segunda-feira', enabled: true, start: '08:00', end: '18:00' },
  { day: 'ter', label: 'Terça-feira', enabled: true, start: '08:00', end: '18:00' },
  { day: 'qua', label: 'Quarta-feira', enabled: true, start: '08:00', end: '18:00' },
  { day: 'qui', label: 'Quinta-feira', enabled: true, start: '08:00', end: '18:00' },
  { day: 'sex', label: 'Sexta-feira', enabled: true, start: '08:00', end: '18:00' },
  { day: 'sab', label: 'Sábado', enabled: true, start: '08:00', end: '12:00' },
];
