import { useEffect, useMemo, useState, type ReactNode } from "react";
import { readFile } from "../api";
import type { FileContent } from "../types";
import { detectLang, highlightCode, type Lang, type ThemedToken } from "../syntax";
import { hasOutlineSupport, parseOutline, type OutlineResult } from "../parsers";
import { Outline } from "./Outline";

type ViewMode = "code" | "outline";

interface Props {
  projectId: string;
  path: string | null;
  headerPrefix?: ReactNode;
}

export function CodeViewer({ projectId, path, headerPrefix }: Props) {
  const [file, setFile] = useState<FileContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tokens, setTokens] = useState<ThemedToken[][] | null>(null);
  const [view, setView] = useState<ViewMode>("code");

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
    readFile(projectId, path)
      .then((f) => {
        setFile(f);
        setLoading(false);
      })
      .catch((e) => {
        setError(String(e));
        setFile(null);
        setLoading(false);
      });
  }, [projectId, path]);

  const lang: Lang | null = path ? detectLang(path) : null;
  const outlineSupported = hasOutlineSupport(lang);

  // If we switch to a file that doesn't support outline, snap back to code view.
  useEffect(() => {
    if (!outlineSupported && view === "outline") setView("code");
  }, [outlineSupported, view]);

  useEffect(() => {
    if (!file || !lang) {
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
  }, [file, lang]);

  const outline: OutlineResult | null = useMemo(() => {
    if (!file || !lang) return null;
    return parseOutline(file.content, lang);
  }, [file, lang]);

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
        {outlineSupported && (
          <div className="view-toggle" role="tablist">
            <button
              type="button"
              className={view === "code" ? "active" : ""}
              onClick={() => setView("code")}
              role="tab"
              aria-selected={view === "code"}
            >
              Code
            </button>
            <button
              type="button"
              className={view === "outline" ? "active" : ""}
              onClick={() => setView("outline")}
              role="tab"
              aria-selected={view === "outline"}
            >
              Outline
            </button>
          </div>
        )}
      </div>
      <div className="code-viewer-body">
        {!path ? (
          <div className="code-viewer-empty">Select a file to view</div>
        ) : loading ? (
          <div className="code-viewer-empty">Loading…</div>
        ) : error ? (
          <div className="code-viewer-error">{error}</div>
        ) : file ? (
          view === "outline" && outline && lang ? (
            <Outline
              outline={outline}
              source={file.content}
              tokens={tokens}
              language={lang}
              path={path}
            />
          ) : (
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
          )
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
