export interface Session {
  id: string;
  title: string;
  cwd: string;
  model: string;
  sdk_session_id: string | null;
  folder_id: string | null;
  position: number;
  created_at: number;
  updated_at: number;
}

export interface Folder {
  id: string;
  name: string;
  position: number;
  created_at: number;
  updated_at: number;
}

export interface Message {
  id: number;
  session_id: string;
  role: string;
  content_json: string;
  created_at: number;
}

export type AgentEventKind =
  | "user_message"
  | "sdk_session"
  | "message"
  | "error"
  | "done";

export interface AgentEvent {
  session_id: string;
  kind: AgentEventKind;
  data: any;
}

export interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
}

export interface FileContent {
  path: string;
  content: string;
  size: number;
  truncated: boolean;
}

export interface AnthropicModel {
  id: string;
  display_name: string | null;
  created_at: string | null;
}

// Used only when the live `/v1/models` fetch fails (no network, no creds).
// In normal operation, the model list is fetched from Anthropic at app start.
export const FALLBACK_MODELS: AnthropicModel[] = [
  { id: "claude-opus-4-7", display_name: "Claude Opus 4.7", created_at: null },
  { id: "claude-sonnet-4-6", display_name: "Claude Sonnet 4.6", created_at: null },
  { id: "claude-haiku-4-5-20251001", display_name: "Claude Haiku 4.5", created_at: null },
];
