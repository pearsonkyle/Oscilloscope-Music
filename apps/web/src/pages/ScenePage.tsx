import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { SCENE_LAYOUTS, type Layer } from '@phosphor/core';
import { bus, callTool, selectLayer, useStore } from '../state/store';
import { ScopeViewport, getScope } from '../components/ScopeViewport';
import { Slider } from '../components/Slider';
import { glyphFor } from '../components/glyphs';

const MAX = 4;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r2 = (v: number) => Math.round(v * 100) / 100;
type Drag = { id: string; kind: 'move' | 'size'; dx: number; dy: number } | null;

const place = (layer: Layer, picture: Partial<Layer['picture']>) => callTool('layer_update', { layerId: layer.id, patch: { picture } }, 'ui');

/**
 * Handles over the scope, one per layer: drag the centre to move a layer, drag the knob on its
 * ring to resize it. Size is volume, so resizing is heard as well as seen.
 */
function Handles({ layers, selected }: { layers: readonly Layer[]; selected: string | null }) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const toScope = (e: ReactPointerEvent) => {
    const el = svg.current!;
    const m = el.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: -p.y };
  };
  const start = (e: ReactPointerEvent, l: Layer, kind: 'move' | 'size') => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    selectLayer(l.id);
    const p = toScope(e);
    bus.beginGesture();
    setDrag({ id: l.id, kind, dx: l.picture.x - p.x, dy: l.picture.y - p.y });
  };
  const move = (e: ReactPointerEvent) => {
    if (!drag) return;
    const l = layers.find((x) => x.id === drag.id);
    if (!l) return;
    const p = toScope(e);
    if (drag.kind === 'move') {
      const x = clamp(r2(p.x + drag.dx), -1, 1);
      const y = clamp(r2(p.y + drag.dy), -1, 1);
      if (x !== l.picture.x || y !== l.picture.y) place(l, { x, y });
    } else {
      const s = clamp(r2(Math.hypot(p.x - l.picture.x, p.y - l.picture.y)), 0.02, 1);
      if (s !== l.picture.scale) place(l, { scale: s });
    }
  };
  const end = () => {
    if (drag) bus.endGesture();
    setDrag(null);
  };
  return (
    <svg ref={svg} className="scene-handles" viewBox="-1.08 -1.08 2.16 2.16" preserveAspectRatio="xMidYMid meet" onPointerMove={move} onPointerUp={end} onPointerCancel={end} data-testid="scene-handles">
      {layers.slice(0, MAX).map((l) => {
        const { x, y, scale } = l.picture;
        const on = l.id === selected;
        const kx = x + scale * Math.SQRT1_2;
        const ky = -y - scale * Math.SQRT1_2;
        return (
          <g key={l.id} className={`handle${on ? ' on' : ''}${l.visible ? '' : ' off'}`} style={{ color: l.color }}>
            <circle cx={x} cy={-y} r={scale} className="handle-ring" />
            <circle
              cx={x}
              cy={-y}
              r={0.06}
              className="handle-move"
              role="button"
              aria-label={`Move ${l.name}`}
              data-testid={`move-${l.id}`}
              onPointerDown={(e) => start(e, l, 'move')}
            />
            <text x={x} y={-y + 0.022} className="handle-glyph" aria-hidden="true">
              {glyphFor(l.id)}
            </text>
            <circle cx={kx} cy={ky} r={0.045} className="handle-size" role="button" aria-label={`Resize ${l.name}`} data-testid={`size-${l.id}`} onPointerDown={(e) => start(e, l, 'size')} />
          </g>
        );
      })}
    </svg>
  );
}

/** Scene editor: place and size every layer on the scope itself, or pick a layout. */
export function ScenePage() {
  const layers = useStore((s) => s.project.layers);
  const selectedId = useStore((s) => s.selectedLayerId);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const layer = layers.find((l) => l.id === selectedId) ?? layers[0];
  const [audio, setAudio] = useState(false);
  const toggle = async () => {
    const scope = getScope();
    if (!scope) return;
    if (audio) await scope.stopAudio();
    else await scope.startAudio();
    setAudio(!audio);
  };
  return (
    <div className="scene-page">
      <div className="scene-stage">
        <ScopeViewport />
        <Handles layers={layers} selected={layer?.id ?? null} />
      </div>
      <aside className="panel right" aria-label="Scene">
        <h2>Scene</h2>
        <p className="dim small">Drag a centre to move a layer, drag the knob on its ring to resize it. Size is volume, so you hear it too; position only moves the picture.</p>
        <div className="scene-layouts" role="group" aria-label="Layouts">
          {SCENE_LAYOUTS.map((k) => (
            <button key={k} onClick={() => callTool('scene_arrange', { layout: k }, 'ui')} data-testid={`layout-${k}`}>
              {k}
            </button>
          ))}
        </div>
        {layers.slice(0, MAX).map((l) => (
          <div key={l.id} className={`scene-row${l.id === layer?.id ? ' on' : ''}`}>
            <button className="layer-item" aria-pressed={l.id === layer?.id} onClick={() => selectLayer(l.id)}>
              <span className="glyph" style={{ color: l.color }} aria-hidden="true">
                {glyphFor(l.id)}
              </span>{' '}
              {l.name}
            </button>
            <label className="field">
              <span>size = volume</span>
              <Slider min={0.02} max={1} step={0.01} value={l.picture.scale} onChange={(e) => place(l, { scale: Number(e.target.value) })} aria-label={`${l.name} size`} />
            </label>
            <label className="check">
              <input type="checkbox" checked={l.visible} onChange={(e) => callTool('layer_update', { layerId: l.id, patch: { visible: e.target.checked } }, 'ui')} aria-label={`${l.name} on`} /> on
            </label>
            <span className="dim small mono" data-testid={`pos-${l.id}`}>
              {l.picture.x.toFixed(2)}, {l.picture.y.toFixed(2)}
            </span>
          </div>
        ))}
      </aside>
      <div className="transport">
        <button className="primary" onClick={() => void toggle()} aria-pressed={audio} data-testid="scene-play">
          {audio ? '■ Stop' : '▶ Play'}
        </button>
        <button onClick={() => bus.undo()} disabled={!canUndo}>
          Undo
        </button>
        <button onClick={() => bus.redo()} disabled={!canRedo}>
          Redo
        </button>
      </div>
    </div>
  );
}
