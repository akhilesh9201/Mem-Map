import { useState } from "react";

export default function ForkedThreadCard({ forkContext, liveThemes, onExpandThemes, onAddThemes, onRemoveContext }) {
  const [expanded, setExpanded] = useState(false);

  if (!forkContext) return null;

  const { sourceThemes, description, contextText } = forkContext;

  return (
    <div className="forked-card">
      <div className="forked-card-header">
        <div className="forked-card-title">{sourceThemes.map((t) => t.name).join(" + ")}</div>
        <div className="forked-card-badge">Forked thread</div>
      </div>

      <div className="forked-card-description">{description}</div>

      <div className="forked-card-pills">
        {sourceThemes.map((theme) => {
          const isStale = !liveThemes.some((t) => t.id === theme.id);
          return (
            <button
              key={theme.id}
              type="button"
              className="forked-theme-pill"
              style={{ background: theme.color.bg, color: theme.color.text, borderColor: theme.color.border }}
              title={isStale ? `${theme.name} — no longer in your themes list` : theme.name}
              onClick={onExpandThemes}
            >
              <span className="forked-theme-dot" style={{ background: theme.color.dot }} />
              {theme.name}
              {isStale && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="forked-theme-warning">
                  <path d="M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
                </svg>
              )}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="forked-theme-link">
                <path d="M7 17L17 7M7 7h10v10"/>
              </svg>
            </button>
          );
        })}
      </div>

      {expanded && (
        <div className="forked-card-expanded">
          {sourceThemes.map((theme) => {
            const live = liveThemes.find((t) => t.id === theme.id);
            return (
              <div key={theme.id} className="forked-expanded-row">
                <span className="forked-theme-dot" style={{ background: theme.color.dot }} />
                <div className="forked-expanded-info">
                  <div className="forked-expanded-name">{theme.name}</div>
                  <div className="forked-expanded-desc">{live?.description || "No longer available in your themes list."}</div>
                </div>
                {live && <div className="forked-expanded-count">{live.recurrence || 0} msgs</div>}
              </div>
            );
          })}
        </div>
      )}

      {expanded && (
        <div className="forked-context-box">
          <div className="forked-context-label">Sent to the model with every message</div>
          <pre>{contextText || "No context saved. Re-fork these themes to attach it."}</pre>
        </div>
      )}

      <div className="forked-card-divider" />

      <div className="forked-card-actions">
        <button type="button" className="forked-action-btn" onClick={() => setExpanded((v) => !v)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 7l4-4 4 4M8 17l4 4 4-4"/></svg>
          {expanded ? "Hide details" : "Expand details"}
        </button>
        <button type="button" className="forked-action-btn" onClick={onAddThemes}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
          Add themes
        </button>
        <button type="button" className="forked-action-btn forked-action-remove" onClick={onRemoveContext}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          Remove context
        </button>
      </div>
    </div>
  );
}
