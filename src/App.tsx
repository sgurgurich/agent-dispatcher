import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { listen } from "@tauri-apps/api/event";
import "./styles.css";
import { getAuthStatus, listFolders, listSessions } from "./api";
import { Sidebar } from "./components/Sidebar";
import { Chat } from "./components/Chat";
import { CodeViewer } from "./components/CodeViewer";
import { FilesPanel } from "./components/FilesPanel";
import { NewSessionDialog } from "./components/NewSessionDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import {
  DragHandle,
  DropOverlay,
  PanelLayoutProvider,
  usePanelLayout,
  type LayoutNode,
  type PanelId,
} from "./components/PanelLayout";
import { ModelsProvider } from "./components/ModelsContext";
import type { Folder, Session } from "./types";

const PANEL_MIN_SIZE = 8;

function App() {
  return (
    <ModelsProvider>
      <PanelLayoutProvider>
        <AppShell />
      </PanelLayoutProvider>
    </ModelsProvider>
  );
}

function AppShell() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const { tree, dragging, setSizesAt } = usePanelLayout();

  useEffect(() => {
    setSelectedFilePath(null);
  }, [activeId]);

  const refresh = useCallback(async () => {
    const [list, folderList] = await Promise.all([listSessions(), listFolders()]);
    setSessions(list);
    setFolders(folderList);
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

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    listen("menu:open-settings", () => setShowSettings(true)).then((u) => {
      if (cancelled) u();
      else unlisten = u;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const active = sessions.find((s) => s.id === activeId) ?? null;

  const renderPanel = (id: PanelId): ReactNode => {
    switch (id) {
      case "sidebar":
        return (
          <Sidebar
            sessions={sessions}
            folders={folders}
            activeId={activeId}
            onSelect={setActiveId}
            onNew={() => setShowNew(true)}
            onDataChanged={refresh}
          />
        );
      case "chat":
        return active ? (
          <Chat session={active} onSessionUpdated={refresh} />
        ) : (
          <div className="empty">
            <div>No session selected.</div>
            <button className="primary" onClick={() => setShowNew(true)}>
              Create your first session
            </button>
          </div>
        );
      case "files":
        return active ? (
          <FilesPanel
            session={active}
            selectedPath={selectedFilePath}
            onSelectFile={setSelectedFilePath}
          />
        ) : (
          <PlaceholderPanel panelId="files" label="Files" message="Select a session to browse files" />
        );
      case "viewer":
        return active ? (
          <CodeViewer
            sessionId={active.id}
            path={selectedFilePath}
            headerPrefix={<DragHandle panelId="viewer" />}
          />
        ) : (
          <PlaceholderPanel panelId="viewer" label="Viewer" message="Select a session to view files" />
        );
    }
  };

  return (
    <div className={"app" + (dragging ? " dragging" : "")}>
      {needsAuth && (
        <div className="banner">
          <span style={{ flex: 1 }}>
            No credentials set for the active auth mode. Add a Claude
            subscription token or an Anthropic API key in Settings.
          </span>
          <button onClick={() => setShowSettings(true)}>Open Settings</button>
        </div>
      )}
      {renderTree(tree, [], renderPanel, setSizesAt)}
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

function renderTree(
  node: LayoutNode,
  path: number[],
  renderPanel: (id: PanelId) => ReactNode,
  setSizesAt: (path: number[], sizes: [number, number]) => void,
): ReactNode {
  if (node.type === "leaf") {
    return (
      <div className="panel-wrapper">
        {renderPanel(node.panelId)}
        <DropOverlay panelId={node.panelId} />
      </div>
    );
  }
  const groupId = "split:" + (path.join("-") || "root");
  const handleClass =
    "resize-handle " +
    (node.direction === "horizontal" ? "vertical" : "horizontal");
  return (
    <PanelGroup
      direction={node.direction}
      onLayout={(sizes) =>
        setSizesAt(path, [sizes[0] ?? 50, sizes[1] ?? 50] as [number, number])
      }
      className={`panel-group-${node.direction}`}
      id={groupId}
    >
      <Panel
        defaultSize={node.sizes[0]}
        minSize={PANEL_MIN_SIZE}
        id={leafKey(node.children[0], [...path, 0])}
        order={0}
      >
        {renderTree(node.children[0], [...path, 0], renderPanel, setSizesAt)}
      </Panel>
      <PanelResizeHandle className={handleClass} />
      <Panel
        defaultSize={node.sizes[1]}
        minSize={PANEL_MIN_SIZE}
        id={leafKey(node.children[1], [...path, 1])}
        order={1}
      >
        {renderTree(node.children[1], [...path, 1], renderPanel, setSizesAt)}
      </Panel>
    </PanelGroup>
  );
}

function leafKey(node: LayoutNode, path: number[]): string {
  if (node.type === "leaf") return "panel:" + node.panelId;
  return "split:" + path.join("-");
}

function PlaceholderPanel({
  panelId,
  label,
  message,
}: {
  panelId: PanelId;
  label: string;
  message: string;
}) {
  return (
    <div className="placeholder-panel">
      <div className="placeholder-panel-header">
        <DragHandle panelId={panelId} />
        <span>{label}</span>
      </div>
      <div className="placeholder-panel-body">{message}</div>
    </div>
  );
}

export default App;
