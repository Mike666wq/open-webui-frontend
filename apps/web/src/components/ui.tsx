import React from 'react';
import { Loader2, AlertCircle, X } from 'lucide-react';
import { getServicePhaseMeta, normalizeServicePhase } from '../lib/format';

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'ok' | 'warn' | 'err' | 'accent';
}) {
  const map = {
    neutral: { bg: 'var(--wb-neutral-bg)', ink: 'var(--wb-neutral-ink)' },
    ok: { bg: 'var(--wb-ok-bg)', ink: 'var(--wb-ok-ink)' },
    warn: { bg: 'var(--wb-warn-bg)', ink: 'var(--wb-warn-ink)' },
    err: { bg: 'var(--wb-err-bg)', ink: 'var(--wb-err-ink)' },
    accent: { bg: 'var(--wb-accent-soft)', ink: 'var(--wb-accent-ink)' },
  }[tone];

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap"
      style={{ backgroundColor: map.bg, color: map.ink }}
    >
      {children}
    </span>
  );
}

export function ServicePhaseBadge({ phase }: { phase: string | null | undefined }) {
  const meta = getServicePhaseMeta(normalizeServicePhase(phase));
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap"
      style={{ backgroundColor: meta.bg, color: meta.ink }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: meta.ink }}
        aria-hidden="true"
      />
      {meta.label}
    </span>
  );
}

export function LoadingState({ label = '正在加载…' }: { label?: string }) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 py-12 text-sm"
      style={{ color: 'var(--wb-ink-muted)' }}
    >
      <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--wb-accent)' }} />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm"
      style={{
        backgroundColor: 'var(--wb-err-bg)',
        color: 'var(--wb-err-ink)',
        borderColor: 'var(--wb-err-ink)',
      }}
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="flex-1 break-words">{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded p-0.5 opacity-80 hover:opacity-100"
          aria-label="关闭提示"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center" style={{ borderColor: 'var(--wb-border-strong)' }}>
      {icon && (
        <div className="mb-3 rounded-full p-3" style={{ backgroundColor: 'var(--wb-surface-subtle)', color: 'var(--wb-ink-muted)' }}>
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold" style={{ color: 'var(--wb-ink)' }}>{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-xs" style={{ color: 'var(--wb-ink-muted)' }}>{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="wb-card w-full max-w-sm p-5" style={{ boxShadow: 'var(--wb-shadow-md)' }}>
        <h2 id="confirm-dialog-title" className="text-base font-semibold" style={{ color: 'var(--wb-ink)' }}>
          {title}
        </h2>
        <p className="mt-2 text-sm" style={{ color: 'var(--wb-ink-muted)' }}>{description}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="wb-btn wb-btn-secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`wb-btn ${danger ? 'wb-btn-danger' : 'wb-btn-primary'}`}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  wide = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`wb-card flex max-h-[90vh] w-full flex-col overflow-hidden ${wide ? 'max-w-2xl' : 'max-w-md'}`}
        style={{ boxShadow: 'var(--wb-shadow-md)' }}
      >
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--wb-border)' }}>
          <h2 className="text-base font-semibold" style={{ color: 'var(--wb-ink)' }}>{title}</h2>
          <button type="button" className="wb-btn wb-btn-ghost p-1.5" onClick={onClose} aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
