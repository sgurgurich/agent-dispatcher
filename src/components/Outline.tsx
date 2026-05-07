import { useCallback, useState, type ReactElement } from "react";
import { summarizeCode } from "../api";
import type { Lang, ThemedToken } from "../syntax";
import type { OutlineNode, OutlineResult } from "../parsers";

interface Props {
  outline: OutlineResult;
  source: string;
  tokens: ThemedToken[][] | null;
  language: Lang;
  path: string;
}

interface NodeState {
  expanded: boolean;
  mode: "code" | "summary";
  summary: SummaryState;
}

type SummaryState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; text: string; fromCache: boolean }
  | { status: "error"; error: string };

const initialNodeState = (): NodeState => ({
  expanded: false,
  mode: "code",
  summary: { status: "idle" },
});

const SUMMARIZE_CONCURRENCY = 3;

const GROUP_ORDER: Array<{ label: string; kinds: OutlineNode["kind"][] }> = [
  { label: "Package", kinds: ["package"] },
  { label: "Imports", kinds: ["import"] },
  { label: "Types", kinds: ["class", "interface", "enum", "record"] },
  { label: "Constructors", kinds: ["constructor"] },
  { label: "Fields", kinds: ["field"] },
  { label: "Methods", kinds: ["method"] },
  { label: "Initializers", kinds: ["static_block", "instance_block"] },
];

function groupChildren(
  children: OutlineNode[],
): Array<{ label: string; nodes: OutlineNode[] }> {
  const buckets: Record<string, OutlineNode[]> = {};
  for (const c of children) {
    const group = GROUP_ORDER.find((g) => g.kinds.includes(c.kind));
    const label = group?.label ?? "Other";
    (buckets[label] ??= []).push(c);
  }
  const out: Array<{ label: string; nodes: OutlineNode[] }> = [];
  for (const g of GROUP_ORDER) {
    if (buckets[g.label]?.length) out.push({ label: g.label, nodes: buckets[g.label] });
  }
  if (buckets["Other"]?.length) out.push({ label: "Other", nodes: buckets["Other"] });
  return out;
}

function isLeafKind(kind: OutlineNode["kind"]) {
  return kind === "package" || kind === "import";
}

function collectSummarizable(nodes: OutlineNode[]): OutlineNode[] {
  const out: OutlineNode[] = [];
  const walk = (n: OutlineNode) => {
    if (!isLeafKind(n.kind)) out.push(n);
    for (const c of n.children) walk(c);
  };
  for (const n of nodes) walk(n);
  return out;
}

export function Outline({ outline, source, tokens, language, path }: Props) {
  const [nodeStates, setNodeStates] = useState<Record<string, NodeState>>({});
  const [groupCollapsed, setGroupCollapsed] = useState<Record<string, boolean>>({});
  const [bulkProgress, setBulkProgress] = useState<{
    active: boolean;
    done: number;
    total: number;
  }>({ active: false, done: 0, total: 0 });
  const sourceLines = source.split("\n");

  const getState = (id: string): NodeState =>
    nodeStates[id] ?? initialNodeState();

  const updateNode = useCallback(
    (
      id: string,
      patch: Partial<NodeState> | ((s: NodeState) => Partial<NodeState>),
    ) => {
      setNodeStates((prev) => {
        const cur = prev[id] ?? initialNodeState();
        const p = typeof patch === "function" ? patch(cur) : patch;
        return { ...prev, [id]: { ...cur, ...p } };
      });
    },
    [],
  );

  const toggleExpand = (node: OutlineNode) => {
    if (isLeafKind(node.kind)) return;
    updateNode(node.id, (s) => ({ expanded: !s.expanded }));
  };

  const toggleGroup = (key: string) => {
    setGroupCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const fetchSummaryFor = useCallback(
    async (node: OutlineNode): Promise<void> => {
      const code = sourceLines.slice(node.startLine - 1, node.endLine).join("\n");
      updateNode(node.id, { summary: { status: "loading" } });
      try {
        const res = await summarizeCode({
          code,
          language,
          path,
          kind: node.kind,
          name: node.name,
        });
        updateNode(node.id, {
          summary: { status: "ready", text: res.text, fromCache: res.from_cache },
        });
      } catch (e: any) {
        updateNode(node.id, {
          summary: { status: "error", error: String(e?.message ?? e) },
        });
      }
    },
    [language, path, sourceLines, updateNode],
  );

  const handleBrain = (node: OutlineNode) => {
    if (isLeafKind(node.kind)) return;
    const cur = getState(node.id);
    updateNode(node.id, { expanded: true, mode: "summary" });
    if (cur.summary.status === "idle" || cur.summary.status === "error") {
      fetchSummaryFor(node);
    }
  };

  const handleCode = (node: OutlineNode) => {
    updateNode(node.id, { mode: "code" });
  };

  const summarizeAll = async () => {
    if (bulkProgress.active) return;
    const targets = collectSummarizable(outline.nodes);
    if (targets.length === 0) return;
    setBulkProgress({ active: true, done: 0, total: targets.length });

    let cursor = 0;
    let completed = 0;
    const next = async (): Promise<void> => {
      while (true) {
        const i = cursor++;
        if (i >= targets.length) return;
        const node = targets[i];
        const cur = getState(node.id);
        // Skip if we already have a ready summary in this session.
        if (cur.summary.status !== "ready") {
          await fetchSummaryFor(node);
        }
        completed++;
        setBulkProgress((prev) => ({ ...prev, done: completed }));
      }
    };

    const workers = Array.from(
      { length: Math.min(SUMMARIZE_CONCURRENCY, targets.length) },
      () => next(),
    );
    await Promise.all(workers);
    setBulkProgress({ active: false, done: completed, total: targets.length });
  };

  const renderGroup = (
    parentKey: string,
    label: string,
    nodes: OutlineNode[],
    depth: number,
  ): ReactElement => {
    const key = `${parentKey}::${label}`;
    const collapsed = groupCollapsed[key] ?? false;
    return (
      <div className="outline-group" key={key}>
        <div
          className="outline-group-row"
          style={{ paddingLeft: 8 + depth * 14 }}
          onClick={() => toggleGroup(key)}
        >
          <Chevron open={!collapsed} />
          <span className="outline-group-label">{label}</span>
          <span className="outline-group-count">{nodes.length}</span>
        </div>
        {!collapsed && (
          <div className="outline-group-children">
            {nodes.map((n) => renderNode(n, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const renderNode = (node: OutlineNode, depth: number): ReactElement => {
    const state = getState(node.id);
    const leaf = isLeafKind(node.kind);
    const indent = depth * 14;
    const groups = !leaf && node.children.length > 0 ? groupChildren(node.children) : [];
    return (
      <div className="outline-node" key={node.id}>
        <div
          className={`outline-row kind-${node.kind}`}
          style={{ paddingLeft: 8 + indent }}
        >
          <button
            type="button"
            className="outline-disclosure"
            onClick={() => toggleExpand(node)}
            disabled={leaf}
            aria-label={state.expanded ? "Collapse" : "Expand"}
          >
            {leaf ? <span className="outline-bullet">·</span> : <Chevron open={state.expanded} />}
          </button>
          <span className="outline-kind-label">{kindLabel(node.kind)}</span>
          <span className="outline-name" title={node.signature}>
            {node.name}
          </span>
          <span className="outline-signature" title={node.signature}>
            {compactSignature(node.signature)}
          </span>
          <span className="outline-lines">
            {node.startLine === node.endLine
              ? `L${node.startLine}`
              : `L${node.startLine}-${node.endLine}`}
          </span>
          {!leaf && (
            <button
              type="button"
              className="outline-action"
              onClick={() =>
                state.expanded && state.mode === "summary"
                  ? handleCode(node)
                  : handleBrain(node)
              }
              title={
                state.expanded && state.mode === "summary"
                  ? "Show code"
                  : "Summarize with AI"
              }
            >
              {state.expanded && state.mode === "summary" ? (
                <CodeIcon />
              ) : (
                <BrainIcon />
              )}
            </button>
          )}
        </div>
        {state.expanded && !leaf && (
          <div className="outline-body" style={{ paddingLeft: 8 + indent }}>
            {state.mode === "summary" ? (
              <SummaryView
                state={state.summary}
                onRetry={() => fetchSummaryFor(node)}
              />
            ) : (
              <CodeSection node={node} sourceLines={sourceLines} tokens={tokens} />
            )}
            {groups.length > 0 && state.mode === "code" && (
              <div className="outline-groups">
                {groups.map((g) =>
                  renderGroup(node.id, g.label, g.nodes, depth + 1),
                )}
              </div>
            )}
          </div>
        )}
        {!state.expanded && groups.length > 0 && (
          <div className="outline-groups">
            {groups.map((g) =>
              renderGroup(node.id, g.label, g.nodes, depth + 1),
            )}
          </div>
        )}
      </div>
    );
  };

  if (outline.nodes.length === 0) {
    return (
      <div className="outline-empty">
        Outline is empty — no top-level declarations recognized.
      </div>
    );
  }

  const topGroups = groupChildren(outline.nodes);

  return (
    <div className="outline">
      <div className="outline-toolbar">
        <button
          type="button"
          className="outline-summarize-all"
          onClick={summarizeAll}
          disabled={bulkProgress.active}
          title="Generate summaries for every section"
        >
          <BrainIcon />
          <span>
            {bulkProgress.active
              ? `Summarizing ${bulkProgress.done}/${bulkProgress.total}…`
              : "Summarize all"}
          </span>
        </button>
      </div>
      {topGroups.map((g) => renderGroup("__root__", g.label, g.nodes, 0))}
    </div>
  );
}

function CodeSection({
  node,
  sourceLines,
  tokens,
}: {
  node: OutlineNode;
  sourceLines: string[];
  tokens: ThemedToken[][] | null;
}) {
  const start = node.startLine - 1;
  const end = Math.min(node.endLine, sourceLines.length);
  const lineSlice = sourceLines.slice(start, end);
  const tokenSlice = tokens ? tokens.slice(start, end) : null;
  return (
    <pre className="outline-code">
      {tokenSlice
        ? tokenSlice.map((line, i) => (
            <div className="code-line" key={i}>
              <span className="code-gutter">{start + i + 1}</span>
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
        : lineSlice.map((line, i) => (
            <div className="code-line" key={i}>
              <span className="code-gutter">{start + i + 1}</span>
              <span className="code-text">{line || " "}</span>
            </div>
          ))}
    </pre>
  );
}

function SummaryView({
  state,
  onRetry,
}: {
  state: SummaryState;
  onRetry: () => void;
}) {
  if (state.status === "loading") {
    return <div className="summary-view loading">Thinking…</div>;
  }
  if (state.status === "error") {
    return (
      <div className="summary-view error">
        <div>Couldn't summarize: {state.error}</div>
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  if (state.status === "ready") {
    return (
      <div className="summary-view">
        {state.text}
        {state.fromCache && <span className="summary-cached"> · cached</span>}
      </div>
    );
  }
  return null;
}

function compactSignature(sig: string): string {
  const s = sig.replace(/\s+/g, " ").trim();
  if (s.length <= 80) return s;
  return s.slice(0, 77) + "…";
}

function kindLabel(kind: OutlineNode["kind"]): string {
  switch (kind) {
    case "package":
      return "pkg";
    case "import":
      return "imp";
    case "class":
      return "class";
    case "interface":
      return "iface";
    case "enum":
      return "enum";
    case "record":
      return "rec";
    case "method":
      return "fn";
    case "constructor":
      return "ctor";
    case "field":
      return "var";
    case "static_block":
      return "static";
    case "instance_block":
      return "init";
  }
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform 80ms" }}
    >
      <polygon points="3,2 7,5 3,8" fill="currentColor" />
    </svg>
  );
}

function BrainIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 4a3 3 0 0 0-3 3 2.5 2.5 0 0 0-2 4.5A3 3 0 0 0 6 16a3 3 0 0 0 3 3 2 2 0 0 0 3-1 2 2 0 0 0 3 1 3 3 0 0 0 3-3 3 3 0 0 0 2-4.5A2.5 2.5 0 0 0 18 7a3 3 0 0 0-3-3 3 3 0 0 0-3 1.5A3 3 0 0 0 9 4Z" />
      <path d="M12 5.5v13" />
    </svg>
  );
}

function CodeIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="8 6 3 12 8 18" />
      <polyline points="16 6 21 12 16 18" />
    </svg>
  );
}
