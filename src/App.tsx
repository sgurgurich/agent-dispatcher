import { useCallback, useEffect, useState } from "react";
import "./styles.css";
import { getAuthStatus, listSessions } from "./api";
import { Sidebar } from "./components/Sidebar";
import { Chat } from "./components/Chat";
import { Explorer } from "./components/Explorer";
import { NewSessionDialog } from "./components/NewSessionDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import type { Session } from "./types";

function App() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);

  const refresh = useCallback(async () => {
    const list = await listSessions();
    setSessions(list);
    if (!activeId && list.length > 0) setActiveId(list[0].id);
  }, [activeId]);

  const refreshAuth = useCallback(async () => {
    const s = await getAuthStatus();
    const ok = s.mode === "oauth" ? s.has_oauth_token : s.has_api_key;
    setNeedsAuth(!ok);
  }, []);

  useEffect(() => {
    refresh();
    refreshAuth();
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
        {needsAuth && (
          <div className="banner">
            <span style={{ flex: 1 }}>
              No credentials set for the active auth mode. Add a Claude subscription
              token or an Anthropic API key in Settings.
            </span>
            <button onClick={() => setShowSettings(true)}>Open Settings</button>
          </div>
        )}
        {active ? (
          <div className="workspace">
            <Chat session={active} onSessionUpdated={refresh} />
            <Explorer session={active} />
          </div>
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
            refreshAuth();
          }}
        />
      )}
    </div>
  );
}

export default App;
