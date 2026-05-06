import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type { AgentEvent, DirEntry, FileContent, Message, Session } from "./types";

export async function listSessions(): Promise<Session[]> {
  return invoke("list_sessions");
}

export async function createSession(input: {
  title?: string;
  cwd: string;
  model?: string;
}): Promise<Session> {
  return invoke("create_session", { input });
}

export async function getSession(id: string): Promise<Session | null> {
  return invoke("get_session", { id });
}

export async function deleteSession(id: string): Promise<void> {
  return invoke("delete_session", { id });
}

export async function renameSession(id: string, title: string): Promise<void> {
  return invoke("rename_session", { id, title });
}

export async function listMessages(sessionId: string): Promise<Message[]> {
  return invoke("list_messages", { sessionId });
}

export async function sendPrompt(sessionId: string, prompt: string): Promise<void> {
  return invoke("send_prompt", { sessionId, prompt });
}

export async function interruptSession(sessionId: string): Promise<void> {
  return invoke("interrupt_session", { sessionId });
}

export async function isSessionRunning(sessionId: string): Promise<boolean> {
  return invoke("is_session_running", { sessionId });
}

export type AuthMode = "api_key" | "oauth";

export interface AuthStatus {
  mode: AuthMode;
  has_api_key: boolean;
  has_oauth_token: boolean;
}

export interface ImportedToken {
  access_token: string;
  expires_at: number | null;
  subscription_type: string | null;
}

export async function getAuthStatus(): Promise<AuthStatus> {
  return invoke("get_auth_status");
}

export async function setAuthMode(mode: AuthMode): Promise<void> {
  return invoke("set_auth_mode", { mode });
}

export async function setApiKey(value: string): Promise<void> {
  return invoke("set_api_key", { value });
}

export async function clearApiKey(): Promise<void> {
  return invoke("clear_api_key");
}

export async function setOauthToken(value: string): Promise<void> {
  return invoke("set_oauth_token", { value });
}

export async function clearOauthToken(): Promise<void> {
  return invoke("clear_oauth_token");
}

export async function importClaudeCliToken(): Promise<ImportedToken> {
  return invoke("import_claude_cli_token");
}

export async function readDir(sessionId: string, path: string): Promise<DirEntry[]> {
  return invoke("read_dir", { sessionId, path });
}

export async function readFile(sessionId: string, path: string): Promise<FileContent> {
  return invoke("read_file", { sessionId, path });
}

export async function pickDirectory(): Promise<string | null> {
  const selected = await open({ directory: true, multiple: false });
  if (typeof selected === "string") return selected;
  return null;
}

export async function onAgentEvent(
  handler: (e: AgentEvent) => void,
): Promise<UnlistenFn> {
  return listen<AgentEvent>("agent:event", (evt) => handler(evt.payload));
}
