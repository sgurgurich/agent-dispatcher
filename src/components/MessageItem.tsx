import type { Message } from "../types";

interface ContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: any;
  tool_use_id?: string;
  content?: any;
  is_error?: boolean;
}

function ToolUse({ block }: { block: ContentBlock }) {
  return (
    <div className="tool-use">
      <span className="name">{block.name}</span>
      <pre>{JSON.stringify(block.input ?? {}, null, 2)}</pre>
    </div>
  );
}

function ToolResult({ block }: { block: ContentBlock }) {
  let text: string;
  if (typeof block.content === "string") {
    text = block.content;
  } else if (Array.isArray(block.content)) {
    text = block.content
      .map((c: any) => (typeof c === "string" ? c : c?.text ?? JSON.stringify(c)))
      .join("\n");
  } else {
    text = JSON.stringify(block.content);
  }
  return (
    <div className="tool-result" style={block.is_error ? { borderColor: "var(--error)" } : undefined}>
      <pre>{text}</pre>
    </div>
  );
}

export function MessageItem({ message }: { message: Message }) {
  const data = (() => {
    try {
      return JSON.parse(message.content_json);
    } catch {
      return null;
    }
  })();
  if (!data) return null;

  if (data.type === "user_text") {
    return (
      <div className="message user">
        <div className="role-label">You</div>
        <div className="message-bubble">{data.text}</div>
      </div>
    );
  }

  if (data.type === "assistant") {
    const content: ContentBlock[] = data.message?.content ?? [];
    const text = content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n\n");
    const toolUses = content.filter((b) => b.type === "tool_use");
    return (
      <div className="message assistant">
        <div className="role-label">Assistant</div>
        {text && <div className="message-bubble">{text}</div>}
        {toolUses.map((b, i) => (
          <ToolUse key={b.id ?? i} block={b} />
        ))}
      </div>
    );
  }

  if (data.type === "user") {
    // Tool results come back as user messages from the SDK.
    const content: ContentBlock[] = data.message?.content ?? [];
    const results = content.filter((b) => b.type === "tool_result");
    if (results.length === 0) return null;
    return (
      <div className="message">
        <div className="role-label">Tool result</div>
        {results.map((b, i) => (
          <ToolResult key={b.tool_use_id ?? i} block={b} />
        ))}
      </div>
    );
  }

  if (data.type === "system" && data.subtype === "init") {
    return (
      <div className="message system-info">
        Session started · model {data.model ?? "?"} · cwd {data.cwd ?? ""}
      </div>
    );
  }

  if (data.type === "result") {
    const cost = data.total_cost_usd ?? data.cost_usd;
    const dur = data.duration_ms;
    return (
      <div className="message system-info">
        Turn complete
        {dur != null && ` · ${(dur / 1000).toFixed(1)}s`}
        {cost != null && ` · $${cost.toFixed(4)}`}
      </div>
    );
  }

  return null;
}
