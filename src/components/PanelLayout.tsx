import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

export type PanelId = "sidebar" | "chat" | "files" | "viewer";
export type Zone = "top" | "bottom" | "left" | "right" | "center";

export type LayoutNode =
  | { type: "leaf"; panelId: PanelId }
  | {
      type: "split";
      direction: "horizontal" | "vertical";
      sizes: [number, number];
      children: [LayoutNode, LayoutNode];
    };

// Bumped from `:layout-tree` so existing 3-panel layouts cleanly fall
// back to the new 4-panel default instead of failing validation silently.
const STORAGE_KEY = "agent-manager:layout-tree-v2";
const VALID_PANELS = new Set<PanelId>(["sidebar", "chat", "files", "viewer"]);
const PANEL_COUNT = 4;

const DEFAULT_TREE: LayoutNode = {
  type: "split",
  direction: "horizontal",
  sizes: [18, 82],
  children: [
    { type: "leaf", panelId: "sidebar" },
    {
      type: "split",
      direction: "horizontal",
      sizes: [58, 42],
      children: [
        { type: "leaf", panelId: "chat" },
        {
          type: "split",
          direction: "vertical",
          sizes: [40, 60],
          children: [
            { type: "leaf", panelId: "files" },
            { type: "leaf", panelId: "viewer" },
          ],
        },
      ],
    },
  ],
};

interface HoverTarget {
  panelId: PanelId;
  zone: Zone;
}

interface Ctx {
  tree: LayoutNode;
  dragging: PanelId | null;
  hoverTarget: HoverTarget | null;
  startDrag: (id: PanelId, ev: ReactPointerEvent) => void;
  setSizesAt: (path: number[], sizes: [number, number]) => void;
}

const PanelLayoutContext = createContext<Ctx | null>(null);

function isValidLayout(node: unknown): node is LayoutNode {
  if (!node || typeof node !== "object") return false;
  const n = node as { type?: string };
  if (n.type === "leaf") {
    const leaf = node as { panelId?: unknown };
    return (
      typeof leaf.panelId === "string" &&
      VALID_PANELS.has(leaf.panelId as PanelId)
    );
  }
  if (n.type === "split") {
    const s = node as {
      direction?: unknown;
      sizes?: unknown;
      children?: unknown;
    };
    return (
      (s.direction === "horizontal" || s.direction === "vertical") &&
      Array.isArray(s.sizes) &&
      s.sizes.length === 2 &&
      typeof s.sizes[0] === "number" &&
      typeof s.sizes[1] === "number" &&
      Array.isArray(s.children) &&
      s.children.length === 2 &&
      isValidLayout(s.children[0]) &&
      isValidLayout(s.children[1])
    );
  }
  return false;
}

function collectLeaves(node: LayoutNode, acc: PanelId[] = []): PanelId[] {
  if (node.type === "leaf") {
    acc.push(node.panelId);
  } else {
    collectLeaves(node.children[0], acc);
    collectLeaves(node.children[1], acc);
  }
  return acc;
}

function loadTree(): LayoutNode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_TREE;
    const parsed = JSON.parse(raw);
    if (!isValidLayout(parsed)) return DEFAULT_TREE;
    const leaves = collectLeaves(parsed);
    if (leaves.length !== PANEL_COUNT || new Set(leaves).size !== PANEL_COUNT) {
      return DEFAULT_TREE;
    }
    return parsed;
  } catch {
    return DEFAULT_TREE;
  }
}

function setNodeAtPath(
  tree: LayoutNode,
  path: number[],
  replacement: LayoutNode,
): LayoutNode {
  if (path.length === 0) return replacement;
  if (tree.type !== "split") throw new Error("invalid path");
  const [idx, ...rest] = path;
  const child = setNodeAtPath(tree.children[idx], rest, replacement);
  return {
    ...tree,
    children:
      idx === 0
        ? [child, tree.children[1]]
        : [tree.children[0], child],
  };
}

function removeLeaf(tree: LayoutNode, panelId: PanelId): LayoutNode {
  function go(node: LayoutNode): LayoutNode | null {
    if (node.type === "leaf") return node.panelId === panelId ? null : node;
    const left = go(node.children[0]);
    const right = go(node.children[1]);
    if (left === null && right === null) return null;
    if (left === null) return right;
    if (right === null) return left;
    return { ...node, children: [left, right] };
  }
  const result = go(tree);
  if (result === null) throw new Error("removeLeaf: empty tree");
  return result;
}

function replaceLeaf(
  tree: LayoutNode,
  panelId: PanelId,
  replacement: LayoutNode,
): LayoutNode {
  if (tree.type === "leaf") {
    return tree.panelId === panelId ? replacement : tree;
  }
  return {
    ...tree,
    children: [
      replaceLeaf(tree.children[0], panelId, replacement),
      replaceLeaf(tree.children[1], panelId, replacement),
    ],
  };
}

function swapLeaves(
  tree: LayoutNode,
  idA: PanelId,
  idB: PanelId,
): LayoutNode {
  if (tree.type === "leaf") {
    if (tree.panelId === idA) return { type: "leaf", panelId: idB };
    if (tree.panelId === idB) return { type: "leaf", panelId: idA };
    return tree;
  }
  return {
    ...tree,
    children: [
      swapLeaves(tree.children[0], idA, idB),
      swapLeaves(tree.children[1], idA, idB),
    ],
  };
}

function commitDrop(
  tree: LayoutNode,
  dragged: PanelId,
  target: HoverTarget,
): LayoutNode {
  if (target.panelId === dragged) return tree;
  if (target.zone === "center") {
    return swapLeaves(tree, dragged, target.panelId);
  }
  const removed = removeLeaf(tree, dragged);
  const draggedLeaf: LayoutNode = { type: "leaf", panelId: dragged };
  const targetLeaf: LayoutNode = { type: "leaf", panelId: target.panelId };
  let split: LayoutNode;
  switch (target.zone) {
    case "top":
      split = {
        type: "split",
        direction: "vertical",
        sizes: [50, 50],
        children: [draggedLeaf, targetLeaf],
      };
      break;
    case "bottom":
      split = {
        type: "split",
        direction: "vertical",
        sizes: [50, 50],
        children: [targetLeaf, draggedLeaf],
      };
      break;
    case "left":
      split = {
        type: "split",
        direction: "horizontal",
        sizes: [50, 50],
        children: [draggedLeaf, targetLeaf],
      };
      break;
    case "right":
      split = {
        type: "split",
        direction: "horizontal",
        sizes: [50, 50],
        children: [targetLeaf, draggedLeaf],
      };
      break;
  }
  return replaceLeaf(removed, target.panelId, split);
}

function computeZone(x: number, y: number): Zone {
  const dTop = y;
  const dBottom = 1 - y;
  const dLeft = x;
  const dRight = 1 - x;
  const min = Math.min(dTop, dBottom, dLeft, dRight);
  // Inner 50%×50% is "center" (swap). Outside that, the closest edge wins.
  if (min > 0.25) return "center";
  if (min === dTop) return "top";
  if (min === dBottom) return "bottom";
  if (min === dLeft) return "left";
  return "right";
}

export function PanelLayoutProvider({ children }: { children: ReactNode }) {
  const [tree, setTree] = useState<LayoutNode>(() => loadTree());
  const [dragging, setDragging] = useState<PanelId | null>(null);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);

  const treeRef = useRef(tree);
  const draggingRef = useRef(dragging);
  const hoverTargetRef = useRef(hoverTarget);
  treeRef.current = tree;
  draggingRef.current = dragging;
  hoverTargetRef.current = hoverTarget;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tree));
    } catch {
      // localStorage may be unavailable in some webview configs.
    }
  }, [tree]);

  const startDrag: Ctx["startDrag"] = (id, ev) => {
    ev.preventDefault();
    setDragging(id);

    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";

    const onMove = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const dropEl =
        el?.closest<HTMLElement>("[data-drop-panel]") ?? null;
      if (!dropEl) {
        if (hoverTargetRef.current !== null) setHoverTarget(null);
        return;
      }
      const targetPanel = dropEl.dataset.dropPanel as PanelId | undefined;
      if (!targetPanel || targetPanel === draggingRef.current) {
        if (hoverTargetRef.current !== null) setHoverTarget(null);
        return;
      }
      const rect = dropEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      const zone = computeZone(x, y);
      const cur = hoverTargetRef.current;
      if (cur && cur.panelId === targetPanel && cur.zone === zone) return;
      setHoverTarget({ panelId: targetPanel, zone });
    };

    const cleanup = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };

    const onUp = () => {
      cleanup();
      const target = hoverTargetRef.current;
      const dragged = draggingRef.current;
      if (target && dragged) {
        setTree((prev) => commitDrop(prev, dragged, target));
      }
      setHoverTarget(null);
      setDragging(null);
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
  };

  const setSizesAt: Ctx["setSizesAt"] = (path, sizes) => {
    setTree((prev) => {
      try {
        let node: LayoutNode = prev;
        for (const idx of path) {
          if (node.type !== "split") return prev;
          node = node.children[idx];
        }
        if (node.type !== "split") return prev;
        if (
          Math.abs(node.sizes[0] - sizes[0]) < 0.01 &&
          Math.abs(node.sizes[1] - sizes[1]) < 0.01
        ) {
          return prev;
        }
        return setNodeAtPath(prev, path, { ...node, sizes });
      } catch {
        return prev;
      }
    });
  };

  return (
    <PanelLayoutContext.Provider
      value={{ tree, dragging, hoverTarget, startDrag, setSizesAt }}
    >
      {children}
    </PanelLayoutContext.Provider>
  );
}

export function usePanelLayout() {
  const ctx = useContext(PanelLayoutContext);
  if (!ctx) throw new Error("usePanelLayout requires PanelLayoutProvider");
  return ctx;
}

export function DragHandle({ panelId }: { panelId: PanelId }) {
  const { startDrag, dragging } = usePanelLayout();
  const isDragging = dragging === panelId;
  return (
    <div
      className={"drag-handle" + (isDragging ? " dragging" : "")}
      title="Drag to move panel"
      onPointerDown={(e) => startDrag(panelId, e)}
    >
      <GripIcon />
    </div>
  );
}

export function DropOverlay({ panelId }: { panelId: PanelId }) {
  const { dragging, hoverTarget } = usePanelLayout();
  const visible = dragging !== null && dragging !== panelId;
  const activeZone =
    hoverTarget?.panelId === panelId ? hoverTarget.zone : null;

  return (
    <div
      className={"drop-overlay" + (visible ? " visible" : "")}
      data-drop-panel={panelId}
    >
      <svg
        className="drop-zones"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polygon
          className={"zone" + (activeZone === "top" ? " active" : "")}
          points="0,0 100,0 75,25 25,25"
        />
        <polygon
          className={"zone" + (activeZone === "right" ? " active" : "")}
          points="100,0 100,100 75,75 75,25"
        />
        <polygon
          className={"zone" + (activeZone === "bottom" ? " active" : "")}
          points="100,100 0,100 25,75 75,75"
        />
        <polygon
          className={"zone" + (activeZone === "left" ? " active" : "")}
          points="0,100 0,0 25,25 25,75"
        />
        <rect
          className={"zone" + (activeZone === "center" ? " active" : "")}
          x="25"
          y="25"
          width="50"
          height="50"
        />
      </svg>
      {activeZone && <div className={"drop-preview " + activeZone} />}
    </div>
  );
}

function GripIcon() {
  return (
    <svg
      width="14"
      height="18"
      viewBox="0 0 14 18"
      className="grip-icon"
      aria-hidden="true"
    >
      <circle cx="4" cy="4" r="1.5" />
      <circle cx="4" cy="9" r="1.5" />
      <circle cx="4" cy="14" r="1.5" />
      <circle cx="10" cy="4" r="1.5" />
      <circle cx="10" cy="9" r="1.5" />
      <circle cx="10" cy="14" r="1.5" />
    </svg>
  );
}
