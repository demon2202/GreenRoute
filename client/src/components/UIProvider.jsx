import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

/**
 * Toast + Modal system — replaces alert() / window.confirm() with
 * accessible, styled in-app dialogs.
 *
 * Usage:
 *   const { toast, confirm } = useUI();
 *   toast('Saved successfully ✓', 'success');
 *   const ok = await confirm('Delete this trip?', { danger: true });
 */

const UIContext = createContext(null);

export const useUI = () => useContext(UIContext);

let _id = 0;
const nextId = () => ++_id;

export function UIProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [modal, setModal] = useState(null); // { title, message, confirmLabel, cancelLabel, danger, resolve }

  const toast = useCallback((message, variant = 'info', duration = 3500) => {
    const id = nextId();
    setToasts((cur) => [...cur, { id, message, variant }]);
    if (duration > 0) {
      setTimeout(() => {
        setToasts((cur) => cur.filter((t) => t.id !== id));
      }, duration);
    }
    return id;
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((cur) => cur.filter((t) => t.id !== id));
  }, []);

  const confirm = useCallback((message, opts = {}) => {
    return new Promise((resolve) => {
      setModal({
        title: opts.title || 'Please confirm',
        message,
        confirmLabel: opts.confirmLabel || 'Confirm',
        cancelLabel: opts.cancelLabel || 'Cancel',
        danger: !!opts.danger,
        resolve,
      });
    });
  }, []);

  const handleConfirm = (result) => {
    if (modal?.resolve) modal.resolve(result);
    setModal(null);
  };

  // Escape key closes modal → treats as "cancel"
  useEffect(() => {
    if (!modal) return;
    const onKey = (e) => { if (e.key === 'Escape') handleConfirm(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal]);

  return (
    <UIContext.Provider value={{ toast, dismissToast, confirm }}>
      {children}
      {/* ── Toast stack ── */}
      <div className="gr-toast-stack" role="region" aria-live="polite" aria-label="Notifications">
        {toasts.map((t) => (
          <div key={t.id} className={`gr-toast gr-toast-${t.variant}`} role="status">
            <span className="gr-toast-msg">{t.message}</span>
            <button
              className="gr-toast-close"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              type="button"
            >×</button>
          </div>
        ))}
      </div>
      {/* ── Modal ── */}
      {modal && (
        <div
          className="gr-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gr-modal-title"
          onClick={() => handleConfirm(false)}
        >
          <div
            className={`gr-modal ${modal.danger ? 'gr-modal-danger' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="gr-modal-title" className="gr-modal-title">
              {modal.danger && (
                <span className="gr-modal-icon" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </span>
              )}
              {modal.title}
            </h2>
            <p className="gr-modal-message">{modal.message}</p>
            <div className="gr-modal-actions">
              <button
                type="button"
                className="gr-modal-btn gr-modal-cancel"
                onClick={() => handleConfirm(false)}
                autoFocus
              >
                {modal.cancelLabel}
              </button>
              <button
                type="button"
                className={`gr-modal-btn gr-modal-confirm ${modal.danger ? 'danger' : ''}`}
                onClick={() => handleConfirm(true)}
              >
                {modal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </UIContext.Provider>
  );
}
