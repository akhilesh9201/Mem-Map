// Vercel serverless proxy: browser -> /api/chat -> Groq or Gemini.
// Keys stay on the server. Responses are returned Ollama-style, so the React app's
// existing parsing keeps working unchanged.
//
// Routing: everyday chat goes to Groq (fast). Requests with a document attached or a web
// search go to Gemini (much bigger per-minute allowance). Each falls back to the other,
// and a model that errors or rate-limits is skipped for a short cooldown, then retried.
// Web search: Tavily (free tier) results are handed to the model as context.

// Tried in order; a model that is overloaded or rate-limited is skipped for a short cooldown.
const GEMINI_MODELS = (process.env.GEMINI_MODELS || "gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite")
  .split(",").map((m) => m.trim()).filter(Boolean);
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const CHAT_MODEL = process.env.GROQ_CHAT_MODEL || "llama-3.3-70b-versatile";
const THEME_MODEL = process.env.GROQ_THEME_MODEL || "openai/gpt-oss-20b";

// Qwen3-style models may emit <think>...</think> before the answer. Hide it.
const stripThink = (t) => t.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^\s+/, "");

function makeThinkFilter() {
  let pending = "";
  let inThink = false;
  const OPEN = "<think>", CLOSE = "</think>";
  const partial = (str, tag) => {
    for (let n = Math.min(tag.length - 1, str.length); n > 0; n--) {
      if (str.endsWith(tag.slice(0, n))) return n;
    }
    return 0;
  };
  return {
    push(chunk) {
      pending += chunk;
      let out = "";
      while (true) {
        if (!inThink) {
          const i = pending.indexOf(OPEN);
          if (i >= 0) { out += pending.slice(0, i); pending = pending.slice(i + OPEN.length); inThink = true; continue; }
          const keep = partial(pending, OPEN);
          out += pending.slice(0, pending.length - keep);
          pending = pending.slice(pending.length - keep);
          break;
        } else {
          const i = pending.indexOf(CLOSE);
          if (i >= 0) { pending = pending.slice(i + CLOSE.length).replace(/^\s+/, ""); inThink = false; continue; }
          const keep = partial(pending, CLOSE);
          pending = pending.slice(pending.length - keep);
          break;
        }
      }
      return out;
    },
    flush() { const r = inThink ? "" : pending; pending = ""; return r; },
  };
}

// Basic protection for a shared free-tier key: per-visitor rate limit and size caps.
// (In-memory, so it is best-effort on serverless, but it stops casual hammering.)
const RATE_LIMIT = Number(process.env.RATE_LIMIT_PER_MIN || 60); // generous: a demo room shares one IP, and the model providers have their own limits
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > RATE_LIMIT;
}


// ---- Gemini ----
const geminiCooldown = new Map(); // model -> epoch ms until which it is skipped (best-effort per instance)
let groqCooldownUntil = 0;

function toGeminiBody(messages, isTheme, modelName, lowThinking = true) {
  const system = messages.filter((m) => m.role === "system").map((m) => String(m.content || "")).join("\n\n");
  const contents = [];
  for (const m of messages) {
    if (m.role === "system") continue;
    const role = m.role === "assistant" ? "model" : "user";
    const text = String(m.content || "");
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts[0].text += "\n\n" + text;
    else contents.push({ role, parts: [{ text }] });
  }
  const body = {
    contents,
    generationConfig: {
      temperature: isTheme ? 0.2 : 0.7,
      maxOutputTokens: isTheme ? 4000 : 3000,
    },
  };
  if (/gemini-3/.test(modelName) && lowThinking) body.generationConfig.thinkingConfig = { thinkingLevel: "low" };
  if (/gemini-2\.5/.test(modelName)) body.generationConfig.thinkingConfig = { thinkingBudget: isTheme ? 512 : 0 };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  return body;
}

const geminiText = (obj) =>
  (obj?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join("");

async function tryGemini(messages, isTheme, stream) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const started = Date.now();
  for (const modelName of GEMINI_MODELS) {
    if (Date.now() - started > 8000) break; // overall cap: hand over to the other provider sooner
    if (Date.now() < (geminiCooldown.get(modelName) || 0)) continue;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000); // don't wait long for a slow model to start
    try {
      const url = `${GEMINI_BASE}/${modelName}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
      const send = (low) => fetch(url, {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(toGeminiBody(messages, isTheme, modelName, low)),
      });
      let r = await send(true);
      if (r.status === 400) r = await send(false); // this model may reject the thinking setting
      clearTimeout(timer);
      if (r.ok) { r.modelName = modelName; r.cooldownMap = geminiCooldown; return r; }
      const text = await r.text().catch(() => "");
      let wait = 45;
      const m = text.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/);
      if (m) wait = Math.ceil(Number(m[1]));
      if (r.status !== 429) wait = r.status === 404 ? 600 : 60;
      geminiCooldown.set(modelName, Date.now() + Math.min(Math.max(wait, 5), 600) * 1000);
      console.error(`[chat] ${modelName} ${r.status}, skipping it for ${wait}s`, text.slice(0, 160));
    } catch (err) {
      clearTimeout(timer);
      geminiCooldown.set(modelName, Date.now() + 60_000);
      console.error(`[chat] ${modelName} unreachable or slow, skipping it for 60s`, String(err).slice(0, 120));
    }
  }
  return null;
}

// ---- Groq ----
// Groq's free tier is 8K tokens/min, so what we send is kept small: oldest turns go first,
// then a very long last message is shortened in the middle (the question at the end is kept).
function fitForGroq(messages) {
  let msgs = messages.map((m) => ({ ...m }));
  const size = () => JSON.stringify(msgs).length;
  while (msgs.length > 3 && size() > 24000) {
    const i = msgs.findIndex((m) => m.role !== "system");
    if (i < 0) break;
    msgs.splice(i, 1);
  }
  if (size() > 24000) {
    const last = msgs[msgs.length - 1];
    const c = String(last.content || "");
    if (c.length > 19000) last.content = c.slice(0, 15000) + "\n…[shortened for the fallback model]…\n" + c.slice(-3500);
  }
  return msgs;
}

// Each Groq model has its own free-tier limit, so when one is rate-limited the next one is tried.
const groqModelCooldown = new Map();
async function tryGroq(messages, isTheme, stream) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;
  const candidates = isTheme
    ? [THEME_MODEL, "llama-3.3-70b-versatile", "llama-3.1-8b-instant"]
    : [CHAT_MODEL, "openai/gpt-oss-20b", "llama-3.1-8b-instant"];
  for (const modelName of [...new Set(candidates)]) {
    if (Date.now() < (groqModelCooldown.get(modelName) || 0)) continue;
    const payload = {
      model: modelName,
      messages: fitForGroq(messages),
      stream,
      temperature: isTheme ? 0.2 : 0.7,
      max_tokens: isTheme ? 4000 : 2500,
    };
    if (/gpt-oss/.test(modelName)) payload.reasoning_effort = "low";
    try {
      const r = await fetch(GROQ_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(payload),
      });
      if (r.ok) { r.modelName = modelName; r.cooldownMap = groqModelCooldown; return r; }
      const text = await r.text().catch(() => "");
      const wait = r.status === 429 ? Number(r.headers.get("retry-after")) || 20 : 60;
      groqModelCooldown.set(modelName, Date.now() + Math.min(Math.max(wait, 5), 120) * 1000);
      console.error(`[chat] Groq ${modelName} ${r.status}, skipping it for ${wait}s`, text.slice(0, 160));
    } catch (err) {
      console.error("[chat] Groq unreachable", String(err).slice(0, 120));
    }
  }
  return null;
}

// ---- Web search: Firecrawl -> Exa -> Tavily (each only if its key is set and has credit) -> free keyless sources ----
const clean = (t) => String(t || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

async function timedFetch(url, opts = {}, ms = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function firecrawlSearch(query) {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) return null;
  try {
    // No scrapeOptions on purpose: titles and snippets only, so a search costs about 1 free credit
    const r = await timedFetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: query.slice(0, 480), limit: 5, sources: ["web"], timeout: 7000 }),
    }, 8000);
    if (!r.ok) return null;
    const data = await r.json();
    const web = Array.isArray(data?.data?.web) ? data.data.web : Array.isArray(data?.data) ? data.data : [];
    const results = web.slice(0, 5).map((x) => ({
      title: String(x.title || x.url || "").slice(0, 140),
      url: x.url,
      content: clean(x.description || x.markdown || "").slice(0, 1200),
    })).filter((x) => x.url && x.content);
    return results.length ? results : null;
  } catch {
    return null;
  }
}

async function tavilySearch(query) {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return null;
  try {
    const r = await timedFetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: query.slice(0, 380), max_results: 5, search_depth: "basic", include_answer: false }),
    }, 8000);
    if (!r.ok) return null;
    const data = await r.json();
    const results = (data.results || []).slice(0, 5).map((x) => ({
      title: String(x.title || x.url || "").slice(0, 140),
      url: x.url,
      content: String(x.content || "").slice(0, 1200),
    }));
    return results.length ? results : null;
  } catch {
    return null;
  }
}

async function exaSearch(query) {
  const key = process.env.EXA_API_KEY;
  if (!key) return null;
  try {
    const r = await timedFetch("https://api.exa.ai/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key },
      body: JSON.stringify({ query: query.slice(0, 380), numResults: 5, contents: { text: { maxCharacters: 1200 } } }),
    }, 8000);
    if (!r.ok) return null;
    const data = await r.json();
    const results = (data.results || []).slice(0, 5).map((x) => ({
      title: String(x.title || x.url || "").slice(0, 140),
      url: x.url,
      content: clean(x.text).slice(0, 1200),
    }));
    return results.length ? results : null;
  } catch {
    return null;
  }
}

// Keyless: Google News RSS (current events)
async function googleNewsSearch(query) {
  try {
    const r = await timedFetch(`https://news.google.com/rss/search?q=${encodeURIComponent(query.slice(0, 200))}&hl=en-IN&gl=IN&ceid=IN:en`, { headers: { "User-Agent": "Mozilla/5.0 (compatible; memmap/1.0)" } });
    if (!r.ok) return [];
    const xml = await r.text();
    const items = xml.split("<item>").slice(1, 5);
    return items.map((it) => {
      const get = (tag) => (it.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)) || [])[1] || "";
      const title = clean(get("title").replace(/<!\[CDATA\[|\]\]>/g, ""));
      const link = clean(get("link"));
      const date = clean(get("pubDate"));
      const src = clean(get("source"));
      return { title: title.slice(0, 140), url: link, content: `${title}${src ? ` (${src})` : ""}${date ? `, published ${date}` : ""}` };
    }).filter((x) => x.title && x.url);
  } catch {
    return [];
  }
}

// Keyless: Wikipedia intro extracts (stable facts)
async function wikipediaSearch(query) {
  try {
    const u = `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent(query.slice(0, 200))}&gsrlimit=3&prop=extracts&exintro=1&explaintext=1&exchars=900`;
    const r = await timedFetch(u, { headers: { "User-Agent": "memmap/1.0 (https://memmap-wine.vercel.app)" } });
    if (!r.ok) return [];
    const data = await r.json();
    const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    return pages.filter((p) => p.extract).slice(0, 3).map((p) => ({
      title: `${p.title} (Wikipedia)`,
      url: `https://en.wikipedia.org/?curid=${p.pageid}`,
      content: clean(p.extract).slice(0, 900),
    }));
  } catch {
    return [];
  }
}

async function webSearch(query) {
  const paid = (await firecrawlSearch(query)) || (await exaSearch(query)) || (await tavilySearch(query));
  if (paid) return { results: paid };
  const [news, wiki] = await Promise.all([googleNewsSearch(query), wikipediaSearch(query)]);
  const results = [...news, ...wiki].slice(0, 6);
  return results.length ? { results } : { error: "none" };
}

// ---- Does this question need live web info? ----
const WEB_YES = /\b(latest|news|today|tonight|yesterday|tomorrow|this (week|month|year)|right now|currently|current|recent(ly)?|price of|how much (is|does)|score|who won|release date|released|trailer|weather|stock|exchange rate|2025|2026|new (song|album|movie|season|version|model|feature|law|rule)s?|upcoming|vs\.? )\b/i;
// Search by default: a small free model's own knowledge is old, so only skip the web for chit-chat,
// questions about the user's own situation, writing/code help, and attached documents.
const WEB_NO = /^(hi|hello|hey|thanks|thank you|ok|okay|yes|no|cool|great|nice)\b|\b(my|mine|i'm|i am|i have|i've|i want|i need|i feel|help me)\b|\b(write|rewrite|draft|translate|summari[sz]e|brainstorm|code|function|regex|bug|python|javascript|sql|css|react|essay|poem|email|attached|this document|this file)\b/i;

async function needsWeb(query) {
  const q = String(query || "").trim();
  if (q.length < 8) return false;
  if (WEB_YES.test(q)) return true;
  return !WEB_NO.test(q);
}

// ---- Handler ----
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST only" });
    return;
  }

  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  // theme detection is triggered by a chat reply, so it does not count against the limit a second time
  const isThemeCall = (typeof req.body === "object" && req.body && req.body.model === "theme");
  if (!isThemeCall && tooMany(ip)) {
    res.status(429).json({ error: "Too many requests. Try again in a minute." });
    return;
  }

  if (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY) {
    res.status(500).json({ error: "No model API key is set on the server" });
    return;
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const { model, stream, search, heavy } = body || {};
  let messages = body?.messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: "messages required" });
    return;
  }

  const totalChars = messages.reduce((n, m) => n + String(m?.content || "").length, 0);
  if (messages.length > 60 || totalChars > 250000) {
    res.status(413).json({ error: "Conversation or document too long for the shared demo. Start a new chat." });
    return;
  }

  const isTheme = model === "theme";
  const wantStream = !!stream;

  // Optional web search: results are added to the last user message, sources go back to the app
  let sources = null;
  let searchNote = null;
  const searchQuery = search ? String(search === true ? messages[messages.length - 1]?.content || "" : search) : "";
  const doSearch = !!search && !isTheme && (body?.searchMode === "always" || (await needsWeb(searchQuery)));
  if (doSearch) {
    const query = searchQuery;
    const found = await webSearch(query);
    if (found.results) {
      sources = found.results.map((x) => ({ title: x.title, url: x.url }));
      const block = found.results.map((x, i) => `[${i + 1}] ${x.title} (${x.url})\n${x.content}`).join("\n\n");
      messages = messages.map((m, i) =>
        i === messages.length - 1
          ? { ...m, content: `Web search results (fetched just now). Use them where relevant and cite them as [1], [2] etc. If they don't answer the question, say so.\n\n${block}\n\n${m.content}` }
          : m
      );
    } else {
      searchNote = found.error;
    }
  }

  if (!isTheme) {
    const today = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Kolkata" });
    const note = `Today's date is ${today}. Your training data is older than this, so newer games, films, products and events may exist that you do not know about. Never say something "hasn't been released" or give a future date for it unless the web search results in this message say so. If you have no search results and the question is about something recent, say you can't confirm it rather than guessing.`;
    messages = messages[0]?.role === "system" ? [{ ...messages[0], content: messages[0].content + "\n\n" + note }, ...messages.slice(1)] : [{ role: "system", content: note }, ...messages];
  }

  // Heavy requests (document attached, web search) prefer Gemini; everyday chat prefers Groq
  const preferGemini = !isTheme && (!!heavy || !!sources || totalChars > 20000);
  let provider = null;
  let upstream = null;
  const order = preferGemini ? ["gemini", "groq"] : ["groq", "gemini"];
  for (const p of order) {
    upstream = p === "gemini" ? await tryGemini(messages, isTheme, wantStream) : await tryGroq(messages, isTheme, wantStream);
    if (upstream) { provider = p; break; }
  }
  if (!upstream) {
    res.status(429).json({ error: "Model is busy. Try again in a minute." });
    return;
  }

  const extra = { provider, ...(sources ? { sources } : {}), ...(searchNote ? { searchNote } : {}) };

  // Non-streaming (theme detection): reshape to { message: { content } }
  if (!wantStream) {
    const data = await upstream.json().catch(() => ({}));
    const content = provider === "gemini" ? geminiText(data) : stripThink(data.choices?.[0]?.message?.content || "");
    res.status(200).json({ message: { role: "assistant", content }, done: true, ...extra });
    return;
  }

  // Streaming (chat): translate provider SSE into Ollama-style NDJSON lines.
  // A model that answers 200 but produces no visible text (e.g. reasoning only) is treated as a failure:
  // it is skipped for a while and the next model/provider is tried, so the user never gets a blank reply.
  let headersSent = false;
  const write = (content, done, more = {}) => {
    if (!headersSent) {
      res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform" });
      headersSent = true;
    }
    res.write(JSON.stringify({ message: { role: "assistant", content }, done, ...more }) + "\n");
  };

  const pipeOnce = async (up, prov) => {
    const reader = up.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let outTokens = 0;
    let wrote = false;
    const filter = makeThinkFilter();
    const emit = (t) => { if (t) { wrote = true; write(t, false); } };
    const handle = (line) => {
      const t = line.trim();
      if (!t.startsWith("data:")) return;
      const data = t.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const obj = JSON.parse(data);
        if (prov === "gemini") {
          const text = geminiText(obj);
          if (obj.usageMetadata?.candidatesTokenCount) outTokens = obj.usageMetadata.candidatesTokenCount;
          emit(text);
        } else {
          const delta = obj.choices?.[0]?.delta?.content;
          emit(delta ? filter.push(delta) : "");
        }
      } catch {}
    };
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        lines.forEach(handle);
      }
      handle(buffer);
    } catch {}
    if (prov === "groq") emit(filter.flush());
    return { wrote, outTokens };
  };

  let cur = upstream, curProvider = provider;
  let result = await pipeOnce(cur, curProvider);
  for (let k = 0; k < 3 && !result.wrote; k++) {
    console.error(`[chat] ${curProvider} ${cur.modelName || ""} returned an empty reply, trying another model`);
    if (cur.cooldownMap && cur.modelName) cur.cooldownMap.set(cur.modelName, Date.now() + 90_000);
    let next = null, nextProvider = null;
    for (const p of order) {
      next = p === "gemini" ? await tryGemini(messages, isTheme, true) : await tryGroq(messages, isTheme, true);
      if (next) { nextProvider = p; break; }
    }
    if (!next) break;
    cur = next; curProvider = nextProvider;
    result = await pipeOnce(cur, curProvider);
  }
  if (!result.wrote) {
    if (!headersSent) { res.status(502).json({ error: "Model returned an empty reply. Try again." }); return; }
    write("", true, { provider: curProvider });
    res.end();
    return;
  }
  write("", true, { ...extra, provider: curProvider, ...(result.outTokens ? { eval_count: result.outTokens } : {}) });
  res.end();
}
