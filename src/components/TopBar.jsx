const ThemesIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
    <g transform="translate(24,0) scale(-1,1)">
      <rect x="3" y="4" width="6" height="6" rx="1.5"/>
      <rect x="3" y="14" width="6" height="6" rx="1.5"/>
      <path d="M9 7h4l4 4M9 17h4l4-4"/>
      <circle cx="19" cy="12" r="2.5"/>
    </g>
  </svg>
);

export default function TopBar({ onMenu, title, view, onShowChat, onViewThemes, onShowRepository, isDetecting, lastDetectSecs, themeCount, repositoryCount }) {
  const tabs = [
    { id: "themes", label: "Themes", icon: <ThemesIcon />, onClick: onViewThemes, count: themeCount, busy: isDetecting },
  ];

  return (
    <div className="topbar">
      <button type="button" className="menu-btn" onClick={onMenu} aria-label="Open menu">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
      </button>
      <div className="topbar-title">{title}</div>
      <div className="topbar-actions">
        <div className="view-tabs" role="tablist" aria-label="View">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={view === t.id}
              className={`view-tab view-tab-${t.id} ${view === t.id ? "active" : ""}`}
              onClick={t.onClick}
              title={t.busy ? "Detecting themes..." : lastDetectSecs != null && t.id === "themes" ? `${t.label} · last detection took ${lastDetectSecs.toFixed(1)}s` : t.label}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.busy ? (
                <span className="view-tab-dot" />
              ) : t.count > 0 ? (
                <span className="view-tab-count">{t.count}</span>
              ) : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
