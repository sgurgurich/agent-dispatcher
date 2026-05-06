import { query } from "@anthropic-ai/claude-agent-sdk";
import { existsSync } from "node:fs";
import { join } from "node:path";

interface Args {
  cwd: string;
  model: string;
  resume?: string;
}

function resolveClaudeCli(): string | undefined {
  const fromEnv = process.env.CLAUDE_CODE_EXECUTABLE;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const home = process.env.HOME ?? "";
  const candidates = [
    home && join(home, ".local/bin/claude"),
    home && join(home, ".claude/local/claude"),
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
    "/usr/bin/claude",
  ].filter(Boolean) as string[];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

function parseArgs(argv: string[]): Args {
  const out: Partial<Args> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === "--cwd") {
      out.cwd = next;
      i++;
    } else if (a === "--model") {
      out.model = next;
      i++;
    } else if (a === "--resume") {
      out.resume = next;
      i++;
    }
  }
  if (!out.cwd || !out.model) {
    throw new Error("Missing required args: --cwd, --model");
  }
  return out as Args;
}

function emit(event: unknown): void {
  process.stdout.write(JSON.stringify(event) + "\n");
}

async function readFirstJsonLine(): Promise<string> {
  let buf = "";
  for await (const chunk of process.stdin) {
    buf += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf-8");
    const nl = buf.indexOf("\n");
    if (nl !== -1) return buf.slice(0, nl);
  }
  return buf;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const line = await readFirstJsonLine();
  const { prompt } = JSON.parse(line) as { prompt: string };

  try {
    const pathToClaudeCodeExecutable = resolveClaudeCli();
    const iterator = query({
      prompt,
      options: {
        cwd: args.cwd,
        model: args.model,
        resume: args.resume,
        permissionMode: "bypassPermissions",
        systemPrompt: { type: "preset", preset: "claude_code" },
        ...(pathToClaudeCodeExecutable ? { pathToClaudeCodeExecutable } : {}),
      },
    });

    let sessionEmitted = false;
    for await (const message of iterator) {
      if (
        !sessionEmitted &&
        message.type === "system" &&
        (message as any).subtype === "init"
      ) {
        const sid = (message as any).session_id;
        if (typeof sid === "string") {
          emit({ type: "session", session_id: sid });
          sessionEmitted = true;
        }
      }
      emit({ type: "message", data: message });
    }
    emit({ type: "done" });
  } catch (err) {
    emit({ type: "error", error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  }
}

main().catch((err) => {
  emit({ type: "error", error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
