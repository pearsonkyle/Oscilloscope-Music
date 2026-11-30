import { OverlaysSchema, VideoSettingsSchema } from '../project/schema.js';
import { defineTool, exampleCall, ToolError } from './registry.js';

const VideoPatch = VideoSettingsSchema.omit({ overlays: true })
  .partial()
  .extend({ overlays: OverlaysSchema.partial().strict().optional() })
  .strict();

export const videoSet = defineTool({
  name: 'video_set',
  description:
    'Set the video export: format (portrait_9x16 | feed_4x5 | square_1x1 | landscape_16x9), resolution (720|1080 short side), fps (30|60), durationSec, title, artist, and overlays {title, legend, noteRoll, spectrum, progress} on/off.',
  input: VideoPatch,
  mutating: true,
  example: { format: 'portrait_9x16', overlays: { noteRoll: true, spectrum: false }, title: 'Acid Night' },
  run({ bus }, patch) {
    const keys = Object.keys(patch);
    if (keys.length === 0) throw new ToolError('nothing to change', patch, 'at least one video setting', exampleCall(videoSet));
    const { result, historyId } = bus.execute((s) => {
      const video = { ...s.video, ...patch, overlays: { ...s.video.overlays, ...patch.overlays } };
      return { label: `video_set ${keys.join(',')}`, state: { ...s, video }, result: video };
    });
    return { result: { video: result }, summary: `Video: ${result.format}, ${result.resolution}p ${result.fps} fps, ${result.durationSec} s`, historyId };
  },
});
