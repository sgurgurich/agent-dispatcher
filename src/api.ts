import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AgentEvent,
  AnthropicModel,
  DirEntry,
  FileContent,
  Folder,
  Message,
  Session,
} from "./types";

export async function listSessions(): Promise<Session[]> {
  return invoke("list_sessions");
}

export async function createSession(input: {
  title?: string;
  cwd: string;
  model?: string;
  folder_id?: string | null;
}): Promise<Session> {
  return invoke("create_session", { input });
}

export async function listFolders(): Promise<Folder[]> {
  return invoke("list_folders");
}

export async function createFolder(name: string): Promise<Folder> {
  return invoke("create_folder", { input: { name } });
}

export async function renameFolder(id: string, name: string): Promise<void> {
  return invoke("rename_folder", { id, name });
}

export async function deleteFolder(id: string): Promise<void> {
  return invoke("delete_folder", { id });
}

export async function reorderFolders(orderedIds: string[]): Promise<void> {
  return invoke("reorder_folders", { orderedIds });
}

export async function moveSessionToFolder(
  id: string,
  folderId: string | null,
): Promise<void> {
  return invoke("move_session_to_folder", { id, folderId });
}

export async function reorderSessionsInFolder(
  folderId: string | null,
  orderedIds: string[],
): Promise<void> {
  return invoke("reorder_sessions_in_folder", { folderId, orderedIds });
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

export type SecretsBackend = "keychain" | "file";

export async function getSecretsBackend(): Promise<SecretsBackend> {
  return invoke("get_secrets_backend");
}

export async function setSecretsBackend(backend: SecretsBackend): Promise<void> {
  return invoke("set_secrets_backend", { backend });
}

export async function readDir(sessionId: string, path: string): Promise<DirEntry[]> {
  return invoke("read_dir", { sessionId, path });
}

export async function readFile(sessionId: string, path: string): Promise<FileContent> {
  return invoke("read_file", { sessionId, path });
}

export async function listAnthropicModels(): Promise<AnthropicModel[]> {
  return invoke("list_anthropic_models");
}

export async function updateSessionModel(id: string, model: string): Promise<void> {
  return invoke("update_session_model", { id, model });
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
