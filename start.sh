#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "========================================================"
echo "  TubeVault MMSub - YouTube Downloader & Myanmar Subs"
echo "========================================================"
echo

if command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="python3"
elif command -v python >/dev/null 2>&1; then
  PYTHON_BIN="python"
else
  echo "[ERROR] Python 3.12+ is required but was not found on PATH." >&2
  exit 1
fi

if ! "$PYTHON_BIN" -c "import fastapi, uvicorn, yt_dlp" >/dev/null 2>&1; then
  echo "[INFO] Installing backend Python dependencies..."
  "$PYTHON_BIN" -m pip install -r backend/requirements.txt
fi

if [ ! -f "frontend/dist/index.html" ]; then
  echo "[INFO] frontend/dist not found. Building frontend bundle..."
  if ! command -v npm >/dev/null 2>&1; then
    echo "[ERROR] Node.js / npm is required to build the frontend." >&2
    exit 1
  fi
  (
    cd frontend
    if [ ! -d "node_modules" ]; then
      if [ -f "package-lock.json" ]; then
        npm ci
      else
        npm install
      fi
    fi
    npm run build
  )
fi

export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-8000}"
APP_URL="http://${HOST}:${PORT}"

echo "[INFO] Starting TubeVault MMSub at ${APP_URL}"
echo "[INFO] Press Ctrl+C to stop the server."
echo

if [ -z "${NO_BROWSER:-}" ] && [ -z "${CI:-}" ]; then
  if command -v open >/dev/null 2>&1; then
    (sleep 2 && open "$APP_URL" >/dev/null 2>&1) &
  elif command -v xdg-open >/dev/null 2>&1; then
    (sleep 2 && xdg-open "$APP_URL" >/dev/null 2>&1) &
  fi
fi

exec "$PYTHON_BIN" run.py
