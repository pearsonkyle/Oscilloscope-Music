import { z } from 'zod';
import { arrangeLayers, SCENE_LAYOUTS } from '../scene/arrange.js';
import { defineTool } from './registry.js';

export const sceneArrange = defineTool({
  name: 'scene_arrange',
  description:
    'Place every layer in a ready-made layout: frame (drums ring the scene, bass in the centre, the rest above and below), grid (four quadrants), row (left to right), centre (all stacked in the middle). Only position and size change; size is also volume, so the mix follows. Fine-tune one layer with layer_update picture {x, y, scale}.',
  input: z.object({ layout: z.enum(SCENE_LAYOUTS) }).strict(),
  mutating: true,
  example: { layout: 'frame' },
  run({ bus }, args) {
    const { result, historyId } = bus.execute((s) => {
      const layers = arrangeLayers(s.layers, args.layout);
      return { label: `scene_arrange ${args.layout}`, state: { ...s, layers }, result: layers.map((l) => ({ layerId: l.id, x: l.picture.x, y: l.picture.y, size: l.picture.scale })) };
    });
    return { result: { layout: args.layout, layers: result }, summary: `Arranged ${result.length} layers: ${args.layout}`, historyId };
  },
});
