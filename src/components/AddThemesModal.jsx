import { useState } from "react";

export default function AddThemesModal({ themes, initialSelected, onConfirm, onClose }) {
  const [selected, setSelected] = useState(new Set(initialSelected));

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal fork-modal">
        <div className="modal-header">
          <div className="fork-modal-title">Add themes</div>
          <button className="panel-close-btn" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        </div>

        <div className="modal-body">
          <div className="fork-modal-subtitle">Choose which themes should be part of this forked thread.</div>

          <div className="fork-theme-list">
            {themes.map((theme) => (
              <div
                key={theme.id}
                className={`fork-theme-item ${selected.has(theme.id) ? "selected" : ""}`}
                onClick={() => toggle(theme.id)}
              >
                <div className="fork-theme-checkbox">
                  {selected.has(theme.id) && (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <path d="M20 6L9 17l-5-5"/>
                    </svg>
                  )}
                </div>
                <div className="fork-theme-bar" style={{ background: theme.color.dot }} />
                <div className="fork-theme-info">
                  <div className="fork-theme-name">{theme.name}</div>
                  <div className="fork-theme-sub">{theme.description}</div>
                </div>
                <div className="fork-theme-count">{theme.recurrence || 0} msgs</div>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn-cancel-pill" onClick={onClose}>Cancel</button>
          <button className="btn-confirm-pill" onClick={() => onConfirm([...selected])} disabled={selected.size === 0}>
            Save themes
          </button>
        </div>
      </div>
    </div>
  );
}
