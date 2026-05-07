import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  createFolder,
  deleteFolder as apiDeleteFolder,
  deleteSession as apiDeleteSession,
  moveSessionToFolder,
  renameFolder,
  renameSession,
  reorderSessionsInFolder,
} from "../api";
import type { Folder, Session } from "../types";
import { DragHandle } from "./PanelLayout";

interface Props {
  sessions: Session[];
  folders: Folder[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDataChanged: () => void;
}

interface DropTarget {
  // "between" places before the row with this id (or at end if `beforeId` is null);
  // "folder" appends to that folder (id null = ungrouped root).
  kind: "between" | "folder";
  folderId: string | null;
  beforeId: string | null;
}

const COLLAPSED_KEY = "agent-manager:collapsed-folders";

export function Sidebar({
  sessions,
  folders,
  activeId,
  onSelect,
  onNew,
  onDataChanged,
}: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => loadCollapsed());
  const [editingSession, setEditingSession] = useState<string | null>(null);
  const [editingFolder, setEditingFolder] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [draggingSessionId, setDraggingSessionId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const dragRef = useRef<string | null>(null);
  const dropTargetRef = useRef<DropTarget | null>(null);
  dragRef.current = draggingSessionId;
  dropTargetRef.current = dropTarget;

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
    } catch {
      // Ignore.
    }
  }, [collapsed]);

  const grouped = useMemo(() => groupSessions(sessions, folders), [sessions, folders]);

  function toggleFolder(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleRenameSession(id: string, newTitle: string) {
    setEditingSession(null);
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    await renameSession(id, trimmed);
    onDataChanged();
  }

  async function handleDeleteSession(s: Session) {
    if (!confirm(`Delete session "${s.title}"? This can't be undone.`)) return;
    await apiDeleteSession(s.id);
    onDataChanged();
  }

  async function handleRenameFolder(id: string, newName: string) {
    setEditingFolder(null);
    const trimmed = newName.trim();
    if (!trimmed) return;
    await renameFolder(id, trimmed);
    onDataChanged();
  }

  async function handleDeleteFolder(f: Folder) {
    if (!confirm(`Delete folder "${f.name}"? Sessions in it will move to Ungrouped.`)) return;
    await apiDeleteFolder(f.id);
    onDataChanged();
  }

  async function handleCreateFolder(name: string) {
    setCreatingFolder(false);
    const trimmed = name.trim();
    if (!trimmed) return;
    await createFolder(trimmed);
    onDataChanged();
  }

  function startDrag(sessionId: string, ev: ReactPointerEvent) {
    ev.preventDefault();
    setDraggingSessionId(sessionId);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";

    const onMove = (e: PointerEvent) => {
      const target = computeDropTarget(e.clientX, e.clientY, dragRef.current);
      const cur = dropTargetRef.current;
      if (target === null && cur !== null) {
        setDropTarget(null);
        return;
      }
      if (target && (!cur || !sameTarget(cur, target))) setDropTarget(target);
    };

    const cleanup = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };

    const onUp = async () => {
      cleanup();
      const dragged = dragRef.current;
      const tgt = dropTargetRef.current;
      setDraggingSessionId(null);
      setDropTarget(null);
      if (!dragged || !tgt) return;
      await commitDrop(dragged, tgt, sessions, onDataChanged);
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <DragHandle panelId="sidebar" />
        <div className="sidebar-title">Agent Manager</div>
        <button
          className="ghost icon-btn"
          title="New folder"
          onClick={() => setCreatingFolder(true)}
        >
          <FolderPlusIcon />
        </button>
        <button className="primary" onClick={onNew}>+ New</button>
      </div>
      <div className={"session-list" + (draggingSessionId ? " dragging-active" : "")}>
        {creatingFolder && (
          <InlineInput
            placeholder="New folder name"
            onCommit={handleCreateFolder}
            onCancel={() => setCreatingFolder(false)}
          />
        )}
        <FolderSection
          folder={null}
          sessions={grouped.ungrouped}
          activeId={activeId}
          collapsed={collapsed.has("__ungrouped__")}
          onToggle={() => toggleFolder("__ungrouped__")}
          onSelect={onSelect}
          startDrag={startDrag}
          draggingSessionId={draggingSessionId}
          dropTarget={dropTarget}
          editingSession={editingSession}
          setEditingSession={setEditingSession}
          handleRenameSession={handleRenameSession}
          handleDeleteSession={handleDeleteSession}
          editingFolder={editingFolder}
          setEditingFolder={setEditingFolder}
          handleRenameFolder={handleRenameFolder}
          handleDeleteFolder={handleDeleteFolder}
        />
        {grouped.folders.map(({ folder, sessions: folderSessions }) => (
          <FolderSection
            key={folder.id}
            folder={folder}
            sessions={folderSessions}
            activeId={activeId}
            collapsed={collapsed.has(folder.id)}
            onToggle={() => toggleFolder(folder.id)}
            onSelect={onSelect}
            startDrag={startDrag}
            draggingSessionId={draggingSessionId}
            dropTarget={dropTarget}
            editingSession={editingSession}
            setEditingSession={setEditingSession}
            handleRenameSession={handleRenameSession}
            handleDeleteSession={handleDeleteSession}
            editingFolder={editingFolder}
            setEditingFolder={setEditingFolder}
            handleRenameFolder={handleRenameFolder}
            handleDeleteFolder={handleDeleteFolder}
          />
        ))}
        {grouped.ungrouped.length === 0 && grouped.folders.length === 0 && !creatingFolder && (
          <div className="sidebar-empty">
            No sessions yet. Click "+ New" to create one.
          </div>
        )}
      </div>
    </aside>
  );
}

interface SectionProps {
  folder: Folder | null;
  sessions: Session[];
  activeId: string | null;
  collapsed: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
  startDrag: (id: string, ev: ReactPointerEvent) => void;
  draggingSessionId: string | null;
  dropTarget: DropTarget | null;
  editingSession: string | null;
  setEditingSession: (id: string | null) => void;
  handleRenameSession: (id: string, newTitle: string) => Promise<void>;
  handleDeleteSession: (s: Session) => Promise<void>;
  editingFolder: string | null;
  setEditingFolder: (id: string | null) => void;
  handleRenameFolder: (id: string, name: string) => Promise<void>;
  handleDeleteFolder: (f: Folder) => Promise<void>;
}

function FolderSection({
  folder,
  sessions,
  activeId,
  collapsed,
  onToggle,
  onSelect,
  startDrag,
  draggingSessionId,
  dropTarget,
  editingSession,
  setEditingSession,
  handleRenameSession,
  handleDeleteSession,
  editingFolder,
  setEditingFolder,
  handleRenameFolder,
  handleDeleteFolder,
}: SectionProps) {
  const folderId = folder?.id ?? null;
  const headerHighlight =
    dropTarget?.kind === "folder" && dropTarget.folderId === folderId;
  const isFolderDropEnd =
    dropTarget?.kind === "between" &&
    dropTarget.folderId === folderId &&
    dropTarget.beforeId === null;

  return (
    <div className="folder-group" data-folder-id={folderId ?? "__ungrouped__"}>
      <div
        className={"folder-header" + (headerHighlight ? " drop-highlight" : "")}
        data-folder-header={folderId ?? "__ungrouped__"}
        onClick={onToggle}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (folder) setEditingFolder(folder.id);
        }}
      >
        <span className="folder-caret">{collapsed ? "▸" : "▾"}</span>
        {folder && editingFolder === folder.id ? (
          <InlineInput
            initial={folder.name}
            onCommit={(v) => handleRenameFolder(folder.id, v)}
            onCancel={() => setEditingFolder(null)}
          />
        ) : (
          <span className="folder-name">
            {folder ? folder.name : "Ungrouped"}
          </span>
        )}
        <span className="folder-count">{sessions.length}</span>
        {folder && (
          <button
            className="ghost icon-btn folder-delete"
            title="Delete folder"
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteFolder(folder);
            }}
          >
            <TrashIcon />
          </button>
        )}
      </div>
      {!collapsed && (
        <div className="folder-sessions">
          {sessions.map((s, idx) => {
            const isFirstWithDropAbove =
              dropTarget?.kind === "between" &&
              dropTarget.folderId === folderId &&
              dropTarget.beforeId === s.id;
            return (
              <div key={s.id}>
                {isFirstWithDropAbove && idx === 0 && <DropIndicator />}
                {!isFirstWithDropAbove && idx > 0 && false}
                <SessionRow
                  session={s}
                  active={activeId === s.id}
                  dragging={draggingSessionId === s.id}
                  showDropAbove={
                    dropTarget?.kind === "between" &&
                    dropTarget.folderId === folderId &&
                    dropTarget.beforeId === s.id
                  }
                  editing={editingSession === s.id}
                  onSelect={() => onSelect(s.id)}
                  onStartRename={() => setEditingSession(s.id)}
                  onCommitRename={(name) => handleRenameSession(s.id, name)}
                  onCancelRename={() => setEditingSession(null)}
                  onDelete={() => handleDeleteSession(s)}
                  onPointerDown={(e) => startDrag(s.id, e)}
                />
              </div>
            );
          })}
          {isFolderDropEnd && <DropIndicator />}
          {sessions.length === 0 && (
            <div
              className={"folder-empty" + (headerHighlight ? " drop-target" : "")}
              data-folder-empty={folderId ?? "__ungrouped__"}
            >
              {folder ? "Empty" : "No ungrouped sessions"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface SessionRowProps {
  session: Session;
  active: boolean;
  dragging: boolean;
  showDropAbove: boolean;
  editing: boolean;
  onSelect: () => void;
  onStartRename: () => void;
  onCommitRename: (name: string) => void;
  onCancelRename: () => void;
  onDelete: () => void;
  onPointerDown: (e: ReactPointerEvent) => void;
}

function SessionRow(p: SessionRowProps) {
  return (
    <div
      className={
        "session-item" +
        (p.active ? " active" : "") +
        (p.dragging ? " dragging" : "")
      }
      data-session-id={p.session.id}
      onClick={() => !p.editing && p.onSelect()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        p.onStartRename();
      }}
    >
      {p.showDropAbove && <DropIndicator />}
      <div className="session-row-grip" onPointerDown={p.onPointerDown}>
        <DotsIcon />
      </div>
      <div className="session-row-body">
        {p.editing ? (
          <InlineInput
            initial={p.session.title}
            onCommit={p.onCommitRename}
            onCancel={p.onCancelRename}
          />
        ) : (
          <div className="name">{p.session.title}</div>
        )}
        <div className="meta">{p.session.cwd}</div>
      </div>
      {!p.editing && (
        <button
          className="ghost icon-btn session-delete"
          title="Delete session"
          onClick={(e) => {
            e.stopPropagation();
            p.onDelete();
          }}
        >
          <TrashIcon />
        </button>
      )}
    </div>
  );
}

function DropIndicator() {
  return <div className="drop-indicator" aria-hidden="true" />;
}

interface InlineInputProps {
  initial?: string;
  placeholder?: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}

function InlineInput({ initial, placeholder, onCommit, onCancel }: InlineInputProps) {
  const [value, setValue] = useState(initial ?? "");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="inline-input"
      value={value}
      placeholder={placeholder}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onCommit(value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      onBlur={() => onCommit(value)}
    />
  );
}

function FolderPlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M2 4.5C2 3.67 2.67 3 3.5 3H6.5L8 4.5H12.5C13.3 4.5 14 5.2 14 6V11.5C14 12.3 13.3 13 12.5 13H3.5C2.67 13 2 12.3 2 11.5V4.5Z" />
      <path d="M8 7V11M6 9H10" strokeLinecap="round" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M2.5 3.5h9M5 3.5V2.5h4v1M3.5 3.5v8.5c0 .55.45 1 1 1h5c.55 0 1-.45 1-1V3.5" strokeLinecap="round" />
      <path d="M5.5 6V11M8.5 6V11" strokeLinecap="round" />
    </svg>
  );
}

function DotsIcon() {
  return (
    <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true">
      <circle cx="3" cy="3" r="1" />
      <circle cx="3" cy="7" r="1" />
      <circle cx="3" cy="11" r="1" />
      <circle cx="7" cy="3" r="1" />
      <circle cx="7" cy="7" r="1" />
      <circle cx="7" cy="11" r="1" />
    </svg>
  );
}

function loadCollapsed(): Set<string> {
  try {
    const raw = localStorage.getItem(COLLAPSED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.filter((p) => typeof p === "string"));
  } catch {
    // Ignore.
  }
  return new Set();
}

function groupSessions(sessions: Session[], folders: Folder[]) {
  const ungrouped: Session[] = [];
  const byFolder = new Map<string, Session[]>();
  for (const s of sessions) {
    if (s.folder_id === null) ungrouped.push(s);
    else {
      const arr = byFolder.get(s.folder_id) ?? [];
      arr.push(s);
      byFolder.set(s.folder_id, arr);
    }
  }
  const folderEntries = folders.map((folder) => ({
    folder,
    sessions: byFolder.get(folder.id) ?? [],
  }));
  return { ungrouped, folders: folderEntries };
}

function sameTarget(a: DropTarget, b: DropTarget): boolean {
  return a.kind === b.kind && a.folderId === b.folderId && a.beforeId === b.beforeId;
}

function computeDropTarget(
  cx: number,
  cy: number,
  draggingId: string | null,
): DropTarget | null {
  if (!draggingId) return null;
  const elem = document.elementFromPoint(cx, cy);
  if (!elem) return null;

  // Hovering over an empty folder body or its header — drop into that folder.
  const folderHeader = elem.closest<HTMLElement>("[data-folder-header]");
  const folderEmpty = elem.closest<HTMLElement>("[data-folder-empty]");
  if (folderHeader || folderEmpty) {
    const target = folderHeader ?? folderEmpty;
    const fid = target?.getAttribute("data-folder-header") ??
      target?.getAttribute("data-folder-empty") ??
      null;
    return {
      kind: "folder",
      folderId: fid === "__ungrouped__" ? null : fid,
      beforeId: null,
    };
  }

  // Hovering over a session row — drop above or below depending on cursor y.
  const row = elem.closest<HTMLElement>("[data-session-id]");
  if (row) {
    const id = row.getAttribute("data-session-id");
    if (id === draggingId) return null;
    const folderEl = row.closest<HTMLElement>("[data-folder-id]");
    const fid = folderEl?.getAttribute("data-folder-id") ?? null;
    const folderId = fid === "__ungrouped__" ? null : fid;
    const rect = row.getBoundingClientRect();
    const halfway = rect.top + rect.height / 2;
    if (cy < halfway) {
      return { kind: "between", folderId, beforeId: id };
    }
    // Drop below this row — find next sibling in the same folder.
    const next = nextSessionId(row);
    return { kind: "between", folderId, beforeId: next };
  }

  return null;
}

function nextSessionId(row: HTMLElement): string | null {
  let n: Element | null = row.nextElementSibling;
  while (n && !n.querySelector("[data-session-id]")) n = n.nextElementSibling;
  if (!n) return null;
  const inner = n.querySelector<HTMLElement>("[data-session-id]");
  return inner?.getAttribute("data-session-id") ?? null;
}

async function commitDrop(
  draggedId: string,
  target: DropTarget,
  sessions: Session[],
  refresh: () => void,
): Promise<void> {
  const dragged = sessions.find((s) => s.id === draggedId);
  if (!dragged) return;

  // Step 1: ensure the session is in the target folder. This puts it at the
  // top — we'll reorder right after if needed.
  const sourceFolder = dragged.folder_id;
  if (sourceFolder !== target.folderId) {
    await moveSessionToFolder(draggedId, target.folderId);
  }

  // Step 2: compute the desired ordering inside the target folder and persist.
  const inTarget = sessions
    .filter((s) => s.folder_id === target.folderId && s.id !== draggedId)
    .sort((a, b) => a.position - b.position);

  let insertAt = inTarget.length;
  if (target.kind === "between" && target.beforeId !== null) {
    const idx = inTarget.findIndex((s) => s.id === target.beforeId);
    if (idx >= 0) insertAt = idx;
  }
  if (target.kind === "folder") {
    insertAt = inTarget.length;
  }
  const next = [
    ...inTarget.slice(0, insertAt).map((s) => s.id),
    draggedId,
    ...inTarget.slice(insertAt).map((s) => s.id),
  ];
  await reorderSessionsInFolder(target.folderId, next);
  refresh();
}
