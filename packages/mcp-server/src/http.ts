import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CommandBus, coreTools, createRegistry, demoProject, memoryStore, type Registry } from '@phosphor/core';
import type { BridgeServer } from './bridge.js';
import { createPhosphorServer } from './server.js';

export interface HttpOptions {
  /** 0 = any free port. */
  readonly port: number;
  /** Interface to bind. Default 127.0.0.1 (this machine only). */
  readonly host?: string;
  /** Bearer token clients must send. Default: a random one (printed by the CLI). */
  readonly token?: string;
  /** Browser origins allowed to call (others are refused; requests without Origin are allowed). */
  readonly allowedOrigins?: readonly string[];
  readonly bridge?: BridgeServer | null;
  readonly registry?: Registry;
  readonly log?: (msg: string) => void;
}

export interface HttpMcp {
  readonly url: string;
  readonly token: string;
  close(): Promise<void>;
}

const MAX_BODY = 1_000_000;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

const sameToken = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const send = (res: ServerResponse, status: number, message: string): void => {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
};

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'));
      } catch {
        reject(new Error('body is not JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * MCP over Streamable HTTP (stateless: one server per request, one shared headless project
 * and bridge). Every request needs `Authorization: Bearer <token>`; the Host header must
 * name the bound interface (DNS-rebinding guard) and a browser Origin must be allowed.
 * There is no code-execution tool, same as stdio.
 */
export async function startHttpServer(o: HttpOptions): Promise<HttpMcp> {
  const host = o.host ?? '127.0.0.1';
  const token = o.token ?? randomBytes(24).toString('base64url');
  if (token.length < 16) throw new Error('HTTP token must be at least 16 characters');
  const registry = o.registry ?? createRegistry(coreTools);
  const bus = new CommandBus(memoryStore(demoProject()));
  const origins = new Set(o.allowedOrigins ?? []);
  const local = LOCAL_HOSTS.has(host);

  const http: HttpServer = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://x');
      if (url.pathname !== '/mcp') return send(res, 404, 'Not found: the MCP endpoint is /mcp');
      const hostHeader = (req.headers.host ?? '').replace(/:\d+$/, '');
      if (local && !LOCAL_HOSTS.has(hostHeader)) return send(res, 403, 'Host not allowed');
      const origin = req.headers.origin;
      if (origin && !origins.has(origin)) return send(res, 403, `Origin ${origin} not allowed (start with --allow-origin ${origin})`);
      const auth = req.headers.authorization ?? '';
      if (!auth.startsWith('Bearer ') || !sameToken(auth.slice(7), token)) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        return send(res, 401, 'Missing or wrong bearer token');
      }
      if (req.method !== 'POST') return send(res, 405, 'Method not allowed (stateless server: POST only)');
      let body: unknown;
      try {
        body = await readJson(req);
      } catch (e) {
        return send(res, 400, String(e instanceof Error ? e.message : e));
      }
      const server = createPhosphorServer(o.bridge ?? null, registry, bus);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    })().catch((err: unknown) => {
      o.log?.(`http error: ${String(err)}`);
      if (!res.headersSent) send(res, 500, 'Internal error');
    });
  });
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(o.port, host, () => resolve());
  });
  const port = (http.address() as AddressInfo).port;
  const shown = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return {
    url: `http://${shown}:${port}/mcp`,
    token,
    close: () => new Promise<void>((resolve) => http.close(() => resolve())),
  };
}
