import { useEffect, useState } from 'react';
import type { Layer } from '@phosphor/core';
import { callTool, selectLayer, useStore, bus } from '../state/store';
import { ScopeViewport, getScope } from '../components/ScopeViewport';
import { StemLanes } from '../components/StemLanes';
import { glyphFor } from '../components/glyphs';
import { download, layerToWav, layersToMultichannel } from '../export/wav-export';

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
          <span className="dim mono">{l.shape.kind === 'mesh' ? l.shape.primitive : `${l.shape.a}:${l.shape.b}`}</span>
        </button>
      ))}
      <button onClick={() => callTool('layer_add', { type: 'lissajous' }, 'ui')} disabled={layers.length >= 4} title="Phase 0 renders up to 4 layers">
        + Add layer
      </button>
      <p className="dim" style={{ marginTop: 16 }}>
        Mode: Visualizer (Phase 0 plays each layer's own XY signal)
      </p>
    </aside>
  );
}

const update = (layerId: string, patch: Partial<Layer>) => callTool('layer_update', { layerId, patch }, 'ui');

function Inspector() {
  const layer = useStore((s) => s.project.layers.find((l) => l.id === s.selectedLayerId));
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
          value={layer.shape.kind === 'mesh' ? layer.shape.primitive : 'lissajous'}
          onChange={(e) =>
            update(layer.id, {
              shape: e.target.value === 'lissajous' ? { kind: 'lissajous', a: 3, b: 2, phase: Math.PI / 2 } : { kind: 'mesh', primitive: e.target.value as 'cube' | 'icosphere', subdivisions: 0 },
            })
          }
        >
          <option value="cube">cube</option>
          <option value="icosphere">icosahedron</option>
          <option value="lissajous">lissajous</option>
        </select>
      </label>
      <label className="field">
        <span>visible</span>
        <input type="checkbox" checked={layer.visible} onChange={(e) => update(layer.id, { visible: e.target.checked })} />
      </label>
      <p>
        <button onClick={() => download(layerToWav(layer), `${layer.id}-xy.wav`)}>Export XY WAV (10 s)</button>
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
  const [multiplex, setMultiplex] = useState(false);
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
  useEffect(() => getScope()?.player.setOutput(multiplex ? 'multiplex' : 'solo', soloIndex), [multiplex, soloIndex, audio]);
  return (
    <div className="transport">
      <button className="primary" onClick={toggle} aria-pressed={audio} data-testid="audio-toggle">
        {audio ? '■ Stop audio' : '▶ Play XY audio'}
      </button>
      <label>
        <input type="checkbox" checked={multiplex} onChange={(e) => setMultiplex(e.target.checked)} /> Multiplex all layers (else solo selected)
      </label>
      <button onClick={() => bus.undo()} disabled={!canUndo} data-testid="undo">
        Undo
      </button>
      <button onClick={() => bus.redo()} disabled={!canRedo}>
        Redo
      </button>
      <button
        onClick={() => {
          const { wav, manifest } = layersToMultichannel(layers);
          download(wav, 'phosphor-multichannel.wav');
          download(new Blob([manifest], { type: 'application/json' }), 'layers.json');
        }}
      >
        Export multichannel WAV + layers.json
      </button>
      {!globalThis.crossOriginIsolated && <span className="warn">Not cross-origin isolated: live audio is disabled.</span>}
      {err && <span className="error">{err}</span>}
      <span className="dim">Audio is loud at low frequencies; start with low volume.</span>
    </div>
  );
}

export function LayersPage() {
  return (
    <div className="layers-page">
      <LayerList />
      <ScopeViewport />
      <Inspector />
      <Transport />
      <StemLanes />
    </div>
  );
}
