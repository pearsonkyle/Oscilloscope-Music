import type { ToolDef } from './registry.js';
import { projectGetState } from './project.js';
import { layerAdd, layerUpdate } from './layer.js';

export * from './registry.js';
export { projectGetState } from './project.js';
export { layerAdd, layerUpdate } from './layer.js';

/** All core tools, in registry order. */
export const coreTools: readonly ToolDef[] = [projectGetState, layerAdd, layerUpdate] as readonly ToolDef[];

/** Tools every page exposes, plus per-page subsets. */
export const GLOBAL_TOOLS = ['project_get_state'] as const;
export const PAGE_TOOLS: Record<string, readonly string[]> = {
  layers: ['layer_add', 'layer_update'],
  stems: [],
  import: [],
  scene: [],
  sequencer: [],
  story: [],
  render: [],
  export: [],
};
