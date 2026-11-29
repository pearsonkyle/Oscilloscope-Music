import { WebSocketServer, type WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ServerMessage} from '@phosphor/core';
import { BRIDGE_PROTOCOL, TabMessage, type ToolOutput } from '@phosphor/core';

export interface BridgeOptions {
  readonly port?: number;
  /** Extra allowed browser origins besides http(s)://localhost:* and 127.0.0.1:*. */
  readonly allowedOrigins?: readonly string[];
  readonly callTimeoutMs?: number;
  readonly log?: (msg: string) => void;
}

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

interface Pending {
  resolve(out: ToolOutput): void;
  reject(err: Error): void;
  timer: NodeJS.Timeout;
}

/**
 * Localhost WebSocket relay to the open PHOSPHOR tab. A tab connects and announces the
 * one-time token it displays; nothing is relayed until the agent calls pair(token).
 * Only the MCP side can issue calls; tabs can only answer. No code-execution channel.
 */
export class BridgeServer {
  private readonly waiting = new Map<string, WebSocket>();
  private active: WebSocket | null = null;
  private activeApp = '';
  private readonly pending = new Map<number, Pending>();
  private seq = 0;

  private constructor(
    private readonly wss: WebSocketServer,
    readonly host: string,
    readonly port: number,
    private readonly opts: BridgeOptions,
  ) {
    wss.on('connection', (ws) => this.onConnection(ws));
  }

  static listen(opts: BridgeOptions = {}): Promise<BridgeServer> {
    const host = '127.0.0.1';
    const allowed = new Set(opts.allowedOrigins ?? []);
    return new Promise((resolve, reject) => {
      const wss = new WebSocketServer({
        host,
        port: opts.port ?? 8787,
        maxPayload: 4 * 1024 * 1024,
        verifyClient: ({ req }: { req: IncomingMessage }, done: (ok: boolean, code?: number, msg?: string) => void) => {
          const origin = req.headers.origin ?? '';
          if (LOCAL_ORIGIN.test(origin) || allowed.has(origin)) done(true);
          else done(false, 403, 'origin not allowed');
        },
      });
      wss.once('error', reject);
      wss.once('listening', () => {
        const port = (wss.address() as AddressInfo).port;
        resolve(new BridgeServer(wss, host, port, opts));
      });
    });
  }

  private log(msg: string): void {
    this.opts.log?.(msg);
  }

  private onConnection(ws: WebSocket): void {
    let token: string | null = null;
    ws.on('message', (raw) => {
      let msg: TabMessage;
      try {
        msg = TabMessage.parse(JSON.parse(String(raw)));
      } catch {
        this.log('bridge: dropped malformed message');
        return;
      }
      if (msg.type === 'hello') {
        if (token || ws === this.active) return;
        token = msg.token;
        this.waiting.set(token, ws);
        this.activeApp = msg.app;
        this.log(`bridge: tab "${msg.app}" waiting for pairing (protocol ${msg.protocol}, server ${BRIDGE_PROTOCOL})`);
        return;
      }
      if (ws !== this.active) return; // unpaired tabs cannot answer anything
      const p = this.pending.get(msg.id);
      if (!p) return;
      clearTimeout(p.timer);
      this.pending.delete(msg.id);
      if (msg.ok && msg.output) p.resolve(msg.output as ToolOutput);
      else p.reject(Object.assign(new Error(String(msg.error?.error ?? 'tool failed in tab')), { payload: msg.error }));
    });
    ws.on('close', () => {
      if (token && this.waiting.get(token) === ws) this.waiting.delete(token);
      if (ws === this.active) {
        this.active = null;
        for (const [id, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error('tab disconnected'));
          this.pending.delete(id);
        }
        this.log('bridge: tab disconnected; back to headless mode');
      }
    });
  }

  /** Activate the waiting tab that announced `token`. Tokens are single-use. */
  pair(token: string): { ok: boolean; message: string } {
    const ws = this.waiting.get(token.trim().toUpperCase());
    if (!ws) return { ok: false, message: 'No open tab is showing that token. Open PHOSPHOR, click "Connect agent" and read the token shown there.' };
    this.waiting.delete(token.trim().toUpperCase());
    this.active?.close();
    this.active = ws;
    ws.send(JSON.stringify({ type: 'paired' } satisfies ServerMessage));
    return { ok: true, message: `Paired with tab "${this.activeApp}". Live tools now act on that tab.` };
  }

  status(): { paired: boolean; waitingTabs: number; port: number } {
    return { paired: this.active !== null, waitingTabs: this.waiting.size, port: this.port };
  }

  /** Relay a tool call to the paired tab. */
  call(name: string, args: unknown): Promise<ToolOutput> {
    const ws = this.active;
    if (!ws) return Promise.reject(new Error('bridge not paired: call bridge_pair with the token shown in the app'));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`tab call ${name} timed out`));
      }, this.opts.callTimeoutMs ?? 10000);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ type: 'call', id, name, args } satisfies ServerMessage));
    });
  }

  close(): Promise<void> {
    for (const ws of this.wss.clients) ws.terminate();
    return new Promise((r) => this.wss.close(() => r()));
  }
}
