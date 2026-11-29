import type { JsonToolSchema } from '@phosphor/core';
import { validateEndpoint } from './keys';

export interface ChatToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ChatToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string };

export interface TurnOptions {
  endpoint: string;
  model: string;
  apiKey: string | null;
  messages: ChatMessage[];
  tools: readonly JsonToolSchema[];
  /** Run a tool; returns JSON text for the model. Must not throw. */
  runTool: (name: string, args: unknown) => string;
  fetchFn?: typeof fetch;
  maxSteps?: number;
  signal?: AbortSignal;
}

const toOpenAiTools = (tools: readonly JsonToolSchema[]) =>
  tools.map((t) => {
    const { $schema: _drop, ...parameters } = t.inputSchema as Record<string, unknown>;
    return { type: 'function' as const, function: { name: t.name, description: t.description, parameters } };
  });

const parseArgs = (s: string): unknown => {
  try {
    return JSON.parse(s || '{}');
  } catch {
    return s; // normalize.ts will try again; validation reports it otherwise
  }
};

/**
 * OpenAI-compatible chat-completions tool loop (OpenAI, LM Studio, Ollama, vLLM, OpenRouter).
 * Calls go straight from the browser to `endpoint`. Returns the new messages of this turn.
 */
export async function runOpenAiTurn(o: TurnOptions): Promise<ChatMessage[]> {
  const base = validateEndpoint(o.endpoint).href.replace(/\/$/, '');
  const fetchFn = o.fetchFn ?? fetch;
  const added: ChatMessage[] = [];
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (o.apiKey) headers.Authorization = `Bearer ${o.apiKey}`;
  for (let step = 0; step < (o.maxSteps ?? 6); step++) {
    const res = await fetchFn(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      signal: o.signal ?? null,
      body: JSON.stringify({ model: o.model, messages: [...o.messages, ...added], tools: toOpenAiTools(o.tools), tool_choice: 'auto' }),
    });
    if (!res.ok) throw new Error(`LLM endpoint returned HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { choices?: { message?: { content?: string | null; tool_calls?: ChatToolCall[] } }[] };
    const msg = data.choices?.[0]?.message;
    if (!msg) throw new Error('LLM response had no choices[0].message');
    const calls = msg.tool_calls ?? [];
    added.push({ role: 'assistant', content: msg.content ?? null, ...(calls.length ? { tool_calls: calls } : {}) });
    if (calls.length === 0) return added;
    for (const c of calls) {
      added.push({ role: 'tool', tool_call_id: c.id, content: o.runTool(c.function.name, parseArgs(c.function.arguments)) });
    }
  }
  added.push({ role: 'assistant', content: '(stopped after the maximum number of tool steps)' });
  return added;
}
