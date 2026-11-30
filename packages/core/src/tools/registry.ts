import { z } from 'zod';
import type { CommandBus } from '../commands/bus.js';
import type { Layer } from '../project/schema.js';
import type { ScopeSignalData } from '../scope/still.js';
import type { BandEnvelopes } from '../story/detect.js';

/** Tool schema version (semver). Breaking changes to any tool's input bump MAJOR. */
export const TOOL_SCHEMA_VERSION = '0.10.0';

/** Host capability: render the scope-true signal (the audio engine lives outside core). */
export type ScopeRender = (
  layers: readonly Layer[],
  o: { sampleRate: number; bpm: number; seconds: number; startSec: number; solo?: number; layersAt?: (seconds: number) => readonly Layer[] },
) => ScopeSignalData;

export interface ToolContext {
  readonly bus: CommandBus;
  readonly renderScope?: ScopeRender;
  /** Host capability: band envelopes of the imported track (story_detect_sections), or null when none is loaded. */
  readonly track?: () => BandEnvelopes | null;
}

export interface ToolImage {
  readonly mime: 'image/png';
  readonly base64: string;
  readonly width: number;
  readonly height: number;
}

export interface ToolOutput {
  readonly result: unknown;
  readonly summary: string;
  /** History id when the call mutated state (used for Undo on tool-call cards). */
  readonly historyId?: number;
  /** A picture for the model and the tool-call card (stills). */
  readonly image?: ToolImage;
}

export interface ToolDef<S extends z.ZodType = z.ZodType> {
  readonly name: string;
  readonly description: string;
  readonly input: S;
  readonly mutating: boolean;
  readonly example: Record<string, unknown>;
  run(ctx: ToolContext, args: z.infer<S>): ToolOutput;
}

export const defineTool = <S extends z.ZodType>(def: ToolDef<S>): ToolDef<S> => def;

/** Error that tells a model what it sent, what was expected and a call that works. */
export class ToolError extends Error {
  constructor(
    message: string,
    readonly received: unknown,
    readonly expected: string,
    readonly example: string,
  ) {
    super(message);
    this.name = 'ToolError';
  }

  toJSON(): Record<string, unknown> {
    return { error: this.message, received: this.received, expected: this.expected, example: this.example };
  }
}

export const exampleCall = (tool: Pick<ToolDef, 'name' | 'example'>): string => `${tool.name}(${JSON.stringify(tool.example)})`;

export interface JsonToolSchema {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly mutating: boolean;
}

export interface Registry {
  list(): readonly ToolDef[];
  get(name: string): ToolDef | undefined;
  call(ctx: ToolContext, name: string, args: unknown): ToolOutput;
  jsonSchemas(): JsonToolSchema[];
  subset(names: readonly string[]): Registry;
}

export function createRegistry(tools: readonly ToolDef[]): Registry {
  const byName = new Map(tools.map((t) => [t.name, t] as const));
  if (byName.size !== tools.length) throw new Error('duplicate tool names in registry');
  return {
    list: () => tools,
    get: (name) => byName.get(name),
    call(ctx, name, args) {
      const tool = byName.get(name);
      if (!tool) {
        throw new ToolError(`Unknown tool "${name}"`, name, `one of: ${[...byName.keys()].join(', ')}`, exampleCall(tools[0]!));
      }
      const parsed = tool.input.safeParse(args ?? {});
      if (!parsed.success) {
        const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
        throw new ToolError(`Invalid arguments for ${name}: ${issues}`, args, issues, exampleCall(tool));
      }
      return tool.run(ctx, parsed.data);
    },
    jsonSchemas: () =>
      tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: z.toJSONSchema(t.input, { io: 'input' }) as Record<string, unknown>,
        mutating: t.mutating,
      })),
    subset: (names) => createRegistry(tools.filter((t) => names.includes(t.name))),
  };
}
