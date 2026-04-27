import type { Session } from "../types";

interface Props {
  sessions: Session[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onSettings: () => void;
}

export function Sidebar({ sessions, activeId, onSelect, onNew, onSettings }: Props) {
  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="sidebar-title">Agent Manager</div>
        <button className="primary" onClick={onNew}>+ New</button>
      </div>
      <div className="session-list">
        {sessions.length === 0 && (
          <div style={{ padding: 12, color: "var(--text-faint)", fontSize: 13 }}>
            No sessions yet. Click "+ New" to create one.
          </div>
        )}
        {sessions.map((s) => (
          <div
            key={s.id}
            className={`session-item ${activeId === s.id ? "active" : ""}`}
            onClick={() => onSelect(s.id)}
          >
            <div className="name">{s.title}</div>
            <div className="meta">{s.cwd}</div>
          </div>
        ))}
      </div>
      <div className="sidebar-footer">
        <button className="ghost" onClick={onSettings} style={{ flex: 1 }}>
          Settings
        </button>
      </div>
    </aside>
  );
}
