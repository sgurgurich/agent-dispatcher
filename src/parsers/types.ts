export type OutlineKind =
  | "package"
  | "import"
  | "class"
  | "interface"
  | "enum"
  | "record"
  | "method"
  | "constructor"
  | "field"
  | "static_block"
  | "instance_block";

export interface OutlineNode {
  id: string;
  kind: OutlineKind;
  name: string;
  signature: string;
  startLine: number;
  endLine: number;
  children: OutlineNode[];
}

export interface OutlineResult {
  language: string;
  nodes: OutlineNode[];
}
