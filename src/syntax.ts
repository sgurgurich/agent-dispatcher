import type { Highlighter, ThemedToken } from "shiki";

export type Lang =
  | "javascript"
  | "typescript"
  | "jsx"
  | "tsx"
  | "json"
  | "python"
  | "java"
  | "rust"
  | "go"
  | "html"
  | "css"
  | "markdown"
  | "bash"
  | "yaml"
  | "toml";

const SUPPORTED_LANGS: Lang[] = [
  "javascript",
  "typescript",
  "jsx",
  "tsx",
  "json",
  "python",
  "java",
  "rust",
  "go",
  "html",
  "css",
  "markdown",
  "bash",
  "yaml",
  "toml",
];

export const SYNTAX_THEME = "github-dark-default";

const EXT_TO_LANG: Record<string, Lang> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  json: "json",
  jsonc: "json",
  py: "python",
  pyi: "python",
  java: "java",
  rs: "rust",
  go: "go",
  html: "html",
  htm: "html",
  css: "css",
  md: "markdown",
  markdown: "markdown",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
};

export function detectLang(path: string): Lang | null {
  const file = path.split("/").pop() ?? "";
  const dot = file.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = file.slice(dot + 1).toLowerCase();
  return EXT_TO_LANG[ext] ?? null;
}

let highlighterPromise: Promise<Highlighter> | null = null;

async function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const { createHighlighter } = await import("shiki");
      return createHighlighter({
        themes: [SYNTAX_THEME],
        langs: SUPPORTED_LANGS,
      });
    })();
  }
  return highlighterPromise;
}

export async function highlightCode(
  code: string,
  lang: Lang,
): Promise<ThemedToken[][]> {
  const hl = await getHighlighter();
  return hl.codeToTokens(code, { lang, theme: SYNTAX_THEME }).tokens;
}

export type { ThemedToken };
