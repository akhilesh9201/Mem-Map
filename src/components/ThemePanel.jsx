import { useEffect, useRef, useState } from "react";

const SHOW_ENTITY_PILLS = false; // undecided feature, flip to true to re-enable

const ThemesBadgeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
    <g transform="translate(24,0) scale(-1,1)">
      <rect x="3" y="4" width="6" height="6" rx="1.5"/>
      <rect x="3" y="14" width="6" height="6" rx="1.5"/>
      <path d="M9 7h4l4 4M9 17h4l4-4"/>
      <circle cx="19" cy="12" r="2.5"/>
    </g>
  </svg>
);

const RepoBadgeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <ellipse cx="12" cy="5" rx="9" ry="3"/>
    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/>
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
  </svg>
);

function getOutgoingLinks(theme, themes) {
  return (theme.relationships || [])
    .map((r) => ({ ...r, otherTheme: themes.find((t) => t.id === r.targetThemeId) }))
    .filter((r) => r.otherTheme);
}

function getBacklinks(theme, themes) {
  const links = [];
  themes.forEach((t) => {
    if (t.id === theme.id) return;
    (t.relationships || []).forEach((r) => {
      if (r.targetThemeId === theme.id) links.push({ ...r, otherTheme: t });
    });
  });
  return links;
}

export default function ThemePanel({ themes, isDetecting, isRepository, onClose, onRefresh, onFork, onInject, onDelete }) {
  const [openId, setOpenId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [highlightId, setHighlightId] = useState(null);
  const cardRefs = useRef({});
  const highlightTimeoutRef = useRef(null);

  function toggle(id) {
    setOpenId((prev) => (prev === id ? null : id));
  }

  function scrollToTheme(id) {
    setOpenId(id);
    const el = cardRefs.current[id];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(id);
    clearTimeout(highlightTimeoutRef.current);
    highlightTimeoutRef.current = setTimeout(() => setHighlightId(null), 1500);
  }

  const [query, setQuery] = useState("");
  useEffect(() => { setQuery(""); }, [isRepository]);
  const q = query.trim().toLowerCase();
  const haystack = (t) => [t.name, t.description, JSON.stringify(t.intent || ""), JSON.stringify(t.impliedNeed || ""), JSON.stringify(t.actionsTaken || "")].join(" ").toLowerCase();
  const visible = q ? themes.filter((t) => haystack(t).includes(q)) : themes;

  return (
    <div className={`theme-panel ${isRepository ? "panel-repo" : "panel-themes"}`}>
      <div className="panel-resize-handle" />
      <div className="theme-panel-header">
        <div className="panel-head-main">
          <div className="panel-badge">{isRepository ? <RepoBadgeIcon /> : <ThemesBadgeIcon />}</div>
          <div>
            <div className="theme-panel-title">{isRepository ? "Knowledge repository" : "Themes mapped"}</div>
            <div className="theme-panel-subtitle">
              {isRepository
                ? `${themes.length} theme${themes.length === 1 ? "" : "s"} across all conversations`
                : `${themes.length} theme${themes.length === 1 ? "" : "s"} in this chat`}
            </div>
            <span className="panel-scope">{isRepository ? "All chats" : "This chat"}</span>
          </div>
        </div>
        <button className="panel-close-btn" onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M18 6L6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>

      {themes.length > 0 && (
        <div className="theme-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={isRepository ? "Search knowledge base" : "Search themes"} aria-label={isRepository ? "Search knowledge base" : "Search themes in this chat"} />
          {query && <button type="button" className="theme-search-clear" onClick={() => setQuery("")} aria-label="Clear search">×</button>}
        </div>
      )}

      <div className="theme-list">
        {isDetecting && (
          <div className="detecting-state">
            <div className="detecting-spinner" />
            <div className="detecting-label">Detecting themes...</div>
          </div>
        )}

        {!isDetecting && themes.length === 0 && (
          <div className="empty-themes">
            <p>{isRepository ? "No themes yet. Start chatting to build your knowledge base." : "No themes yet. Themes appear once you share something about your situation, goals or plans, and update as you chat."}</p>
          </div>
        )}

        {!isDetecting && q && visible.length === 0 && themes.length > 0 && (
          <div className="empty-themes"><p>No themes match “{query.trim()}”.</p></div>
        )}

        {!isDetecting && visible.map((theme) => {
          const isOpen = openId === theme.id;
          const outgoingLinks = isOpen ? getOutgoingLinks(theme, themes) : [];
          const backlinks = isOpen ? getBacklinks(theme, themes) : [];
          return (
            <div
              key={theme.id}
              ref={(el) => (cardRefs.current[theme.id] = el)}
              className={`theme-card ${isOpen ? "is-open" : ""} ${highlightId === theme.id ? "is-highlighted" : ""}`}
              style={{ background: theme.color.bg }}
            >
              <div className="theme-card-header" onClick={() => toggle(theme.id)}>
                <div className="theme-card-title-row">
                  <div className="theme-card-name" style={{ color: theme.color.text }}>{theme.name}</div>
                  <div className="theme-chevron">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      {isOpen ? <path d="M18 15l-6-6-6 6"/> : <path d="M6 9l6 6 6-6"/>}
                    </svg>
                  </div>
                </div>
              </div>

              <div className={isOpen ? "theme-card-scroll" : "theme-card-body"}>
                <div className="theme-card-sub">{theme.description}</div>

                {SHOW_ENTITY_PILLS && theme.entities && theme.entities.length > 0 && (
                  <div className="theme-entity-pills">
                    {theme.entities.slice(0, 6).map((e, i) => (
                      <span
                        key={i}
                        className="entity-pill"
                        style={{ color: theme.color.text, borderColor: theme.color.border }}
                      >
                        {e}
                      </span>
                    ))}
                  </div>
                )}

                <div className="theme-msg-count">{theme.recurrence || 0} msgs</div>

                {isOpen && (
                  <div className="theme-card-bullets-group">
                    {theme.intent && <ul className="theme-bullets"><li>{theme.intent}</li></ul>}
                    {theme.impliedNeed && <ul className="theme-bullets"><li>{theme.impliedNeed}</li></ul>}
                    {theme.actionsTaken && theme.actionsTaken.map((a, i) => (
                      <ul key={i} className="theme-bullets"><li>{a}</li></ul>
                    ))}
                  </div>
                )}

                {isOpen && (outgoingLinks.length > 0 || backlinks.length > 0) && (
                  <div className="theme-connected-group">
                    <div className="theme-connected-heading">Connected themes</div>
                    <div className="theme-connected-chips">
                      {outgoingLinks.map((r, i) => (
                        <button
                          key={`out-${i}`}
                          type="button"
                          className="connected-chip"
                          title={`${r.otherTheme.name} — ${r.type}${r.reason ? `\n${r.reason}` : ""}`}
                          onClick={(e) => { e.stopPropagation(); scrollToTheme(r.otherTheme.id); }}
                        >
                          {r.otherTheme.name} · {r.type}
                        </button>
                      ))}
                      {backlinks.map((r, i) => (
                        <button
                          key={`back-${i}`}
                          type="button"
                          className="connected-chip connected-chip-backlink"
                          title={`Referenced by ${r.otherTheme.name} — ${r.type}${r.reason ? `\n${r.reason}` : ""}`}
                          onClick={(e) => { e.stopPropagation(); scrollToTheme(r.otherTheme.id); }}
                        >
                          referenced by: {r.otherTheme.name} ({r.type})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {isOpen && (
                <div className="theme-card-actions">
                  <button className="btn-fork" style={{ background: theme.color.text }} onClick={() => onFork(theme.id)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M7 3v10a4 4 0 004 4h6M17 21l4-4-4-4"/>
                    </svg>
                    Fork
                  </button>
                  <button className="btn-inject" style={{ borderColor: theme.color.text, color: theme.color.text }} onClick={() => onInject(theme.id)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
                    Inject
                  </button>
                  {onDelete && (
                    <button
                      type="button"
                      className={`btn-delete-theme ${confirmDeleteId === theme.id ? "confirm" : ""}`}
                      title={confirmDeleteId === theme.id ? "Click again to delete this theme" : isRepository ? "Delete this theme from the Knowledge base" : "Remove this theme from this chat (the Knowledge base keeps it)"}
                      aria-label="Delete theme"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirmDeleteId === theme.id) {
                          setConfirmDeleteId(null);
                          onDelete(theme.id);
                        } else {
                          setConfirmDeleteId(theme.id);
                        }
                      }}
                      onBlur={() => setConfirmDeleteId((cur) => (cur === theme.id ? null : cur))}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>
                      {confirmDeleteId === theme.id && <span>Delete?</span>}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!isDetecting && !isRepository && (
        <div className="theme-panel-footer">
          <button className="btn-refresh" onClick={onRefresh}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M23 4v6h-6M1 20v-6h6"/>
              <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/>
            </svg>
            Refresh themes
          </button>
        </div>
      )}
    </div>
  );
}
