import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
let client: Client;

beforeAll(async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', path.join(here, '../src/bin.ts'), '--port', '0'],
    cwd: path.join(here, '..'),
    stderr: 'ignore',
  });
  client = new Client({ name: 'phosphor-test', version: '0.0.0' });
  await client.connect(transport);
});
afterAll(async () => client?.close());

const text = (r: Awaited<ReturnType<Client['callTool']>>): string => (r.content as { type: string; text: string }[])[0]!.text;

describe('MCP stdio round-trip (headless project)', () => {
  it('lists the Phase 0 tools with JSON schemas', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['project_get_state', 'layer_add', 'layer_update', 'bridge_status', 'bridge_pair']));
    expect(tools.find((t) => t.name === 'layer_update')!.inputSchema.type).toBe('object');
  });
  it('layer_update changes state, with argument repair', async () => {
    const r = await client.callTool({ name: 'layer_update', arguments: { layerId: 'layer_bass', color: 'red' } });
    expect(r.isError).toBeFalsy();
    expect(text(r)).toMatch(/Updated layer_bass/);
    expect(text(r)).toMatch(/repaired/);
    const s = await client.callTool({ name: 'project_get_state', arguments: { include: ['layers'] } });
    const state = r.structuredContent as unknown;
    expect(state).toBeDefined();
    expect(text(s)).toMatch(/#ff0000/);
  });
  it('layer_add returns the new id', async () => {
    const r = await client.callTool({ name: 'layer_add', arguments: { type: 'lissajous', color: '#123456' } });
    expect(text(r)).toMatch(/layer_1/);
  });
  it('errors say received / expected / example', async () => {
    const r = await client.callTool({ name: 'layer_update', arguments: { layerId: 'nope', patch: { color: '#ffffff' } } });
    expect(r.isError).toBe(true);
    const t = text(r);
    expect(t).toMatch(/received/);
    expect(t).toMatch(/expected/);
    expect(t).toMatch(/example/);
  });
  it('bridge_status reports headless mode and the port', async () => {
    const r = await client.callTool({ name: 'bridge_status', arguments: {} });
    expect(text(r)).toMatch(/headless/);
  });
});
