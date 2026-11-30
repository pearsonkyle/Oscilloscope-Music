import { ToolError } from '@phosphor/core';
import { callTool, pageRegistry, type PageId } from './state/store';

type ModelContextPart = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

interface ModelContextTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: unknown) => Promise<{ content: ModelContextPart[] }>;
}
interface ModelContext {
  provideContext?: (ctx: { tools: ModelContextTool[] }) => void;
  registerTool?: (tool: ModelContextTool) => unknown;
  unregisterTool?: (name: string) => void;
}

/** WebMCP: document.modelContext (mid-2026 API), falling back to navigator.modelContext. */
export function findModelContext(): ModelContext | null {
  const d = (globalThis.document as unknown as { modelContext?: ModelContext } | undefined)?.modelContext;
  const n = (globalThis.navigator as unknown as { modelContext?: ModelContext } | undefined)?.modelContext;
  return d ?? n ?? null;
}

/** Register the active page's tools (+ globals). Progressive enhancement: no-op if absent. */
export function registerWebMcp(page: PageId): boolean {
  const mc = findModelContext();
  if (!mc) return false;
  const scope = pageRegistry(page);
  const tools: ModelContextTool[] = scope.jsonSchemas().map((s) => ({
    name: s.name,
    description: s.description,
    inputSchema: s.inputSchema,
    execute: async (args) => {
      try {
        const out = callTool(s.name, args, 'webmcp', scope);
        return {
          content: [
            { type: 'text', text: `${out.summary}\n${JSON.stringify(out.result)}` },
            ...(out.image ? [{ type: 'image' as const, data: out.image.base64, mimeType: out.image.mime }] : []),
          ],
        };
      } catch (err) {
        return { content: [{ type: 'text', text: JSON.stringify(err instanceof ToolError ? err.toJSON() : { error: String(err) }) }] };
      }
    },
  }));
  if (mc.provideContext) mc.provideContext({ tools });
  else tools.forEach((t) => mc.registerTool?.(t));
  return true;
}
