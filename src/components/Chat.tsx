import { useEffect, useRef, useState } from "react";
import {
  interruptSession,
  isSessionRunning,
  listMessages,
  onAgentEvent,
  sendPrompt,
  updateSessionModel,
} from "../api";
import type { AgentEvent, Message, Session } from "../types";
import { MessageItem } from "./MessageItem";
import { ModelPicker } from "./ModelPicker";
import { DragHandle } from "./PanelLayout";

interface Props {
  session: Session;
  onSessionUpdated: () => void;
}

export function Chat({ session, onSessionUpdated }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [running, setRunning] = useState(false);
  const [input, setInput] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    setMessages([]);
    setErrorBanner(null);
    listMessages(session.id).then(setMessages);
    isSessionRunning(session.id).then(setRunning);
  }, [session.id]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    onAgentEvent((evt: AgentEvent) => {
      if (evt.session_id !== session.id) return;
      if (evt.kind === "user_message") {
        setMessages((prev) => [
          ...prev,
          syntheticMessage(session.id, "user", JSON.stringify(evt.data), seqRef),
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
          syntheticMessage(session.id, role, JSON.stringify(evt.data), seqRef),
        ]);
        if (t === "system" && evt.data?.subtype === "init") {
          onSessionUpdated();
        }
      } else if (evt.kind === "error") {
        setErrorBanner(evt.data?.error ?? "Unknown error");
        setRunning(false);
      } else if (evt.kind === "done") {
        setRunning(false);
        onSessionUpdated();
      }
    }).then((u) => {
      // Strict Mode runs effects mount→unmount→remount synchronously, but
      // listen() resolves async. Without this guard, the cleanup that ran
      // before resolve fires unlisten?.() while unlisten is still undefined,
      // leaving the first listener attached and doubling every event.
      if (cancelled) u();
      else unlisten = u;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [session.id, onSessionUpdated]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  async function submit() {
    const text = input.trim();
    if (!text || running) return;
    setInput("");
    setErrorBanner(null);
    setRunning(true);
    try {
      await sendPrompt(session.id, text);
    } catch (e: any) {
      setErrorBanner(String(e));
      setRunning(false);
    }
  }

  async function stop() {
    try {
      await interruptSession(session.id);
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

  return (
    <div className="main">
      <div className="chat-header">
        <DragHandle panelId="chat" />
        <div className="title">{session.title}</div>
        <ModelPicker
          modelId={session.model}
          onChange={async (next) => {
            try {
              await updateSessionModel(session.id, next);
              onSessionUpdated();
            } catch (e: unknown) {
              setErrorBanner(`Failed to switch model: ${String(e)}`);
            }
          }}
        />
        <div className="meta" title={session.cwd}>{session.cwd}</div>
      </div>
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
          disabled={running}
        />
        {running ? (
          <button className="danger" onClick={stop}>Stop</button>
        ) : (
          <button className="primary" onClick={submit} disabled={!input.trim()}>
            Send
          </button>
        )}
      </div>
    </div>
  );
}

function syntheticMessage(
  sessionId: string,
  role: string,
  content_json: string,
  seq: { current: number },
): Message {
  seq.current += 1;
  return {
    id: -seq.current,
    session_id: sessionId,
    role,
    content_json,
    created_at: Date.now(),
  };
}
