import Markdown from "./Markdown.jsx";
import { useEffect, useRef, useState } from "react";
import ForkedThreadCard from "./ForkedThreadCard";

function Sources({ sources }) {
  const [open, setOpen] = useState(false);
  const host = (u, t) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return t; } };
  return (
    <div className="msg-sources">
      <button type="button" className="memory-used-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>Sources · {sources.length}</span>
        <span className="memory-used-toggle">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="msg-sources-list">
          {sources.map((src, j) => (
            <a key={j} href={src.url} target="_blank" rel="noopener noreferrer" className="source-chip" title={src.title}>
              <span className="source-n">{j + 1}</span>{host(src.url, src.title)}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function MemoryUsed({ memory }) {
  const [open, setOpen] = useState(false);
  const n = memory.themes.length;
  return (
    <div className="memory-used">
      <button type="button" className="memory-used-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>Memory used · {n} {n === 1 ? "theme" : "themes"}</span>
        <span className="memory-used-toggle">{open ? "▴" : "▾"}</span>
      </button>
      {open && <div className="memory-used-body">{memory.text}</div>}
    </div>
  );
}

export default function ChatArea({ messages, isLoading, input, setInput, onSend, forkContext, liveThemes, onExpandThemes, onAddThemes, onRemoveForkContext, onShowHelp, pendingDocs = [], onAddFiles, onRemoveDoc, docError, docBusy, chatDocs = [], webSearch, onToggleSearch, onStop, onRegenerate, onEditLast }) {
  const [copiedIdx, setCopiedIdx] = useState(-1);
  function copyMsg(i, text) {
    const done = () => { setCopiedIdx(i); setTimeout(() => setCopiedIdx((c) => (c === i ? -1 : c)), 1400); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done).catch(() => {});
    else {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch {}
      ta.remove();
    }
  }
  const lastUserIdx = (() => { for (let k = messages.length - 1; k >= 0; k--) if (messages[k].role === "user") return k; return -1; })();
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  // Dictation: the browser's built-in speech-to-text (free, no key). Not available in every browser.
  const SpeechRec = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState("");
  const recRef = useRef(null);
  const fileRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const baseRef = useRef("");

  function toggleDictation() {
    if (!SpeechRec) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    setMicError("");
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language && navigator.language.startsWith("en") ? navigator.language : "en-IN";
    baseRef.current = input && !/\s$/.test(input) ? input + " " : input || "";
    rec.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      setInput(baseRef.current + text.trimStart());
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setMicError("Microphone access is blocked. Allow it in the browser's site settings.");
      else if (e.error !== "no-speech" && e.error !== "aborted") setMicError("Dictation stopped unexpectedly. Try again.");
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch {
      setMicError("Could not start dictation.");
    }
  }

  useEffect(() => () => recRef.current?.abort?.(), []);

  // Sending ends dictation, so late speech results can't put text back in the box
  const canSend = (input.trim() || pendingDocs.length > 0) && !isLoading && !docBusy;
  function onDrop(e) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer?.files?.length) onAddFiles?.(e.dataTransfer.files);
  }

  function send() {
    if (!canSend) return;
    if (recRef.current) {
      recRef.current.abort();
      recRef.current = null;
      setListening(false);
    }
    onSend();
  }

  // keep the box sized to dictated text too
  useEffect(() => {
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = "auto";
      ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
    }
  }, [input]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

    function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      send();
    }
  }

  function handleInput(e) {
    setInput(e.target.value);
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = "auto";
      ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
    }
  }

  return (
    <div className="chat-area">
      <div className="messages">
        <ForkedThreadCard
          forkContext={forkContext}
          liveThemes={liveThemes || []}
          onExpandThemes={onExpandThemes}
          onAddThemes={onAddThemes}
          onRemoveContext={onRemoveForkContext}
        />

        {messages.length === 0 && !isLoading && (
          <div className="empty-state">
            <div className="empty-state-title">mem/map</div>
            <div className="empty-state-sub">Start a conversation. Themes will surface automatically.</div>
            <button type="button" className="help-link" onClick={onShowHelp}>How it works</button>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`message ${msg.role}`}>
            <div className="message-role">{msg.role === "user" ? "you" : "assistant"}</div>
            {msg.attachments?.length > 0 && (
              <div className="msg-attachments">
                {msg.attachments.map((a, j) => (
                  <span key={j} className="doc-chip static" title={a.truncated ? "Only the first part of this document was read" : undefined}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>
                    {a.name}{a.truncated ? (a.pages && a.pagesRead ? ` · first ${a.pagesRead} of ${a.pages} pages` : " · first part") : ""}
                  </span>
                ))}
              </div>
            )}
            <div className="message-bubble"><Markdown text={msg.content} /></div>
            {msg.sources?.length > 0 && <Sources sources={msg.sources} />}
            {msg.searchNote && (
              <div className="msg-search-note">
                {msg.searchNote === "not_configured" ? "Web search isn't set up on this server, so this answer didn't use it." : "Web search didn't return results this time, so this answer didn't use it."}
              </div>
            )}
            {msg.memory && <MemoryUsed memory={msg.memory} />}
            {!isLoading && msg.content && (
              <div className="msg-actions">
                <button type="button" className="msg-action" onClick={() => copyMsg(i, msg.content)} aria-label="Copy message" title="Copy">
                  {copiedIdx === i ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7"/></svg> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>}<span>{copiedIdx === i ? "Copied" : "Copy"}</span>
                </button>
                {msg.role === "assistant" && i === messages.length - 1 && onRegenerate && (
                  <button type="button" className="msg-action" onClick={onRegenerate} aria-label="Regenerate reply" title="Regenerate">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 0 0-14.5-4.5M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5M20 20v-4h-4"/></svg><span>Regenerate</span>
                  </button>
                )}
                {msg.role === "user" && i === lastUserIdx && onEditLast && (
                  <button type="button" className="msg-action" onClick={onEditLast} aria-label="Edit message" title="Edit and resend">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg><span>Edit</span>
                  </button>
                )}
              </div>
            )}
            {msg.stats && (
              <div className="message-stats">
                {msg.stats.first != null ? `first word ${msg.stats.first.toFixed(1)}s · ` : ""}
                {msg.stats.total.toFixed(1)}s total · {msg.stats.tps.toFixed(0)} tok/s
              </div>
            )}
          </div>
        ))}

        {isLoading && messages[messages.length - 1]?.role !== "assistant" && (
          <div className="message assistant">
            <div className="message-role">assistant</div>
            <div className="typing-indicator">
              <div className="typing-dot" />
              <div className="typing-dot" />
              <div className="typing-dot" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      <div className="input-area">
        <div className={`input-box ${dragOver ? "drag-over" : ""}`} onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}>
          {(pendingDocs.length > 0 || docBusy || docError) && (
            <div className="doc-row">
              {pendingDocs.map((d, j) => (
                <span key={d.name} className="doc-chip">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>
                  {d.name}
                  {d.truncated ? (d.pages && d.pagesRead ? ` · first ${d.pagesRead} of ${d.pages} pages` : " · first part") : ""}
                  <button type="button" onClick={() => onRemoveDoc?.(j)} aria-label={`Remove ${d.name}`}>×</button>
                </span>
              ))}
              {docBusy && <span className="doc-status">Reading document…</span>}
              {docError && <span className="doc-error">{docError}</span>}
            </div>
          )}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            placeholder={pendingDocs.length ? "Ask something about the document, or just send to get a summary..." : "Write a message..."}
            rows={1}
          />
          <div className="input-footer">
            {micError && <span className="mic-error">{micError}</span>}
            <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md,.markdown,text/plain,application/pdf" multiple hidden onChange={(e) => { onAddFiles?.(e.target.files); e.target.value = ""; }} />
            <button type="button" className="mic-btn" onClick={() => fileRef.current?.click()} title="Attach a document (PDF, DOCX, TXT, MD)" aria-label="Attach a document">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7-7l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l8-8"/></svg>
            </button>
            {onToggleSearch && (
              <button type="button" className={`mic-btn web-btn ${webSearch ? "on" : ""}`} onClick={onToggleSearch} title={webSearch ? "Automatic web search is on: used when a question needs current information. Click to turn off." : "Web search is off. Click to let it search when a question needs current information."} aria-pressed={webSearch} aria-label="Toggle web search">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
              </button>
            )}
            {SpeechRec && (
              <button
                type="button"
                className={`mic-btn ${listening ? "listening" : ""}`}
                onClick={toggleDictation}
                title={listening ? "Stop dictation" : "Dictate"}
                aria-label={listening ? "Stop dictation" : "Start dictation"}
                aria-pressed={listening}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              </button>
            )}
            {isLoading && onStop ? (
              <button type="button" className="send-btn stop-btn" onClick={onStop} aria-label="Stop generating" title="Stop">
                <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
              </button>
            ) : (
              <button className="send-btn" onClick={send} disabled={!canSend}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>
                </svg>
              </button>
            )}
          </div>
        </div>
        <div className="input-hint">Enter to send · Shift+Enter for new line{chatDocs.length > 0 ? ` · Using ${chatDocs.map((d) => d.name).join(", ")}` : ""}</div>
      </div>
    </div>
  );
}
