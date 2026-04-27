# Agent Manager — instructions for Claude

A cross-platform desktop app (Tauri 2) for managing Claude Code-style agent
sessions, intended for environments where the official Claude Code app is
unavailable. Sessions are persisted in a local SQLite DB; agent runs use the
Claude Agent SDK via a bundled Bun-compiled sidecar.

## Architecture

```
┌───────────────────────────────────┐
│  React + TS frontend  (src/)      │
│  - Sidebar / Chat / dialogs       │
└──────────────┬────────────────────┘
               │ Tauri invoke + events
┌──────────────▼────────────────────┐
│  Rust backend  (src-tauri/src/)   │
│  - SQLite (rusqlite)              │
│  - OS keychain (keyring)          │
│  - Spawns sidecar per turn        │
└──────────────┬────────────────────┘
               │ stdio JSON-lines
┌──────────────▼────────────────────┐
│  Bun-compiled sidecar (sidecar/)  │
│  - @anthropic-ai/claude-agent-sdk │
│  - One process per prompt turn    │
└───────────────────────────────────┘
```

### Repo layout

- `src/` — React + TS frontend
  - `App.tsx`, `api.ts`, `types.ts`, `styles.css`
  - `components/` — `Sidebar`, `Chat`, `MessageItem`, `NewSessionDialog`, `SettingsDialog`
- `src-tauri/` — Rust backend (Tauri 2)
  - `src/lib.rs` — entrypoint, plugins, command registration
  - `src/db.rs` — SQLite (`rusqlite`, bundled)
  - `src/keychain.rs` — `ANTHROPIC_API_KEY` in OS keychain via `keyring`
  - `src/agent.rs` — sidecar spawning, stdout JSON-line parsing, event emission
  - `src/commands.rs` — Tauri commands invoked from the frontend
  - `src/models.rs` — `Session`, `Message` structs
  - `binaries/` — built sidecar binaries (`agent-sidecar-<target-triple>`),
    gitignored, regenerate with `bun run build:sidecar`
- `sidecar/` — Bun TypeScript sidecar
  - `src/index.ts` — reads args + one JSON-line on stdin, calls `query()`,
    streams events on stdout
  - `build.ts` — invokes `bun build --compile` and emits the binary into
    `src-tauri/binaries/` with the correct target-triple suffix

### IPC protocol (Rust → sidecar via stdio JSON-lines)

Stdin (one JSON line, then EOF or sidecar reads no more):
```json
{"prompt": "..."}
```

Args: `--cwd <path> --model <id> [--resume <sdk_session_id>]`
Env: `ANTHROPIC_API_KEY`

Stdout (newline-delimited JSON, one event per line):
- `{"type":"session","session_id":"<sdk-id>"}` — emitted on system/init
- `{"type":"message","data":<sdk message object>}` — every SDK message
- `{"type":"error","error":"..."}`
- `{"type":"done"}`

### SQLite schema

- `sessions(id, title, cwd, model, sdk_session_id, created_at, updated_at)`
- `messages(id, session_id, role, content_json, created_at)`

`content_json` for user-typed messages is `{type:"user_text", text}`. For
agent output, it's the raw SDK message (assistant/user/system/result), so
the frontend has full fidelity for rendering tool uses, results, etc.

### Resumption

On each turn, Rust starts a fresh sidecar. If the session has an
`sdk_session_id` from a prior turn, it's passed as `--resume`. The SDK
emits a new session id on `system/init`; we persist it for the next turn.

### Frontend events

Backend emits `agent:event` with payload `{ session_id, kind, data }`:
- `kind: "user_message"` — the prompt the user just sent
- `kind: "sdk_session"` — `{ sdkSessionId }`
- `kind: "message"` — full SDK message
- `kind: "error"` — `{ error }`
- `kind: "done"` — `{ code, stderr }`

## Dev workflow

```bash
bun install
cd sidecar && bun install && cd ..
bun run build:sidecar         # produces src-tauri/binaries/agent-sidecar-<triple>
bun run tauri:dev             # dev server + Tauri window
```

Set the API key once via the in-app Settings dialog (stored in the OS
keychain under service `com.gurgurich.agentmanager`).

## Important conventions

- **Permission mode is `bypassPermissions`** in the sidecar. The agent can
  edit files, run bash, etc. without prompting. The user's `cwd` choice in
  `NewSessionDialog` is the only gate. Add per-session toggle later if
  needed.
- **One sidecar process per turn.** Simpler than streaming-input mode and
  works fine for the chat UX. Interrupt = `child.kill()`.
- **Each commit must keep `CLAUDE.md` and `README.md` accurate.** Update
  both when architecture, IPC, schema, or dev workflow changes.

## Cross-platform status

- **macOS:** primary target, working.
- **Windows:** code is intended to be portable (no macOS-only crates beyond
  what Tauri pulls in). Untested. Build expected to work via `bun run
  build:sidecar` (Bun + Rust required) followed by `bun run tauri:build`.
  Verify and document any divergences when first built on Windows.
- **Linux:** not a stated requirement; should work given Tauri + keyring +
  rusqlite all support it, but unverified.

## Things that are intentionally out of scope (for now)

- Streaming-input multi-turn within one sidecar process — single-shot per
  turn is simpler and covers the chat use case.
- MCP server configuration UI — the SDK supports it; add later when needed.
- Per-session permission gates — `bypassPermissions` for now.
- Custom tool plugins, slash commands, hook configuration.
