import type { Lang } from "../syntax";
import { parseJava } from "./java";
import type { OutlineResult } from "./types";

export type { OutlineKind, OutlineNode, OutlineResult } from "./types";

const PARSERS: Partial<Record<Lang, (src: string) => OutlineResult>> = {
  java: parseJava,
};

export function parseOutline(src: string, lang: Lang): OutlineResult | null {
  const parser = PARSERS[lang];
  if (!parser) return null;
  try {
    return parser(src);
  } catch {
    return null;
  }
}

export function hasOutlineSupport(lang: Lang | null): boolean {
  if (!lang) return false;
  return lang in PARSERS;
}
