import { useRef, useState, type DragEvent } from 'react';
import { callTool, setPage, useStore } from '../state/store';
import { importTrack, removeTrack, useTrack, type TrackSource } from '../audio/track';
import { MAX_BYTES, MAX_SECONDS } from '../import/validate';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Import a track you own. It is decoded and analysed in this tab and never uploaded. */
export function ImportPage() {
  const info = useTrack((s) => s.info);
  const bpm = useStore((s) => s.project.bpm);
  const [source, setSource] = useState<TrackSource>('own');
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = async (file: File | undefined) => {
    if (!file || busy) return;
    if (!rights) {
      setError('Tick the box to confirm you have the rights to use this audio first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const track = await importTrack(file, source);
      // Tempo and title go through the command bus, so they are undoable like everything else.
      callTool('project_set_tempo', { bpm: track.analysis.bpm >= 20 ? track.analysis.bpm : bpm, name: track.name }, 'ui');
      // Each layer now plays its band of the track and size is that band's volume: start every
      // band as recorded (undoable, one step per layer).
      for (const l of useStore.getState().project.layers) {
        if (l.picture.scale !== 1) callTool('layer_update', { layerId: l.id, patch: { picture: { scale: 1 } } }, 'ui');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void load(e.dataTransfer.files[0]);
  };

  return (
    <div className="center-page import-page">
      <h1>Import a track</h1>
      <p className="dim">
        Bring your own copy of a song and see its real waveform: it is split into four bands (kick, bass, mids, highs) and each layer plots its band with the left channel as X and the right as
        Y, exactly what you hear. Each layer's size is its band's volume. The audio stays in this browser tab. It is never uploaded and never saved into the project.
      </p>
      <p className="import-row">
        <label>
          Source{' '}
          <select value={source} onChange={(e) => setSource(e.target.value as TrackSource)} aria-label="Source">
            <option value="own">My own / licensed copy</option>
            <option value="suno">Suno</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} data-testid="rights" /> I have the rights to use this audio
        </label>
      </p>
      {source === 'suno' && (
        <p className="dim small">
          Suno's terms (effective 3 September 2026) tie commercial rights to songs downloaded through Suno on a paid plan. Files from third-party scrapers carry no commercial rights.
        </p>
      )}
      <div
        className={`dropzone${over ? ' over' : ''}${busy ? ' busy' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <p>{busy ? 'Decoding and analysing…' : 'Drop an audio file here'}</p>
        <button className="primary" onClick={() => input.current?.click()} disabled={busy}>
          Choose a file
        </button>
        <input ref={input} type="file" accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.aiff" hidden onChange={(e) => void load(e.target.files?.[0])} data-testid="track-file" />
        <p className="dim small">
          MP3, WAV, FLAC, OGG, M4A or AIFF, up to {Math.round(MAX_BYTES / 1e6)} MB and {MAX_SECONDS / 60} minutes.
        </p>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {info && (
        <div className="track-card" data-testid="track-card">
          <div>
            <b>{info.name}</b>
            <div className="dim small">
              {clock(info.durationSec)} · {info.bpm > 0 ? `${info.bpm} BPM detected` : 'no steady tempo found'} · source: {info.source}
            </div>
          </div>
          <span className="chips">
            <button className="primary" onClick={() => setPage('layers')}>
              Open in Layers
            </button>
            <button onClick={() => setPage('export')}>Make a video</button>
            <button onClick={removeTrack}>Remove</button>
          </span>
        </div>
      )}
      {info && (
        <label className="field tempo-field">
          <span>Tempo (BPM)</span>
          <input
            type="number"
            min={20}
            max={400}
            value={bpm}
            onChange={(e) => e.target.value && callTool('project_set_tempo', { bpm: Math.min(400, Math.max(20, Number(e.target.value))) }, 'ui')}
            aria-label="Tempo"
          />
        </label>
      )}
      {info && <p className="dim small">If the detected tempo is half or double the real one, fix it here; spin and video beat grids follow it.</p>}
    </div>
  );
}

export function Placeholder({ title, phase }: { title: string; phase: string }) {
  return (
    <div className="center-page">
      <h1>{title}</h1>
      <p className="dim">Coming in {phase}. See docs/HANDOFF.md for the roadmap.</p>
    </div>
  );
}
