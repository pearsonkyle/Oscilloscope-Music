#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_BRIDGE_PORT } from '@phosphor/core';
import { BridgeServer } from './bridge.js';
import { createPhosphorServer } from './server.js';
import { startHttpServer } from './http.js';

// stdout carries MCP JSON-RPC; all logging goes to stderr.
const log = (msg: string): void => void process.stderr.write(`[phosphor-mcp] ${msg}\n`);

interface Args {
  port: number;
  bridge: boolean;
  origins: string[];
  /** Serve Streamable HTTP on this port instead of stdio. */
  http: number | null;
  httpHost: string;
  httpToken: string | undefined;
}

function parseArgs(argv: string[]): Args {
  const out: Args = { port: DEFAULT_BRIDGE_PORT, bridge: true, origins: [], http: null, httpHost: '127.0.0.1', httpToken: process.env.PHOSPHOR_MCP_TOKEN || undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') {
      const p = Number(argv[++i]);
      if (!Number.isInteger(p) || p < 0 || p > 65535) throw new Error(`--port must be 0..65535, received ${argv[i]}`);
      out.port = p;
    } else if (a === '--no-bridge') out.bridge = false;
    else if (a === '--allow-origin') out.origins.push(String(argv[++i]));
    else if (a === '--http') {
      const p = Number(argv[++i]);
      if (!Number.isInteger(p) || p < 0 || p > 65535) throw new Error(`--http must be a port 0..65535, received ${argv[i]}`);
      out.http = p;
    } else if (a === '--http-host') out.httpHost = String(argv[++i]);
    else if (a === '--http-token') out.httpToken = String(argv[++i]);
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  let bridge: BridgeServer | null = null;
  if (args.bridge) {
    try {
      bridge = await BridgeServer.listen({ port: args.port, allowedOrigins: args.origins, log });
      log(`bridge listening on ws://127.0.0.1:${bridge.port}`);
    } catch (err) {
      log(`bridge unavailable (${String(err)}); running headless only`);
    }
  }
  if (args.http !== null) {
    if (args.httpHost !== '127.0.0.1' && args.httpHost !== 'localhost') log(`WARNING: listening on ${args.httpHost}; anyone who can reach it and has the token controls this project`);
    const http = await startHttpServer({ port: args.http, host: args.httpHost, token: args.httpToken, allowedOrigins: args.origins, bridge, log });
    log(`Streamable HTTP MCP at ${http.url}`);
    log(`token: ${http.token}  (send as "Authorization: Bearer <token>")`);
    const shutdown = async (): Promise<void> => {
      await http.close();
      await bridge?.close();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }
  const server = createPhosphorServer(bridge);
  await server.connect(new StdioServerTransport());
  const shutdown = async (): Promise<void> => {
    await bridge?.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.stdin.on('close', shutdown);
}

main().catch((err) => {
  log(String(err));
  process.exit(1);
});
