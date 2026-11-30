import { BRIDGE_PROTOCOL, DEFAULT_BRIDGE_PORT, makePairingToken, ServerMessage, ToolError, type TabMessage } from '@phosphor/core';
import { callTool } from '../state/store';

export type BridgeState = 'off' | 'connecting' | 'waiting' | 'paired' | 'error';

/**
 * Tab side of the local MCP bridge. Shows a one-time token; once the agent pairs with it,
 * relayed tool calls run through the same callTool() as the UI (so they are undoable).
 */
export class BridgeClient {
  private ws: WebSocket | null = null;
  token = '';
  state: BridgeState = 'off';
  onChange: (() => void) | null = null;

  connect(port = DEFAULT_BRIDGE_PORT): void {
    this.disconnect();
    this.token = makePairingToken((a) => crypto.getRandomValues(a));
    this.set('connecting');
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'hello', token: this.token, protocol: BRIDGE_PROTOCOL, app: 'PHOSPHOR web' } satisfies TabMessage));
      this.set('waiting');
    };
    ws.onerror = () => this.set('error');
    ws.onclose = () => {
      if (this.ws === ws) this.set(this.state === 'error' ? 'error' : 'off');
    };
    ws.onmessage = (ev) => this.onMessage(ws, ev.data);
  }

  private onMessage(ws: WebSocket, raw: unknown): void {
    let msg: ServerMessage;
    try {
      msg = ServerMessage.parse(JSON.parse(String(raw)));
    } catch {
      return;
    }
    if (msg.type === 'paired') {
      this.set('paired');
      return;
    }
    if (this.state !== 'paired') return;
    let reply: TabMessage;
    try {
      const output = callTool(msg.name, msg.args, 'mcp');
      reply = { type: 'result', id: msg.id, ok: true, output };
    } catch (err) {
      reply = { type: 'result', id: msg.id, ok: false, error: err instanceof ToolError ? err.toJSON() : { error: String(err) } };
    }
    ws.send(JSON.stringify(reply));
  }

  disconnect(): void {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.set('off');
  }

  private set(s: BridgeState): void {
    this.state = s;
    this.onChange?.();
  }
}

export const bridge = new BridgeClient();
