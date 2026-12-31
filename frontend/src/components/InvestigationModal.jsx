import { useEffect, useRef, useState } from 'react';
import { useInvestigation } from './InvestigationContext';
import { useToast } from './ToastContext';
import { IconClose, IconPlus, IconEdit, IconTrash, IconFolder } from './Icons';
import './InvestigationModal.css';

export default function InvestigationModal({ open, initialMode = 'create', onClose }) {
  const dialogRef = useRef(null);
  const { notify } = useToast();
  const {
    investigations,
    activeInvestigationId,
    setActiveInvestigationId,
    createInvestigation,
    updateInvestigation,
    deleteInvestigation,
  } = useInvestigation();

  const [mode, setMode] = useState(initialMode); // 'create' | 'manage'
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [deletingTarget, setDeletingTarget] = useState(null);
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setMode(initialMode);
      setName('');
      setDescription('');
      setEditingId(null);
      setDeletingTarget(null);
      setDeleteFiles(false);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, initialMode]);

  async function handleCreate(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const created = await createInvestigation({
        name: name.trim(),
        description: description.trim(),
      });
      notify(`Created investigation "${created.name}".`, 'success');
      onClose();
    } catch (err) {
      notify(err.message || 'Failed to create investigation.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(id) {
    if (!editName.trim()) return;
    setBusy(true);
    try {
      await updateInvestigation(id, {
        name: editName.trim(),
        description: editDesc.trim(),
      });
      notify('Investigation updated.', 'success');
      setEditingId(null);
    } catch (err) {
      notify(err.message || 'Failed to update investigation.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingTarget) return;
    setBusy(true);
    try {
      await deleteInvestigation(deletingTarget.id, deleteFiles);
      notify(
        deleteFiles
          ? `Deleted "${deletingTarget.name}" and all its files.`
          : `Deleted "${deletingTarget.name}". Files moved to Unassigned.`,
        'success'
      );
      setDeletingTarget(null);
      setDeleteFiles(false);
    } catch (err) {
      notify(err.message || 'Failed to delete investigation.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="inv-dialog"
      aria-labelledby="inv-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) onClose();
      }}
    >
      <div className="inv-dialog-surface">
        <div className="inv-dialog-header">
          <div className="inv-dialog-title-row">
            <IconFolder size={16} />
            <h2 id="inv-dialog-title">Investigation Projects</h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={busy}
            aria-label="Close dialog"
          >
            <IconClose size={15} />
          </button>
        </div>

        <div className="inv-dialog-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'create'}
            className={`inv-tab ${mode === 'create' ? 'inv-tab-active' : ''}`}
            onClick={() => setMode('create')}
          >
            <IconPlus size={13} />
            <span>New Investigation</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manage'}
            className={`inv-tab ${mode === 'manage' ? 'inv-tab-active' : ''}`}
            onClick={() => setMode('manage')}
          >
            <span>Manage Projects ({investigations.length})</span>
          </button>
        </div>

        <div className="inv-dialog-body">
          {mode === 'create' ? (
            <form className="inv-form" onSubmit={handleCreate}>
              <div>
                <label className="field-label" htmlFor="new-inv-name">
                  Investigation Name
                </label>
                <input
                  id="new-inv-name"
                  type="text"
                  className="input"
                  placeholder="e.g. Hexi Pharma, Municipal Tenders 2026..."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div>
                <label className="field-label" htmlFor="new-inv-desc">
                  Scope / Notes (optional)
                </label>
                <textarea
                  id="new-inv-desc"
                  className="input inv-textarea"
                  rows={3}
                  placeholder="Brief case scope, timeframe, or lead focus..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="inv-dialog-actions">
                <button type="button" className="btn btn-sm" onClick={onClose} disabled={busy}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={busy || !name.trim()}
                >
                  <IconPlus size={13} />
                  <span>{busy ? 'Creating...' : 'Create & Switch'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="inv-manage-list">
              {investigations.length === 0 ? (
                <p className="muted" style={{ fontSize: '0.86rem' }}>
                  No investigation projects created yet.
                </p>
              ) : (
                investigations.map((inv) => {
                  const isEditing = editingId === inv.id;
                  const isDeleting = deletingTarget?.id === inv.id;
                  return (
                    <div key={inv.id} className="inv-manage-row">
                      {isEditing ? (
                        <div className="inv-edit-inline">
                          <input
                            type="text"
                            className="input"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            aria-label="Edit investigation name"
                          />
                          <input
                            type="text"
                            className="input"
                            placeholder="Description (optional)"
                            value={editDesc}
                            onChange={(e) => setEditDesc(e.target.value)}
                            aria-label="Edit investigation description"
                          />
                          <div className="flex items-center gap-8" style={{ justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setEditingId(null)}
                              disabled={busy}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn btn-accent btn-sm"
                              onClick={() => handleSaveEdit(inv.id)}
                              disabled={busy || !editName.trim()}
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : isDeleting ? (
                        <div className="inv-delete-confirm">
                          <p className="inv-delete-copy">
                            Delete <strong>{inv.name}</strong> ({inv.file_count} file{inv.file_count === 1 ? '' : 's'})?
                          </p>
                          <label className="inv-delete-check">
                            <input
                              type="checkbox"
                              checked={deleteFiles}
                              onChange={(e) => setDeleteFiles(e.target.checked)}
                            />
                            <span>Also permanently delete all files inside this project (storage, DB, Neo4j)</span>
                          </label>
                          <div className="flex items-center gap-8" style={{ justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                setDeletingTarget(null);
                                setDeleteFiles(false);
                              }}
                              disabled={busy}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={handleConfirmDelete}
                              disabled={busy}
                            >
                              {busy ? 'Deleting...' : deleteFiles ? 'Delete Project & Files' : 'Delete Project Only'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="inv-manage-info">
                            <div className="flex items-center gap-8">
                              <button
                                type="button"
                                className="inv-name-btn"
                                onClick={() => {
                                  setActiveInvestigationId(inv.id);
                                  onClose();
                                }}
                              >
                                {inv.name}
                              </button>
                              {activeInvestigationId === inv.id && (
                                <span className="inv-active-tag mono">ACTIVE</span>
                              )}
                              <span className="mono muted" style={{ fontSize: '0.74rem' }}>
                                {inv.file_count} FILE{inv.file_count === 1 ? '' : 'S'}
                              </span>
                            </div>
                            {inv.description && (
                              <p className="inv-manage-desc">{inv.description}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-6">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="Rename or edit"
                              onClick={() => {
                                setEditingId(inv.id);
                                setEditName(inv.name);
                                setEditDesc(inv.description || '');
                              }}
                            >
                              <IconEdit size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="Delete project"
                              onClick={() => {
                                setDeletingTarget(inv);
                                setDeleteFiles(false);
                              }}
                            >
                              <IconTrash size={13} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
