import { useEffect, useState } from "react";
import {
  AuthMode,
  AuthStatus,
  SecretsBackend,
  clearApiKey,
  clearOauthToken,
  getAuthStatus,
  getSecretsBackend,
  getSummaryModel,
  importClaudeCliToken,
  setApiKey,
  setAuthMode,
  setOauthToken,
  setSecretsBackend,
  setSummaryModel,
} from "../api";
import { useModels } from "./ModelsContext";

function formatExpiry(ms: number | null): { text: string; expired: boolean } {
  if (ms === null) return { text: "no expiry on file", expired: false };
  const date = new Date(ms);
  const expired = ms < Date.now();
  const text = date.toLocaleString();
  return { text: expired ? `${text} (expired)` : text, expired };
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [backend, setBackend] = useState<SecretsBackend | null>(null);
  const [summaryModel, setSummaryModelState] = useState<string | null>(null);
  const [apiKeyValue, setApiKeyValue] = useState("");
  const [oauthValue, setOauthValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importInfo, setImportInfo] = useState<string | null>(null);
  const { models } = useModels();

  async function refresh() {
    try {
      const [s, b, m] = await Promise.all([
        getAuthStatus(),
        getSecretsBackend(),
        getSummaryModel(),
      ]);
      setStatus(s);
      setBackend(b);
      setSummaryModelState(m);
    } catch (e: any) {
      setError(String(e));
    }
  }

  async function changeSummaryModel(next: string) {
    if (next === summaryModel) return;
    await withBusy(async () => {
      await setSummaryModel(next);
      setSummaryModelState(next);
    });
  }

  useEffect(() => {
    refresh();
  }, []);

  async function changeBackend(next: SecretsBackend) {
    if (next === backend) return;
    if (
      next === "file" &&
      !confirm(
        "Switch to local-file storage?\n\nSecrets will move out of the OS keychain into a 0600-mode JSON file in your app data directory. Anything running as your user could read it (same as ~/.ssh or ~/.aws/credentials), but you'll never get keychain prompts again.",
      )
    ) {
      return;
    }
    if (
      next === "keychain" &&
      !confirm(
        "Switch to OS keychain storage?\n\nSecrets will move into the OS keychain. macOS will prompt the first time the app accesses each item; subsequent rebuilds may re-prompt because the binary signature changes.",
      )
    ) {
      return;
    }
    await withBusy(async () => {
      await setSecretsBackend(next);
      await refresh();
    });
  }

  async function withBusy(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e: any) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function changeMode(mode: AuthMode) {
    await withBusy(async () => {
      await setAuthMode(mode);
      await refresh();
    });
  }

  async function saveApiKey() {
    if (!apiKeyValue.trim()) return setError("Enter an API key");
    await withBusy(async () => {
      await setApiKey(apiKeyValue.trim());
      setApiKeyValue("");
      await refresh();
    });
  }

  async function removeApiKey() {
    await withBusy(async () => {
      await clearApiKey();
      await refresh();
    });
  }

  async function saveOauth() {
    if (!oauthValue.trim()) return setError("Enter an OAuth token");
    await withBusy(async () => {
      await setOauthToken(oauthValue.trim());
      setOauthValue("");
      setImportInfo(null);
      await refresh();
    });
  }

  async function removeOauth() {
    await withBusy(async () => {
      await clearOauthToken();
      setImportInfo(null);
      await refresh();
    });
  }

  async function importFromCli() {
    await withBusy(async () => {
      const t = await importClaudeCliToken();
      const exp = formatExpiry(t.expires_at);
      const sub = t.subscription_type ? ` · ${t.subscription_type}` : "";
      setImportInfo(`Imported${sub}. Expires: ${exp.text}`);
      await refresh();
    });
  }

  if (!status) {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <h2>Settings</h2>
          <div>Loading…</div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>

        <div className="row">
          <label>Secret storage</label>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => changeBackend("keychain")}
              disabled={busy}
              className={backend === "keychain" ? "primary" : ""}
              style={{ flex: 1, textAlign: "left" }}
            >
              {backend === "keychain" ? "● " : "○ "}OS keychain
            </button>
            <button
              type="button"
              onClick={() => changeBackend("file")}
              disabled={busy}
              className={backend === "file" ? "primary" : ""}
              style={{ flex: 1, textAlign: "left" }}
            >
              {backend === "file" ? "● " : "○ "}Local file
            </button>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-faint)" }}>
            Local file ({" "}
            <code>secrets.json</code>, mode 0600, in your app data
            directory) avoids macOS keychain prompts but is readable by
            anything running as your user — same model as{" "}
            <code>~/.ssh/</code> or <code>~/.aws/credentials</code>.
            Switching migrates existing secrets between backends.
          </div>
        </div>

        <div className="row">
          <label>Authentication mode</label>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => changeMode("oauth")}
              disabled={busy}
              className={status.mode === "oauth" ? "primary" : ""}
              style={{ flex: 1, textAlign: "left" }}
            >
              {status.mode === "oauth" ? "● " : "○ "}Claude subscription
              {status.has_oauth_token && (
                <span style={{ fontSize: 11, opacity: 0.7, marginLeft: 6 }}>· token saved</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => changeMode("api_key")}
              disabled={busy}
              className={status.mode === "api_key" ? "primary" : ""}
              style={{ flex: 1, textAlign: "left" }}
            >
              {status.mode === "api_key" ? "● " : "○ "}Anthropic API key
              {status.has_api_key && (
                <span style={{ fontSize: 11, opacity: 0.7, marginLeft: 6 }}>· key saved</span>
              )}
            </button>
          </div>
        </div>

        <div className="row">
          <label>Claude subscription token</label>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={importFromCli} disabled={busy}>
              Import from Claude Code CLI
            </button>
            {status.has_oauth_token && (
              <button className="danger" onClick={removeOauth} disabled={busy}>
                Remove
              </button>
            )}
          </div>
          {importInfo && (
            <div style={{ fontSize: 12, color: "var(--text-faint)" }}>{importInfo}</div>
          )}
          <div style={{ fontSize: 12, color: "var(--text-faint)" }}>
            Reads the OS keychain entry Claude Code stores after sign-in
            (service <code>Claude Code-credentials</code>), or
            <code> ~/.claude/.credentials.json</code> on older installs. If
            your token is expired, run <code>claude</code> in a terminal to
            refresh, then re-import.
          </div>
          <input
            type="password"
            value={oauthValue}
            onChange={(e) => setOauthValue(e.target.value)}
            placeholder={
              status.has_oauth_token ? "•••••• (stored in OS keychain)" : "or paste a token manually"
            }
          />
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              className="primary"
              onClick={saveOauth}
              disabled={busy || !oauthValue.trim()}
            >
              {busy ? "Saving…" : "Save token"}
            </button>
          </div>
        </div>

        <div className="row">
          <label>Anthropic API key</label>
          <input
            type="password"
            value={apiKeyValue}
            onChange={(e) => setApiKeyValue(e.target.value)}
            placeholder={
              status.has_api_key ? "•••••• (stored in OS keychain)" : "sk-ant-..."
            }
          />
          <div style={{ fontSize: 12, color: "var(--text-faint)" }}>
            Pay-per-token via console.anthropic.com. Sent as{" "}
            <code>ANTHROPIC_API_KEY</code> to the agent.
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            {status.has_api_key && (
              <button className="danger" onClick={removeApiKey} disabled={busy}>
                Remove
              </button>
            )}
            <button
              className="primary"
              onClick={saveApiKey}
              disabled={busy || !apiKeyValue.trim()}
            >
              {busy ? "Saving…" : "Save key"}
            </button>
          </div>
        </div>

        <div className="row">
          <label>Code summary model</label>
          <select
            value={summaryModel ?? ""}
            onChange={(e) => changeSummaryModel(e.target.value)}
            disabled={busy || !summaryModel}
          >
            {summaryModel && !models.some((m) => m.id === summaryModel) && (
              <option value={summaryModel}>{summaryModel}</option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name ? `${m.display_name} (${m.id})` : m.id}
              </option>
            ))}
          </select>
          <div style={{ fontSize: 12, color: "var(--text-faint)" }}>
            Used for the brain-icon summaries in the file outline. Separate
            from the per-session agent model. Defaults to the latest Haiku.
          </div>
        </div>

        {error && <div style={{ color: "var(--error)", fontSize: 13 }}>{error}</div>}

        <div className="actions">
          <button onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
