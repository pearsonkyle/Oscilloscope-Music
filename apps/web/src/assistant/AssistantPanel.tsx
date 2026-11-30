import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { ToolError } from '@phosphor/core';
import { callTool, pageRegistry, useStore } from '../state/store';
import { bridge } from '../bridge/client';
import { getKey, loadSettings, saveSettings, setKey } from './keys';
import { renderMarkdown } from './markdown';
import { runOpenAiTurn, type ChatMessage, type ToolReply } from './openai';
import { ToolCallCard } from './ToolCallCard';

const SYSTEM = `You are the PHOSPHOR studio assistant. You change the user's project only through the provided tools; every change is undoable. Keep replies short.`;

const useBridge = () =>
  useSyncExternalStore(
    (cb) => {
      bridge.onChange = cb;
      return () => void (bridge.onChange = null);
    },
    () => `${bridge.state}|${bridge.token}`,
  );

function BridgeBox() {
  const snap = useBridge();
  const [state, token] = snap.split('|');
  return (
    <div className="settings" data-testid="bridge-box">
      <div>
        <b>Agent bridge (local MCP)</b> <span className="chip" data-testid="bridge-state">{state}</span>
      </div>
      {state === 'off' || state === 'error' ? (
        <button onClick={() => bridge.connect()} data-testid="bridge-connect">
          Connect agent
        </button>
      ) : (
        <button onClick={() => bridge.disconnect()}>Disconnect</button>
      )}
      {state === 'error' && <span className="dim">No MCP server on ws://127.0.0.1:8787. Start it with `pnpm --filter @phosphor/mcp-server start`.</span>}
      {state === 'waiting' && (
        <div>
          Tell your agent: <i>pair with PHOSPHOR token</i>
          <div className="token" data-testid="bridge-token">
            {token}
          </div>
        </div>
      )}
    </div>
  );
}

export interface PanelFrame {
  className: string;
  style?: CSSProperties;
  hidden?: boolean;
  /** Starts a window drag; ignored when the press lands on a control. */
  onHeaderPointerDown?: (e: PointerEvent<HTMLElement>) => void;
  /** Extra chrome (resize grips) placed inside the window. */
  extras?: ReactNode;
}

export function AssistantPanel({ onClose, frame = { className: 'assistant' } }: { onClose: () => void; frame?: PanelFrame }) {
  const page = useStore((s) => s.page);
  const calls = useStore((s) => s.calls);
  const scope = useMemo(() => pageRegistry(page), [page]);
  const [settings, setSettings] = useState(loadSettings);
  const [apiKey, setApiKey] = useState(() => getKey('openai') ?? '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => setError(null), [page]);

  const runTool = (name: string, args: unknown): string | ToolReply => {
    try {
      const out = callTool(name, args, 'assistant', scope);
      const text = JSON.stringify({ summary: out.summary, result: out.result });
      return out.image ? { text, image: out.image } : text;
    } catch (err) {
      return JSON.stringify(err instanceof ToolError ? err.toJSON() : { error: String(err) });
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim().slice(0, 4000);
    if (!text || busy) return;
    const next: ChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setBusy(true);
    setError(null);
    try {
      const added = await runOpenAiTurn({
        endpoint: settings.endpoint,
        model: settings.model,
        apiKey: getKey('openai'),
        messages: [{ role: 'system', content: SYSTEM }, ...next],
        tools: scope.jsonSchemas(),
        runTool,
      });
      setMessages([...next, ...added]);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  };

  const saveAll = () => {
    try {
      saveSettings(settings);
      setKey('openai', apiKey);
      setShowSettings(false);
      setError(null);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    }
  };

  return (
    <aside className={frame.className} style={frame.style} hidden={frame.hidden} aria-label="Assistant" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      {frame.extras}
      <header onPointerDown={frame.onHeaderPointerDown} data-testid="assistant-header">
        <b className="drag-title">✦ Assistant</b>
        <span>
          <span className="chip" title="Tools the assistant can use on this page">
            Tools: {page} + global ({scope.list().length})
          </span>{' '}
          <button onClick={() => setShowSettings(!showSettings)} aria-expanded={showSettings}>
            ⚙
          </button>{' '}
          <button onClick={onClose} aria-label="Minimize assistant" title="Minimize (Esc)">
            –
          </button>
        </span>
      </header>
      {showSettings && (
        <div className="settings">
          <label>
            Endpoint (OpenAI-compatible) <input type="text" value={settings.endpoint} onChange={(e) => setSettings({ ...settings, endpoint: e.target.value })} />
          </label>
          <label>
            Model <input type="text" value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })} />
          </label>
          <label>
            API key 🔒 <input type="password" value={apiKey} autoComplete="off" onChange={(e) => setApiKey(e.target.value)} placeholder="optional for local servers" />
          </label>
          <span className="dim">Stored only in this browser (localStorage). Sent only to the endpoint above, directly from your browser.</span>
          <button className="primary" onClick={saveAll}>
            Save
          </button>
        </div>
      )}
      <BridgeBox />
      <div className="messages" data-testid="assistant-messages">
        {messages.map((m, i) =>
          m.role === 'tool' || typeof m.content !== 'string' ? null : (
            <div key={i} className={`msg ${m.role}`}>
              {m.role === 'user' ? '› ' : ''}
              {m.content && <div className="md" dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }} />}
            </div>
          ),
        )}
        {calls.map((c) => (
          <ToolCallCard key={c.id} call={c} />
        ))}
        {error && <p className="error">{error}</p>}
      </div>
      <form onSubmit={send}>
        <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. make the bass layer magenta" aria-label="Message" maxLength={4000} />
        <button className="primary" disabled={busy}>
          {busy ? '…' : 'Send'}
        </button>
      </form>
    </aside>
  );
}
