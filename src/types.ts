export interface Session {
  id: string;
  title: string;
  cwd: string;
  model: string;
  sdk_session_id: string | null;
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

export const MODELS = [
  { id: "claude-opus-4-7", label: "Opus 4.7" },
  { id: "claude-sonnet-4-6", label: "Sonnet 4.6" },
  { id: "claude-haiku-4-5", label: "Haiku 4.5" },
];
