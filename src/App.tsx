import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { listen } from "@tauri-apps/api/event";
import "./styles.css";
import { getAuthStatus, listFolders, listProjects } from "./api";
import { Sidebar } from "./components/Sidebar";
import { Chat } from "./components/Chat";
import { CodeViewer } from "./components/CodeViewer";
import { FilesPanel } from "./components/FilesPanel";
import { NewProjectDialog } from "./components/NewProjectDialog";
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
import type { Folder, Project } from "./types";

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
  const [projects, setProjects] = useState<Project[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const { tree, dragging, setSizesAt } = usePanelLayout();

  useEffect(() => {
    setSelectedFilePath(null);
  }, [activeProjectId]);

  const refresh = useCallback(async () => {
    const [list, folderList] = await Promise.all([listProjects(), listFolders()]);
    setProjects(list);
    setFolders(folderList);
    if (!activeProjectId && list.length > 0) setActiveProjectId(list[0].id);
  }, [activeProjectId]);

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

  const active = projects.find((p) => p.id === activeProjectId) ?? null;

  const renderPanel = (id: PanelId): ReactNode => {
    switch (id) {
      case "sidebar":
        return (
          <Sidebar
            projects={projects}
            folders={folders}
            activeId={activeProjectId}
            onSelect={setActiveProjectId}
            onNew={() => setShowNew(true)}
            onDataChanged={refresh}
          />
        );
      case "chat":
        return active ? (
          <Chat project={active} />
        ) : (
          <div className="empty">
            <div>No project selected.</div>
            <button className="primary" onClick={() => setShowNew(true)}>
              Create your first project
            </button>
          </div>
        );
      case "files":
        return active ? (
          <FilesPanel
            project={active}
            selectedPath={selectedFilePath}
            onSelectFile={setSelectedFilePath}
          />
        ) : (
          <PlaceholderPanel panelId="files" label="Files" message="Select a project to browse files" />
        );
      case "viewer":
        return active ? (
          <CodeViewer
            projectId={active.id}
            path={selectedFilePath}
            headerPrefix={<DragHandle panelId="viewer" />}
          />
        ) : (
          <PlaceholderPanel panelId="viewer" label="Viewer" message="Select a project to view files" />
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
        <NewProjectDialog
          onClose={() => setShowNew(false)}
          onCreated={({ project }) => {
            setShowNew(false);
            setProjects((prev) => [project, ...prev]);
            setActiveProjectId(project.id);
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
