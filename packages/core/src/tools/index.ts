import type { ToolDef } from './registry.js';
import { projectGetState, projectSetTempo } from './project.js';
import { layerAdd, layerUpdate } from './layer.js';
import { videoSet } from './video.js';
import { presetList, presetLoad } from './preset.js';
import { scopeSetSignal, scopeStill } from './scope.js';
import { visualMatch } from './visual.js';
import { storyDetectSections, storySetBible, storySetSections, storySetTiming, storyTemplateTool, storyUpdateSection } from './story.js';

export * from './registry.js';
export { projectGetState, projectSetTempo } from './project.js';
export { layerAdd, layerUpdate } from './layer.js';
export { videoSet } from './video.js';
export { presetList, presetLoad } from './preset.js';
export { scopeSetSignal, scopeStill } from './scope.js';
export { visualMatch } from './visual.js';
export { storyDetectSections, storySetBible, storySetSections, storySetTiming, storyTemplateTool, storyUpdateSection } from './story.js';

/** All core tools, in registry order. */
export const coreTools: readonly ToolDef[] = [projectGetState, projectSetTempo, layerAdd, layerUpdate, videoSet, presetList, presetLoad, scopeSetSignal, scopeStill, storySetSections, storyUpdateSection, storyTemplateTool, storyDetectSections, storySetBible, storySetTiming, visualMatch] as readonly ToolDef[];

/** Tools every page exposes, plus per-page subsets. */
export const GLOBAL_TOOLS = ['project_get_state', 'project_set_tempo', 'preset_list', 'preset_load', 'scope_set_signal', 'scope_still'] as const;
export const PAGE_TOOLS: Record<string, readonly string[]> = {
  layers: ['layer_add', 'layer_update', 'visual_match'],
  stems: [],
  import: [],
  scene: [],
  sequencer: [],
  story: ['story_set_sections', 'story_update_section', 'story_template', 'story_detect_sections', 'story_set_bible', 'story_set_timing'],
  render: ['video_set'],
  export: ['video_set'],
};
