import { useEffect, useRef, useState } from "react";
import { useModels } from "./ModelsContext";

interface Props {
  modelId: string;
  onChange: (modelId: string) => void;
}

export function ModelPicker({ modelId, onChange }: Props) {
  const { models, loading, error, refresh } = useModels();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const current = models.find((m) => m.id === modelId);
  const label = current?.display_name ?? modelId;

  return (
    <div className="model-picker" ref={ref}>
      <button
        type="button"
        className="model-picker-trigger"
        onClick={() => setOpen((v) => !v)}
        title="Change model"
      >
        <span className="model-picker-label">{label}</span>
        <span className="model-picker-caret">▾</span>
      </button>
      {open && (
        <div className="model-picker-menu">
          <div className="model-picker-header">
            <span>Model</span>
            <button
              type="button"
              className="ghost"
              onClick={(e) => {
                e.stopPropagation();
                refresh();
              }}
              disabled={loading}
              title="Refresh model list from Anthropic"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
          {error && <div className="model-picker-error">{error}</div>}
          <div className="model-picker-list">
            {models.map((m) => (
              <button
                key={m.id}
                type="button"
                className={
                  "model-picker-item" + (m.id === modelId ? " selected" : "")
                }
                onClick={() => {
                  onChange(m.id);
                  setOpen(false);
                }}
              >
                <span className="model-picker-item-name">
                  {m.display_name ?? m.id}
                </span>
                <span className="model-picker-item-id">{m.id}</span>
              </button>
            ))}
            {models.length === 0 && (
              <div className="model-picker-empty">No models available.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
