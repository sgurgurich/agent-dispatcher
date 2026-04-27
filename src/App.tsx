import { useCallback, useEffect, useState } from "react";
import "./styles.css";
import { hasApiKey, listSessions } from "./api";
import { Sidebar } from "./components/Sidebar";
import { Chat } from "./components/Chat";
import { NewSessionDialog } from "./components/NewSessionDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import type { Session } from "./types";

function App() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [needsKey, setNeedsKey] = useState(false);

  const refresh = useCallback(async () => {
    const list = await listSessions();
    setSessions(list);
    if (!activeId && list.length > 0) setActiveId(list[0].id);
  }, [activeId]);

  useEffect(() => {
    refresh();
    hasApiKey().then((s) => setNeedsKey(!s.has_key));
  }, []);

  const active = sessions.find((s) => s.id === activeId) ?? null;

  return (
    <div className="app">
      <Sidebar
        sessions={sessions}
        activeId={activeId}
        onSelect={setActiveId}
        onNew={() => setShowNew(true)}
        onSettings={() => setShowSettings(true)}
      />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        {needsKey && (
          <div className="banner">
            <span style={{ flex: 1 }}>
              No Anthropic API key set. Add one in Settings to start chatting.
            </span>
            <button onClick={() => setShowSettings(true)}>Open Settings</button>
          </div>
        )}
        {active ? (
          <Chat session={active} onSessionUpdated={refresh} />
        ) : (
          <div className="empty">
            <div>No session selected.</div>
            <button className="primary" onClick={() => setShowNew(true)}>
              Create your first session
            </button>
          </div>
        )}
      </div>
      {showNew && (
        <NewSessionDialog
          onClose={() => setShowNew(false)}
          onCreated={(s) => {
            setShowNew(false);
            setSessions((prev) => [s, ...prev]);
            setActiveId(s.id);
          }}
        />
      )}
      {showSettings && (
        <SettingsDialog
          onClose={() => {
            setShowSettings(false);
            hasApiKey().then((s) => setNeedsKey(!s.has_key));
          }}
        />
      )}
    </div>
  );
}

export default App;
