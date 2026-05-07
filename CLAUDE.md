# Agent Manager — handoff notes for the next Claude

A cross-platform desktop app (Tauri 2) for managing Claude Code-style work,
intended for environments where the official Claude Code app is unavailable.
The data model has two levels: **projects** (workspaces tied to a directory,
placed in folders, drag-reorderable) and **agents** (individual Claude Code
chat threads inside a project, surfaced as tabs in the chat header). A
project always has at least one agent. Both are persisted in local SQLite;
agent runs use the Claude Agent SDK via a bundled Bun-compiled sidecar.

> **Repo on GitHub:** [`sgurgurich/agent-dispatcher`](https://github.com/sgurgurich/agent-dispatcher).
> The local directory is named `agent-manager`; the GitHub repo is
> `agent-dispatcher`. The Tauri product name and identifier are
> `Agent Manager` / `com.gurgurich.agentmanager`. Don't rename without asking.

---

## Read this first

If you are picking this up cold:

1. Skim this file end-to-end (it's the source of truth for layout, IPC, and
   conventions).
2. Run `cargo check` in `src-tauri/` and `bunx tsc --noEmit` at the repo
   root and inside `sidecar/` — all three should pass cleanly. If they
   don't, that's your starting point.
3. Run `bun run build:sidecar` to confirm the sidecar builds.
4. **Update `CLAUDE.md` and `README.md` in the same commit as any
   architecture, IPC, schema, command name, or workflow change.** This is
   a hard rule from the repo owner.

---

## Architecture

```
┌───────────────────────────────────┐
│  React + TS frontend  (src/)      │
│  - Sidebar / Chat / dialogs       │
└──────────────┬────────────────────┘
               │ Tauri invoke + events
┌──────────────▼────────────────────┐
│  Rust backend  (src-tauri/src/)   │
│  - SQLite (rusqlite, bundled)     │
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

Each prompt turn starts a fresh sidecar process. Across turns, SDK session
state is preserved by passing `--resume <sdk_session_id>`; we capture that
id from the SDK's `system/init` message and store it on the agent (each
agent within a project gets its own resumption token).

### Projects vs agents (terminology)

- **Project** — a workspace. Has a name, a `cwd`, optional folder placement,
  and a position. Contains one or more agents. Drag/drop reordering and
  folder grouping live at this level. Files panel + Code viewer scope to
  `project.cwd`.
- **Agent** — a single chat thread. Has a title, model, message history,
  and `sdk_session_id`. Multiple agents inside one project share the same
  `cwd` but are otherwise independent. Surfaced in the chat panel as a
  VS-Code-style tab strip; a "+" tab adds a new agent, the active tab is
  remembered per project via `localStorage["agent-manager:last-active-agent"]`.
- `AgentManager` (Rust) is the runtime that tracks running sidecar
  processes — it's keyed by `agent_id` (one running process per agent at a
  time). Don't confuse the data-model "agent" with this runtime; the
  identifiers happen to coincide.

---

## Repo layout

```
src/                        React + TS frontend
  App.tsx                   top-level layout, dialog state, refresh logic. Tracks `activeProjectId` (selected sidebar row); active agent inside that project is owned by `Chat.tsx`.
  api.ts                    thin wrappers around Tauri invoke + listen. Project / agent CRUD on top, then folders, auth, fs, models, summaries.
  types.ts                  Project, Agent, Folder, Message, AgentEvent, FALLBACK_MODELS
  styles.css                hand-rolled dark theme (no UI framework)
  components/
    Sidebar.tsx             folder-grouped **project** list with inline rename / hover-delete / pointer-event drag-and-drop reorder + drag-to-folder. Holds drag state locally; collapsed-folder set persists via localStorage. The DOM still uses `data-session-id` attributes — these are project ids; the attribute name is unchanged so existing CSS continues to work.
    Chat.tsx                Owns the active agent for the current project. Loads agents on project change, restores the last-active agent from `localStorage["agent-manager:last-active-agent"]`, renders a tab strip (with +, ×, double-click rename), then the message list and composer. Subscribes to `agent:event` filtered by `activeAgentId`.
    MessageItem.tsx         renders user_text / assistant / tool_use / tool_result / system / result
    NewProjectDialog.tsx    name, cwd picker, default-agent model selector. On submit calls `create_project` which atomically inserts the project and one agent (title="Main", model from the dialog).
    SettingsDialog.tsx      Auth (api_key | oauth) + secrets backend (keychain | file) + Code Summary Model picker
    ModelsContext.tsx       fetches live model list from Anthropic at startup; falls back to a small hardcoded set on failure
    ModelPicker.tsx         dropdown in chat header to swap the **active agent's** model on the fly (uses ModelsContext)
    FilesPanel.tsx          panel wrapper around FileTree (header with grip + "Files" label). Takes a `Project`, scopes the tree to `project.cwd`.
    FileTree.tsx            lazy-loaded recursive directory tree, scoped to a project's cwd. Calls `read_dir` with `projectId`.
    CodeViewer.tsx          read-only text viewer with line gutter; renders its own panel header (drag handle slot via `headerPrefix` prop); rejects binary; 2 MB cap. The "viewer" panel = `<CodeViewer projectId={...} headerPrefix={<DragHandle panelId="viewer"/>} />`. Selected-file state lives in App and is shared between FilesPanel + CodeViewer. Syntax highlighting via `src/syntax.ts` (shiki, github-dark-default theme, lazy singleton highlighter, per-line tokens rendered with inline `color` styles); falls back to plain text if extension is unsupported or highlighting fails. When the file's language has an outline parser registered (`src/parsers/index.ts`), a "Code | Outline" toggle appears in the header. Outline view (`Outline.tsx`) shows a collapsible tree of types/methods/fields, with children grouped by kind under collapsible group headers (Package / Imports / Types / Constructors / Fields / Methods / Initializers). Each row has a brain icon; clicking it calls `summarize_code` (Anthropic /v1/messages with the model from `prefs.summary_model`, defaulting to the latest Haiku — OAuth path uses `anthropic-beta: oauth-2025-04-20`) and replaces the section's body with a 1–3-sentence summary. The brain swaps to a `</>` icon to flip back. A "Summarize all" button in the outline toolbar generates summaries for every non-leaf node with concurrency 3. Summaries are cached server-side in the SQLite `summary_cache` table keyed by hash(path, code-hash, model, kind, name) — when a section's code changes the hash mismatches and a new summary is generated; stale entries with the same logical location are pruned by `prune_stale_summaries`. Each parser lives in `src/parsers/<lang>.ts` and returns `OutlineResult { nodes: OutlineNode[] }`. Currently registered: `java`. Add a language by importing the parser and adding it to the `PARSERS` map.

src-tauri/                  Rust backend (Tauri 2)
  Cargo.toml                deps: tauri 2, rusqlite (bundled), keyring 3 (with `apple-native` + `windows-native` + `linux-native-sync-persistent` features — without these the crate falls back to a no-op mock backend that silently drops writes), tokio, parking_lot, chrono, uuid, anyhow, thiserror, dirs
  tauri.conf.json           productName, identifier, externalBin sidecar entry
  capabilities/default.json shell:allow-spawn / allow-stdin-write / allow-kill scoped to the sidecar; dialog:default
  build.rs                  Tauri default
  src/
    main.rs                 thin entrypoint -> agent_manager_lib::run
    lib.rs                  Tauri builder, plugin init, .manage(Db) + .manage(Arc<AgentManager>), invoke_handler
    models.rs               Project, Agent, Folder, Message structs (serde)
    db.rs                   open(path), migrations (incl. one-shot sessions→projects+agents split), project + agent + folder + message + summary CRUD; Mutex<Connection> wrapped in Arc
    keychain.rs             generic get/set/clear over named slots; constants: API_KEY, OAUTH_TOKEN, AUTH_MODE
    oauth.rs                import_from_claude_cli — read OS keyring (service "Claude Code-credentials") then fall back to ~/.claude/.credentials.json
    fs.rs                   sandboxed read_dir/read_file scoped to a project's cwd (rejects path escapes; 2 MB cap; binary-byte detection)
    anthropic.rs            calls Anthropic's `/v1/models` to populate the live model picker; auth via keychain (api_key → x-api-key, oauth → bearer)
    menu.rs                 builds the OS application menu (Agent Manager / Edit / Window). Settings… → emits `menu:open-settings` to the frontend; shortcut Cmd/Ctrl+,
    agent.rs                AgentManager (HashMap<agent_id, CommandChild>); send_prompt looks up the agent + its project for cwd, spawns sidecar, parses stdout JSON-lines, persists+emits
    commands.rs             #[tauri::command] handlers; thin glue around db/agent/keychain/fs

  binaries/                 sidecar binaries land here (gitignored)
                            naming: agent-sidecar-<rustc-host-triple>[.exe]

sidecar/                    Bun TypeScript sidecar
  package.json              deps: @anthropic-ai/claude-agent-sdk
  src/index.ts              parseArgs -> readFirstJsonLine -> resolveClaudeCli -> query() -> stream messages
  build.ts                  invokes `bun build --compile` with target-triple suffix
```

---

## IPC: Rust ↔ sidecar (stdio JSON-lines)

**Rust spawns** the sidecar via `tauri_plugin_shell::ShellExt::shell().sidecar("agent-sidecar")`.

**Args passed by Rust:** `--cwd <abs path> --model <id> [--resume <sdk_session_id>]`

**Env passed by Rust** (one of, depending on `auth_mode` in keychain):
- `ANTHROPIC_API_KEY=<from keychain>` — when mode is `api_key` (default)
- `CLAUDE_CODE_OAUTH_TOKEN=<from keychain>` — when mode is `oauth`

The Claude Agent SDK accepts either; the sidecar itself does not branch.

**Stdin (one JSON line, then we move on):**
```json
{"prompt": "user-typed text including newlines"}
```
Why a JSON line and not a CLI arg: avoids Windows' 32K arg-length limit
and avoids needing to close stdin to signal EOF.

**Stdout (newline-delimited JSON, one event per line):**

| Event line                                        | Meaning                                  |
| ------------------------------------------------- | ---------------------------------------- |
| `{"type":"session","session_id":"<sdk-id>"}`      | First-turn-only: SDK's session_id from `system/init`. Persist as `agents.sdk_session_id` for next-turn `--resume`. (The sidecar still emits this verbatim — the type tag is `session` because that's the SDK's terminology.) |
| `{"type":"message","data":<sdk message object>}`  | Every SDK message. Persisted verbatim into `messages.content_json`. |
| `{"type":"error","error":"..."}`                  | Sidecar caught an exception. Sidecar exits non-zero after emitting. |
| `{"type":"done"}`                                 | Iterator exhausted normally. (Rust also detects exit via `CommandEvent::Terminated`.) |

The sidecar will not produce any other line on stdout. Logs go to stderr.

---

## SQLite schema

DB lives at `app.path().app_data_dir() / agent-manager.sqlite`.
On macOS that's `~/Library/Application Support/com.gurgurich.agentmanager/agent-manager.sqlite`.

```sql
CREATE TABLE projects (
  id TEXT PRIMARY KEY,             -- uuid v4
  name TEXT NOT NULL,              -- defaults to basename(cwd) if not provided at create
  cwd TEXT NOT NULL,
  folder_id TEXT,                  -- nullable; null = "Ungrouped". No FK (managed in app)
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE agents (
  id TEXT PRIMARY KEY,             -- uuid v4
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  model TEXT NOT NULL,
  sdk_session_id TEXT,             -- last SDK session id; null until first turn completes
  position INTEGER NOT NULL DEFAULT 0,  -- order within the project's tab strip
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_agents_project ON agents(project_id, position);

CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  role TEXT NOT NULL,              -- 'user' | 'assistant' | 'system' | 'result' | 'other'
  content_json TEXT NOT NULL,      -- raw SDK message JSON; user-typed messages use {"type":"user_text","text":"..."}
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_messages_agent ON messages(agent_id, created_at);

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
```

`content_json` is raw SDK message JSON: the frontend decodes blocks
(`text`, `tool_use`, `tool_result`) for rendering, so we have full
fidelity without versioning a custom schema.

### Migration from the old single-`sessions` schema

`db::migrate_to_projects_agents` runs at startup. If `projects` exists
already, it's a no-op. Otherwise it creates `projects` + `agents`, and if
the legacy `sessions` table is present:

1. Each session becomes one project (preserving the session id as the
   project id so folder placements/positions stay stable) plus one agent
   (fresh uuid; title="Main", inherits the session's model and
   `sdk_session_id`).
2. `messages` is rebuilt with `agent_id` instead of `session_id`; rows are
   re-pointed via the session→agent map.
3. `sessions` is dropped.

The migration runs in a single transaction and is idempotent.

---

## Tauri commands (exact names — frontend `invoke()` keys)

Defined in `src-tauri/src/commands.rs`, registered in `src-tauri/src/lib.rs`.

**Projects**

| Command                       | Args                                                    | Returns              |
| ----------------------------- | ------------------------------------------------------- | -------------------- |
| `create_project`              | `{ input: { name?, cwd, folder_id?, agent_title?, model } }` | `{ project, agent }` — atomically inserts the project and a default agent |
| `list_projects`               | —                                                       | `Project[]`          |
| `get_project`                 | `{ id }`                                                | `Project \| null`    |
| `delete_project`              | `{ id }`                                                | `void` — cascades to agents (and their messages) |
| `rename_project`              | `{ id, name }`                                          | `void`               |
| `move_project_to_folder`      | `{ id, folderId }`                                      | `void` — places at top of destination (folderId=null = ungrouped) |
| `reorder_projects_in_folder`  | `{ folderId, orderedIds }`                              | `void`               |

**Agents**

| Command              | Args                                                  | Returns              |
| -------------------- | ----------------------------------------------------- | -------------------- |
| `create_agent`       | `{ input: { project_id, title?, model } }`            | `Agent`              |
| `list_agents`        | `{ projectId }`                                       | `Agent[]` (ordered by `position`) |
| `get_agent`          | `{ id }`                                              | `Agent \| null`      |
| `delete_agent`       | `{ id }`                                              | `void` — cascades to messages |
| `rename_agent`       | `{ id, title }`                                       | `void`               |
| `update_agent_model` | `{ id, model }`                                       | `void` — takes effect on the agent's next prompt turn |
| `reorder_agents`     | `{ projectId, orderedIds }`                           | `void`               |
| `list_messages`      | `{ agentId }`                                         | `Message[]`          |
| `send_prompt`        | `{ agentId, prompt }`                                 | `void` (async; events follow) |
| `interrupt_agent`    | `{ agentId }`                                         | `void`               |
| `is_agent_running`   | `{ agentId }`                                         | `boolean`            |

**Auth / secrets**

| Command              | Args                                          | Returns              |
| -------------------- | --------------------------------------------- | -------------------- |
| `get_auth_status`    | —                                             | `{ mode, has_api_key, has_oauth_token }` |
| `set_auth_mode`      | `{ mode: "api_key" \| "oauth" }`              | `void`               |
| `set_api_key`        | `{ value }`                                   | `void`               |
| `clear_api_key`      | —                                             | `void`               |
| `set_oauth_token`    | `{ value }`                                   | `void`               |
| `clear_oauth_token`  | —                                             | `void`               |
| `import_claude_cli_token` | —                                        | `{ access_token, expires_at, subscription_type }` (writes to current secrets backend) |
| `get_secrets_backend` | —                                            | `"keychain" \| "file"` |
| `set_secrets_backend` | `{ backend }`                                | `void` — migrates all slots between backends and updates the preference file |

**Files / models / summaries / folders**

| Command              | Args                                          | Returns              |
| -------------------- | --------------------------------------------- | -------------------- |
| `read_dir`           | `{ projectId, path }`                         | `DirEntry[]` (sandboxed to project cwd; skips `.git`/`node_modules`/`.DS_Store`) |
| `read_file`          | `{ projectId, path }`                         | `FileContent` (text only; 2 MB cap; null-byte → binary error) |
| `list_anthropic_models` | —                                          | `Model[]` from `https://api.anthropic.com/v1/models` |
| `summarize_code`     | `{ input: { code, language, path?, kind?, name? } }` | `{ text, from_cache, model }` (cached server-side in `summary_cache`) |
| `get_summary_model`  | —                                             | `string` — model id used for outline summaries (defaults to latest Haiku) |
| `set_summary_model`  | `{ model }`                                   | `void`               |
| `list_folders`       | —                                             | `Folder[]` ordered by `position ASC` |
| `create_folder`      | `{ input: { name } }`                         | `Folder` (appended to the bottom; `position = max+1`) |
| `rename_folder`      | `{ id, name }`                                | `void` |
| `delete_folder`      | `{ id }`                                      | `void` — its projects move to the bottom of "Ungrouped" |
| `reorder_folders`    | `{ orderedIds }`                              | `void` — renumbers `position` to match the array |

> **Tauri arg-name gotcha:** Tauri converts Rust `snake_case` argument
> names to JS `camelCase` automatically. That's why the frontend passes
> `projectId` / `agentId` while Rust signatures use `project_id` /
> `agent_id`. `create_project`, `create_agent`, and `create_folder` each
> take a single struct named `input`, so the frontend wraps form data as
> `{ input: { ... } }`.

---

## Frontend events (Rust → React)

Single channel: event name `agent:event`, payload:

```ts
{ agent_id: string, kind: AgentEventKind, data: any }
```

Subscribers filter by `evt.agent_id === activeAgentId`. Kinds (see
`src/types.ts` and `src/components/Chat.tsx`):

- `user_message` — `{ type:"user_text", text }`. Emitted synchronously when
  `send_prompt` persists the user's prompt, before the sidecar boots.
- `sdk_session` — `{ sdkSessionId }`. Emitted on first-turn `system/init`;
  the agent's `sdk_session_id` is updated server-side so the next turn can
  resume.
- `message` — full SDK message object. The frontend appends a synthetic
  `Message` row immediately (negative `id` so it doesn't collide with DB
  ids) — the same message will also exist in the DB after the turn ends,
  so the next `listMessages()` call replaces the synthetic rows. Don't try
  to dedupe; just `setMessages([])` then refetch on agent switch (already
  done in `Chat.tsx`).
- `error` — `{ error }`. Surface in a banner; sets running=false.
- `done` — `{ code, stderr }`. Sets running=false.

---

## Build / run cheat sheet

Prereqs (dev machine only — end users only run the bundled binary):

- Rust (rustup, stable) — `~$HOME/.cargo/env`
- Bun — `~$HOME/.bun/bin`

```bash
# Single command — works from main checkout OR any worktree.
# (Re)installs deps if missing, kills any prior dev process across
# worktrees, rebuilds the sidecar, then `tauri:dev`.
./scripts/dev.sh

# Manual equivalents:
bun install
(cd sidecar && bun install)
bun run build:sidecar           # writes src-tauri/binaries/agent-sidecar-<triple>
bun run tauri:dev               # runs build:sidecar then `tauri dev`

# Verify only (fast)
(cd src-tauri && cargo check)
bunx tsc --noEmit
(cd sidecar && bunx tsc --noEmit)

# Release bundle
bun run build:sidecar
bun run tauri:build             # output in src-tauri/target/release/bundle/
```

The `package.json` scripts:

- `dev` — vite only
- `build` — `tsc && vite build`
- `build:sidecar` — `cd sidecar && bun run build` (which runs `bun run build.ts`)
- `build:all` — sidecar then frontend (used by `tauri.conf.json`'s `beforeBuildCommand`)
- `tauri:dev` — sidecar then `tauri dev`
- `tauri:build` — `tauri build`

---

## Sidecar binary naming

Tauri's `externalBin` requires the binary name to be exactly
`<configured-name>-<rustc-host-triple>[.exe]`. The configured name in
`tauri.conf.json` is `binaries/agent-sidecar`, so the file lands as e.g.
`src-tauri/binaries/agent-sidecar-aarch64-apple-darwin`. `sidecar/build.ts`
auto-detects the host triple via `rustc -vV`. Don't hard-code triples.

For multi-arch macOS builds (Intel + Apple Silicon), build twice on each
host or use `cargo install --target` cross-compilation; not yet wired up.

---

## Auth

Two auth modes, user-selectable in Settings. Three slots — `anthropic_api_key`,
`claude_code_oauth_token`, `auth_mode` — stored via a **pluggable backend**
in `secrets.rs`:

| Backend     | Where                                             | Trade-off |
| ----------- | ------------------------------------------------- | --------- |
| `keychain`  | OS keychain via `keyring` crate (service `com.gurgurich.agentmanager`) | Most secure; macOS re-prompts when the binary signature changes (every dev rebuild). |
| `file`      | `app_data_dir/secrets.json` (mode 0600 on Unix)   | No prompts ever; readable by anything running as the user — same model as `~/.ssh/` or `~/.aws/credentials`. |

The active backend is recorded in `app_data_dir/secrets-backend.txt`
(plaintext, one of `keychain` / `file`). Default is `keychain` for new
installs to preserve security; users toggle in Settings ▸ Secret storage,
and `set_backend` migrates existing slots from old to new backend before
switching the pref. Read on every `send_prompt`; passed to the sidecar as
**either** `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` based on
`auth_mode`. Never logged; never sent to the frontend.

**Non-secret prefs (`prefs.rs`):** `app_data_dir/prefs.json`, plain JSON,
holds non-secret per-user settings. Currently one key: `summary_model`
(defaults to `claude-haiku-4-5-20251001`) — the model used for the
outline-view brain-icon summaries. Set via `set_summary_model` Tauri
command. Kept separate from secrets and from `agents.model` so the
per-agent model and the cheap summary model don't conflict.

**OAuth import (`oauth.rs`):** `import_claude_cli_token` looks up the
Claude Code CLI's credentials in two places, in order:

1. **OS keyring** — service `Claude Code-credentials`, account = current OS
   username (`$USER` / `$USERNAME` / `$LOGNAME`). On macOS this is the
   default for recent Claude Code versions. Stored value has the same
   `{"claudeAiOauth": {...}}` JSON shape as the file.
2. **`~/.claude/.credentials.json`** — older fallback for installs that
   never migrated to the OS keychain.

The extracted `claudeAiOauth.accessToken` is written to our own keychain
slot (`claude_code_oauth_token`). The imported value is a snapshot — Claude
Code refreshes its own credentials on use, so when the saved token expires,
run `claude` once to refresh and re-import.

The Agent SDK accepts either credential natively; the sidecar does not branch.

---

## Permission model (important)

The sidecar invokes the SDK with:

```ts
permissionMode: "bypassPermissions"
systemPrompt: { type: "preset", preset: "claude_code" }
```

So agents **will edit files and run bash inside the project's cwd without
prompting**. The user's only gate is the directory picker in
`NewProjectDialog`. Document this clearly in any UI changes.

If you add a per-agent (or per-project) toggle later, plumb it through:
1. `agents` table — new column `permission_mode TEXT NOT NULL DEFAULT 'bypassPermissions'`
2. `Agent` struct + types.ts
3. UI — either a setting in the agent tab context menu, or per-project in `NewProjectDialog`
4. Pass through to sidecar via a new `--permission-mode` arg
5. Default to `acceptEdits` or `default` for the safer mode

---

## Common pitfalls

- **Capability JSON for `shell:`**: must use the object form
  `{ "identifier": "shell:allow-spawn", "allow": [{ "name": "binaries/agent-sidecar", "sidecar": true, "args": true }] }`. Plain
  `"shell:allow-spawn"` won't pass schema validation. Same for
  `allow-stdin-write` and `allow-kill`.
- **Tauri arg case** (see Tauri commands table): Rust `session_id` ↔ JS
  `sessionId`. Forgetting this causes silent "missing argument" errors.
- **Don't double-write `main.tsx`/`App.css`**: the scaffold ships
  `App.css` and `assets/react.svg` — deleted. New styles live in
  `src/styles.css`.
- **Sidecar TS strict types**: the SDK types for individual content
  blocks are union-heavy. The current `MessageItem.tsx` uses a relaxed
  `ContentBlock` with optional fields and `any` for `input`/`content` —
  fine, but if you tighten types, expect a lot of narrowing.
- **`sidecar/src/index.ts` reads stdin lazily**: it `await`s the first
  newline. Rust writes the JSON line *after* `spawn()`. If you ever need
  to send more than one line of input, you must change the read loop —
  current code returns after the first `\n`.
- **Claude CLI binary lookup**: the Agent SDK spawns the official Claude
  Code CLI under the hood. `bun build --compile` doesn't bundle the
  optional `@anthropic-ai/claude-code-<platform>` package, so the sidecar
  resolves a host-installed `claude` at runtime via `resolveClaudeCli()`
  (env `CLAUDE_CODE_EXECUTABLE`, then `~/.local/bin/claude`,
  `~/.claude/local/claude`, `/opt/homebrew/bin/claude`,
  `/usr/local/bin/claude`, `/usr/bin/claude`) and passes it as
  `options.pathToClaudeCodeExecutable`. If none exists, the SDK errors
  with "Native CLI binary for &lt;triple&gt; not found".
- **Resume id only updates on `system/init`**: if a turn errors before
  `system/init`, no `sdk_session_id` is captured. Subsequent turns will
  still work (they just start a fresh SDK session, losing context). The
  user-typed messages are still in `messages` so the chat history isn't
  lost from the user's view, only from the SDK's memory.
- **Per-platform binaries are gitignored**: another dev cloning the repo
  must `bun run build:sidecar` before `tauri dev` will succeed.

---

## Debugging the sidecar standalone

```bash
cd sidecar
ANTHROPIC_API_KEY=sk-ant-... bun run src/index.ts \
  --cwd "$(pwd)" --model claude-sonnet-4-6 <<<'{"prompt":"hello, what is 2+2?"}'
```

You'll see the JSON event stream on stdout. Useful for isolating
SDK/network/auth issues from Tauri/IPC issues.

---

## Cross-platform status

| Platform | Status                    |
| -------- | ------------------------- |
| macOS    | Working (primary target)  |
| Windows  | Working (verified 2026-04-27 via `bun run tauri:dev` on Windows 11). Sidecar binary lands as `agent-sidecar-x86_64-pc-windows-msvc.exe`. Keyring backend is Credential Manager. |
| Linux    | Unverified, expected to work. |

When verifying Windows: pay attention to (a) sidecar binary naming
including `.exe`, (b) keyring backend (Credential Manager), (c) any path
separators in the cwd picker output.

---

## Things intentionally out of scope (until asked)

- Streaming-input multi-turn within one sidecar process (single-shot per
  turn is simpler; resume covers continuity).
- MCP server configuration UI.
- Per-session permission gates (currently `bypassPermissions`).
- Custom tool plugins, slash commands, hook configuration.
- Multi-arch macOS builds (Intel + Apple Silicon universal binary).
- Auto-update / signing / notarization.

---

## Repo conventions

- **Update `CLAUDE.md` and `README.md` in every commit** that changes
  architecture, IPC, schema, command names, dev workflow, or the TODO
  surface area. Owner-imposed rule.
- **Keep `scripts/dev.sh` in sync with new build steps.** It's the
  one-command launcher (and the one we point users at). When you add a
  new generated artifact, dep, or build phase, add it to the script so
  the next handoff still gets a working app from `./scripts/dev.sh`.
- **Commits are squashed-style narrative**: subject is short, body is
  1–2 short paragraphs explaining why and the user-visible change.
- **No `.unwrap()` in production paths** — use `anyhow` / `?` and map
  to `String` at the Tauri command boundary (see
  `commands::err_to_string`). Setup-time `expect()` in `lib.rs::setup`
  is OK because failure there means the app can't start anyway.
- **No comments unless the WHY is non-obvious.** The codebase relies on
  named identifiers and this file for context.
- **Don't introduce a UI framework.** Hand-rolled CSS in
  `src/styles.css` is the entire styling system. Adding Tailwind / MUI /
  etc. is a larger discussion.
- **Layout via `react-resizable-panels` v3** (only frontend dep beyond
  React + Tauri itself). Used for the three-column workspace and the
  Explorer's inner tree/viewer split. Sizes auto-persist per
  `autoSaveId` (`agent-manager:main`, `agent-manager:explorer`). Pinned
  to `^3` because v4 changed the public API (`PanelGroup` → `Group`,
  `PanelResizeHandle` → `Separator`, `autoSaveId` → `useDefaultLayout`
  hook); upgrading is a deliberate refactor, not a passive bump.
- **Panel layout system lives in `src/components/PanelLayout.tsx`.**
  Layout is a **binary tree** (`LayoutNode`) — each node is either a
  `leaf` holding a `PanelId` (`"sidebar" | "chat" | "files" | "viewer"`),
  or a `split` (`horizontal` | `vertical`) holding two children + their
  size percentages. Default tree: `sidebar` left, then `chat` and a
  `files`-over-`viewer` vertical stack on the right. Storage key is
  `agent-manager:layout-tree-v2` (bumped from v1 when the explorer panel
  was split into separate `files` and `viewer` panels — old layouts cleanly
  fall back to the new default rather than failing validation silently).
  `App.tsx` renders the tree recursively into nested
  `PanelGroup`/`Panel`/`PanelResizeHandle` from `react-resizable-panels`.

  **Drop zones are 5-way (VS Code style):** top / right / bottom / left
  edge wedges (each 25% from the panel edge) plus a center 50% × 50%
  rectangle. Drop on an edge = split that panel in that direction with
  the dragged panel on that side. Drop on center = swap the two panels.
  Visualized as an SVG `<path>` overlay (drawn with
  `viewBox="0 0 100 100"` + `preserveAspectRatio="none"` so it
  stretches), plus a translucent "drop preview" rect showing the future
  panel position.

  **Auto-collapse:** removing a leaf from a split that then has only
  one child collapses the split to that child. So the tree always has
  exactly 3 leaves and the minimum number of splits to bind them.

  Drag is **pointer-event-based**, not HTML5 drag-and-drop. WebKit
  drops `drop` events erratically when state changes during `dragover`.
  Instead: `pointerdown` on the grip → document-level `pointermove`
  resolves the cursor target via
  `document.elementFromPoint(...).closest('[data-drop-panel]')`, then
  computes the zone via cursor-relative-to-rect math
  (`computeZone(x,y)`) → `pointerup` commits the reorder.

  **Persistence:** the entire tree (with sizes) is serialized to
  `localStorage["agent-manager:layout-tree"]`. Resizes feed back via
  each `PanelGroup`'s `onLayout` → `setSizesAt(path, [a, b])`. Each
  leaf `Panel` is keyed by `panel:<panelId>` so the library's internal
  state tracks panels by identity, not position; sizes set in the new
  parent group's `defaultSize` come from the tree on first mount.
  Nested groups receive a path-derived `id` so the library scopes its
  internal state correctly per group instance.
