import { useEffect, useState } from "react";
import { clearApiKey, hasApiKey, setApiKey } from "../api";

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    hasApiKey().then((s) => setHasKey(s.has_key));
  }, []);

  async function save() {
    if (!value.trim()) {
      setError("Enter an API key");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setApiKey(value.trim());
      setHasKey(true);
      setValue("");
    } catch (e: any) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    try {
      await clearApiKey();
      setHasKey(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>
        <div className="row">
          <label>Anthropic API key</label>
          <input
            type="password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={hasKey ? "•••••• (stored in OS keychain)" : "sk-ant-..."}
          />
          <div style={{ fontSize: 12, color: "var(--text-faint)" }}>
            Stored securely in your OS keychain. Used as ANTHROPIC_API_KEY for the agent.
          </div>
        </div>
        {error && <div style={{ color: "var(--error)", fontSize: 13 }}>{error}</div>}
        <div className="actions">
          {hasKey && (
            <button className="danger" onClick={clear} disabled={busy}>
              Remove
            </button>
          )}
          <button onClick={onClose} disabled={busy}>Close</button>
          <button className="primary" onClick={save} disabled={busy || !value.trim()}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
