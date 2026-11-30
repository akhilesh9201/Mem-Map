#!/bin/bash
# Double-click to start mem/map locally with Ollama (qwen).
cd "$(dirname "$0")" || exit 1

echo "== mem/map demo =="

# 1. Ollama
if ! curl -s -m 2 http://localhost:11434/api/tags >/dev/null 2>&1; then
  echo "Starting Ollama..."
  (ollama serve >/dev/null 2>&1 &)
  for i in 1 2 3 4 5 6 7 8 9 10; do
    sleep 1
    curl -s -m 2 http://localhost:11434/api/tags >/dev/null 2>&1 && break
  done
fi

# 2. Models (pulls only if missing)
for m in "qwen:0.5b" "qwen2.5:7b-instruct-q4_K_M"; do
  if ! ollama list 2>/dev/null | grep -q "^$m"; then
    echo "Pulling $m (one-time download)..."
    ollama pull "$m"
  fi
done

# 3. Dependencies
[ -d node_modules ] || npm install

# 4. Keep the Mac awake while this window is open
caffeinate -d -i &

# 5. Open the browser shortly after the server starts, then run Vite
(sleep 3; open "http://localhost:5174") &
echo "Starting app at http://localhost:5174  (close this window to stop)"
npm run dev
