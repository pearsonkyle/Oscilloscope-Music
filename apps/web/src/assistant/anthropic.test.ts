import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { runAnthropicTurn, type AnthropicMessages } from './anthropic';

type Msg = Anthropic.Beta.BetaMessage;
const reply = (content: unknown[], stop_reason: string): Msg => ({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason, usage: {} }) as unknown as Msg;

const fake = (replies: Msg[]) => {
  const create = vi.fn(async () => replies.shift()!);
  return { api: { create } as unknown as AnthropicMessages, create };
};

const tools = [{ name: 'layer_update', description: 'd', inputSchema: { $schema: 'x', type: 'object', properties: {} }, mutating: true }];

describe('runAnthropicTurn', () => {
  it('runs tool_use blocks through the registry and returns the final text', async () => {
    const { api, create } = fake([
      reply([{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: 't1', name: 'layer_update', input: { layerId: 'layer_bass', patch: { color: 'red' } } }], 'tool_use'),
      reply([{ type: 'text', text: 'Bass is red.' }], 'end_turn'),
    ]);
    const runTool = vi.fn(() => '{"summary":"ok"}');
    const out = await runAnthropicTurn({ apiKey: 'k', model: 'claude-opus-5-5', system: 'sys', history: [{ role: 'user', content: 'make bass red' }], tools, runTool, messages: api });
    expect(runTool).toHaveBeenCalledWith('layer_update', { layerId: 'layer_bass', patch: { color: 'red' } });
    expect(out.text).toBe('Bass is red.');
    // Second request carries the whole assistant turn (thinking kept) and the result.
    const second = (create.mock.calls[1] as unknown as [Anthropic.Beta.MessageCreateParamsNonStreaming])[0];
    expect(second.messages.at(-2)).toEqual({ role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: 't1', name: 'layer_update', input: { layerId: 'layer_bass', patch: { color: 'red' } } }] });
    expect(second.messages.at(-1)).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{"summary":"ok"}' }] });
    expect(second.system).toBe('sys');
    expect(second.tools![0]).toEqual({ name: 'layer_update', description: 'd', input_schema: { type: 'object', properties: {} } });
  });

  it('returns stills to the model inside the tool result, and flags tool errors', async () => {
    const { api, create } = fake([
      reply([{ type: 'tool_use', id: 'a', name: 'scope_still', input: {} }, { type: 'tool_use', id: 'b', name: 'nope', input: {} }], 'tool_use'),
      reply([{ type: 'text', text: 'Looks centred.' }], 'end_turn'),
    ]);
    const runTool = (name: string) => (name === 'scope_still' ? { text: '{"summary":"still"}', image: { mime: 'image/png', base64: 'AAAA' } } : '{"error":"Unknown tool"}');
    await runAnthropicTurn({ apiKey: 'k', model: 'm', system: 's', history: [{ role: 'user', content: 'look' }], tools, runTool, messages: api });
    const last = (create.mock.calls[1] as unknown as [Anthropic.Beta.MessageCreateParamsNonStreaming])[0].messages.at(-1)!;
    expect(last.content).toEqual([
      {
        type: 'tool_result',
        tool_use_id: 'a',
        content: [
          { type: 'text', text: '{"summary":"still"}' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
        ],
      },
      { type: 'tool_result', tool_use_id: 'b', content: '{"error":"Unknown tool"}', is_error: true },
    ]);
  });

  it('handles a refusal without running anything', async () => {
    const { api } = fake([reply([], 'refusal')]);
    const runTool = vi.fn(() => '');
    const out = await runAnthropicTurn({ apiKey: 'k', model: 'm', system: 's', history: [{ role: 'user', content: 'x' }], tools, runTool, messages: api });
    expect(runTool).not.toHaveBeenCalled();
    expect(out.text).toMatch(/declined/);
  });

  it('stops after maxSteps', async () => {
    const loop = () => reply([{ type: 'tool_use', id: 'x', name: 'layer_update', input: {} }], 'tool_use');
    const { api } = fake([loop(), loop(), loop()]);
    const out = await runAnthropicTurn({ apiKey: 'k', model: 'm', system: 's', history: [{ role: 'user', content: 'x' }], tools, runTool: () => '{}', messages: api, maxSteps: 2 });
    expect(out.text).toMatch(/maximum/);
  });
});
