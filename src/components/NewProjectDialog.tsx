import { useState } from "react";
import { createProject, pickDirectory, type ProjectWithAgent } from "../api";
import { useModels } from "./ModelsContext";

interface Props {
  onClose: () => void;
  onCreated: (result: ProjectWithAgent) => void;
}

export function NewProjectDialog({ onClose, onCreated }: Props) {
  const { models } = useModels();
  const [name, setName] = useState("");
  const [cwd, setCwd] = useState("");
  const [model, setModel] = useState(() => {
    const sonnet = models.find((m) => m.id.includes("sonnet"));
    return sonnet?.id ?? models[0]?.id ?? "claude-sonnet-4-6";
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick() {
    const dir = await pickDirectory();
    if (dir) setCwd(dir);
  }

  async function submit() {
    if (!cwd.trim()) {
      setError("Pick a working directory");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await createProject({
        name: name.trim() || undefined,
        cwd,
        model,
      });
      onCreated(result);
    } catch (e: any) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>New Project</h2>
        <div className="row">
          <label>Name (optional — defaults to folder name)</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. payment-service"
          />
        </div>
        <div className="row">
          <label>Working directory</label>
          <div className="picker">
            <input
              value={cwd}
              onChange={(e) => setCwd(e.target.value)}
              placeholder="/path/to/project"
            />
            <button onClick={pick}>Browse…</button>
          </div>
        </div>
        <div className="row">
          <label>Model for the default agent</label>
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name ?? m.id}
              </option>
            ))}
          </select>
        </div>
        {error && <div style={{ color: "var(--error)", fontSize: 13 }}>{error}</div>}
        <div className="actions">
          <button onClick={onClose} disabled={busy}>Cancel</button>
          <button className="primary" onClick={submit} disabled={busy}>
            {busy ? "Creating…" : "Create"}
          </button>
        </div>
      </div>
    </div>
  );
}
