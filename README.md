# Agent Manager

A desktop app for managing Claude Code-style agent sessions, for environments
where the official Claude Code app is unavailable. Cross-platform via Tauri 2.

- Prompt, respond, and watch live updates (streaming tool uses, tool results,
  assistant text)
- Sessions persist in a local SQLite database, like the Claude Code app
- Per-session working directory (filesystem picker)
- Anthropic API key stored in the OS keychain — no Claude subscription needed

## Status

- macOS: working
- Windows: code is portable, untested — verify on first build (see
  [`CLAUDE.md`](./CLAUDE.md))
- Linux: unverified

## Stack

- **Frontend:** React + TypeScript (Vite)
- **App shell:** Tauri 2 (Rust)
- **Storage:** SQLite (`rusqlite`, bundled)
- **Auth:** OS keychain (macOS Keychain / Windows Credential Manager) via
  `keyring`
- **Agent runtime:** [`@anthropic-ai/claude-agent-sdk`](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk)
  inside a Bun-compiled sidecar binary, communicating with Rust over stdio
  JSON-lines

## Develop

Prerequisites: [Rust](https://rustup.rs) and [Bun](https://bun.sh).

```bash
bun install
cd sidecar && bun install && cd ..
bun run build:sidecar
bun run tauri:dev
```

On first launch, open **Settings** and paste your Anthropic API key. Then
**+ New** to create a session — pick a working directory and a model. Start
chatting.

## Build a release binary

```bash
bun run build:sidecar
bun run tauri:build
```

Output lands in `src-tauri/target/release/bundle/`.

## Layout

See [`CLAUDE.md`](./CLAUDE.md) for the full architecture, IPC protocol,
SQLite schema, and conventions.

```
src/                    React + TS frontend
src-tauri/              Tauri/Rust backend
sidecar/                Bun TS sidecar (Claude Agent SDK)
src-tauri/binaries/     Built sidecar binaries (gitignored)
```

## Caveats

- Agents run with `permissionMode: "bypassPermissions"` — they can edit
  files and run bash inside the chosen working directory without prompting.
  Choose the cwd accordingly.
- One sidecar process is spawned per prompt turn. Interrupting kills the
  process; the next prompt resumes the SDK session.
