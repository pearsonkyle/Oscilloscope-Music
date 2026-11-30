import { describe, expect, it } from 'vitest';
import { coreTools, createRegistry } from '@phosphor/core';
import { normalizeArgs } from '../src/normalize.js';

const schemas = new Map(createRegistry(coreTools).jsonSchemas().map((s) => [s.name, s.inputSchema]));
const norm = (tool: string, args: unknown) => normalizeArgs(args, schemas.get(tool)!);

describe('normalizeArgs (table)', () => {
  const cases: [string, string, unknown, unknown, string[]][] = [
    ['numeric strings → numbers', 'layer_update', { layerId: 'layer_bass', patch: { intensity: '0.5' } }, { layerId: 'layer_bass', patch: { intensity: 0.5 } }, ['patch.intensity']],
    ['color names → hex', 'layer_update', { layerId: 'layer_bass', patch: { color: 'red' } }, { layerId: 'layer_bass', patch: { color: '#ff0000' } }, ['patch.color']],
    ['uppercase / short hex → lowercase #rrggbb', 'layer_update', { layerId: 'a', patch: { color: '#0AF' } }, { layerId: 'a', patch: { color: '#00aaff' } }, ['patch.color']],
    ['null optionals dropped', 'layer_add', { type: 'lissajous', stemId: null, color: null }, { type: 'lissajous' }, ['stemId', 'color']],
    ['boolean strings', 'layer_update', { layerId: 'a', patch: { visible: 'false' } }, { layerId: 'a', patch: { visible: false } }, ['patch.visible']],
    ['args sent as a JSON string', 'layer_add', '{"type":"svg"}', { type: 'svg' }, ['(root)']],
    ['patch sent as a JSON string', 'layer_update', { layerId: 'a', patch: '{"glow":"0.2"}' }, { layerId: 'a', patch: { glow: 0.2 } }, ['patch', 'patch.glow']],
    ['flat patch fields hoisted into patch', 'layer_update', { layerId: 'a', color: 'cyan' }, { layerId: 'a', patch: { color: '#00ffff' } }, ['color→patch', 'patch.color']],
    ['single enum value wrapped into array', 'project_get_state', { include: 'layers' }, { include: ['layers'] }, ['include']],
    ['valid args untouched', 'layer_update', { layerId: 'a', patch: { freqHz: 110 } }, { layerId: 'a', patch: { freqHz: 110 } }, []],
  ];
  it.each(cases)('%s', (_name, tool, input, expected, repairs) => {
    const r = norm(tool, input);
    expect(r.args).toEqual(expected);
    expect(r.repairs.map((x) => x.path)).toEqual(repairs);
  });

  it('does NOT guess ambiguous values', () => {
    expect(norm('layer_update', { layerId: 'a', patch: { intensity: 'loud' } }).args).toEqual({ layerId: 'a', patch: { intensity: 'loud' } });
    expect(norm('layer_update', { layerId: 'a', patch: { color: 'blurple' } }).args).toEqual({ layerId: 'a', patch: { color: 'blurple' } });
    expect(norm('layer_update', { layerId: 'a', patch: { intensity: '' } }).args).toEqual({ layerId: 'a', patch: { intensity: '' } });
    // An unknown top-level key that is not a patch field stays put (and fails validation later).
    expect(norm('layer_update', { layerId: 'a', colour: 'red' }).args).toEqual({ layerId: 'a', colour: 'red' });
  });
  it('does not mutate its input', () => {
    const input = { layerId: 'a', patch: { intensity: '1' } };
    norm('layer_update', input);
    expect(input.patch.intensity).toBe('1');
  });
});
