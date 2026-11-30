import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { request } from 'node:http';
import { startHttpServer, type HttpMcp } from '../src/http.js';

const TOKEN = 'test-token-0123456789abcdef';
let srv: HttpMcp;

beforeAll(async () => {
  srv = await startHttpServer({ port: 0, token: TOKEN, allowedOrigins: ['https://pearsonkyle.github.io'] });
});
afterAll(async () => srv?.close());

const connect = async (token = TOKEN): Promise<Client> => {
  const client = new Client({ name: 'phosphor-http-test', version: '0.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(srv.url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return client;
};

const text = (r: Awaited<ReturnType<Client['callTool']>>): string => (r.content as { type: string; text: string }[])[0]!.text;

describe('MCP over Streamable HTTP', () => {
  it('binds to localhost and serves /mcp', () => {
    expect(srv.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  });
  it('lists tools and runs them against one shared project across connections', async () => {
    const a = await connect();
    const { tools } = await a.listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['layer_update', 'story_template', 'scope_still']));
    const r = await a.callTool({ name: 'story_template', arguments: {} });
    expect(r.isError).toBeFalsy();
    expect(text(r)).toMatch(/Classic arc/);
    await a.close();
    const b = await connect();
    const s = await b.callTool({ name: 'project_get_state', arguments: { include: ['story'] } });
    expect(text(s)).toMatch(/"role":"drop2"/);
    await b.close();
  });
  it('refuses a wrong token', async () => {
    await expect(connect('wrong-token-0123456789abcd')).rejects.toThrow();
  });
  const post = (headers: Record<string, string>) =>
    fetch(srv.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  it('refuses missing auth, foreign origins and rebinding hosts', async () => {
    expect((await post({})).status).toBe(401);
    expect((await post({ Authorization: `Bearer ${TOKEN}`, Origin: 'https://evil.example' })).status).toBe(403);
    // fetch cannot set Host, so use node:http for the DNS-rebinding case.
    const u = new URL(srv.url);
    const status = await new Promise<number>((resolve, reject) => {
      const r = request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { Host: `evil.example:${u.port}`, Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      r.on('error', reject);
      r.end('{}');
    });
    expect(status).toBe(403);
    expect((await fetch(srv.url.replace('/mcp', '/other'), { headers: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(404);
  });
  it('rejects short tokens', async () => {
    await expect(startHttpServer({ port: 0, token: 'short' })).rejects.toThrow(/16/);
  });
});
