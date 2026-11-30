export default function Sidebar({ conversations, onSwitchConversation, onNewChat, onDeleteConversation, onShowHelp, onShowRepository, repositoryCount = 0, activeView }) {
  return (
    <div className="sidebar">
      <div className="sidebar-logo">mem<span>/</span>map</div>

      <div className="nav-item" onClick={onNewChat} style={{ cursor: "pointer" }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/></svg>
        New chat
      </div>

      <div className={`nav-item ${activeView === "repository" ? "active" : ""}`} onClick={onShowRepository} style={{ cursor: "pointer" }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
        Knowledge base
        {repositoryCount > 0 && <span className="nav-count">{repositoryCount}</span>}
      </div>

      <div className="nav-item" onClick={onShowHelp} style={{ cursor: "pointer" }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/></svg>
        How it works
      </div>

      <div className="sidebar-divider" />
      <div className="sidebar-section">Conversations</div>
      {conversations.map((c) => (
        <div
          key={c.id}
          className={`conv-item ${c.active ? "active" : ""}`}
          onClick={() => onSwitchConversation(c.id)}
          title={c.title}
        >
          <div className="conv-dot" />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{c.title}</span>
          <button
            type="button"
            className="conv-delete"
            title="Delete chat"
            onClick={(e) => { e.stopPropagation(); onDeleteConversation(c.id); }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      ))}

      <div className="sidebar-spacer" />
      <div className="user-row">
        <div className="user-avatar">AJ</div>
        <div>
          <div className="user-name">Akhilesh J</div>
          <div className="user-sub">Settings</div>
        </div>
      </div>
    </div>
  );
}
