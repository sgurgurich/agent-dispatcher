# Roadmap

Pickup list for the next session. Each item has enough context for a cold start. Order is the user's priority.

## 1. Per-agent model selector in the tab strip

Today: the model picker in the chat header swaps the **active agent's** model. Works, but it's tucked next to the project name and easy to miss when you have several agents open.

Goal: surface model choice on every agent tab so you can see at a glance which model each tab uses, and click to swap without making it the active tab.

Plan:
- Show a small model badge on each tab in [`AgentTabs`](src/components/Chat.tsx) — e.g. `Main · sonnet` (truncated id, with full id in the tooltip).
- Right-click a tab → context menu with "Change model…" → opens a small popover that reuses `ModelPicker` against that agent's id.
- Or: alt-click the tab to cycle through recent models. Pick whichever feels lighter.
- The existing `updateAgentModel` command already accepts `{ id, model }`, so no backend work — purely UI.

## 2. Themes

Today: the dark theme lives in `:root` in [`styles.css`](src/styles.css) (`--bg`, `--accent`, etc.). No light mode.

Goal: ship at least dark + light, and a Settings dropdown to pick.

Plan:
- Move all colors to CSS variables on `:root` (most are already there). Audit for any hardcoded hex values — there are a few in `styles.css` (the banner `#3a2a1a`, etc.) — convert those to vars.
- Add a `data-theme` attribute on `<html>` and theme-specific override blocks: `[data-theme="light"] { --bg: #fafafa; ... }`.
- Persist the choice in `prefs.json` via a new `prefs::THEME` slot (mirror `summary_model`). Add `get_theme` / `set_theme` Tauri commands. Apply on app boot in [`App.tsx`](src/App.tsx) before first paint to avoid a flash.
- For shiki: it currently hardcodes `github-dark-default` in [`syntax.ts`](src/syntax.ts). On theme change, swap to `github-light-default` or similar — `createHighlighter` takes a list of themes, so load both up front and pick at render time.
- Settings row: "Theme" → `system` / `light` / `dark`. Default `system`, which checks `window.matchMedia("(prefers-color-scheme: dark)")`.

## 3. Auto-summarize project + Settings toggle

Today: outline summaries are user-triggered (brain icon or "Summarize all"). Cached in `summary_cache` keyed by code hash so re-runs are free.

Goal: optionally walk the whole project on first open and pre-warm the summary cache, so the outline is instant when the user navigates around.

Plan:
- New pref `auto_summarize_on_open` (boolean, default off) — adds a Settings row "Auto-summarize project files on open". Possibly a second pref for "languages to auto-summarize" so it doesn't fire on languages without an outline parser yet.
- New backend command `auto_summarize_project(project_id)`: walks the project cwd, filters by extensions registered in `parsers/`, parses each file's outline, and calls `summarize` for each non-leaf node. Concurrency 3 like `Summarize all`. Skip cached entries (already implicit — `summarize` returns cached). Emit a progress event so the frontend can show a status pill.
- Either run on project switch (if pref is on) or expose a "Pre-warm" button in the project header. Probably both.
- Cost guardrails: rough token/$ estimate before kicking off (file count × avg method count × Haiku rate). Show in a confirm() if the estimate exceeds, say, $0.20. The user has Pro so it's mostly about not surprising them.

## 4. Third view: Synopsis

Today: file panel has Code | Outline. Per-file.

Goal: a project-level Synopsis view showing what the project does at the top, key components/modules below, drill-down on click.

Plan:
- Add a fourth panel id `"synopsis"` to [`PanelLayout.tsx`](src/components/PanelLayout.tsx), or replace `viewer` when no file is selected.
- Render hierarchically:
  1. **Project overview** — single paragraph: "This is a Tauri 2 + React desktop app that…". Stored alongside `summary_cache` as a special row keyed by project_id with no path.
  2. **Top-level modules / components** — auto-detected from directory structure (folders containing > N source files) with a one-line summary each.
  3. **Drill-down** — click a module → expand to show its files + outline summaries (reuse `Outline.tsx` rendering).
- Generation: lean on the per-section summaries from #3. The module summary becomes a Haiku synthesis prompt over its files' summaries. The project summary is one more synthesis pass over the module summaries — bottom-up. Cache each level in `summary_cache` with a `level` discriminator (or a new `synopsis_cache` table — probably cleaner since the cache key shape differs).
- "Regenerate Synopsis" button to bust the synopsis-level cache when the user wants a fresh take.

## 5. Windows support

Today: Tauri compiles for Windows in theory, but never been tried. Likely friction:
- **Sidecar resolution** in [`sidecar/src/index.ts`](sidecar/src/index.ts) — `resolveClaudeCli` only checks Unix-y paths (`~/.local/bin/claude` etc.). Add Windows paths: `%USERPROFILE%\AppData\Local\…`, look for `claude.exe`, search `PATH`.
- **OAuth import** in [`oauth.rs`](src-tauri/src/oauth.rs) — keyring service name and credentials.json fallback path are macOS-shaped. Confirm where Claude Code Windows actually stores its token (likely Windows Credential Manager via the same `keyring` crate, but the account name format may differ).
- **Path handling** — `fs.rs` uses forward slashes throughout. `canonicalize` on Windows produces UNC paths (`\\?\C:\...`) which break `starts_with` if the project cwd was given without the prefix. Normalize both sides.
- **Build target** — `bun build --compile` needs `--target=bun-windows-x64`. Update [`sidecar/build.ts`](sidecar/build.ts) to detect host triple and produce `agent-sidecar-x86_64-pc-windows-msvc.exe` for Windows hosts.
- **Menu shortcuts** — `Cmd+,` won't work; `menu.rs` already uses `CmdOrCtrl` so this should be fine, but verify.
- **Test plan**: dev VM, fresh checkout, install Bun + Rust + node toolchain, `./scripts/dev.sh` (probably needs a `dev.ps1` companion), reproduce the 4-panel layout and at least one prompt turn.

## Misc nice-to-haves (not prioritized)

- Per-agent permission_mode toggle (see CLAUDE.md "Permission model" section for the plumbing sketch).
- Agent reordering via tab drag-and-drop. Backend command `reorder_agents` already exists.
- Session search across all messages.
- Export project conversation history to markdown.
