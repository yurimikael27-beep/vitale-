import React from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export function FeedbackBanner({
  type,
  message,
  onClose,
}: {
  type: 'success' | 'error';
  message: string;
  onClose?: () => void;
}) {
  if (!message) return null;
  const isErr = type === 'error';
  return (
    <div
      role="alert"
      className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${
        isErr
          ? 'bg-rose-50 border-rose-200 text-rose-900'
          : 'bg-[#EEF5F2] border-[#C6DDD4] text-[#0B3B2E]'
      }`}
    >
      <div className="flex items-center gap-2.5">
        {isErr ? (
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
        ) : (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F4C3A]" />
        )}
        <span>{message}</span>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-black/5 transition-colors shrink-0"
          aria-label="Fechar aviso"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function StatTile({
  label,
  value,
  subtext,
  tone = 'default',
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'default' | 'primary' | 'gold' | 'danger';
}) {
  const valueColors = {
    default: 'text-[#11221C]',
    primary: 'text-[#0F4C3A]',
    gold: 'text-[#9D7929]',
    danger: 'text-rose-700',
  };

  return (
    <div className="bg-white border border-[#E4E8E5] rounded-xl p-5 flex flex-col justify-between gap-2">
      <span className="text-xs font-medium text-[#52635D]">{label}</span>
      <span className={`text-2xl font-semibold tracking-tight tabular-nums ${valueColors[tone]}`}>
        {value}
      </span>
      {subtext && <span className="text-xs text-[#6B7B75]">{subtext}</span>}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  maxWidth = 'max-w-2xl',
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B3B2E]/40 backdrop-blur-[2px]">
      <div
        className={`bg-white border border-[#E4E8E5] rounded-xl w-full ${maxWidth} max-h-[90vh] flex flex-col shadow-xl`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E4E8E5]">
          <div>
            <h2 className="text-lg font-semibold text-[#11221C]">{title}</h2>
            {subtitle && <p className="text-xs text-[#52635D] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#52635D] hover:bg-[#F3F5F2] hover:text-[#11221C] transition-colors"
            aria-label="Fechar janela"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-white border border-[#E4E8E5] rounded-xl py-14 px-6 text-center">
      <h3 className="text-base font-semibold text-[#11221C]">{title}</h3>
      <p className="text-sm text-[#52635D] max-w-md mx-auto mt-1.5">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg transition-colors whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="bg-white border border-[#E4E8E5] rounded-xl p-5 space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 rounded-lg bg-[#F1F4F2] animate-pulse"
        />
      ))}
    </div>
  );
}
