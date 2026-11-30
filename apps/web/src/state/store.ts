import { create } from 'zustand';
import {
  CommandBus,
  coreTools,
  createRegistry,
  demoProject,
  GLOBAL_TOOLS,
  PAGE_TOOLS,
  ToolError,
  type Project,
  type Registry,
  type ToolOutput,
} from '@phosphor/core';
import { normalizeArgs, type Repair } from '@phosphor/mcp-server/normalize';
import { renderScopeSignal } from '@phosphor/audio';
import { getTrack } from '../audio/track';

export type PageId = 'import' | 'stems' | 'layers' | 'scene' | 'sequencer' | 'story' | 'render' | 'export';
export const PAGES: readonly PageId[] = ['import', 'stems', 'layers', 'scene', 'sequencer', 'story', 'render', 'export'];

/** The page named by the URL hash (#/export). Unknown or missing = layers. */
export const pageFromHash = (): PageId => {
  const h = (globalThis.location?.hash ?? '').replace('#/', '') as PageId;
  return PAGES.includes(h) ? h : 'layers';
};

export type CallSource = 'ui' | 'assistant' | 'mcp' | 'webmcp';

export interface ToolCallRecord {
  readonly id: number;
  readonly source: CallSource;
  readonly name: string;
  readonly args: unknown;
  readonly repairs: readonly Repair[];
  readonly output?: ToolOutput;
  readonly error?: Record<string, unknown>;
  readonly at: number;
}

interface UiState {
  project: Project;
  canUndo: boolean;
  canRedo: boolean;
  page: PageId;
  selectedLayerId: string | null;
  calls: ToolCallRecord[];
}

/** Zustand holds the project; the command bus is the only writer (undo/redo for everything). */
export const useStore = create<UiState>(() => ({
  project: demoProject(),
  canUndo: false,
  canRedo: false,
  // Start on the page in the URL, so a deep link never mounts (and tears down) the scope first.
  page: pageFromHash(),
  selectedLayerId: 'layer_bass',
  calls: [],
}));

export const bus = new CommandBus({
  get: () => useStore.getState().project,
  set: (project) => useStore.setState({ project }),
});
bus.subscribe(() => useStore.setState({ canUndo: bus.canUndo, canRedo: bus.canRedo }));

export const registry: Registry = createRegistry(coreTools);

/** Tools visible on a page: page subset + globals (what the assistant / WebMCP see). */
export const pageRegistry = (page: PageId): Registry => registry.subset([...GLOBAL_TOOLS, ...(PAGE_TOOLS[page] ?? [])]);

let callSeq = 0;

/**
 * The one entry point for every surface (buttons, assistant, MCP bridge, WebMCP).
 * Normalises unambiguous arg shapes, validates with Zod and runs through the bus.
 */
export function callTool(name: string, rawArgs: unknown, source: CallSource, scope: Registry = registry): ToolOutput {
  const schema = scope.jsonSchemas().find((s) => s.name === name);
  const { args, repairs } = schema && source !== 'ui' ? normalizeArgs(rawArgs, schema.inputSchema) : { args: rawArgs, repairs: [] };
  const record = { id: ++callSeq, source, name, args, repairs, at: Date.now() };
  try {
    const output = scope.call({ bus, renderScope: renderScopeSignal, track: () => getTrack()?.analysis ?? null }, name, args);
    if (source !== 'ui') useStore.setState((s) => ({ calls: [...s.calls.slice(-49), { ...record, output }] }));
    return output;
  } catch (err) {
    const error = err instanceof ToolError ? err.toJSON() : { error: String(err) };
    if (source !== 'ui') useStore.setState((s) => ({ calls: [...s.calls.slice(-49), { ...record, error }] }));
    throw err;
  }
}

export const setPage = (page: PageId): void => useStore.setState({ page });
export const selectLayer = (id: string | null): void => useStore.setState({ selectedLayerId: id });
