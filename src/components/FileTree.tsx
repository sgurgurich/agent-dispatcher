import { useEffect, useState, useCallback } from "react";
import { readDir } from "../api";
import type { DirEntry } from "../types";

interface Props {
  projectId: string;
  rootPath: string;
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
}

export function FileTree({ projectId, rootPath, selectedPath, onSelectFile }: Props) {
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="file-tree">
      {error && <div className="file-tree-error">{error}</div>}
      <DirNode
        projectId={projectId}
        path={rootPath}
        name={baseName(rootPath)}
        depth={0}
        defaultOpen
        selectedPath={selectedPath}
        onSelectFile={onSelectFile}
        onError={setError}
      />
    </div>
  );
}

interface NodeProps {
  projectId: string;
  path: string;
  name: string;
  depth: number;
  defaultOpen?: boolean;
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
  onError: (msg: string | null) => void;
}

function DirNode({
  projectId,
  path,
  name,
  depth,
  defaultOpen,
  selectedPath,
  onSelectFile,
  onError,
}: NodeProps) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [entries, setEntries] = useState<DirEntry[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await readDir(projectId, path);
      setEntries(list);
      onError(null);
    } catch (e: any) {
      onError(String(e));
    } finally {
      setLoading(false);
    }
  }, [projectId, path, onError]);

  useEffect(() => {
    if (open && entries === null && !loading) load();
  }, [open, entries, loading, load]);

  return (
    <>
      <div
        className="tree-row"
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="tree-caret">{open ? "▾" : "▸"}</span>
        <span className="tree-icon">📁</span>
        <span className="tree-name">{name}</span>
      </div>
      {open && entries?.map((e) =>
        e.is_dir ? (
          <DirNode
            key={e.path}
            projectId={projectId}
            path={e.path}
            name={e.name}
            depth={depth + 1}
            selectedPath={selectedPath}
            onSelectFile={onSelectFile}
            onError={onError}
          />
        ) : (
          <div
            key={e.path}
            className={"tree-row" + (selectedPath === e.path ? " selected" : "")}
            style={{ paddingLeft: 8 + (depth + 1) * 12 }}
            onClick={() => onSelectFile(e.path)}
          >
            <span className="tree-caret" />
            <span className="tree-icon">📄</span>
            <span className="tree-name">{e.name}</span>
          </div>
        )
      )}
    </>
  );
}

function baseName(p: string): string {
  const parts = p.replace(/\/$/, "").split("/");
  return parts[parts.length - 1] || p;
}
