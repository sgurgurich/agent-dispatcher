import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  Agent,
  AgentEvent,
  AnthropicModel,
  DirEntry,
  FileContent,
  Folder,
  Message,
  Project,
} from "./types";

// -------- projects --------

export async function listProjects(): Promise<Project[]> {
  return invoke("list_projects");
}

export interface CreateProjectInput {
  name?: string;
  cwd: string;
  folder_id?: string | null;
  agent_title?: string;
  model: string;
}

export interface ProjectWithAgent {
  project: Project;
  agent: Agent;
}

export async function createProject(input: CreateProjectInput): Promise<ProjectWithAgent> {
  return invoke("create_project", { input });
}

export async function getProject(id: string): Promise<Project | null> {
  return invoke("get_project", { id });
}

export async function deleteProject(id: string): Promise<void> {
  return invoke("delete_project", { id });
}

export async function renameProject(id: string, name: string): Promise<void> {
  return invoke("rename_project", { id, name });
}

export async function moveProjectToFolder(
  id: string,
  folderId: string | null,
): Promise<void> {
  return invoke("move_project_to_folder", { id, folderId });
}

export async function reorderProjectsInFolder(
  folderId: string | null,
  orderedIds: string[],
): Promise<void> {
  return invoke("reorder_projects_in_folder", { folderId, orderedIds });
}

// -------- agents --------

export interface CreateAgentInput {
  project_id: string;
  title?: string;
  model: string;
}

export async function listAgents(projectId: string): Promise<Agent[]> {
  return invoke("list_agents", { projectId });
}

export async function createAgent(input: CreateAgentInput): Promise<Agent> {
  return invoke("create_agent", { input });
}

export async function getAgent(id: string): Promise<Agent | null> {
  return invoke("get_agent", { id });
}

export async function deleteAgent(id: string): Promise<void> {
  return invoke("delete_agent", { id });
}

export async function renameAgent(id: string, title: string): Promise<void> {
  return invoke("rename_agent", { id, title });
}

export async function updateAgentModel(id: string, model: string): Promise<void> {
  return invoke("update_agent_model", { id, model });
}

export async function reorderAgents(
  projectId: string,
  orderedIds: string[],
): Promise<void> {
  return invoke("reorder_agents", { projectId, orderedIds });
}

// -------- messages / runtime --------

export async function listMessages(agentId: string): Promise<Message[]> {
  return invoke("list_messages", { agentId });
}

export async function sendPrompt(agentId: string, prompt: string): Promise<void> {
  return invoke("send_prompt", { agentId, prompt });
}

export async function interruptAgent(agentId: string): Promise<void> {
  return invoke("interrupt_agent", { agentId });
}

export async function isAgentRunning(agentId: string): Promise<boolean> {
  return invoke("is_agent_running", { agentId });
}

// -------- folders --------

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

// -------- auth --------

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

// -------- file system (scoped to project) --------

export async function readDir(projectId: string, path: string): Promise<DirEntry[]> {
  return invoke("read_dir", { projectId, path });
}

export async function readFile(projectId: string, path: string): Promise<FileContent> {
  return invoke("read_file", { projectId, path });
}

// -------- models / summaries --------

export async function listAnthropicModels(): Promise<AnthropicModel[]> {
  return invoke("list_anthropic_models");
}

export interface SummarizeInput {
  code: string;
  language: string;
  path?: string;
  kind?: string;
  name?: string;
}

export interface SummaryResponse {
  text: string;
  from_cache: boolean;
  model: string;
}

export async function summarizeCode(input: SummarizeInput): Promise<SummaryResponse> {
  return invoke<SummaryResponse>("summarize_code", { input });
}

export async function getSummaryModel(): Promise<string> {
  return invoke("get_summary_model");
}

export async function setSummaryModel(model: string): Promise<void> {
  return invoke("set_summary_model", { model });
}

// -------- misc --------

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
