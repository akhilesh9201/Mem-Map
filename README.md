# mem/map

**AI chat with a memory you can see and steer.**

Most AI assistants forget you between chats, or remember in a black box. mem/map turns the conversation you're already having into **themes** you can see, link and carry into a new chat on purpose.

**Live demo:** https://memmap-wine.vercel.app/

It started with a show about data compression and a question: could AI memory be compact and reusable, so a few lines stand in for pages of chat?

## What it does

- **Automatic themes.** Chats are grouped into typed, linked themes as you talk.
- **Knowledge base.** Browse and search every theme across all conversations.
- **Fork and inject.** Start a new chat from a theme, or inject a theme into an existing one.
- **"Memory used" line.** See which themes shaped each answer.
- **Documents.** Attach a PDF or Word file; it is parsed in your browser.
- **Web search.** Current-events questions are answered with sources.
- **Phone-friendly.** Drawer with recents, bottom sheets, Stop / Regenerate / Edit / Copy.

## A note on how it was built

This is a prototype, designed and built solo in about two months by a product designer, working with AI (Claude). It has no automated tests and no usage data yet. The code favours getting an idea working over polish, so expect rough edges. Issues and pull requests are welcome.

## Run it locally (free, private, uses Ollama)

```bash
npm install
ollama pull qwen2.5:7b-instruct-q4_K_M
npm run dev        # http://localhost:5174
```

In dev mode the app talks to a local [Ollama](https://ollama.com) through a Vite proxy. Web search is off locally.

## Deploy your own (Vercel, free tiers)

1. Fork this repo and import it into [Vercel](https://vercel.com).
2. Add environment variables (all have free tiers):

| Variable | Needed? | What it's for |
| --- | --- | --- |
| `GROQ_API_KEY` | One of Groq or Gemini | Main chat and theme model |
| `GEMINI_API_KEY` | One of Groq or Gemini | Documents, web answers, fallback |
| `FIRECRAWL_API_KEY`, `EXA_API_KEY`, `TAVILY_API_KEY` | Optional | Better web search. Without them it falls back to keyless Google News and Wikipedia |
| `GROQ_CHAT_MODEL`, `GROQ_THEME_MODEL`, `GEMINI_MODELS` | Optional | Override the default models |
| `RATE_LIMIT_PER_MIN` | Optional | Per-IP request limit (default 60) |

3. Deploy. Never commit keys; the app reads them only from environment variables.

## Your data: where it lives

- **Stored in your own browser.** Chats, themes, and attached documents are saved in your browser's localStorage (keys `memmap:v1` and `memmap:docs:v1`) on the device you use. There is no database and no account.
- **Not synced.** Another browser or device starts empty. Clearing site data or using a private window erases everything, and it can't be recovered.
- **What leaves your browser.** Each message, plus the themes used as memory, is sent to this app's `/api/chat` function and on to the model provider (Groq or Gemini). Web-search questions also go to a search provider. The app itself doesn't save these requests, but the providers have their own privacy policies, so don't paste anything sensitive.
- **Local mode is private.** With Ollama (`npm run dev`), nothing leaves your machine.

## How it's put together

- `src/`: React + Vite front end. `App.jsx` holds state, sending, theme detection and persistence (localStorage).
- `api/chat.js`: one serverless function. Picks a model, falls back to another when one is busy or returns an empty reply, adds web search, and streams the reply.
- Chats and themes are stored only in your browser.

## Known limits

- Rate limits and model cooldowns are in memory, so they reset when the serverless instance restarts.
- `api/chat.js` does a lot in one file and would be worth splitting.
- Themes can't be edited by hand yet.

## License

[MIT](LICENSE). Use it, change it, share it, just keep the notice.
