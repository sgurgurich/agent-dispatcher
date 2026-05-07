import { useEffect, useRef, useState } from "react";
import {
  createAgent,
  deleteAgent,
  interruptAgent,
  isAgentRunning,
  listAgents,
  listMessages,
  onAgentEvent,
  renameAgent,
  sendPrompt,
  updateAgentModel,
} from "../api";
import type { Agent, AgentEvent, Message, Project } from "../types";
import { MessageItem } from "./MessageItem";
import { ModelPicker } from "./ModelPicker";
import { DragHandle } from "./PanelLayout";
import { useModels } from "./ModelsContext";

interface Props {
  project: Project;
}

export function Chat({ project }: Props) {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [running, setRunning] = useState(false);
  const [input, setInput] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [renamingAgent, setRenamingAgent] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);
  const { models } = useModels();

  const activeAgent = agents.find((a) => a.id === activeAgentId) ?? null;

  // Load agents whenever the project changes; pick the first one as active.
  useEffect(() => {
    let cancelled = false;
    listAgents(project.id).then((list) => {
      if (cancelled) return;
      setAgents(list);
      // Restore last-active agent for this project from localStorage, else
      // fall back to the first agent.
      const remembered = readLastActiveAgent(project.id);
      const pick = list.find((a) => a.id === remembered) ?? list[0] ?? null;
      setActiveAgentId(pick?.id ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  // Persist the active agent per project.
  useEffect(() => {
    if (activeAgentId) writeLastActiveAgent(project.id, activeAgentId);
  }, [project.id, activeAgentId]);

  // Load messages + running state for the active agent.
  useEffect(() => {
    if (!activeAgentId) {
      setMessages([]);
      setRunning(false);
      return;
    }
    setMessages([]);
    setErrorBanner(null);
    listMessages(activeAgentId).then(setMessages);
    isAgentRunning(activeAgentId).then(setRunning);
  }, [activeAgentId]);

  // Subscribe to agent runtime events.
  useEffect(() => {
    if (!activeAgentId) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    onAgentEvent((evt: AgentEvent) => {
      if (evt.agent_id !== activeAgentId) return;
      if (evt.kind === "user_message") {
        setMessages((prev) => [
          ...prev,
          syntheticMessage(activeAgentId, "user", JSON.stringify(evt.data), seqRef),
        ]);
      } else if (evt.kind === "message") {
        const t = evt.data?.type;
        const role = t === "assistant" ? "assistant"
          : t === "user" ? "user"
          : t === "system" ? "system"
          : t === "result" ? "result"
          : "other";
        setMessages((prev) => [
          ...prev,
          syntheticMessage(activeAgentId, role, JSON.stringify(evt.data), seqRef),
        ]);
      } else if (evt.kind === "error") {
        setErrorBanner(evt.data?.error ?? "Unknown error");
        setRunning(false);
      } else if (evt.kind === "done") {
        setRunning(false);
      }
    }).then((u) => {
      if (cancelled) u();
      else unlisten = u;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [activeAgentId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  async function refreshAgents(selectId?: string) {
    const list = await listAgents(project.id);
    setAgents(list);
    if (selectId) setActiveAgentId(selectId);
    else if (!list.find((a) => a.id === activeAgentId)) {
      setActiveAgentId(list[0]?.id ?? null);
    }
  }

  async function submit() {
    if (!activeAgentId) return;
    const text = input.trim();
    if (!text || running) return;
    setInput("");
    setErrorBanner(null);
    setRunning(true);
    try {
      await sendPrompt(activeAgentId, text);
    } catch (e: any) {
      setErrorBanner(String(e));
      setRunning(false);
    }
  }

  async function stop() {
    if (!activeAgentId) return;
    try {
      await interruptAgent(activeAgentId);
    } finally {
      setRunning(false);
    }
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  async function handleNewAgent() {
    // Default model: same as the project's last agent.
    const lastModel = agents[agents.length - 1]?.model
      ?? models[0]?.id
      ?? "claude-sonnet-4-6";
    const agent = await createAgent({
      project_id: project.id,
      title: `Agent ${agents.length + 1}`,
      model: lastModel,
    });
    await refreshAgents(agent.id);
  }

  async function handleDeleteAgent(agent: Agent) {
    if (agents.length <= 1) {
      setErrorBanner("A project needs at least one agent.");
      return;
    }
    if (!confirm(`Delete agent "${agent.title}"? Its chat history will be removed.`)) return;
    await deleteAgent(agent.id);
    await refreshAgents();
  }

  async function handleRenameAgent(id: string, title: string) {
    setRenamingAgent(null);
    const trimmed = title.trim();
    if (!trimmed) return;
    await renameAgent(id, trimmed);
    await refreshAgents();
  }

  return (
    <div className="main">
      <div className="chat-header">
        <DragHandle panelId="chat" />
        <div className="title">{project.name}</div>
        {activeAgent && (
          <ModelPicker
            modelId={activeAgent.model}
            onChange={async (next) => {
              try {
                await updateAgentModel(activeAgent.id, next);
                await refreshAgents();
              } catch (e: unknown) {
                setErrorBanner(`Failed to switch model: ${String(e)}`);
              }
            }}
          />
        )}
        <div className="meta" title={project.cwd}>{project.cwd}</div>
      </div>
      <AgentTabs
        agents={agents}
        activeId={activeAgentId}
        renaming={renamingAgent}
        onSelect={setActiveAgentId}
        onStartRename={(id) => setRenamingAgent(id)}
        onCommitRename={handleRenameAgent}
        onCancelRename={() => setRenamingAgent(null)}
        onDelete={handleDeleteAgent}
        onNew={handleNewAgent}
      />
      {errorBanner && (
        <div className="banner">
          <span style={{ flex: 1 }}>{errorBanner}</span>
          <button onClick={() => setErrorBanner(null)}>Dismiss</button>
        </div>
      )}
      <div className="messages" ref={scrollRef}>
        {messages.map((m) => (
          <MessageItem key={m.id} message={m} />
        ))}
        {running && (
          <div className="message system-info">Working…</div>
        )}
      </div>
      <div className="composer">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          placeholder="Send a message…  (Enter to send, Shift+Enter for newline)"
          rows={2}
          disabled={running || !activeAgent}
        />
        {running ? (
          <button className="danger" onClick={stop}>Stop</button>
        ) : (
          <button className="primary" onClick={submit} disabled={!input.trim() || !activeAgent}>
            Send
          </button>
        )}
      </div>
    </div>
  );
}

interface AgentTabsProps {
  agents: Agent[];
  activeId: string | null;
  renaming: string | null;
  onSelect: (id: string) => void;
  onStartRename: (id: string) => void;
  onCommitRename: (id: string, title: string) => void;
  onCancelRename: () => void;
  onDelete: (a: Agent) => void;
  onNew: () => void;
}

function AgentTabs({
  agents,
  activeId,
  renaming,
  onSelect,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onDelete,
  onNew,
}: AgentTabsProps) {
  return (
    <div className="agent-tabs">
      {agents.map((a) => (
        <div
          key={a.id}
          className={"agent-tab" + (a.id === activeId ? " active" : "")}
          onClick={() => onSelect(a.id)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onStartRename(a.id);
          }}
          title={`${a.title} · ${a.model}`}
        >
          {renaming === a.id ? (
            <TabInput
              initial={a.title}
              onCommit={(v) => onCommitRename(a.id, v)}
              onCancel={onCancelRename}
            />
          ) : (
            <span className="agent-tab-name">{a.title}</span>
          )}
          {agents.length > 1 && renaming !== a.id && (
            <button
              className="agent-tab-close"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(a);
              }}
              title="Close agent"
            >
              ×
            </button>
          )}
        </div>
      ))}
      <button className="agent-tab-new" onClick={onNew} title="New agent">
        +
      </button>
    </div>
  );
}

function TabInput({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="agent-tab-input"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onCommit(value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      onBlur={() => onCommit(value)}
    />
  );
}

function syntheticMessage(
  agentId: string,
  role: string,
  content_json: string,
  seq: { current: number },
): Message {
  seq.current += 1;
  return {
    id: -seq.current,
    agent_id: agentId,
    role,
    content_json,
    created_at: Date.now(),
  };
}

const LAST_AGENT_KEY = "agent-manager:last-active-agent";

function readLastActiveAgent(projectId: string): string | null {
  try {
    const raw = localStorage.getItem(LAST_AGENT_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw);
    return map?.[projectId] ?? null;
  } catch {
    return null;
  }
}

function writeLastActiveAgent(projectId: string, agentId: string) {
  try {
    const raw = localStorage.getItem(LAST_AGENT_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[projectId] = agentId;
    localStorage.setItem(LAST_AGENT_KEY, JSON.stringify(map));
  } catch {
    // Ignore.
  }
}
