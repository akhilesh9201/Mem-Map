export default function ForkModal({ themes, selectedThemes, setSelectedThemes, onConfirm, onClose }) {
  const primaryId = selectedThemes[0];
  const primary = themes.find((t) => t.id === primaryId);
  const extraCount = selectedThemes.length - 1;

  function toggle(id) {
    if (id === primaryId) return;
    setSelectedThemes((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  }

  if (!primary) return null;

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal fork-modal">
        <div className="modal-header">
          <div className="fork-modal-title-row">
            <div className="fork-modal-title">Fork this theme</div>
            <div className="fork-modal-badge">{extraCount}</div>
          </div>
          <button className="panel-close-btn" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        </div>

        <div className="modal-body">
          <div className="fork-modal-subtitle">
            Carry this theme into a new conversation, starting fresh with just this context.
          </div>

          <div className="fork-primary-card" style={{ borderLeftColor: primary.color.dot }}>
            <div className="fork-primary-info">
              <div className="fork-primary-name">{primary.name}</div>
              <div className="fork-primary-sub">{primary.description}</div>
            </div>
            <div className="fork-primary-count">{primary.recurrence || 0} msgs</div>
          </div>

          <div className="fork-add-more-heading">Add more themes</div>
          <div className="fork-add-more-sub">
            Pull in related themes to combine into the same forked thread.
          </div>

          <div className="fork-theme-list">
            {themes.filter((theme) => theme.id !== primaryId).map((theme) => (
              <div
                key={theme.id}
                className={`fork-theme-item ${selectedThemes.includes(theme.id) ? "selected" : ""}`}
                onClick={() => toggle(theme.id)}
              >
                <div className="fork-theme-checkbox">
                  {selectedThemes.includes(theme.id) && (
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
          <button className="btn-confirm-pill" onClick={() => onConfirm(selectedThemes)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M7 3v10a4 4 0 004 4h6M17 21l4-4-4-4"/>
            </svg>
            Fork to new chat
          </button>
        </div>
      </div>
    </div>
  );
}
