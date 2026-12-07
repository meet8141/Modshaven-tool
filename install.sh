#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${MODSHAVEN_REPO_URL:-https://github.com/meet8141/Modshaven-tool.git}"
BRANCH="${MODSHAVEN_BRANCH:-main}"
INSTALL_DIR="${INSTALL_DIR:-$HOME/Modshaven-tool}"
PORT="${PORT:-3000}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port|-p)
      PORT="${2:-3000}"
      shift 2
      ;;
    --dir|-d)
      INSTALL_DIR="${2:-$INSTALL_DIR}"
      shift 2
      ;;
    *)
      shift
      ;;
  esac
done

log() {
  printf '\033[1;34m[modshaven]\033[0m %s\n' "$1"
}

warn() {
  printf '\033[1;33m[modshaven]\033[0m %s\n' "$1"
}

fail() {
  printf '\033[1;31m[modshaven]\033[0m %s\n' "$1" >&2
  exit 1
}

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    fail "Missing required command: $1. Please install $1 and re-run."
  fi
}

require_cmd git
require_cmd node
require_cmd npm

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [[ "$NODE_MAJOR" -lt 20 ]]; then
  fail "Node.js >= 20 is required (found v$(node -v))."
fi

if [[ -d "$INSTALL_DIR/.git" ]]; then
  log "Updating existing installation in $INSTALL_DIR..."
  git -C "$INSTALL_DIR" fetch origin "$BRANCH"
  git -C "$INSTALL_DIR" checkout "$BRANCH"
  git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH"
else
  log "Cloning repository into $INSTALL_DIR..."
  git clone --branch "$BRANCH" --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"

detect_mods_dir() {
  local candidates=(
    "$HOME/.local/share/BeamNG/BeamNG.drive/current/mods"
    "$HOME/.local/share/BeamNG.drive/latest/mods"
    "$HOME/.local/share/BeamNG.drive/mods"
  )
  for candidate in "${candidates[@]}"; do
    if [[ -d "$candidate" ]]; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  printf '%s' "$HOME/.local/share/BeamNG/BeamNG.drive/current/mods"
}

if [[ ! -f ".env" ]]; then
  log "Creating .env from .env.example..."
  cp .env.example .env
  DETECTED_MODS_DIR="$(detect_mods_dir)"
  node -e "
    const fs = require('fs');
    let text = fs.readFileSync('.env', 'utf8');
    const updates = {
      MODS_DIR: process.env.MODS_DIR || process.argv[1],
      MONGODB_URI: process.env.MONGODB_URI,
      MONGODB_DB: process.env.MONGODB_DB,
      UPLOAD_R2_ENDPOINT: process.env.UPLOAD_R2_ENDPOINT,
      UPLOAD_R2_ACCESS_KEY_ID: process.env.UPLOAD_R2_ACCESS_KEY_ID,
      UPLOAD_R2_SECRET_ACCESS_KEY: process.env.UPLOAD_R2_SECRET_ACCESS_KEY,
      UPLOAD_R2_BUCKET_NAME: process.env.UPLOAD_R2_BUCKET_NAME,
      UPLOAD_R2_PUBLIC_URL: process.env.UPLOAD_R2_PUBLIC_URL,
      VIRUSTOTAL_API_KEY: process.env.VIRUSTOTAL_API_KEY,
    };
    for (const [k, v] of Object.entries(updates)) {
      if (!v) continue;
      const re = new RegExp('^' + k + '=.*$', 'm');
      if (re.test(text)) {
        text = text.replace(re, k + '=' + v);
      } else {
        text += '\n' + k + '=' + v;
      }
    }
    fs.writeFileSync('.env', text);
  " "$DETECTED_MODS_DIR"
  warn "Initialized $INSTALL_DIR/.env — fill in MONGODB_URI, UPLOAD_R2_*, and VIRUSTOTAL_API_KEY if needed."
fi

log "Installing dependencies..."
if [[ -f "package-lock.json" ]]; then
  npm ci
else
  npm install
fi

log "Building Next.js production bundle..."
npm run build

PID_FILE="$INSTALL_DIR/.modshaven.pid"
LOG_FILE="$INSTALL_DIR/.modshaven.log"

if [[ -f "$PID_FILE" ]]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [[ -n "$OLD_PID" ]] && kill -0 "$OLD_PID" >/dev/null 2>&1; then
    log "Stopping previous server (PID $OLD_PID)..."
    kill "$OLD_PID" >/dev/null 2>&1 || true
    sleep 1
  fi
  rm -f "$PID_FILE"
fi

if command -v pm2 >/dev/null 2>&1; then
  log "Starting Modshaven-tool via PM2 on port $PORT..."
  pm2 delete modshaven-tool >/dev/null 2>&1 || true
  PORT="$PORT" pm2 start npm --name modshaven-tool -- run start -- -p "$PORT"
  pm2 save >/dev/null 2>&1 || true
else
  log "Starting Modshaven-tool in background on port $PORT..."
  nohup env PORT="$PORT" ./node_modules/.bin/next start -p "$PORT" >"$LOG_FILE" 2>&1 &
  NEW_PID=$!
  echo "$NEW_PID" >"$PID_FILE"
fi

log "Waiting for server on http://localhost:$PORT..."
READY=0
for _ in $(seq 1 30); do
  if node -e "fetch('http://127.0.0.1:' + process.argv[1]).then(() => process.exit(0)).catch(() => process.exit(1))" "$PORT"; then
    READY=1
    break
  fi
  sleep 0.5
done

if [[ "$READY" -eq 1 ]]; then
  log "Modshaven-tool is up and running at http://localhost:$PORT"
  log "Config file: $INSTALL_DIR/.env"
  if [[ ! -x "$(command -v pm2 || true)" ]]; then
    log "Logs: $LOG_FILE (stop with: kill \$(cat $PID_FILE))"
  fi
else
  warn "Server started in background but did not respond within 15s. Check logs at $LOG_FILE"
fi

