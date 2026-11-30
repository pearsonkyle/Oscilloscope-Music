import type { JsonToolSchema } from '@phosphor/core';
import { validateEndpoint } from './keys';

export interface ChatToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

/** What a tool hands back: JSON text, and optionally a picture for the model to look at. */
export interface ToolReply {
  readonly text: string;
  readonly image?: { readonly mime: string; readonly base64: string };
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ChatToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string };

export interface TurnOptions {
  endpoint: string;
  model: string;
  apiKey: string | null;
  messages: ChatMessage[];
  tools: readonly JsonToolSchema[];
  /** Run a tool; returns JSON text for the model (plus an optional image). Must not throw. */
  runTool: (name: string, args: unknown) => string | ToolReply;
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
    // Tool messages cannot carry images in the chat-completions format, so stills follow
    // the tool results as a user message the model can see.
    const stills: ContentPart[] = [];
    for (const c of calls) {
      const reply = o.runTool(c.function.name, parseArgs(c.function.arguments));
      const text = typeof reply === 'string' ? reply : reply.text;
      added.push({ role: 'tool', tool_call_id: c.id, content: text });
      if (typeof reply !== 'string' && reply.image) {
        stills.push({ type: 'text', text: `Image returned by ${c.function.name}:` }, { type: 'image_url', image_url: { url: `data:${reply.image.mime};base64,${reply.image.base64}` } });
      }
    }
    if (stills.length > 0) added.push({ role: 'user', content: stills });
  }
  added.push({ role: 'assistant', content: '(stopped after the maximum number of tool steps)' });
  return added;
}
