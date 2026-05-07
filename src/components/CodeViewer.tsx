import { useEffect, useState, type ReactNode } from "react";
import { readFile } from "../api";
import type { FileContent } from "../types";
import { detectLang, highlightCode, type ThemedToken } from "../syntax";

interface Props {
  sessionId: string;
  path: string | null;
  headerPrefix?: ReactNode;
}

export function CodeViewer({ sessionId, path, headerPrefix }: Props) {
  const [file, setFile] = useState<FileContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tokens, setTokens] = useState<ThemedToken[][] | null>(null);

  useEffect(() => {
    if (!path) {
      setFile(null);
      setError(null);
      setTokens(null);
      return;
    }
    setLoading(true);
    setError(null);
    setTokens(null);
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

  useEffect(() => {
    if (!file || !path) {
      setTokens(null);
      return;
    }
    const lang = detectLang(path);
    if (!lang) {
      setTokens(null);
      return;
    }
    let cancelled = false;
    highlightCode(file.content, lang)
      .then((t) => {
        if (!cancelled) setTokens(t);
      })
      .catch(() => {
        if (!cancelled) setTokens(null);
      });
    return () => {
      cancelled = true;
    };
  }, [file, path]);

  const headerLabel = path ? baseName(path) : "Viewer";
  const meta = file && !error
    ? `${formatBytes(file.size)}${file.truncated ? " · truncated" : ""}`
    : null;

  return (
    <div className="code-viewer">
      <div className="code-viewer-header">
        {headerPrefix}
        <span className="code-viewer-path" title={path ?? undefined}>
          {headerLabel}
        </span>
        {meta && <span className="code-viewer-meta">{meta}</span>}
      </div>
      <div className="code-viewer-body">
        {!path ? (
          <div className="code-viewer-empty">Select a file to view</div>
        ) : loading ? (
          <div className="code-viewer-empty">Loading…</div>
        ) : error ? (
          <div className="code-viewer-error">{error}</div>
        ) : file ? (
          <pre className="code-pre">
            {tokens
              ? tokens.map((line, i) => (
                  <div className="code-line" key={i}>
                    <span className="code-gutter">{i + 1}</span>
                    <span className="code-text">
                      {line.length === 0 ? (
                        " "
                      ) : (
                        line.map((tok, j) => (
                          <span key={j} style={{ color: tok.color }}>
                            {tok.content}
                          </span>
                        ))
                      )}
                    </span>
                  </div>
                ))
              : file.content.split("\n").map((line, i) => (
                  <div className="code-line" key={i}>
                    <span className="code-gutter">{i + 1}</span>
                    <span className="code-text">{line || " "}</span>
                  </div>
                ))}
          </pre>
        ) : null}
      </div>
    </div>
  );
}

function baseName(p: string) {
  const parts = p.split("/");
  return parts[parts.length - 1] || p;
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
