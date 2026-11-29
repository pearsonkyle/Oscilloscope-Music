import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { BridgeServer } from '../src/bridge.js';

const TOKEN = 'K7QH-M2XP-9RTA';
let server: BridgeServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

const connectTab = async (port: number, token: string, origin = 'http://localhost:5173') => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Origin: origin } });
  await new Promise<void>((res, rej) => {
    ws.once('open', () => res());
    ws.once('error', rej);
    ws.once('unexpected-response', (_req, r) => rej(new Error(`HTTP ${r.statusCode}`)));
  });
  ws.send(JSON.stringify({ type: 'hello', token, protocol: '0.1.0', app: 'test' }));
  // Act as the tab: answer calls.
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    if (m.type === 'call') {
      ws.send(JSON.stringify({ type: 'result', id: m.id, ok: true, output: { result: { echo: m.args }, summary: `ran ${m.name}`, historyId: 1 } }));
    }
  });
  await new Promise((r) => setTimeout(r, 50));
  return ws;
};

describe('BridgeServer', () => {
  it('only relays after pairing with the token the tab shows; token is one-time', async () => {
    server = await BridgeServer.listen({ port: 0 });
    const tab = await connectTab(server.port, TOKEN);
    expect(server.status().paired).toBe(false);
    await expect(server.call('layer_update', {})).rejects.toThrow(/not paired/);
    expect(server.pair('AAAA-AAAA-AAAA')).toMatchObject({ ok: false });
    expect(server.pair(TOKEN)).toMatchObject({ ok: true });
    const out = await server.call('layer_update', { layerId: 'x' });
    expect(out).toMatchObject({ summary: 'ran layer_update', result: { echo: { layerId: 'x' } } });
    expect(server.pair(TOKEN)).toMatchObject({ ok: false });
    tab.close();
  });
  it('rejects non-local browser origins', async () => {
    server = await BridgeServer.listen({ port: 0 });
    await expect(connectTab(server.port, TOKEN, 'https://evil.example')).rejects.toThrow(/403/);
  });
  it('binds to loopback only', async () => {
    server = await BridgeServer.listen({ port: 0 });
    expect(server.host).toBe('127.0.0.1');
  });
  it('drops the pairing when the tab disconnects', async () => {
    server = await BridgeServer.listen({ port: 0 });
    const tab = await connectTab(server.port, TOKEN);
    server.pair(TOKEN);
    tab.close();
    await new Promise((r) => setTimeout(r, 50));
    expect(server.status().paired).toBe(false);
  });
  it('times out calls the tab never answers', async () => {
    server = await BridgeServer.listen({ port: 0, callTimeoutMs: 100 });
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, { headers: { Origin: 'http://localhost:5173' } });
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'hello', token: TOKEN, protocol: '0.1.0', app: 'mute' }));
    await new Promise((r) => setTimeout(r, 30));
    server.pair(TOKEN);
    await expect(server.call('layer_update', {})).rejects.toThrow(/timed out/);
    ws.close();
  });
});
