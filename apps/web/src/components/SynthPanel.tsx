import { noteName, parsePattern, type Layer, type Picture, type Synth } from '@phosphor/core';
import { callTool } from '../state/store';
import { Slider } from './Slider';

type Knob = {
  key: keyof Synth;
  label: string;
  min: number;
  max: number;
  step: number;
};

const KNOBS: Knob[] = [
  { key: 'cutoff', label: 'cutoff', min: 0, max: 1, step: 0.01 },
  { key: 'resonance', label: 'resonance', min: 0, max: 0.97, step: 0.01 },
  { key: 'envMod', label: 'env mod', min: 0, max: 1, step: 0.01 },
  { key: 'decay', label: 'decay s', min: 0.01, max: 2, step: 0.01 },
  { key: 'accent', label: 'accent', min: 0, max: 1, step: 0.01 },
  { key: 'glide', label: 'slide s', min: 0, max: 0.3, step: 0.005 },
  { key: 'drive', label: 'drive', min: 0, max: 1, step: 0.01 },
  { key: 'noise', label: 'noise', min: 0, max: 1, step: 0.01 },
  { key: 'pitchDrop', label: 'pitch drop', min: 0, max: 48, step: 1 },
  { key: 'duck', label: 'pump', min: 0, max: 1, step: 0.01 },
  { key: 'delay', label: 'delay', min: 0, max: 1, step: 0.01 },
  { key: 'detune', label: 'width', min: 0, max: 1, step: 0.01 },
  { key: 'sub', label: 'sub', min: 0, max: 1, step: 0.01 },
];

type PicKnob = {
  key: keyof Picture;
  label: string;
  min: number;
  max: number;
  step: number;
};
const PICTURE: PicKnob[] = [
  { key: 'scale', label: 'size = volume', min: 0.05, max: 1, step: 0.01 },
  { key: 'spin', label: 'spin /bar', min: -2, max: 2, step: 0.125 },
  { key: 'x', label: 'position x', min: -1, max: 1, step: 0.01 },
  { key: 'y', label: 'position y', min: -1, max: 1, step: 0.01 },
];
const setPicture = (layer: Layer, key: keyof Picture, value: number) => callTool('layer_update', { layerId: layer.id, patch: { picture: { [key]: value } } }, 'ui');

const setSynth = (layer: Layer, key: keyof Synth, value: number) => callTool('layer_update', { layerId: layer.id, patch: { synth: { [key]: value } } }, 'ui');

/**
 * Controls for the selected layer. The trace is the layer's own sound (X = left, Y = right), so
 * every knob here changes what you hear and what you see together; position is the one
 * exception (a DC offset: seen, not heard).
 */
export function SynthPanel({ layer }: { layer: Layer }) {
  const seq = layer.seq;
  const fallbackNote = seq?.steps.find((s) => s.n !== null)?.n ?? Math.round(69 + 12 * Math.log2(layer.freqHz / 440));
  const toggle = (i: number) => {
    if (!seq) return;
    const steps = seq.steps.map((s, k) => (k === i ? (s.n === null ? { n: fallbackNote } : { n: null }) : s));
    callTool('layer_update', { layerId: layer.id, patch: { seq: { ...seq, steps } } }, 'ui');
  };
  return (
    <div className="synth-panel">
      <p className="dim small" data-testid="sync-note">
        The trace is this layer's sound: left channel = X, right channel = Y. Every knob changes both.
      </p>
      <h3>Size and motion</h3>
      {PICTURE.map((k) => (
        <label key={k.key} className="field">
          <span>{k.label}</span>
          <Slider  min={k.min} max={k.max} step={k.step} value={layer.picture[k.key]} onChange={(e) => setPicture(layer, k.key, Number(e.target.value))} aria-label={k.label} />
        </label>
      ))}
      <p className="dim small">Size is loudness. Spin turns the shape, which changes its waveform. Position moves it without changing the sound.</p>
      <h3>Pattern</h3>
      {seq ? (
        <div className="steps" role="group" aria-label="Step pattern" data-testid="steps">
          {seq.steps.map((s, i) => (
            <button
              key={i}
              className={`step${s.n === null ? ' rest' : ''}${s.a ? ' accent' : ''}${s.s ? ' slide' : ''}${i % 4 === 0 ? ' beat' : ''}`}
              aria-pressed={s.n !== null}
              aria-label={`Step ${i + 1}: ${s.n === null ? 'rest' : noteName(s.n)}${s.a ? ', accent' : ''}${s.s ? ', slide' : ''}`}
              onClick={() => toggle(i)}
            >
              {s.n === null ? '·' : noteName(s.n).replace(/-?\d+$/, '')}
            </button>
          ))}
        </div>
      ) : (
        <p className="dim small">
          Drone (no pattern).{' '}
          <button
            onClick={() =>
              callTool(
                'layer_update',
                {
                  layerId: layer.id,
                  patch: {
                    seq: {
                      gate: 0.5,
                      steps: parsePattern(`${noteName(fallbackNote)} . . . `.repeat(4)),
                    },
                    synth: { sustain: 0, decay: 0.25 },
                  },
                },
                'ui',
              )
            }
          >
            Add a pattern
          </button>
        </p>
      )}
      <h3>Sound and shape</h3>
      {KNOBS.map((k) => (
        <label key={k.key} className="field">
          <span>{k.label}</span>
          <Slider  min={k.min} max={k.max} step={k.step} value={layer.synth[k.key]} onChange={(e) => setSynth(layer, k.key, Number(e.target.value))} aria-label={k.label} />
        </label>
      ))}
    </div>
  );
}
