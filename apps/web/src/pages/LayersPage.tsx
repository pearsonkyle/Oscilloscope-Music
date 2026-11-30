import { useEffect, useState } from 'react';
import type { Layer, Shape } from '@phosphor/core';

type MeshPrimitive = Extract<Shape, { kind: 'mesh' }>['primitive'];
const shapeLabel = (s: Shape): string => (s.kind === 'mesh' ? s.primitive : s.kind === 'spiral' ? `spiral ×${s.turns}` : `${s.a}:${s.b}`);
const shapeFor = (value: string): Shape =>
  value === 'lissajous'
    ? { kind: 'lissajous', a: 3, b: 2, phase: Math.PI / 2 }
    : value === 'spiral'
      ? { kind: 'spiral', turns: 6, arms: 2, lobes: 0, depth: 0 }
      : { kind: 'mesh', primitive: value as MeshPrimitive, subdivisions: 0 };
import { callTool, selectLayer, useStore, bus } from '../state/store';
import { ScopeViewport, getScope } from '../components/ScopeViewport';
import { StemLanes } from '../components/StemLanes';
import { glyphFor } from '../components/glyphs';
import { PresetBar } from '../components/PresetBar';
import { SynthPanel } from '../components/SynthPanel';
import { LookSuggest } from '../components/LookSuggest';
import { download, fileStem, scopeStillPng, scopeWav } from '../export/wav-export';
import { removeTrack, useTrack } from '../audio/track';

function LayerList() {
  const layers = useStore((s) => s.project.layers);
  const selected = useStore((s) => s.selectedLayerId);
  return (
    <aside className="panel" aria-label="Layers">
      <h2>Layers</h2>
      {layers.map((l) => (
        <button key={l.id} className="layer-item" aria-pressed={l.id === selected} onClick={() => selectLayer(l.id)} data-testid={`layer-${l.id}`}>
          <span className="glyph" style={{ color: l.color }} aria-hidden="true">
            {glyphFor(l.id)}
          </span>
          <span style={{ flex: 1 }}>{l.name}</span>
          <span className="dim mono small">{shapeLabel(l.shape)}</span>
        </button>
      ))}
      <button onClick={() => callTool('layer_add', { type: 'lissajous' }, 'ui')} disabled={layers.length >= 4} title="Phase 0 renders up to 4 layers">
        + Add layer
      </button>
      <p className="dim" style={{ marginTop: 16 }}>
        Each layer is a synth voice whose waveform draws its shape. Pick a preset above, then shape the sound.
      </p>
    </aside>
  );
}

const update = (layerId: string, patch: Partial<Layer>) => callTool('layer_update', { layerId, patch }, 'ui');

function Inspector() {
  const layer = useStore((s) => s.project.layers.find((l) => l.id === s.selectedLayerId));
  const layerIndex = useStore((s) => s.project.layers.findIndex((l) => l.id === s.selectedLayerId));
  if (!layer) return <aside className="panel right">Select a layer</aside>;
  const slider = (key: 'intensity' | 'persistence' | 'glow', min: number, max: number, step: number) => (
    <label className="field">
      <span>{key}</span>
      <input type="range" min={min} max={max} step={step} value={layer[key]} onChange={(e) => update(layer.id, { [key]: Number(e.target.value) })} aria-label={key} />
    </label>
  );
  return (
    <aside className="panel right" aria-label="Inspector">
      <h2>
        Layer: {layer.name} {glyphFor(layer.id)}
      </h2>
      <label className="field">
        <span>color</span>
        <span>
          <input type="color" value={layer.color} onChange={(e) => update(layer.id, { color: e.target.value.toLowerCase() })} aria-label="color" data-testid="color-input" />{' '}
          <span className="mono" data-testid="color-value">
            {layer.color}
          </span>
        </span>
      </label>
      {slider('intensity', 0, 2, 0.01)}
      {slider('persistence', 0, 2, 0.01)}
      {slider('glow', 0, 1, 0.01)}
      <label className="field">
        <span>freq Hz</span>
        <input type="number" min={20} max={2000} value={layer.freqHz} onChange={(e) => e.target.value && update(layer.id, { freqHz: Math.min(2000, Math.max(20, Number(e.target.value))) })} />
      </label>
      <label className="field">
        <span>shape</span>
        <select
          value={layer.shape.kind === 'mesh' ? layer.shape.primitive : layer.shape.kind}
          onChange={(e) => update(layer.id, { shape: shapeFor(e.target.value) })}
        >
          <option value="cube">cube</option>
          <option value="icosphere">icosahedron</option>
          <option value="mushroom">mushroom</option>
          <option value="torus">torus</option>
          <option value="pyramid">pyramid</option>
          <option value="star">star</option>
          <option value="lissajous">lissajous</option>
          <option value="spiral">spiral</option>
        </select>
      </label>
      <LookSuggest layer={layer} />
      {layer.shape.kind === 'spiral' &&
        (
          [
            ['turns', 1, 24],
            ['arms', 1, 2],
            ['lobes', 0, 12],
          ] as const
        ).map(([key, min, max]) => {
          const sp = layer.shape as Extract<Shape, { kind: 'spiral' }>;
          return (
            <label key={key} className="field">
              <span>{key}</span>
              <input
                type="range"
                min={min}
                max={max}
                step={1}
                value={sp[key]}
                onChange={(e) => update(layer.id, { shape: { ...sp, [key]: Number(e.target.value), depth: key === 'lobes' && sp.depth === 0 ? 0.5 : sp.depth } as Shape })}
                aria-label={key}
              />
            </label>
          );
        })}
      <label className="field">
        <span>visible</span>
        <input type="checkbox" checked={layer.visible} onChange={(e) => update(layer.id, { visible: e.target.checked })} />
      </label>
      <SynthPanel layer={layer} />
      <p>
        <button
          onClick={() => download(scopeWav(useStore.getState().project, 15, layer.id), `${fileStem(useStore.getState().project.name)}-${fileStem(layer.name)}-scope.wav`)}
          disabled={layerIndex >= 4}
          title="15 s stereo WAV of this layer alone: its pattern, size and place. Left = X, right = Y."
          data-testid="layer-wav"
        >
          Export this layer (WAV, 15 s)
        </button>
      </p>
    </aside>
  );
}

function Transport() {
  const [audio, setAudio] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const layers = useStore((s) => s.project.layers);
  const selected = useStore((s) => s.selectedLayerId);
  const signal = useStore((s) => s.project.signal);
  const [solo, setSolo] = useState(false);
  const track = useTrack((s) => s.info);
  const trackPlaying = useTrack((s) => s.playing);
  // The track stops itself at its end; keep the button in step.
  useEffect(() => {
    if (track && !trackPlaying) setAudio(false);
  }, [track, trackPlaying]);
  const toggle = async () => {
    const scope = getScope();
    if (!scope) return;
    try {
      if (audio) await scope.stopAudio();
      else await scope.startAudio();
      setAudio(!audio);
      setErr(null);
    } catch (e) {
      setErr(String(e));
    }
  };
  const soloIndex = Math.max(0, layers.findIndex((l) => l.id === selected));
  useEffect(() => getScope()?.setSolo(solo ? soloIndex : null), [solo, soloIndex, audio]);
  return (
    <div className="transport">
      <button className="primary" onClick={toggle} aria-pressed={audio} data-testid="audio-toggle">
        {audio ? '■ Stop' : track ? '▶ Play track' : '▶ Play'}
      </button>
      {track && (
        <span className="chip track-chip" data-testid="track-chip">
          ♪ {track.name}{' '}
          <button className="link" onClick={removeTrack} aria-label="Remove imported track">
            ×
          </button>
        </span>
      )}
      <label hidden={track !== null} title="Scope-true: one X/Y signal draws every layer and is also the sound, so the WAV draws this scene on a real oscilloscope. Studio: fuller sound and steadier picture, but not scope-correct.">
        Signal{' '}
        <select value={signal} onChange={(e) => callTool('scope_set_signal', { mode: e.target.value }, 'ui')} aria-label="Signal" data-testid="signal-select">
          <option value="studio">Studio mix (full sound)</option>
          <option value="scope">Scope-true (sound = picture)</option>
        </select>
      </label>
      <label hidden={track !== null} className="check">
        <input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} /> Solo selected
      </label>
      <button onClick={() => bus.undo()} disabled={!canUndo} data-testid="undo">
        Undo
      </button>
      <button onClick={() => bus.redo()} disabled={!canRedo}>
        Redo
      </button>
      <button onClick={() => download(scopeWav(useStore.getState().project, 15), `${fileStem(useStore.getState().project.name)}-scope.wav`)} disabled={layers.length === 0} title="15 s stereo WAV: left = X, right = Y. It draws this scene on a real oscilloscope." data-testid="scope-wav">
        Scope WAV
      </button>
      <button onClick={() => download(scopeStillPng(useStore.getState().project), `${fileStem(useStore.getState().project.name)}-still.png`)} disabled={layers.length === 0} title="PNG of the picture and the waveforms that draw it" data-testid="save-still">
        Save still
      </button>
      {err && <span className="error">{err}</span>}
      <span className="dim">Audio is loud at low frequencies; start with low volume.</span>
    </div>
  );
}

export function LayersPage() {
  return (
    <div className="layers-page">
      <PresetBar />
      <LayerList />
      <ScopeViewport />
      <Inspector />
      <Transport />
      <StemLanes />
    </div>
  );
}
