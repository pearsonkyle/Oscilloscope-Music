import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { CommandBus, coreTools, createRegistry, demoProject, memoryStore, TOOL_SCHEMA_VERSION, ToolError, type Registry, type ToolOutput } from '@phosphor/core';
import { renderScopeSignal } from '@phosphor/audio';
import { normalizeArgs, type Repair } from './normalize.js';
import type { BridgeServer } from './bridge.js';

export const SERVER_VERSION = '0.10.0';

const BRIDGE_TOOLS = [
  {
    name: 'bridge_status',
    description: 'Show whether a PHOSPHOR browser tab is paired (live mode) or tools act on a headless project.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'bridge_pair',
    description: 'Pair with the open PHOSPHOR tab using the one-time token it displays (Assistant panel → Connect agent).',
    inputSchema: {
      type: 'object',
      properties: { token: { type: 'string', pattern: '^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$' } },
      required: ['token'],
      additionalProperties: false,
    },
  },
] as const;

const ok = (out: ToolOutput, repairs: Repair[]): CallToolResult => {
  const note = repairs.length ? `\n(repaired args: ${repairs.map((r) => r.path).join(', ')})` : '';
  return {
    content: [
      { type: 'text', text: `${out.summary}${note}\n${JSON.stringify(out.result)}` },
      ...(out.image ? [{ type: 'image' as const, data: out.image.base64, mimeType: out.image.mime }] : []),
    ],
    structuredContent: { result: out.result as Record<string, unknown>, summary: out.summary, historyId: out.historyId ?? null },
  };
};

const fail = (err: unknown): CallToolResult => {
  const payload =
    err instanceof ToolError
      ? err.toJSON()
      : (err as { payload?: Record<string, unknown> }).payload ?? { error: err instanceof Error ? err.message : String(err) };
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(payload) }] };
};

/**
 * MCP server over the shared core registry. With a paired tab, tool calls are relayed
 * live; otherwise they run headless on an in-memory project with the same command bus.
 */
export function createPhosphorServer(bridge: BridgeServer | null, registry: Registry = createRegistry(coreTools), bus: CommandBus = new CommandBus(memoryStore(demoProject()))): Server {
  const schemas = new Map(registry.jsonSchemas().map((s) => [s.name, s] as const));
  const server = new Server({ name: 'phosphor', version: SERVER_VERSION }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      ...[...schemas.values()].map((s) => ({
        name: s.name,
        description: `${s.description} [tools v${TOOL_SCHEMA_VERSION}${s.mutating ? ', undoable' : ''}]`,
        inputSchema: s.inputSchema as { type: 'object' },
      })),
      ...BRIDGE_TOOLS.map((t) => ({ ...t, inputSchema: t.inputSchema as unknown as { type: 'object' } })),
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name } = req.params;
    const raw = req.params.arguments ?? {};
    try {
      if (name === 'bridge_status') {
        const s = bridge?.status();
        const mode = s?.paired ? 'live (paired tab)' : 'headless (in-memory project)';
        return ok({ result: { mode, ...s }, summary: `Mode: ${mode}${s ? `, bridge on ws://127.0.0.1:${s.port}` : ''}` }, []);
      }
      if (name === 'bridge_pair') {
        if (!bridge) throw new ToolError('bridge disabled', raw, 'server started without --no-bridge', 'bridge_pair({"token":"K7QH-M2XP-9RTA"})');
        const token = String((raw as { token?: unknown }).token ?? '');
        const r = bridge.pair(token);
        if (!r.ok) throw new ToolError(r.message, token, 'the token shown in the PHOSPHOR tab', 'bridge_pair({"token":"K7QH-M2XP-9RTA"})');
        return ok({ result: r, summary: r.message }, []);
      }
      const schema = schemas.get(name);
      if (!schema) return fail(new ToolError(`Unknown tool "${name}"`, name, [...schemas.keys()].join(', '), 'project_get_state({})'));
      const { args, repairs } = normalizeArgs(raw, schema.inputSchema);
      if (bridge?.status().paired) return ok(await bridge.call(name, args), repairs);
      return ok(registry.call({ bus, renderScope: renderScopeSignal }, name, args), repairs);
    } catch (err) {
      return fail(err);
    }
  });
  return server;
}
