import { useEffect, useMemo, useState } from 'react';
import { formatPattern, patternNote, STEP_NOTE_MAX, STEP_NOTE_MIN, type Layer } from '@phosphor/core';
import { bus, callTool, selectLayer, useStore } from '../state/store';
import { ScopeViewport, getScope } from '../components/ScopeViewport';
import { SynthPanel } from '../components/SynthPanel';
import { glyphFor } from '../components/glyphs';
import { useTrack } from '../audio/track';
import { Slider } from '../components/Slider';

type Mode = 'note' | 'accent' | 'slide';
const LENGTHS = [8, 16, 32, 64] as const;
const ROWS = 25; // two octaves, inclusive
const BLACK = new Set([1, 3, 6, 8, 10]);

/** The notes the roll shows: two octaves around the pattern's notes. */
function rowRange(layer: Layer): number[] {
  const notes = (layer.seq?.steps ?? []).flatMap((s) => (s.n === null ? [] : [s.n]));
  const mid = notes.length ? Math.round((Math.min(...notes) + Math.max(...notes)) / 2) : Math.round(69 + 12 * Math.log2(layer.freqHz / 440));
  const top = Math.min(STEP_NOTE_MAX, Math.max(STEP_NOTE_MIN + ROWS - 1, mid + 12));
  return Array.from({ length: ROWS }, (_, i) => top - i);
}

/** The step under the playhead (song time on screen), or -1 while stopped. */
function usePlayStep(length: number, bpm: number, playing: boolean): number {
  const [step, setStep] = useState(-1);
  useEffect(() => {
    if (!playing) {
      setStep(-1);
      return;
    }
    let raf = 0;
    const tick = () => {
      const sec = getScope()?.songSec ?? 0;
      setStep(Math.floor((sec * bpm * 4) / 60) % length);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [length, bpm, playing]);
  return step;
}

function Roll({ layer, mode, playStep }: { layer: Layer; mode: Mode; playStep: number }) {
  const seq = layer.seq!;
  const rows = useMemo(() => rowRange(layer), [layer]);
  const tap = (step: number, n: number) => {
    const cur = seq.steps[step]!;
    if (mode === 'accent') return cur.n !== null && callTool('seq_set_step', { layerId: layer.id, step, accent: !cur.a }, 'ui');
    if (mode === 'slide') return cur.n !== null && callTool('seq_set_step', { layerId: layer.id, step, slide: !cur.s }, 'ui');
    callTool('seq_set_step', { layerId: layer.id, step, note: cur.n === n ? null : n }, 'ui');
  };
  return (
    <div className="roll-wrap" data-testid="roll">
      <div className="roll" style={{ ['--steps' as string]: seq.steps.length }} role="grid" aria-label={`${layer.name} piano roll`}>
        {rows.map((n) => (
          <div key={n} className={`roll-row${BLACK.has(n % 12) ? ' black' : ''}`} role="row">
            <span className="roll-key mono" role="rowheader">
              {n % 12 === 0 || n === rows[0] ? patternNote(n) : ''}
            </span>
            {seq.steps.map((s, i) => {
              const on = s.n === n;
              return (
                <button
                  key={i}
                  role="gridcell"
                  className={`roll-cell${on ? ' on' : ''}${on && s.a ? ' accent' : ''}${on && s.s ? ' slide' : ''}${i % 4 === 0 ? ' beat' : ''}${i === playStep ? ' now' : ''}`}
                  aria-pressed={on}
                  aria-label={`Step ${i + 1}, ${patternNote(n)}${on ? (s.a ? ', accent' : '') + (s.s ? ', slide' : '') : ''}`}
                  data-testid={`cell-${i}-${n}`}
                  onClick={() => tap(i, n)}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Step sequencer: a piano roll per layer. The trace is the sound, so every note you place is
 * heard and redraws the shape at its pitch as the pattern plays.
 */
export function SequencerPage() {
  const layers = useStore((s) => s.project.layers);
  const selectedId = useStore((s) => s.selectedLayerId);
  const bpm = useStore((s) => s.project.bpm);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const track = useTrack((s) => s.info);
  const layer = layers.find((l) => l.id === selectedId) ?? layers[0];
  const [mode, setMode] = useState<Mode>('note');
  const [audio, setAudio] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const playStep = usePlayStep(layer?.seq?.steps.length ?? 16, bpm, audio);
  useEffect(() => setText(layer?.seq ? formatPattern(layer.seq.steps) : ''), [layer?.seq]);

  const run = (name: string, args: Record<string, unknown>) => {
    try {
      callTool(name, args, 'ui');
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const toggle = async () => {
    const scope = getScope();
    if (!scope) return;
    if (audio) await scope.stopAudio();
    else await scope.startAudio();
    setAudio(!audio);
  };

  return (
    <div className="seq-page">
      <div className="seq-tabs" role="tablist" aria-label="Layer">
        {layers.slice(0, 4).map((l) => (
          <button key={l.id} role="tab" aria-selected={l.id === layer?.id} className="layer-item" onClick={() => selectLayer(l.id)} data-testid={`seq-tab-${l.id}`}>
            <span className="glyph" style={{ color: l.color }} aria-hidden="true">
              {glyphFor(l.id)}
            </span>{' '}
            {l.name}
          </button>
        ))}
      </div>
      <ScopeViewport />
      <section className="seq-main" aria-label="Pattern">
        {track && <p className="dim small">An imported track is loaded: Play plays the track. Remove it on the Layers page to hear these patterns.</p>}
        {!layer ? (
          <p className="dim">Add a layer first.</p>
        ) : !layer.seq ? (
          <p>
            {layer.name} is a drone (no pattern).{' '}
            <button onClick={() => run('seq_set_pattern', { layerId: layer.id, pattern: `${patternNote(Math.round(69 + 12 * Math.log2(layer.freqHz / 440)))} . . . `.repeat(4) })} data-testid="seq-add">
              Add a pattern
            </button>
          </p>
        ) : (
          <>
            <div className="seq-tools">
              <span role="radiogroup" aria-label="Tap mode" className="seg">
                {(['note', 'accent', 'slide'] as const).map((m) => (
                  <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} data-testid={`mode-${m}`}>
                    {m === 'note' ? '♪ note' : m === 'accent' ? '> accent' : '~ slide'}
                  </button>
                ))}
              </span>
              <label>
                Steps{' '}
                <select value={layer.seq.steps.length} onChange={(e) => run('seq_set_length', { layerId: layer.id, steps: Number(e.target.value) })} aria-label="Steps" data-testid="seq-length">
                  {[...new Set([...LENGTHS, layer.seq.steps.length])]
                    .sort((a, b) => a - b)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                </select>
              </label>
              <span className="seg" aria-label="Transpose">
                {[-12, -1, 1, 12].map((d) => (
                  <button key={d} onClick={() => run('seq_transpose', { layerId: layer.id, semitones: d })} title={`Transpose ${d > 0 ? '+' : ''}${d}`} data-testid={`transpose-${d}`}>
                    {d === -12 ? '−oct' : d === 12 ? '+oct' : d > 0 ? '+1' : '−1'}
                  </button>
                ))}
              </span>
              <label className="seq-gate">
                Gate{' '}
                <Slider  min={0.05} max={1} step={0.05} value={layer.seq.gate} onChange={(e) => run('layer_update', { layerId: layer.id, patch: { seq: { ...layer.seq!, gate: Number(e.target.value) } } })} aria-label="Gate" />
              </label>
            </div>
            <Roll layer={layer} mode={mode} playStep={playStep} />
            <form
              className="seq-text"
              onSubmit={(e) => {
                e.preventDefault();
                run('seq_set_pattern', { layerId: layer.id, pattern: text });
              }}
            >
              <label className="dim small" htmlFor="seq-pattern">
                Pattern as text (A2 note, . rest, &gt; accent, ~ slide)
              </label>
              <span className="seq-text-row">
                <input id="seq-pattern" className="mono" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} data-testid="seq-pattern" />
                <button type="submit">Apply</button>
              </span>
            </form>
          </>
        )}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
      </section>
      <aside className="panel right seq-side" aria-label="Sound and shape">{layer && <SynthPanel layer={layer} />}</aside>
      <div className="transport">
        <button className="primary" onClick={() => void toggle()} aria-pressed={audio} data-testid="seq-play">
          {audio ? '■ Stop' : '▶ Play'}
        </button>
        <button onClick={() => bus.undo()} disabled={!canUndo}>
          Undo
        </button>
        <button onClick={() => bus.redo()} disabled={!canRedo}>
          Redo
        </button>
        <span className="dim small">{bpm} BPM · every note you place is heard and redraws the shape at its pitch</span>
      </div>
    </div>
  );
}
