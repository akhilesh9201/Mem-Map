import { useState, useEffect, useRef } from "react";
import Sidebar from "./components/Sidebar";
import TopBar from "./components/TopBar";
import ChatArea from "./components/ChatArea";
import ThemePanel from "./components/ThemePanel";
import ForkModal from "./components/ForkModal";
import WelcomeModal from "./components/WelcomeModal";
import InjectModal from "./components/InjectModal";
import AddThemesModal from "./components/AddThemesModal";
import "./App.css";

// Local dev (npm run dev) talks to Ollama; the deployed build talks to /api/chat (Gemini, with Groq as fallback).
import { parseDocument, MAX_TOTAL_DOC_CHARS } from "./lib/parseDocument.js";

const IS_LOCAL = import.meta.env.DEV;
const detectFailedRef = { current: {} };
const CHAT_MODEL = IS_LOCAL ? "qwen2.5:7b-instruct-q4_K_M" : "chat"; // same model as themes, so Ollama keeps just one loaded
const THEME_MODEL = IS_LOCAL ? "qwen2.5:7b-instruct-q4_K_M" : "theme";
const OLLAMA_URL = IS_LOCAL ? "/ollama/api/chat" : "/api/chat"; // dev: Vite proxies /ollama to local Ollama
const THEME_DETECT_FIRST = 1; // first run after the first completed exchange
const THEME_DETECT_EVERY = 2; // then after every 2nd message you send

function renderThemeSummary(theme) {
  const parts = [];
  if (theme.intent) parts.push(`Intent: ${theme.intent}`);
  if (theme.sentiment) parts.push(`Sentiment: ${theme.sentiment}`);
  if (theme.entities?.length) parts.push(`Involves: ${theme.entities.join(", ")}`);
  if (theme.actionsTaken?.length) parts.push(`Already done: ${theme.actionsTaken.join(", ")}`);
  if (theme.impliedNeed) parts.push(`Needs: ${theme.impliedNeed}`);
  return parts.join(". ");
}

const CHAT_SYSTEM_PROMPT =
  "You are a helpful assistant. Be concise and conversational: aim for under 180 words, use short paragraphs or a brief list, and only use tables, headings or emoji if the user asks for that. Ask at most one clarifying question.";

function withForkContext(msgs, contextText) {
  // Keep requests small: only the recent turns, and older long replies are shortened
  const recent = msgs.slice(-10);
  const out = recent.map((m, i) => {
    const isLast = i === recent.length - 1;
    const content = m.role === "assistant" && !isLast && m.content.length > 700 ? m.content.slice(0, 700) + "…" : m.content;
    return { role: m.role, content };
  });
  if (contextText && out.length) {
    const last = out[out.length - 1];
    last.content =
      "Context from my earlier conversations. These are topics I discussed or asked about, and facts I shared about my situation. Do not assume I have professional experience in a topic just because I discussed it. Use this context wherever it is relevant to my question, and do not ask me for anything already covered here:\n" +
      contextText +
      "\n\nMy question: " +
      last.content;
  }
  return [{ role: "system", content: CHAT_SYSTEM_PROMPT }, ...out];
}

// Documents the person attached to this chat are sent with every question, so follow-ups work.
function withDocs(msgs, docs) {
  if (!docs?.length || !msgs.length) return msgs;
  let budget = MAX_TOTAL_DOC_CHARS;
  const parts = [];
  for (const d of docs) {
    if (budget <= 0) break;
    const t = d.text.slice(0, budget);
    budget -= t.length;
    parts.push(`--- Document: ${d.name} ---\n${t}`);
  }
  const out = msgs.map((m) => ({ ...m }));
  const last = out[out.length - 1];
  last.content =
    "Reference material: I attached the document(s) below. Use them only when my question is about them or clearly relates to them, and then point to the relevant part. If my question is about something else, ignore the documents completely and answer it as you normally would. Do not say that the documents lack the answer, and do not mention them unless they are relevant.\n\n" +
    parts.join("\n\n") +
    "\n\n--- End of documents ---\n\nMy question: " +
    last.content;
  return out;
}

function buildMetadataPayload(theme) {
  return {
    theme_id: theme.id,
    name: theme.name,
    v: theme.version || 1,
    last_updated: new Date().toISOString(),
    attrs: {
      intent: theme.intent || "",
      sentiment: theme.sentiment || "neutral",
      entities: theme.entities || [],
      temporality: theme.temporality || "ongoing",
      recurrence: theme.recurrence || 0,
      actions: theme.actionsTaken || [],
      needs: theme.impliedNeed || "",
    },
    relationships: (theme.relationships || []).map((r) => ({
      targetThemeId: r.targetThemeId,
      type: r.type,
      reason: r.reason,
      strength: r.strength,
    })),
  };
}

const RELATIONSHIP_TYPES = new Set(["supports", "contradicts", "causes", "precedes", "duplicates", "references"]);
const SENTIMENTS = new Set(["frustrated", "excited", "neutral", "anxious", "confident"]);

function dedupeRelationships(rels) {
  const seen = new Map();
  for (const r of rels) {
    const key = `${r.targetThemeId}`;
    const prev = seen.get(key);
    if (!prev || r.strength > prev.strength) seen.set(key, r);
  }
  return [...seen.values()];
}

const INITIAL_CONVERSATIONS = [
  { id: 1, title: "New chat", active: true },
];

// ---- Local persistence (browser localStorage, no server) ----
// Bump the version if the saved data shape changes; old data is then ignored, not crashed on.
const STORAGE_KEY = "memmap:v1";
const DOCS_KEY = "memmap:docs:v1"; // document text lives apart, so a big PDF can never stop chats and themes from saving

// Debounced writer. Core data (chats, themes, knowledge base) is always saved first; documents are best-effort.
function persist(s) {
  const { docsByConv, ...core } = s;
  let ok = true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, ...core }));
  } catch {
    // storage full: retry without the bulky per-message extras so themes and memory are never lost
    try {
      const slim = Object.fromEntries(Object.entries(core.messagesByConv || {}).map(([k, v]) => [k, (v || []).map(({ stats, memory, ...m }) => m)]));
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, ...core, messagesByConv: slim }));
    } catch { ok = false; }
  }
  try {
    localStorage.setItem(DOCS_KEY, JSON.stringify(docsByConv || {}));
  } catch {
    try { localStorage.removeItem(DOCS_KEY); } catch {}
  }
  return ok;
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || d.v !== 1 || !Array.isArray(d.conversations) || d.conversations.length === 0) return null;
    // make sure exactly one conversation is active
    const activeIdx = d.conversations.findIndex((c) => c.active);
    d.conversations = d.conversations.map((c, i) => ({ ...c, active: i === (activeIdx >= 0 ? activeIdx : 0) }));
    try { const dr = localStorage.getItem(DOCS_KEY); if (dr) d.docsByConv = JSON.parse(dr); } catch {}
    // never trust the shape: a missing or damaged part must not crash the app
    const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
    d.messagesByConv = obj(d.messagesByConv); d.themesByConv = obj(d.themesByConv); d.countByConv = obj(d.countByConv);
    d.forkContextByConv = obj(d.forkContextByConv); d.docsByConv = obj(d.docsByConv);
    d.globalRepository = Array.isArray(d.globalRepository) ? d.globalRepository.filter((t) => t && typeof t.name === "string" && t.id != null) : [];
    return d;
  } catch {
    return null;
  }
}

const SAVED = loadSaved();

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false); // mobile drawer
  const [conversations, setConversations] = useState(SAVED?.conversations ?? INITIAL_CONVERSATIONS);
  const [messagesByConv, setMessagesByConv] = useState(SAVED?.messagesByConv ?? { 1: [] });
  const [themesByConv, setThemesByConv] = useState(SAVED?.themesByConv ?? { 1: [] });
  const [countByConv, setCountByConv] = useState(SAVED?.countByConv ?? { 1: 0 });

  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [globalRepository, setGlobalRepository] = useState(SAVED?.globalRepository ?? []);
  const [isDetectingThemes, setIsDetectingThemes] = useState(false);
  const [lastDetectSecs, setLastDetectSecs] = useState(null);
  const [showThemePanel, setShowThemePanel] = useState(false);
  const [showWelcome, setShowWelcome] = useState(() => {
    try { return !localStorage.getItem("memmap:welcomed"); } catch { return true; }
  });
  function closeWelcome() {
    setShowWelcome(false);
    try { localStorage.setItem("memmap:welcomed", "1"); } catch {}
  }
  const [showForkModal, setShowForkModal] = useState(false);
  const [showRepository, setShowRepository] = useState(false);
  const [selectedThemes, setSelectedThemes] = useState([]);
  const [forkAction, setForkAction] = useState("fork");
  const [forkContextByConv, setForkContextByConv] = useState(SAVED?.forkContextByConv ?? {});
  const [showAddThemesModal, setShowAddThemesModal] = useState(false);
  const [docsByConv, setDocsByConv] = useState(SAVED?.docsByConv ?? {});
  const [pendingDocs, setPendingDocs] = useState([]); // attached, not sent yet
  const [docError, setDocError] = useState("");
  const [docBusy, setDocBusy] = useState(false);
  const [webSearch] = useState(true); // automatic: searches only when a question needs current info

  async function addDocuments(fileList) {
    const files = Array.from(fileList || []).slice(0, 3);
    if (!files.length) return;
    setDocError("");
    setDocBusy(true);
    for (const f of files) {
      try {
        const doc = await parseDocument(f);
        setPendingDocs((prev) => (prev.some((d) => d.name === doc.name) ? prev : [...prev, doc]).slice(0, 3));
      } catch (e) {
        setDocError(e?.message || "Couldn't read that file.");
      }
    }
    setDocBusy(false);
  }
  function removePendingDoc(i) {
    setPendingDocs((prev) => prev.filter((_, j) => j !== i));
  }

  const isSendingRef = useRef(false);
  const abortRef = useRef(null); // lets the Stop button cancel a reply in progress
  const isDetectingRef = useRef(false);

  const activeConv = conversations.find((c) => c.active);
  const activeId = activeConv?.id;
  const messages = messagesByConv[activeId] || [];
  const themes = themesByConv[activeId] || [];
  const userMessageCount = countByConv[activeId] || 0;
  // Which view is on screen: the chat alone, or the chat with one of the two side panels open
  const view = showThemePanel ? (showRepository ? "repository" : "themes") : "chat";

  // Latest values for async code (a reply can finish long after the click that started it)
  const analyzedRef = useRef({}); // messages already analysed per chat, even when no theme came out
  const themesByConvRef = useRef(themesByConv);
  themesByConvRef.current = themesByConv;
  const globalRepositoryRef = useRef(globalRepository);
  globalRepositoryRef.current = globalRepository;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  const THEME_COLORS = [
    { bg: "#eaf1fe", text: "#0446c9", border: "#b9d1fa", dot: "#0562ef" },
    { bg: "#e9f1ee", text: "#1f5c4a", border: "#bcd6cc", dot: "#2f7d66" },
    { bg: "#eceef3", text: "#34436b", border: "#c7cddd", dot: "#4a5d94" },
    { bg: "#f3ecf0", text: "#7a2f55", border: "#dcc3d0", dot: "#a14574" },
    { bg: "#fbefe8", text: "#9a3412", border: "#efc9b6", dot: "#c2410c" },
  ];

  // Save when things settle (not on every streamed word), and always when the tab is hidden or closed
  const [storageWarn, setStorageWarn] = useState(false);
  const pendingSaveRef = useRef(null);
  useEffect(() => {
    const snapshot = { conversations, messagesByConv, themesByConv, countByConv, globalRepository, forkContextByConv, docsByConv };
    pendingSaveRef.current = snapshot;
    const t = setTimeout(() => { setStorageWarn(!persist(snapshot)); pendingSaveRef.current = null; }, 400);
    return () => clearTimeout(t);
  }, [conversations, messagesByConv, themesByConv, countByConv, globalRepository, forkContextByConv, docsByConv]);
  useEffect(() => {
    const flush = () => { if (pendingSaveRef.current) { persist(pendingSaveRef.current); pendingSaveRef.current = null; } };
    const onVis = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVis);
    return () => { window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  function switchConversation(id) {
    setConversations((prev) => prev.map((c) => ({ ...c, active: c.id === id })));
    setShowThemePanel(false);
    setShowRepository(false);
  }

  function createNewChat() {
    const newId = Date.now();
    setConversations((prev) => [
      { id: newId, title: "New chat", active: true },
      ...prev.map((c) => ({ ...c, active: false })),
    ]);
    setMessagesByConv((prev) => ({ ...prev, [newId]: [] }));
    setThemesByConv((prev) => ({ ...prev, [newId]: [] }));
    setCountByConv((prev) => ({ ...prev, [newId]: 0 }));
    setShowThemePanel(false);
    setShowRepository(false);
  }

  function deleteConversation(id) {
    if (!window.confirm("Delete this chat? Themes already saved to the Knowledge base stay.")) return;
    const drop = (obj) => { const n = { ...obj }; delete n[id]; return n; };
    setMessagesByConv(drop);
    setThemesByConv(drop);
    setCountByConv(drop);
    setForkContextByConv(drop);
    const remaining = conversations.filter((c) => c.id !== id);
    if (remaining.length === 0) {
      const newId = Date.now();
      setConversations([{ id: newId, title: "New chat", active: true }]);
      setMessagesByConv((prev) => ({ ...prev, [newId]: [] }));
      setThemesByConv((prev) => ({ ...prev, [newId]: [] }));
      setCountByConv((prev) => ({ ...prev, [newId]: 0 }));
    } else {
      const wasActive = conversations.find((c) => c.id === id)?.active;
      setConversations(remaining.map((c, i) => ({ ...c, active: wasActive ? i === 0 : c.active })));
    }
    setShowThemePanel(false);
    setShowRepository(false);
  }

  // override = { base, text, attachments }: used by Regenerate, which resends the last question on a trimmed history
  async function sendMessage(override) {
    const ov = override && Array.isArray(override.base) ? override : null;
    if ((!ov && !input.trim() && !pendingDocs.length) || isSendingRef.current || !activeId) return;
    isSendingRef.current = true;
    const ac = new AbortController();
    abortRef.current = ac;
    setIsLoading(true);

    const convId = activeId;
    const newDocs = ov ? [] : pendingDocs;
    const userMsg = {
      role: "user",
      content: ov ? ov.text : input.trim() || "Summarize the attached document and list the key points.",
      ...(ov && ov.attachments?.length ? { attachments: ov.attachments } : {}),
      ...(newDocs.length
        ? { attachments: newDocs.map((d) => ({ name: d.name, excerpt: d.text.slice(0, 1200), truncated: d.truncated, pages: d.pages, pagesRead: d.pagesRead })) }
        : {}),
    };
    const newMessages = [...(ov ? ov.base : messagesByConv[convId] || []), userMsg];
    const chatDocs = [...(docsByConv[convId] || []), ...newDocs.filter((d) => !(docsByConv[convId] || []).some((x) => x.name === d.name))];
    if (newDocs.length) setDocsByConv((prev) => ({ ...prev, [convId]: chatDocs }));
    if (!ov) { setPendingDocs([]); setDocError(""); }
    const useSearch = webSearch && !IS_LOCAL;

    setMessagesByConv((prev) => ({ ...prev, [convId]: newMessages }));
    if (!ov) setInput("");
    setCountByConv((prev) => ({ ...prev, [convId]: (prev[convId] || 0) + 1 }));

    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId && c.title === "New chat"
          ? { ...c, title: userMsg.content.slice(0, 40) }
          : c
      )
    );

    let timedOut = false;
    let stallTimer = null;
    const armStall = () => { clearTimeout(stallTimer); stallTimer = setTimeout(() => { timedOut = true; ac.abort(); }, 60000); };
    try {
      armStall(); // no response, or a stream that goes silent, for 60s ends the turn instead of hanging forever
      const t0 = performance.now();
      let tFirst = null;
      let evalCount = 0;
      let evalNs = 0;
      let tEndOverride = null;
      const response = await fetch(OLLAMA_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          model: CHAT_MODEL,
          messages: withDocs(withForkContext(newMessages, forkContextByConv[convId]?.contextText), chatDocs),
          stream: true,
          heavy: chatDocs.length > 0,
          ...(useSearch ? { search: userMsg.content.slice(0, 300), searchMode: "auto" } : {}),
          options: { repeat_penalty: 1.1, repeat_last_n: 256, num_predict: 1024 },
        }),
      });

      if (response.status === 429) {
        const j = await response.json().catch(() => ({}));
        throw new Error(String(j?.error || "").startsWith("Too many") ? "toomany" : "busy");
      }
      if (response.status === 413) throw new Error("toolong");
      if (!response.ok) throw new Error("Ollama not responding");
      armStall();

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let assistantContent = ""; // everything received so far
      let shown = 0; // how much of it is revealed on screen
      let assistantAdded = false;
      const extraInfo = {};
      let lineBuf = "";

      const paint = () =>
        setMessagesByConv((prev) => {
          const current = prev[convId] || [];
          const msg = { role: "assistant", content: assistantContent.slice(0, shown), ...(extraInfo.sources ? { sources: extraInfo.sources } : {}), ...(extraInfo.searchNote ? { searchNote: extraInfo.searchNote } : {}) };
          if (!assistantAdded) {
            assistantAdded = true;
            return { ...prev, [convId]: [...current, msg] };
          }
          const updated = [...current];
          updated[updated.length - 1] = msg;
          return { ...prev, [convId]: updated };
        });

      // Reveal text at a steady, readable pace (like Claude), speeding up only when far behind.
      // Network speed no longer decides how it looks: fast models stream smoothly instead of dumping.
      const ticker = setInterval(() => {
        const backlog = assistantContent.length - shown;
        if (backlog <= 0) return;
        // ~120-400 characters per second (roughly 30-100 tokens/s), a little faster for very long replies
        const maxStep = backlog > 2500 ? 18 : 10;
        shown += Math.min(backlog, Math.min(maxStep, Math.max(3, Math.ceil(backlog / 80))));
        const prevCode = assistantContent.charCodeAt(shown - 1);
        if (prevCode >= 0xd800 && prevCode <= 0xdbff && shown < assistantContent.length) shown++; // keep emoji whole
        paint();
      }, 25);

      const handleLine = (line) => {
        if (!line.trim()) return;
        try {
          const parsed = JSON.parse(line);
          if (parsed.done) {
            if (parsed.sources) extraInfo.sources = parsed.sources;
            if (parsed.searchNote) extraInfo.searchNote = parsed.searchNote;
          }
          if (parsed.done && parsed.eval_count) {
            evalCount = parsed.eval_count;
            evalNs = parsed.eval_duration || 0;
          }
          if (parsed.message?.content) {
            if (tFirst === null) tFirst = performance.now();
            assistantContent += parsed.message.content;
          }
        } catch {}
      };

      try {
        try {
          while (true) {
            const { done, value } = await reader.read();
            armStall();
            if (done) break;
            lineBuf += decoder.decode(value, { stream: true });
            const lines = lineBuf.split("\n");
            lineBuf = lines.pop() ?? ""; // keep a half-received line for the next chunk
            lines.forEach(handleLine);
          }
          handleLine(lineBuf);
        } catch (e) {
          if (e?.name !== "AbortError") throw e; // Stop pressed: keep what is on screen
        }
        const tNetworkDone = performance.now();
        if (timedOut && !assistantContent) throw new Error("timeout");
        // let the reveal catch up before finishing (Stop cuts it short and keeps what is on screen)
        while (shown < assistantContent.length && !ac.signal.aborted) await new Promise((r) => setTimeout(r, 25));
        if (ac.signal.aborted) assistantContent = assistantContent.slice(0, shown);
        if (assistantContent || !ac.signal.aborted) paint();
        tEndOverride = tNetworkDone;
      } finally {
        clearInterval(ticker);
      }

      // Speed stats for this reply (shown under the message)
      if (assistantContent) {
        const tEnd = tEndOverride ?? performance.now();
        const tokens = evalCount || Math.round(assistantContent.length / 4);
        const genSec = evalNs ? evalNs / 1e9 : Math.max(0.001, (tEnd - (tFirst ?? t0)) / 1000);
        const stats = {
          first: tFirst !== null ? (tFirst - t0) / 1000 : null,
          total: (tEnd - t0) / 1000,
          tps: tokens / genSec,
          tokens,
        };
        const fc = forkContextByConv[convId];
        const memory = fc?.contextText ? { themes: fc.sourceThemes || [], text: fc.contextText } : null;
        console.log(`[mem/map] reply: first word ${stats.first?.toFixed(1)}s, total ${stats.total.toFixed(1)}s, ${stats.tps.toFixed(1)} tok/s`);
        setMessagesByConv((prev) => {
          const cur = prev[convId] || [];
          if (!cur.length) return prev;
          const upd = [...cur];
          upd[upd.length - 1] = { ...upd[upd.length - 1], stats, ...(memory ? { memory } : {}), ...(extraInfo.sources ? { sources: extraInfo.sources } : {}), ...(extraInfo.searchNote ? { searchNote: extraInfo.searchNote } : {}) };
          return { ...prev, [convId]: upd };
        });
      }

      // Reply finished: run theme detection on the completed exchange (not awaited, so chat stays free)
      if (assistantContent) {
        const finalMessages = [...newMessages, { role: "assistant", content: assistantContent }];
        const userCount = finalMessages.filter((m) => m.role === "user").length;
        if (userCount >= THEME_DETECT_FIRST && ((userCount - THEME_DETECT_FIRST) % THEME_DETECT_EVERY === 0 || detectFailedRef.current[convId])) {
          detectThemes(finalMessages, convId);
        }
      }
    } catch (err) {
      const isTimeout = err?.message === "timeout" || (timedOut && err?.name === "AbortError");
      const ERRORS = {
        busy: "Both AI models are rate-limited right now because this is a free shared demo. Please try again in about a minute. Your message is still in the chat.",
        toomany: "Lots of people are using this demo from the same network right now. Give it about a minute, then try again. Your message is still in the chat.",
        toolong: "This conversation or document is too long for the free demo. Start a new chat and fork your themes into it to keep your memory.",
        timeout: "The model took too long to answer, so I stopped waiting. Please try again. Your message is still in the chat.",
      };
      if (err?.name !== "AbortError" || isTimeout) setMessagesByConv((prev) => ({
        ...prev,
        [convId]: [...(prev[convId] || []), { role: "assistant", content: isTimeout ? ERRORS.timeout : ERRORS[err?.message] || (IS_LOCAL ? "Something went wrong. Is Ollama running? Run: ollama serve" : "Something went wrong reaching the model. Please try again.") }],
      }));
    } finally {
      clearTimeout(stallTimer);
      setIsLoading(false);
      isSendingRef.current = false;
      abortRef.current = null;
    }
  }

  function stopGeneration() { abortRef.current?.abort(); }

  // the last question and where it sits (skipping a trailing assistant reply)
  function lastUserTurn() {
    const msgs = messagesByConv[activeId] || [];
    let i = msgs.length - 1;
    if (msgs[i]?.role === "assistant") i--;
    const u = msgs[i];
    return u && u.role === "user" ? { msgs, i, u } : null;
  }
  function regenerateLast() {
    if (isSendingRef.current) return;
    const t = lastUserTurn();
    if (!t) return;
    const base = t.msgs.slice(0, t.i);
    setMessagesByConv((prev) => ({ ...prev, [activeId]: base }));
    sendMessage({ base, text: t.u.content, attachments: t.u.attachments });
  }
  function editLast() {
    if (isSendingRef.current) return;
    const t = lastUserTurn();
    if (!t) return;
    setMessagesByConv((prev) => ({ ...prev, [activeId]: t.msgs.slice(0, t.i) }));
    setInput(t.u.content);
  }

  const NAME_STOPWORDS = new Set(["and", "the", "of", "in", "on", "to", "for", "with", "a", "an", "ai"]);
  function nameWords(name) {
    return new Set(name.toLowerCase().split(/\W+/).filter((w) => w && !NAME_STOPWORDS.has(w)));
  }
  function themesAreSimilar(nameA, nameB) {
    const a = nameWords(nameA);
    const b = nameWords(nameB);
    if (a.size === 0 || b.size === 0) return nameA.toLowerCase() === nameB.toLowerCase();
    const overlap = [...a].filter((w) => b.has(w)).length;
    if (overlap === a.size && overlap === b.size) return true; // same words
    // needs at least two shared words, so "Claude Pricing" and "Market Dominance of Claude" stay separate themes
    return overlap >= 2 && overlap / Math.min(a.size, b.size) >= 0.67;
  }

  async function detectThemes(msgs, convId, { full = false } = {}) {
    if (msgs.length < 2) return;
    // One pass at a time. Nothing is lost by skipping one: every theme remembers how many
    // messages were already analysed (analyzedMsgCount), so the next pass picks up all new ones.
    if (isDetectingRef.current) return;

    const convThemes = themesByConvRef.current[convId] || [];
    const repo = globalRepositoryRef.current;
    const hadThemes = convThemes.length > 0;

    const analyzedUpTo = full ? 0 : Math.max(0, analyzedRef.current[convId] || 0, ...convThemes.map((t) => t.analyzedMsgCount || 0));
    const newMsgs = msgs.slice(analyzedUpTo);
    if (newMsgs.length === 0) return;

    isDetectingRef.current = true;
    setIsDetectingThemes(true);
    const detectStart = performance.now();

    try {
      // Short aliases are far easier for a small model to repeat back than long real ids
      const aliasToId = {};
      convThemes.forEach((t, i) => { aliasToId[`existing_${i + 1}`] = t.id; });
      const otherRepo = repo.filter((t) => t.conversationId !== convId && !convThemes.some((c) => c.id === t.id));
      otherRepo.forEach((t, i) => { aliasToId[`repo_${i + 1}`] = t.id; });

      const toText = (arr) =>
        arr
          .map((m) => {
            const limit = m.role === "user" ? 1500 : 400;
            const c = m.content.length > limit ? m.content.slice(0, limit) + "…" : m.content;
            const att = (m.attachments || []).map((a) => `\n[Attached document "${a.name}", beginning: ${a.excerpt.slice(0, 900)}]`).join("");
            return `${m.role === "user" ? "User" : "Assistant"}: ${c}${att}`;
          })
          .join("\n");

      const existingBlock = hadThemes
        ? convThemes.map((t, i) => `- existing_${i + 1}: "${t.name}" — ${t.description || ""} (entities: ${(t.entities || []).slice(0, 6).join(", ")})`).join("\n")
        : "";

      const repoContext = otherRepo.length > 0
        ? `Themes from OTHER conversations (use their id in "targetThemeId" when a theme here relates to one):\n` +
          otherRepo.map((t, i) => `- repo_${i + 1}: "${t.name}" — ${t.description || ""}`).join("\n")
        : "There are no themes from other conversations yet.";

      const systemPrompt = `You are an advanced attribute mapping engine. Read the conversation and maintain a set of structured theme clusters for it, including how themes relate to each other.

Return ONLY a valid JSON array. No explanation, no markdown, no backticks. Raw JSON only.

Each theme looks like:
[
  {
    "id": "existing_1 for a theme from the current-themes list, or new_1, new_2 ... for a brand-new theme",
    "name": "2-4 word theme name",
    "intent": "what the user is trying to do or achieve",
    "description": "2-3 sentence description of this theme and its significance",
    "entities": ["entity1", "entity2", "entity3"],
    "sentiment": "frustrated|excited|neutral|anxious|confident",
    "temporality": "past|ongoing|future-planning",
    "actionsTaken": ["things already done or tried"],
    "impliedNeed": "what the user actually needs here",
    "recurrence": 2,
    "relationships": [
      {
        "targetThemeId": "an existing_N, repo_N or new_N id of a related theme",
        "type": "supports | contradicts | causes | precedes | duplicates | references",
        "reason": "one sentence starting with THIS theme's name, explaining the link to the target",
        "strength": 0.7
      }
    ]
  }
]

${repoContext}

Rules:
- Only create a theme when the USER reveals something specific about their own situation, goals, plans, problems, constraints or interests (for example a race they are training for, a job search, a project they are building, a subject they are studying in depth). A bare generic request that says nothing about the user (for example "plan my next week", "explain recursion", "write an email") must NOT create a theme. If there is nothing theme-worthy, return an empty array []
- Prefer fewer, broader themes. If two candidate themes overlap in subject or share most of their entities, merge them into one theme instead of listing both. Do not split one topic into near-duplicates such as "AI Applications" and "Software Agents"
- A relationship has a direction: it reads "<this theme> <type> <targetThemeId theme>". supports = this theme helps the target. contradicts = they pull against each other. causes = this theme produces or triggers the target. precedes = this theme comes before the target. Check the direction before writing it and never output two relationships between the same pair of themes
- The relationship "reason" must be one sentence that STARTS with this theme's name and states the link, for example "Knee Pain limits how far long runs can progress."
- If a list of current themes for this chat is given, return the FULL updated list: every current theme the conversation still touches (reuse its exact id and keep its name), with its fields refined using the new messages, plus any genuinely new themes. Never rename a current theme. Never create a new theme when a current one already covers the topic.
- Add at most 2 new themes per pass. Keep the total between 1 and 6 themes.
- Resolve word meaning based on surrounding context, not in isolation
- actionsTaken lists only what the USER says they have already done or tried, never what the assistant provided or suggested. If the user has not done anything yet, return an empty array
- Themes describe the USER's own situation, goals, worries and needs. The assistant's replies are background only: never write that "the assistant offers/provides" something in a description; write what the user is doing or needs instead
- name must be 2-4 words
- recurrence: for a current theme, how many of the NEW messages touch it; for a new theme, how many messages touch it
- sentiment must be one of: frustrated, excited, neutral, anxious, confident
- entities must each be their own short array item (a single word or short phrase), never one comma-joined string
- relationships is a JSON array, always present, empty [] if this theme has no clear relationship to any other theme
- only create a relationship when there is a real, explainable connection — do not force one
- type must be exactly one of: supports, contradicts, causes, precedes, duplicates, references
- strength is a number between 0.0 and 1.0`;

      const userPrompt = hadThemes
        ? `Current themes in this chat:\n${existingBlock}\n\n${full ? "Full conversation" : "New messages since the last analysis"}:\n${toText(newMsgs)}\n\nReturn the full updated JSON array of themes for this chat.`
        : `Analyze this conversation and return attribute-mapped themes:\n\n${toText(newMsgs)}`;

      // The chat reply has just used the free-tier quota, so the first try can be rate-limited.
      // Retry with a pause instead of failing silently.
      let raw = "";
      for (let attempt = 0; attempt < 3 && !raw; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, attempt === 1 ? 5000 : 15000));
        const tc = new AbortController();
        const tt = setTimeout(() => tc.abort(), 45000); // a stalled request must never block theme detection for good
        try {
          const response = await fetch(OLLAMA_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: tc.signal,
            body: JSON.stringify({
              model: THEME_MODEL,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
              stream: false,
            }),
          });
          const data = await response.json();
          raw = response.ok ? data.message?.content || "" : "";
        } catch { raw = ""; } finally { clearTimeout(tt); }
      }
      if (!raw) { detectFailedRef.current[convId] = true; return; }
      const jsonMatch = raw.match(/\[[\s\S]*\]/);
      if (!jsonMatch) { detectFailedRef.current[convId] = true; return; }
      let parsed;
      try { parsed = JSON.parse(jsonMatch[0]); } catch { detectFailedRef.current[convId] = true; return; }
      if (!Array.isArray(parsed)) { detectFailedRef.current[convId] = true; return; }
      detectFailedRef.current[convId] = false;
      analyzedRef.current[convId] = msgs.length; // done with these messages, even if no theme came out

      const runId = Date.now();
      const totalUser = msgs.filter((m) => m.role === "user").length;
      const userInRange = newMsgs.filter((m) => m.role === "user").length;
      const clampCount = (n, max) => Math.max(0, Math.min(Number.isFinite(n) ? Math.round(n) : 0, max));
      const union = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])];

      // 1) Decide each returned theme's real id: a current theme keeps its id, anything else is new
      const idMap = { ...aliasToId };
      const usedExisting = new Set();
      const resolved = [];
      parsed.forEach((theme, i) => {
        if (!theme || typeof theme.name !== "string") return;
        const aliasId = aliasToId[theme.id];
        const existing = aliasId ? convThemes.find((t) => t.id === aliasId) : null;
        if (existing && !usedExisting.has(existing.id)) {
          usedExisting.add(existing.id);
          idMap[theme.id] = existing.id;
          resolved.push({ theme, existing, id: existing.id });
        } else {
          // A "new" theme that is really a near-duplicate of a current one (or of another new one) is merged
          const sameTopic = (a, b) => {
            if (themesAreSimilar(a.name, b.name)) return true;
            const ea = new Set((a.entities || []).map((x) => String(x).toLowerCase()));
            const eb = new Set((b.entities || []).map((x) => String(x).toLowerCase()));
            if (ea.size < 3 || eb.size < 3) return false;
            const inter = [...ea].filter((x) => eb.has(x)).length;
            return inter / (ea.size + eb.size - inter) >= 0.6;
          };
          const dupExisting = convThemes.find((t) => !usedExisting.has(t.id) && sameTopic(theme, t));
          if (dupExisting) {
            usedExisting.add(dupExisting.id);
            idMap[theme.id] = dupExisting.id;
            resolved.push({ theme, existing: dupExisting, id: dupExisting.id });
            return;
          }
          const dupNew = resolved.find((r) => !r.existing && sameTopic(theme, r.theme));
          if (dupNew) {
            idMap[theme.id] = dupNew.id;
            dupNew.theme.entities = union(dupNew.theme.entities, theme.entities);
            dupNew.theme.actionsTaken = union(dupNew.theme.actionsTaken, theme.actionsTaken);
            dupNew.theme.relationships = [...(dupNew.theme.relationships || []), ...(theme.relationships || [])];
            return;
          }
          const id = `${convId}-${runId}-${i}`;
          idMap[theme.id] = id;
          resolved.push({ theme, existing: null, id });
        }
      });
      if (resolved.length === 0) return;

      const buildRelationships = (theme, selfId) =>
        (Array.isArray(theme.relationships) ? theme.relationships : [])
          .map((r) => {
            if (!r || typeof r.targetThemeId !== "string" || !RELATIONSHIP_TYPES.has(r.type)) return null;
            const target = idMap[r.targetThemeId];
            if (!target || target === selfId) return null;
            const strength = typeof r.strength === "number" && !Number.isNaN(r.strength)
              ? Math.max(0, Math.min(1, r.strength))
              : 0.5;
            return { targetThemeId: target, type: r.type, reason: r.reason || "", strength };
          })
          .filter(Boolean);

      // 2) Merge: update current themes in place (stable id, name and colour), add new ones
      const touched = resolved.map(({ theme, existing, id }) => {
        const relationships = buildRelationships(theme, id);
        const returnedRec = clampCount(Number(theme.recurrence), totalUser);
        if (existing) {
          const delta = full
            ? Math.max(0, returnedRec - (existing.recurrence || 0))
            : Math.min(returnedRec, userInRange);
          return {
            ...existing,
            intent: theme.intent || existing.intent,
            description: theme.description || existing.description,
            entities: union(existing.entities, theme.entities).slice(0, 10),
            sentiment: SENTIMENTS.has(theme.sentiment) ? theme.sentiment : existing.sentiment,
            temporality: theme.temporality || existing.temporality,
            actionsTaken: union(existing.actionsTaken, theme.actionsTaken),
            impliedNeed: theme.impliedNeed || existing.impliedNeed,
            relationships: dedupeRelationships([...(existing.relationships || []), ...relationships]),
            recurrence: (existing.recurrence || 0) + delta,
            recurrenceDelta: delta,
            version: (existing.version || 1) + 1,
            timestamp: runId,
            analyzedMsgCount: msgs.length,
          };
        }
        const rec = Math.max(1, returnedRec);
        return {
          ...theme,
          id,
          entities: Array.isArray(theme.entities) ? theme.entities : [],
          actionsTaken: Array.isArray(theme.actionsTaken) ? theme.actionsTaken : [],
          relationships,
          recurrence: rec,
          recurrenceDelta: rec,
          version: 1,
          timestamp: runId,
          conversationId: convId,
          analyzedMsgCount: msgs.length,
        };
      });

      const updatedById = new Map(touched.filter((t) => usedExisting.has(t.id)).map((t) => [t.id, t]));
      const brandNew = touched.filter((t) => !usedExisting.has(t.id));
      // A current theme the model left out is kept as it was (never silently dropped)
      const base = convThemes.map((t) => updatedById.get(t.id) || { ...t, analyzedMsgCount: msgs.length });
      const finalThemes = [...base, ...brandNew]
        .slice(0, 10)
        .map((t, i) => (t.color ? t : { ...t, color: THEME_COLORS[i % THEME_COLORS.length] }));

      setThemesByConv((prev) => ({ ...prev, [convId]: finalThemes }));
      // Open the panel the first time themes appear, not on every refresh
      if (!hadThemes && activeIdRef.current === convId) setShowThemePanel(true);

      // 3) Knowledge repository: only themes touched in this pass are merged in, by their new activity
      const touchedFinal = finalThemes.filter((t) => touched.some((x) => x.id === t.id));
      setGlobalRepository((prev) => {
        const updated = prev.map((existing) => {
          const match = touchedFinal.find((t) => themesAreSimilar(t.name, existing.name));
          if (match) {
            return {
              ...existing,
              version: (existing.version || 1) + 1,
              recurrence: (existing.recurrence || 0) + (match.recurrenceDelta ?? 0),
              entities: [...new Set([...(existing.entities || []), ...(match.entities || [])])],
              actionsTaken: [...new Set([...(existing.actionsTaken || []), ...(match.actionsTaken || [])])],
              relationships: dedupeRelationships([...(existing.relationships || []), ...(match.relationships || [])]),
              sentiment: match.sentiment,
              timestamp: Date.now(),
            };
          }
          return existing;
        });
        const newThemes = touchedFinal.filter((t) => !prev.some((existing) => themesAreSimilar(t.name, existing.name)));
        return [...updated, ...newThemes];
      });
    } catch (err) {
      detectFailedRef.current[convId] = true;
      console.error("Theme detection failed:", err);
    } finally {
      const secs = (performance.now() - detectStart) / 1000;
      setLastDetectSecs(secs);
      console.log(`[mem/map] theme detection took ${secs.toFixed(1)}s`);
      isDetectingRef.current = false;
      setIsDetectingThemes(false);
    }
  }

  // Analyse any messages the periodic trigger has not covered yet (incremental, so it is cheap)
  function catchUpThemes() {
    const msgs = messagesByConv[activeId] || [];
    const current = themesByConvRef.current[activeId] || [];
    const analyzed = current.reduce((m, t) => Math.max(m, t.analyzedMsgCount || 0), analyzedRef.current[activeId] || 0);
    if (msgs.length >= 2 && analyzed < msgs.length) detectThemes(msgs, activeId);
  }

  function handleViewThemes() {
    setShowRepository(false);
    setShowThemePanel(true);
    catchUpThemes();
  }

  function handleShowRepository() {
    setShowRepository(true);
    setShowThemePanel(true);
    catchUpThemes();
  }

  function handleDeleteTheme(id) {
    setGlobalRepository((prev) => prev.filter((t) => t.id !== id));
  }

  // In a chat's own Themes view: removes the theme from this chat only (the Knowledge base keeps its copy)
  function handleRemoveThemeFromChat(id) {
    const convId = activeId;
    setThemesByConv((prev) => ({ ...prev, [convId]: (prev[convId] || []).filter((t) => t.id !== id) }));
  }

  function handleShowChat() {
    setShowThemePanel(false);
    setShowRepository(false);
  }

  function buildForkContext(forkedThemes) {
    return {
      sourceThemes: forkedThemes.map((t) => ({ id: t.id, name: t.name, color: t.color })),
      description: forkedThemes.map((t) => t.description).filter(Boolean).join(" "),
      contextText: (() => {
        const nameById = {};
        [...globalRepository, ...Object.values(themesByConvRef.current).flat(), ...forkedThemes].forEach((t) => {
          if (t?.id != null) nameById[t.id] = t.name;
        });
        const themeLines = forkedThemes.map((t) => {
          const bits = [
            t.description,
            t.entities?.length ? `Involves ${t.entities.slice(0, 6).join(", ")}.` : "",
            t.actionsTaken?.length ? `Already done: ${t.actionsTaken.slice(0, 4).join(", ")}.` : "",
            t.impliedNeed ? `Needs: ${t.impliedNeed}.` : "",
          ].filter(Boolean).join(" ");
          return `- ${t.name}: ${bits}`;
        });
        const verbs = {
          supports: "supports",
          contradicts: "conflicts with",
          causes: "leads to",
          precedes: "comes before",
          duplicates: "overlaps with",
          references: "is related to",
        };
        // One link per pair of themes (the strongest), capped, so the model gets a clean list
        const best = new Map();
        forkedThemes.forEach((t) => {
          (t.relationships || []).forEach((r) => {
            const target = nameById[r.targetThemeId];
            const strength = r.strength ?? 0.5;
            if (!target || target === t.name || strength < 0.4) return;
            const key = [t.name, target].sort().join("|");
            const prev = best.get(key);
            if (!prev || strength > prev.strength) {
              best.set(key, {
                strength,
                line: `- ${t.name} ${verbs[r.type] || "is related to"} ${target}${r.reason ? `: ${r.reason}` : ""}`,
              });
            }
          });
        });
        const linkLines = [...best.values()].sort((x, y) => y.strength - x.strength).slice(0, 6).map((x) => x.line);
        return linkLines.length
          ? `${themeLines.join("\n")}\n\nHow these connect (take this into account when advising):\n${[...new Set(linkLines)].join("\n")}`
          : themeLines.join("\n");
      })(),
    };
  }

  function handleFork(themeIds) {
    const sourceThemes = showRepository ? globalRepository : themes;
    const forked = sourceThemes.filter((t) => themeIds.includes(t.id));
    const payloads = forked.map(buildMetadataPayload);

    const newId = Date.now();
    const newConv = {
      id: newId,
      title: forked.map((t) => t.name).join(" + "),
      active: false,
    };

    setConversations((prev) => [newConv, ...prev]);
    setMessagesByConv((prev) => ({ ...prev, [newId]: [] }));
    setThemesByConv((prev) => ({ ...prev, [newId]: [] }));
    setCountByConv((prev) => ({ ...prev, [newId]: 0 }));
    setForkContextByConv((prev) => ({ ...prev, [newId]: buildForkContext(forked) }));

    setShowForkModal(false);
    setSelectedThemes([]);

    console.log("Forked with compressed metadata:", payloads);
  }

  function handleUpdateForkThemes(themeIds) {
    const selected = globalRepository.filter((t) => themeIds.includes(t.id));
    setForkContextByConv((prev) => ({ ...prev, [activeId]: buildForkContext(selected) }));
    setConversations((prev) =>
      prev.map((c) => (c.id === activeId ? { ...c, title: selected.map((t) => t.name).join(" + ") || c.title } : c))
    );
    setShowAddThemesModal(false);
  }

  function handleRemoveForkContext() {
    setForkContextByConv((prev) => {
      const next = { ...prev };
      delete next[activeId];
      return next;
    });
  }

  function handleInject(themeIds) {
    const sourceThemes = showRepository ? globalRepository : themes;
    const injected = sourceThemes.filter((t) => themeIds.includes(t.id));
    const contextBlock = injected.map((t) => `[${t.name}: ${renderThemeSummary(t)}]`).join(" ");
    setInput((prev) => (prev ? `${contextBlock}\n\n${prev}` : contextBlock));
    setShowForkModal(false);
    setSelectedThemes([]);
  }

  return (
    <div className="app">
      {storageWarn && (
        <div className="storage-warn" role="alert">
          This browser's storage is full, so your latest chats may not be saved. Delete an old chat or document to make room.
          <button type="button" onClick={() => setStorageWarn(false)} aria-label="Dismiss">×</button>
        </div>
      )}
      <div className={`sidebar-backdrop ${sidebarOpen ? "show" : ""}`} onClick={() => setSidebarOpen(false)} />
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        conversations={conversations}
        onSwitchConversation={switchConversation}
        onDeleteConversation={deleteConversation}
        onShowHelp={() => setShowWelcome(true)}
        onNewChat={createNewChat}
        onShowRepository={handleShowRepository}
        repositoryCount={globalRepository.length}
        activeView={view}
      />
      <div className="main">
        <TopBar
          onMenu={() => setSidebarOpen(true)}
          title={activeConv?.title || "New chat"}
          view={view}
          onShowChat={handleShowChat}
          onViewThemes={handleViewThemes}
          onShowRepository={handleShowRepository}
          isDetecting={isDetectingThemes}
          lastDetectSecs={lastDetectSecs}
          themeCount={themes.length}
          repositoryCount={globalRepository.length}
        />
        <div className="content">
          <ChatArea
            key={activeId}
            messages={messages}
            isLoading={isLoading}
            input={input}
            setInput={setInput}
            onSend={sendMessage}
            forkContext={forkContextByConv[activeId]}
            liveThemes={globalRepository}
            onExpandThemes={() => { setShowRepository(true); setShowThemePanel(true); }}
            onAddThemes={() => setShowAddThemesModal(true)}
            onRemoveForkContext={handleRemoveForkContext}
            onShowHelp={() => setShowWelcome(true)}
            pendingDocs={pendingDocs}
            onAddFiles={addDocuments}
            onRemoveDoc={removePendingDoc}
            docError={docError}
            docBusy={docBusy}
            chatDocs={docsByConv[activeId] || []}
            webSearch={webSearch}
            onStop={stopGeneration}
            onRegenerate={regenerateLast}
            onEditLast={editLast}
          />
          {showThemePanel && (
            <ThemePanel
              themes={showRepository ? globalRepository : themes}
              isDetecting={isDetectingThemes}
              isRepository={showRepository}
              onClose={() => { setShowThemePanel(false); setShowRepository(false); }}
              onRefresh={() => detectThemes(messages, activeId, { full: true })}
              onFork={(themeId) => { setSelectedThemes([themeId]); setForkAction("fork"); setShowForkModal(true); }}
              onDelete={showRepository ? handleDeleteTheme : handleRemoveThemeFromChat}
              onInject={(themeId) => { setSelectedThemes([themeId]); setForkAction("inject"); setShowForkModal(true); }}
            />
          )}
        </div>
      </div>
      {showWelcome && (
        <WelcomeModal
          onClose={closeWelcome}
        />
      )}

      {showForkModal && forkAction === "fork" && (
        <ForkModal
          themes={showRepository ? globalRepository : themes}
          selectedThemes={selectedThemes}
          setSelectedThemes={setSelectedThemes}
          onConfirm={handleFork}
          onClose={() => setShowForkModal(false)}
        />
      )}
      {showForkModal && forkAction === "inject" && (
        <InjectModal
          theme={(showRepository ? globalRepository : themes).find((t) => t.id === selectedThemes[0])}
          onConfirm={handleInject}
          onClose={() => setShowForkModal(false)}
        />
      )}
      {showAddThemesModal && (
        <AddThemesModal
          themes={globalRepository}
          initialSelected={(forkContextByConv[activeId]?.sourceThemes || []).map((t) => t.id)}
          onConfirm={handleUpdateForkThemes}
          onClose={() => setShowAddThemesModal(false)}
        />
      )}
    </div>
  );
}