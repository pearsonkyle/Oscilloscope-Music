#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_BRIDGE_PORT } from '@phosphor/core';
import { BridgeServer } from './bridge.js';
import { createPhosphorServer } from './server.js';

// stdout carries MCP JSON-RPC; all logging goes to stderr.
const log = (msg: string): void => void process.stderr.write(`[phosphor-mcp] ${msg}\n`);

function parseArgs(argv: string[]): { port: number; bridge: boolean; origins: string[] } {
  const out = { port: DEFAULT_BRIDGE_PORT, bridge: true, origins: [] as string[] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') {
      const p = Number(argv[++i]);
      if (!Number.isInteger(p) || p < 0 || p > 65535) throw new Error(`--port must be 0..65535, received ${argv[i]}`);
      out.port = p;
    } else if (a === '--no-bridge') out.bridge = false;
    else if (a === '--allow-origin') out.origins.push(String(argv[++i]));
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
