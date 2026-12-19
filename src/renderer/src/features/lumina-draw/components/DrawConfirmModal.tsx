import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { useDrawTheme } from '../hooks/useDrawTheme';

interface DrawConfirmModalProps {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  requireMatchText?: string;
  requireMatchLabel?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function DrawConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  requireMatchText,
  requireMatchLabel,
  busy = false,
  onConfirm,
  onCancel,
}: DrawConfirmModalProps) {
  const { isDark } = useDrawTheme();
  const [typedText, setTypedText] = useState('');
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open) {
      setTypedText((prev) => (prev === '' ? prev : ''));
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        e.stopPropagation();
        onCancelRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, busy]);

  if (!open) return null;

  const matchSatisfied =
    !requireMatchText || typedText.trim().toLowerCase() === requireMatchText.trim().toLowerCase();

  const confirmBtnStyle =
    variant === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : variant === 'warning'
        ? 'bg-amber-600 hover:bg-amber-700 text-white'
        : 'bg-[var(--text-accent)] hover:opacity-90 text-white';

  const iconWrapStyle =
    variant === 'danger'
      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
      : variant === 'warning'
        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
        : 'bg-[#2563EB]/15 text-[var(--text-accent)]';

  return createPortal(
    <div className={isDark ? 'dark' : ''}>
      <div
        className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
        onClick={() => {
          if (!busy) onCancel();
        }}
        role="presentation"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-2xl p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconWrapStyle}`}
              >
                <AlertTriangle className="w-4 h-4" />
              </span>
              <div className="min-w-0 space-y-1">
                <h3 className="font-semibold text-sm text-[var(--text-main)]">
                  {title}
                </h3>
                <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                  {description}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              aria-label="Close confirmation dialog"
              className="p-1 rounded-lg text-[#6B7280] hover:text-[#181B20] dark:text-[#8E95A5] dark:hover:text-[#ECEFF4] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {requireMatchText && (
            <div className="space-y-1.5">
              <label className="block text-[11px] text-[var(--text-muted)]">
                {requireMatchLabel || `Type "${requireMatchText}" to confirm:`}
              </label>
              <input
                type="text"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                disabled={busy}
                autoFocus
                className="w-full px-3 py-1.5 rounded-lg text-xs border border-[var(--border-main)] bg-[var(--bg-editor)] text-[var(--text-main)] caret-[var(--text-accent)] focus:outline-none focus:border-[var(--text-accent)]"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-main)] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] cursor-pointer disabled:opacity-40"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy || !matchSatisfied}
              onClick={() => void onConfirm()}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${confirmBtnStyle}`}
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{confirmLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
