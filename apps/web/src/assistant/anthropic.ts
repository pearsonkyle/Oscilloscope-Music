import Anthropic from '@anthropic-ai/sdk';
import type { JsonToolSchema } from '@phosphor/core';
import type { ToolReply } from './openai';

/** Default model for the Anthropic adapter. */
export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;
/** The one SDK call the tool loop needs (injectable for tests). */
export interface AnthropicMessages {
  create(params: Params): Promise<Anthropic.Beta.BetaMessage>;
}

export interface AnthropicTurnOptions {
  apiKey: string;
  model: string;
  system: string;
  /** The conversation so far, in Anthropic's format (assistant turns kept whole, thinking blocks included). */
  history: Anthropic.Beta.BetaMessageParam[];
  tools: readonly JsonToolSchema[];
  /** Run a tool; returns JSON text for the model (plus an optional image). Must not throw. */
  runTool: (name: string, args: unknown) => string | ToolReply;
  maxSteps?: number;
  signal?: AbortSignal;
  /** Tests pass a fake; otherwise a browser client is made with the user's key. */
  messages?: AnthropicMessages;
}

export interface AnthropicTurn {
  /** Messages to append to the history (assistant turns and tool results). */
  readonly added: Anthropic.Beta.BetaMessageParam[];
  /** The text to show for this turn. */
  readonly text: string;
}

const toTools = (tools: readonly JsonToolSchema[]): Anthropic.Beta.BetaTool[] =>
  tools.map((t) => {
    const { $schema: _drop, ...schema } = t.inputSchema as Record<string, unknown>;
    return { name: t.name, description: t.description, input_schema: { type: 'object', ...schema } as Anthropic.Beta.BetaTool.InputSchema };
  });

/**
 * The browser talks to api.anthropic.com directly with the user's own key, which lives only
 * in this browser's localStorage (never on a PHOSPHOR server). The SDK calls this
 * "dangerouslyAllowBrowser" because a key in a page is visible to that page: fine for a
 * key the user typed into their own browser, never for a shared key.
 */
const browserClient = (apiKey: string): AnthropicMessages => new Anthropic({ apiKey, dangerouslyAllowBrowser: true }).beta.messages;

/**
 * Claude tool loop: send the conversation, run each tool_use block through the same tool
 * registry as every other surface, return all results in one user message, repeat until the
 * model answers in text. Stills go back inside the tool_result as an image block.
 */
export async function runAnthropicTurn(o: AnthropicTurnOptions): Promise<AnthropicTurn> {
  const api = o.messages ?? browserClient(o.apiKey);
  const added: Anthropic.Beta.BetaMessageParam[] = [];
  const tools = toTools(o.tools);
  for (let step = 0; step < (o.maxSteps ?? 8); step++) {
    const res = await api.create({
      model: o.model,
      max_tokens: 16000,
      system: o.system,
      messages: [...o.history, ...added],
      tools,
      output_config: { effort: 'medium' },
      // If the model declines for policy reasons, the API retries on its default fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    // Keep the whole assistant turn (thinking and tool_use blocks) so the next request is valid.
    added.push({ role: 'assistant', content: res.content as Anthropic.Beta.BetaContentBlockParam[] });
    const text = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    if (res.stop_reason === 'refusal') return { added, text: text || 'The model declined this request.' };
    const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
    if (res.stop_reason !== 'tool_use' || uses.length === 0) {
      return { added, text: text || (res.stop_reason === 'max_tokens' ? '(reply cut off at the length limit)' : '') };
    }
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = uses.map((u) => {
      const reply = o.runTool(u.name, u.input);
      const body = typeof reply === 'string' ? reply : reply.text;
      const isError = body.startsWith('{"error"');
      if (typeof reply !== 'string' && reply.image) {
        return {
          type: 'tool_result',
          tool_use_id: u.id,
          content: [
            { type: 'text', text: body },
            { type: 'image', source: { type: 'base64', media_type: reply.image.mime as 'image/png', data: reply.image.base64 } },
          ],
        };
      }
      return { type: 'tool_result', tool_use_id: u.id, content: body, ...(isError ? { is_error: true } : {}) };
    });
    added.push({ role: 'user', content: results });
  }
  return { added, text: '(stopped after the maximum number of tool steps)' };
}
