import { useEffect, useId, useRef, useState } from 'react';
import { IconAlert, IconClose } from './Icons';
import './ConfirmDialog.css';

/**
 * Native <dialog> modal confirmation.
 * Follows Modern Web Guidance: showModal(), no redundant role="dialog"/aria-modal,
 * autofocus on the safe Cancel action, overscroll containment on dialog + backdrop.
 */
export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  confirmPhrase = '',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);
  const cancelBtnRef = useRef(null);
  const titleId = useId();
  const phraseId = useId();
  const [typed, setTyped] = useState('');

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (open) {
      setTyped('');
      if (!el.open) {
        el.showModal();
        cancelBtnRef.current?.focus();
      }
    } else if (el.open) {
      el.close();
    }
  }, [open]);

  function handleDialogCancel(e) {
    e.preventDefault();
    if (!busy) onCancel();
  }

  const phraseMatches = !confirmPhrase || typed === confirmPhrase;

  return (
    <dialog
      ref={dialogRef}
      className={`confirm-dialog ${destructive ? 'confirm-dialog-danger' : ''}`}
      aria-labelledby={titleId}
      onCancel={handleDialogCancel}
    >
      <div className="confirm-dialog-header">
        <h2 id={titleId} className="confirm-dialog-title">
          {destructive && <IconAlert size={18} />}
          <span>{title}</span>
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onCancel}
          disabled={busy}
          aria-label="Close dialog"
        >
          <IconClose size={16} />
        </button>
      </div>

      <div className="confirm-dialog-body">
        <p className="confirm-dialog-desc">{description}</p>
        {confirmPhrase && (
          <div className="confirm-phrase-block">
            <label htmlFor={phraseId} className="field-label">
              Type <code className="mono">{confirmPhrase}</code> to confirm
            </label>
            <input
              id={phraseId}
              type="text"
              className="input mono"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={confirmPhrase}
              autoComplete="off"
              disabled={busy}
            />
          </div>
        )}
      </div>

      <div className="confirm-dialog-footer">
        <button
          ref={cancelBtnRef}
          type="button"
          className="btn"
          onClick={onCancel}
          disabled={busy}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn ${destructive ? 'btn-primary' : 'btn-accent'}`}
          onClick={onConfirm}
          disabled={busy || !phraseMatches}
        >
          {busy ? 'Working...' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
