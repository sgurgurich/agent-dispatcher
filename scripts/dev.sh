#!/usr/bin/env bash
# Launch Agent Manager in dev mode from THIS checkout (or worktree).
#
# Handles the things that have tripped us up before:
#   - runs from the script's own repo root, so worktrees Just Work
#   - kills any prior agent-manager dev process (cross-worktree)
#   - installs root + sidecar deps on first run
#   - always rebuilds the sidecar (fast; picks up sidecar/src changes)
#   - then `bun run tauri:dev` (cargo rebuilds only changed crates)
#
# Usage: ./scripts/dev.sh
#
# When new build steps are added (codegen, schema generation, asset copy,
# etc.), update this script so the next handoff still gets a working app
# from one command.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "▶ Agent Manager dev launcher"
echo "  repo: $REPO_ROOT"

for tool in bun cargo; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "✗ '$tool' not found on PATH" >&2
    case "$tool" in
      bun) echo "  install: https://bun.sh" >&2 ;;
      cargo) echo "  install: https://rustup.rs" >&2 ;;
    esac
    exit 1
  fi
done

echo "▶ Stopping any prior agent-manager dev processes…"
# Kill across worktrees — Vite's default port (1420) and the Tauri dev
# pipeline can't be shared, so only one instance can run at a time.
for pat in \
  "target/debug/agent-manager" \
  "target/release/agent-manager" \
  "node_modules/.bin/tauri dev" \
  "node_modules/@tauri-apps/cli" \
  "node_modules/.bin/vite"
do
  pkill -f "$pat" 2>/dev/null || true
done
sleep 1

if [ ! -d "node_modules" ]; then
  echo "▶ Installing root deps…"
  bun install
fi

if [ ! -d "sidecar/node_modules" ]; then
  echo "▶ Installing sidecar deps…"
  (cd sidecar && bun install)
fi

echo "▶ Rebuilding sidecar…"
bun run build:sidecar

echo "▶ Starting tauri:dev (cargo will rebuild changed crates)…"
exec bun run tauri:dev
