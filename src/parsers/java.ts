import type { OutlineKind, OutlineNode, OutlineResult } from "./types";

// Best-effort Java structural parser. Output is an outline of types and members,
// not a full AST. Expressions and method bodies are treated as opaque.

function maskStringsAndComments(src: string): string {
  // Replace contents of strings and comments with spaces so offsets stay stable.
  const out = src.split("");
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const next = src[i + 1];
    if (c === "/" && next === "/") {
      while (i < n && src[i] !== "\n") {
        out[i] = " ";
        i++;
      }
    } else if (c === "/" && next === "*") {
      out[i] = " ";
      out[i + 1] = " ";
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < n) {
        out[i] = " ";
        out[i + 1] = " ";
        i += 2;
      }
    } else if (c === '"' && next === '"' && src[i + 2] === '"') {
      // text block """..."""
      out[i] = " ";
      out[i + 1] = " ";
      out[i + 2] = " ";
      i += 3;
      while (
        i < n &&
        !(src[i] === '"' && src[i + 1] === '"' && src[i + 2] === '"')
      ) {
        if (src[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < n) {
        out[i] = " ";
        out[i + 1] = " ";
        out[i + 2] = " ";
        i += 3;
      }
    } else if (c === '"') {
      out[i] = " ";
      i++;
      while (i < n && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < n) {
          out[i] = " ";
          out[i + 1] = " ";
          i += 2;
          continue;
        }
        if (src[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < n) {
        out[i] = " ";
        i++;
      }
    } else if (c === "'") {
      out[i] = " ";
      i++;
      while (i < n && src[i] !== "'") {
        if (src[i] === "\\" && i + 1 < n) {
          out[i] = " ";
          out[i + 1] = " ";
          i += 2;
          continue;
        }
        if (src[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < n) {
        out[i] = " ";
        i++;
      }
    } else {
      i++;
    }
  }
  return out.join("");
}

function lineStarts(src: string): number[] {
  const starts = [0];
  for (let i = 0; i < src.length; i++) {
    if (src[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function lineOf(starts: number[], offset: number): number {
  // Binary search; returns 1-based line number.
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

const TYPE_KEYWORDS = ["class", "interface", "enum", "record"] as const;

interface Header {
  kind: OutlineKind;
  name: string;
  signature: string;
}

function classifyHeader(
  header: string,
  enclosing: OutlineKind | null,
  enclosingTypeName: string | null,
): Header | null {
  const trimmed = header.replace(/\s+/g, " ").trim();
  if (!trimmed) {
    return enclosing && isTypeKind(enclosing)
      ? { kind: "instance_block", name: "(instance init)", signature: "{ … }" }
      : null;
  }

  // Type declarations — work whether top-level or nested. Match the
  // first occurrence of the keyword followed by an identifier.
  for (const kw of TYPE_KEYWORDS) {
    const re = new RegExp(`\\b${kw}\\s+([A-Za-z_][A-Za-z0-9_]*)`);
    const m = trimmed.match(re);
    if (m) {
      return {
        kind: kw as OutlineKind,
        name: m[1],
        signature: trimmed,
      };
    }
  }

  // Static / instance initializer block (header is just "static" or empty).
  if (enclosing && isTypeKind(enclosing)) {
    if (trimmed === "static") {
      return { kind: "static_block", name: "(static init)", signature: "static { … }" };
    }

    // Method or constructor: must end with `)` before the brace, with a name
    // before the `(`.
    if (trimmed.endsWith(")")) {
      const parenStart = findMatchingParenStart(trimmed);
      if (parenStart !== -1) {
        const beforeParen = trimmed.slice(0, parenStart).trim();
        const params = trimmed.slice(parenStart);
        const nameMatch = beforeParen.match(/([A-Za-z_][A-Za-z0-9_]*)\s*$/);
        if (nameMatch) {
          const name = nameMatch[1];
          const isCtor =
            enclosingTypeName !== null && name === enclosingTypeName;
          return {
            kind: isCtor ? "constructor" : "method",
            name,
            signature: `${beforeParen}${params}`.trim(),
          };
        }
      }
    }
  }

  return null;
}

function isTypeKind(k: OutlineKind | null): boolean {
  return k === "class" || k === "interface" || k === "enum" || k === "record";
}

function findMatchingParenStart(s: string): number {
  // s ends with ')'. Walk backward, tracking depth.
  let depth = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    const c = s[i];
    if (c === ")") depth++;
    else if (c === "(") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseFields(
  body: string,
  bodyStart: number,
  starts: number[],
  enclosingTypeName: string | null,
): { fields: OutlineNode[]; methodHeaderRanges: Array<[number, number]> } {
  // Naive field detection: scan top-level statements (between `;` boundaries
  // not inside any brace), skip ones that look like methods or initializers.
  const fields: OutlineNode[] = [];
  const methodHeaderRanges: Array<[number, number]> = [];
  let depth = 0;
  let segmentStart = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "{") {
      // Skip the entire block; track depth.
      if (depth === 0) {
        // Header that ended at this `{` — recorded by the main pass.
      }
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) {
        segmentStart = i + 1;
      }
    } else if (c === ";" && depth === 0) {
      const seg = body.slice(segmentStart, i).trim();
      if (seg && !seg.startsWith("//")) {
        const node = classifyField(seg, enclosingTypeName);
        if (node) {
          const absStart = bodyStart + segmentStart;
          const absEnd = bodyStart + i;
          fields.push({
            id: `field:${node.name}:${absStart}`,
            kind: "field",
            name: node.name,
            signature: node.signature,
            startLine: lineOf(starts, absStart + leadingWs(body, segmentStart)),
            endLine: lineOf(starts, absEnd),
            children: [],
          });
        }
      }
      segmentStart = i + 1;
    }
  }
  return { fields, methodHeaderRanges };
}

function leadingWs(body: string, from: number): number {
  let i = from;
  while (i < body.length && /\s/.test(body[i])) i++;
  return i - from;
}

function classifyField(
  seg: string,
  enclosingTypeName: string | null,
): { name: string; signature: string } | null {
  const trimmed = seg.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  // Skip statements that look like assignments without a type declaration
  // (defensive: top-level segments inside a type body should be field decls).
  // Capture a name: last identifier that appears before `=` or end of segment.
  const beforeEq = trimmed.split("=")[0].trim();
  const tokens = beforeEq.split(/[\s,]+/).filter(Boolean);
  if (tokens.length < 2) return null;
  const last = tokens[tokens.length - 1];
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(last)) return null;
  // Avoid mistaking constructor-less expression statements: must contain a
  // type-like token before the name (heuristic: at least one non-modifier word).
  const modifiers = new Set([
    "public",
    "private",
    "protected",
    "static",
    "final",
    "volatile",
    "transient",
    "abstract",
    "synchronized",
    "default",
    "native",
    "strictfp",
  ]);
  const nonMod = tokens.slice(0, -1).filter((t) => !modifiers.has(t) && !t.startsWith("@"));
  if (nonMod.length === 0) return null;
  if (enclosingTypeName && last === enclosingTypeName) return null;
  return { name: last, signature: trimmed };
}

interface ScopeFrame {
  node: OutlineNode | null; // null = anonymous (we don't recurse, just track depth)
  isType: boolean;
  enclosingTypeName: string | null;
  bodyStart: number; // offset of `{` + 1
}

export function parseJava(src: string): OutlineResult {
  const masked = maskStringsAndComments(src);
  const starts = lineStarts(src);
  const root: OutlineNode[] = [];
  const stack: ScopeFrame[] = [];

  // Top-level pre-scan: package + imports.
  const lines = src.split("\n");
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li].trim();
    if (line.startsWith("package ")) {
      const m = line.match(/^package\s+([\w.]+);/);
      if (m) {
        root.push({
          id: `package:${li + 1}`,
          kind: "package",
          name: m[1],
          signature: line,
          startLine: li + 1,
          endLine: li + 1,
          children: [],
        });
      }
    } else if (line.startsWith("import ")) {
      const m = line.match(/^import\s+(?:static\s+)?([\w.*]+);/);
      if (m) {
        root.push({
          id: `import:${li + 1}`,
          kind: "import",
          name: m[1],
          signature: line,
          startLine: li + 1,
          endLine: li + 1,
          children: [],
        });
      }
    }
  }

  let pendingStart = 0;
  let i = 0;
  const n = masked.length;

  function currentScopeChildren(): OutlineNode[] {
    for (let s = stack.length - 1; s >= 0; s--) {
      if (stack[s].node) return stack[s].node!.children;
    }
    return root;
  }

  function currentTypeFrame(): ScopeFrame | null {
    for (let s = stack.length - 1; s >= 0; s--) {
      if (stack[s].isType) return stack[s];
    }
    return null;
  }

  while (i < n) {
    const c = masked[i];

    // If we're inside a non-type scope (e.g. a method body), just track braces.
    const top = stack[stack.length - 1];
    const insideOpaque = top && !top.isType;

    if (insideOpaque) {
      if (c === "{") {
        stack.push({ node: null, isType: false, enclosingTypeName: top.enclosingTypeName, bodyStart: i + 1 });
      } else if (c === "}") {
        const popped = stack.pop()!;
        if (popped.node) {
          popped.node.endLine = lineOf(starts, i);
        }
        pendingStart = i + 1;
      }
      i++;
      continue;
    }

    if (c === "{") {
      const headerSrc = src.slice(pendingStart, i);
      const headerMasked = masked.slice(pendingStart, i);
      const typeFrame = currentTypeFrame();
      const enclosingKind: OutlineKind | null = typeFrame?.node?.kind ?? null;
      const enclosingTypeName = typeFrame?.node?.name ?? null;
      const cls = classifyHeader(headerMasked, enclosingKind, enclosingTypeName);
      if (cls) {
        const startOffset =
          pendingStart + (headerSrc.length - headerSrc.trimStart().length);
        const node: OutlineNode = {
          id: `${cls.kind}:${cls.name}:${startOffset}`,
          kind: cls.kind,
          name: cls.name,
          signature: cls.signature,
          startLine: lineOf(starts, startOffset),
          endLine: lineOf(starts, i), // updated when `}` closes
          children: [],
        };
        currentScopeChildren().push(node);
        const isType = isTypeKind(cls.kind);
        stack.push({
          node,
          isType,
          enclosingTypeName: isType ? cls.name : enclosingTypeName,
          bodyStart: i + 1,
        });
      } else {
        // Anonymous block (e.g. an initializer in a field's expression). Track
        // depth without recording a node.
        stack.push({ node: null, isType: false, enclosingTypeName: null, bodyStart: i + 1 });
      }
      pendingStart = i + 1;
    } else if (c === "}") {
      const popped = stack.pop();
      if (popped && popped.node) {
        popped.node.endLine = lineOf(starts, i);
        // For type bodies, scan fields after we know the body range.
        if (popped.isType) {
          const body = masked.slice(popped.bodyStart, i);
          const { fields } = parseFields(
            body,
            popped.bodyStart,
            starts,
            popped.enclosingTypeName,
          );
          // Insert fields in order, before existing children of same kind would
          // have arrived — actually we want fields interleaved with methods by
          // line number, so merge and sort.
          popped.node.children.push(...fields);
          popped.node.children.sort((a, b) => a.startLine - b.startLine);
        }
      }
      pendingStart = i + 1;
    } else if (c === ";") {
      pendingStart = i + 1;
    }
    i++;
  }

  // Sort top-level imports together; keep package first, then imports, then types.
  root.sort((a, b) => {
    const order = (k: OutlineKind) =>
      k === "package" ? 0 : k === "import" ? 1 : 2;
    const oa = order(a.kind);
    const ob = order(b.kind);
    if (oa !== ob) return oa - ob;
    return a.startLine - b.startLine;
  });

  return { language: "java", nodes: root };
}
