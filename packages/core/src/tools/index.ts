import type { ToolDef } from './registry.js';
import { projectGetState, projectSetTempo } from './project.js';
import { layerAdd, layerUpdate } from './layer.js';
import { videoSet } from './video.js';
import { presetList, presetLoad } from './preset.js';

export * from './registry.js';
export { projectGetState, projectSetTempo } from './project.js';
export { layerAdd, layerUpdate } from './layer.js';
export { videoSet } from './video.js';
export { presetList, presetLoad } from './preset.js';

/** All core tools, in registry order. */
export const coreTools: readonly ToolDef[] = [projectGetState, projectSetTempo, layerAdd, layerUpdate, videoSet, presetList, presetLoad] as readonly ToolDef[];

/** Tools every page exposes, plus per-page subsets. */
export const GLOBAL_TOOLS = ['project_get_state', 'project_set_tempo', 'preset_list', 'preset_load'] as const;
export const PAGE_TOOLS: Record<string, readonly string[]> = {
  layers: ['layer_add', 'layer_update'],
  stems: [],
  import: [],
  scene: [],
  sequencer: [],
  story: [],
  render: ['video_set'],
  export: ['video_set'],
};
