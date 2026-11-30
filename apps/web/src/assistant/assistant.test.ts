import { describe, expect, it, vi } from 'vitest';
import { getKey, KEY_PREFIX, setKey, validateEndpoint, type KeyStorage } from './keys';
import { runOpenAiTurn } from './openai';

const mem = (): KeyStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};

describe('key storage', () => {
  it('namespaces keys under phosphor.keys.<provider> and clears on empty', () => {
    const s = mem();
    setKey('openai', ' sk-test ', s);
    expect(s.data.get(`${KEY_PREFIX}openai`)).toBe('sk-test');
    expect(getKey('openai', s)).toBe('sk-test');
    setKey('openai', '', s);
    expect(getKey('openai', s)).toBeNull();
    expect(() => setKey('../x', 'k', s)).toThrow();
  });
});

describe('validateEndpoint', () => {
  it('allows https and local http only', () => {
    expect(validateEndpoint('https://api.openai.com/v1').host).toBe('api.openai.com');
    expect(validateEndpoint('http://localhost:1234/v1').port).toBe('1234');
    expect(() => validateEndpoint('http://example.com/v1')).toThrow(/https/);
    expect(() => validateEndpoint('javascript:alert(1)')).toThrow();
  });
});

describe('runOpenAiTurn', () => {
  it('runs tool calls, feeds results back and returns the final answer; key only goes to the configured endpoint', async () => {
    const replies = [
      { choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'layer_update', arguments: '{"layerId":"layer_bass","patch":{"color":"red"}}' } }] } }] },
      { choices: [{ message: { content: 'Done — bass is red.' } }] },
    ];
    const fetchFn = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(replies.shift())));
    const runTool = vi.fn(() => '{"ok":true}');
    const out = await runOpenAiTurn({
      endpoint: 'http://localhost:1234/v1',
      model: 'm',
      apiKey: 'sk-local',
      messages: [{ role: 'user', content: 'make bass red' }],
      tools: [{ name: 'layer_update', description: 'd', inputSchema: { type: 'object' }, mutating: true }],
      runTool,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(runTool).toHaveBeenCalledWith('layer_update', { layerId: 'layer_bass', patch: { color: 'red' } });
    expect(out.at(-1)).toEqual({ role: 'assistant', content: 'Done — bass is red.' });
    for (const [url, init] of fetchFn.mock.calls) {
      expect(url).toBe('http://localhost:1234/v1/chat/completions');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-local');
    }
  });

  it('shows the model a still: the image follows the tool result as a user message', async () => {
    const replies = [
      { choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'scope_still', arguments: '{}' } }] } }] },
      { choices: [{ message: { content: 'The spiral is centred.' } }] },
    ];
    const bodies: { messages: { role: string; content: unknown }[] }[] = [];
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as { messages: { role: string; content: unknown }[] });
      return new Response(JSON.stringify(replies.shift()));
    });
    const out = await runOpenAiTurn({
      endpoint: 'http://localhost:1234/v1',
      model: 'm',
      apiKey: null,
      messages: [{ role: 'user', content: 'how does it look?' }],
      tools: [{ name: 'scope_still', description: 'd', inputSchema: { type: 'object' }, mutating: false }],
      runTool: () => ({ text: '{"summary":"still"}', image: { mime: 'image/png', base64: 'AAAA' } }),
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const sent = bodies[1]!.messages;
    expect(sent.at(-2)).toEqual({ role: 'tool', tool_call_id: 'c1', content: '{"summary":"still"}' });
    expect(sent.at(-1)).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'Image returned by scope_still:' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
      ],
    });
    expect(out.at(-1)).toEqual({ role: 'assistant', content: 'The spiral is centred.' });
  });
});
