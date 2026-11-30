export default function InjectModal({ theme, onConfirm, onClose }) {
  if (!theme) return null;

  const bullets = [
    theme.intent,
    theme.impliedNeed,
    ...(theme.actionsTaken || []),
  ].filter(Boolean);

  const visibleBullets = bullets.slice(0, 4);
  const moreCount = bullets.length - visibleBullets.length;

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal inject-modal">
        <div className="modal-header">
          <div className="fork-modal-title">Inject theme</div>
          <button className="panel-close-btn" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        </div>

        <div className="modal-body">
          <div className="fork-modal-subtitle">
            Injecting this theme will add its context into your current conversation. Replies from here on will build on this enriched context.
          </div>

          <div
            className="inject-theme-pill"
            style={{ background: theme.color.bg, color: theme.color.text, borderColor: theme.color.border }}
          >
            {theme.name}
          </div>

          {visibleBullets.length > 0 && (
            <ul className="theme-bullets inject-preview-bullets">
              {visibleBullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          )}

          {moreCount > 0 && <div className="inject-more-chip">+{moreCount} more</div>}
        </div>

        <div className="modal-footer">
          <button
            className="btn-confirm-pill"
            style={{ background: theme.color.text }}
            onClick={() => onConfirm([theme.id])}
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}
