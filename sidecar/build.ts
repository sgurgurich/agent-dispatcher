// Build a self-contained sidecar binary for the host platform.
// Tauri sidecars require a target-triple suffix on the filename.
import { spawnSync } from "node:child_process";
import { mkdirSync, renameSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";

function rustcHostTriple(): string {
  const r = spawnSync("rustc", ["-vV"], { encoding: "utf-8" });
  if (r.status !== 0) {
    throw new Error("rustc not found — install Rust to determine target triple");
  }
  const m = r.stdout.match(/host:\s*(\S+)/);
  if (!m) throw new Error("Could not parse rustc host triple");
  return m[1];
}

const triple = rustcHostTriple();
const outDir = join(import.meta.dir, "..", "src-tauri", "binaries");
mkdirSync(outDir, { recursive: true });

const ext = process.platform === "win32" ? ".exe" : "";
const finalName = `agent-sidecar-${triple}${ext}`;
const finalPath = join(outDir, finalName);

if (existsSync(finalPath)) unlinkSync(finalPath);

const r = spawnSync(
  "bun",
  ["build", "src/index.ts", "--compile", "--minify", "--outfile", finalPath],
  { stdio: "inherit", cwd: import.meta.dir },
);
if (r.status !== 0) process.exit(r.status ?? 1);

console.log(`Built ${finalPath}`);
