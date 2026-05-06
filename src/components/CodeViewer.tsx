import { useEffect, useState } from "react";
import { readFile } from "../api";
import type { FileContent } from "../types";

interface Props {
  sessionId: string;
  path: string | null;
}

export function CodeViewer({ sessionId, path }: Props) {
  const [file, setFile] = useState<FileContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!path) {
      setFile(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    readFile(sessionId, path)
      .then((f) => {
        setFile(f);
        setLoading(false);
      })
      .catch((e) => {
        setError(String(e));
        setFile(null);
        setLoading(false);
      });
  }, [sessionId, path]);

  if (!path) {
    return <div className="code-viewer empty">Select a file to view</div>;
  }
  if (loading) {
    return <div className="code-viewer empty">Loading…</div>;
  }
  if (error) {
    return (
      <div className="code-viewer">
        <div className="code-viewer-header">{baseName(path)}</div>
        <div className="code-viewer-error">{error}</div>
      </div>
    );
  }
  if (!file) return null;

  const lines = file.content.split("\n");
  return (
    <div className="code-viewer">
      <div className="code-viewer-header">
        <span className="code-viewer-path" title={file.path}>{relativeOrBase(file.path)}</span>
        <span className="code-viewer-meta">
          {formatBytes(file.size)}{file.truncated ? " · truncated" : ""}
        </span>
      </div>
      <div className="code-viewer-body">
        <pre className="code-pre">
          {lines.map((line, i) => (
            <div className="code-line" key={i}>
              <span className="code-gutter">{i + 1}</span>
              <span className="code-text">{line || " "}</span>
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}

function baseName(p: string) {
  const parts = p.split("/");
  return parts[parts.length - 1] || p;
}

function relativeOrBase(p: string) {
  return baseName(p);
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
