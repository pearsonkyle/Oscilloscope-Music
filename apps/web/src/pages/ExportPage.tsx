import { useEffect, useRef, useState, type ReactNode } from 'react';
import { VIDEO_FORMATS, VIDEO_FORMAT_IDS, formatSize, type Overlays, type VideoFormatId, type VideoSettings } from '@phosphor/core';
import { bus, callTool, useStore } from '../state/store';
import { VideoComposer } from '../video/composer';
import { exportVideo, type ExportProgress, type ExportResult } from '../video/encode';
import { download, fileStem, layersToMultichannel, scopeStillPng, scopeWav } from '../export/wav-export';
import { useTrack } from '../audio/track';

const setVideo = (patch: Partial<Omit<VideoSettings, 'overlays'>> & { overlays?: Partial<Overlays> }) => callTool('video_set', patch, 'ui');

const OVERLAY_LABELS: Record<keyof Overlays, string> = {
  title: 'Title card',
  legend: 'Layer legend',
  noteRoll: 'Note roll (piano roll)',
  spectrum: 'Spectrum bars',
  progress: 'Progress bar',
};

const PREVIEW_SHORT = 360;

function FormatPicker({ value }: { value: VideoFormatId }) {
  return (
    <div className="format-grid" role="radiogroup" aria-label="Video format">
      {VIDEO_FORMAT_IDS.map((id) => {
        const f = VIDEO_FORMATS[id];
        const [aw, ah] = f.aspect;
        const box = 34;
        const w = aw >= ah ? box : (box * aw) / ah;
        const h = ah >= aw ? box : (box * ah) / aw;
        return (
          <button key={id} role="radio" aria-checked={value === id} className="format-card" onClick={() => setVideo({ format: id })} data-testid={`format-${id}`}>
            <span className="format-thumb" aria-hidden="true">
              <span style={{ width: w, height: h }} />
            </span>
            <span>
              <b>{f.label}</b>
              <span className="dim small">{f.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A text box that commits on blur or Enter, so typing makes one undo step, not one per key. */
function CommitText({ label, value, max, onCommit, placeholder }: { label: string; value: string; max: number; onCommit: (v: string) => void; placeholder?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft.trim() !== value && onCommit(draft.trim().slice(0, max));
  return (
    <label className="field">
      <span>{label}</span>
      <input type="text" value={draft} maxLength={max} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} aria-label={label} />
    </label>
  );
}

function Preview({ settings, paused }: { settings: VideoSettings; paused: boolean }) {
  const project = useStore((s) => s.project);
  const trackName = useTrack((s) => s.info?.name);
  const trackStart = useTrack((s) => s.exportStartSec);
  const host = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (paused) return;
    let raf = 0;
    let composer: VideoComposer | null = null;
    let live = true;
    const timer = setTimeout(() => {
      VideoComposer.create(project, settings, { shortSide: PREVIEW_SHORT })
        .then((c) => {
          if (!live) return c.dispose();
          composer = c;
          c.canvas.className = 'preview-canvas';
          c.canvas.setAttribute('role', 'img');
          c.canvas.setAttribute('aria-label', `Video preview, ${VIDEO_FORMATS[settings.format].label}`);
          host.current?.replaceChildren(c.canvas);
          let acc = 0;
          let last = 0;
          const loop = (t: number) => {
            raf = requestAnimationFrame(loop);
            acc += last ? (t - last) / 1000 : 1 / settings.fps;
            last = t;
            // Real-time playback; skip ahead at most 2 frames when the device is slow.
            let steps = Math.min(2, Math.floor(acc * settings.fps));
            acc -= steps / settings.fps;
            if (acc > 1) acc = 0;
            while (steps-- > 0) {
              c.step();
              if (c.done) c.rewind();
            }
          };
          raf = requestAnimationFrame(loop);
          setErr(null);
        })
        .catch((e: unknown) => setErr(String(e instanceof Error ? e.message : e)));
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      composer?.dispose();
    };
  }, [project, settings, paused, trackName, trackStart]);
  const size = formatSize(settings.format, settings.resolution);
  return (
    <div className="preview-wrap">
      <div className="preview-host" ref={host} style={{ aspectRatio: `${size.width} / ${size.height}`, ['--ar' as string]: size.width / size.height }} data-testid="video-preview" />
      {paused && <p className="dim small">Preview paused while exporting.</p>}
      {err && <p className="error">{err}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="export-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const fmtMB = (b: number) => `${(b / 1e6).toFixed(1)} MB`;

export function ExportPage() {
  const settings = useStore((s) => s.project.video);
  const project = useStore((s) => s.project);
  const canUndo = useStore((s) => s.canUndo);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const size = formatSize(settings.format, settings.resolution);
  const busy = progress !== null;
  const track = useTrack((s) => s.info);
  const startSec = useTrack((s) => s.exportStartSec);
  const [soloId, setSoloId] = useState('');
  // A layer picked earlier may have been removed since.
  const solo = project.layers.slice(0, 4).find((l) => l.id === soloId) ?? null;

  const start = async () => {
    setErr(null);
    setResult(null);
    abort.current = new AbortController();
    setProgress({ frame: 0, frames: 1, elapsedMs: 0 });
    try {
      const r = await exportVideo(project, settings, setProgress, abort.current.signal);
      setResult(r);
      download(r.blob, r.filename);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setProgress(null);
      abort.current = null;
    }
  };

  // Warn before closing the tab mid-export.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [busy]);

  const pct = progress ? Math.round((100 * progress.frame) / progress.frames) : 0;
  const eta = progress && progress.frame > 0 ? ((progress.elapsedMs / progress.frame) * (progress.frames - progress.frame)) / 1000 : null;

  return (
    <div className="export-page">
      <div className="export-settings">
        <h1>Export video</h1>
        <Section title="Format">
          <FormatPicker value={settings.format} />
        </Section>
        <Section title="Quality and length">
          <label className="field">
            <span>Resolution</span>
            <select value={settings.resolution} onChange={(e) => setVideo({ resolution: Number(e.target.value) as 720 | 1080 })} aria-label="Resolution">
              <option value={720}>720p</option>
              <option value={1080}>1080p</option>
            </select>
          </label>
          <label className="field">
            <span>Frame rate</span>
            <select value={settings.fps} onChange={(e) => setVideo({ fps: Number(e.target.value) as 30 | 60 })} aria-label="Frame rate">
              <option value={30}>30 fps</option>
              <option value={60}>60 fps</option>
            </select>
          </label>
          <div className="field">
            <span>Length</span>
            <span className="chips" role="group" aria-label="Length">
              {[5, 15, 30, 60].map((s) => (
                <button key={s} aria-pressed={settings.durationSec === s} onClick={() => setVideo({ durationSec: s })} data-testid={`duration-${s}`}>
                  {s} s
                </button>
              ))}
            </span>
          </div>
        </Section>
        {track && (
          <Section title="Soundtrack">
            <p className="small">
              ♪ <b>{track.name}</b> <span className="dim">(your imported track; each layer draws its band of it)</span>
            </p>
            <label className="field">
              <span>Start at (s)</span>
              <input
                type="number"
                min={0}
                max={Math.max(0, Math.floor(track.durationSec - 1))}
                step={1}
                value={startSec}
                onChange={(e) => useTrack.setState({ exportStartSec: Math.min(Math.max(0, Number(e.target.value) || 0), Math.max(0, track.durationSec - 1)) })}
                aria-label="Start at"
              />
            </label>
          </Section>
        )}
        <Section title="Text">
          <CommitText label="Title" value={settings.title} max={80} placeholder={project.name} onCommit={(title) => setVideo({ title })} />
          <CommitText label="Artist" value={settings.artist} max={80} onCommit={(artist) => setVideo({ artist })} />
        </Section>
        <Section title="Overlays">
          {(Object.keys(OVERLAY_LABELS) as (keyof Overlays)[]).map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={settings.overlays[k]} onChange={(e) => setVideo({ overlays: { [k]: e.target.checked } })} /> {OVERLAY_LABELS[k]}
            </label>
          ))}
        </Section>
        <div className="export-actions">
          {busy ? (
            <>
              <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Export progress" data-testid="export-progress">
                <span style={{ width: `${pct}%` }} />
              </div>
              <span className="mono">
                {pct}% {eta !== null && `· ~${Math.ceil(eta)} s left`}
              </span>
              <button onClick={() => abort.current?.abort()}>Cancel</button>
            </>
          ) : (
            <>
              <button className="primary" onClick={start} data-testid="export-video">
                Export {size.width}×{size.height} video
              </button>
              <button onClick={() => bus.undo()} disabled={!canUndo}>
                Undo
              </button>
            </>
          )}
        </div>
        <p className="dim small">Rendered and encoded in your browser (WebCodecs). Nothing is uploaded.</p>
        {result && (
          <p className="ok" data-testid="export-result">
            Saved <b>{result.filename}</b>: {result.width}×{result.height}, {result.seconds.toFixed(1)} s, {result.videoCodec}
            {result.audioCodec ? ` + ${result.audioCodec}` : ' (no audio encoder)'}, {fmtMB(result.blob.size)}, took {(result.ms / 1000).toFixed(1)} s.{' '}
            <button onClick={() => download(result.blob, result.filename)}>Download again</button>
          </p>
        )}
        {result && result.mime === 'video/mp4' && result.audioCodec !== 'aac' && (
          <p className="warn small" data-testid="export-codec-note">
            This browser has no AAC encoder, so the audio is {result.audioCodec ?? 'missing'}. Most players handle it, but some upload flows want AAC. Chrome or Edge on Windows/macOS, or Safari,
            encode AAC.
          </p>
        )}
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <Section title="Scope signal">
          <p className="dim small" data-testid="scope-note">
            {track
              ? 'With an imported track the soundtrack is your track, which does not draw the picture. Remove the track to export a scope-true signal.'
              : project.signal === 'scope'
                ? 'Scope-true is on: the video soundtrack and this WAV are the one stereo signal (left = X, right = Y) that draws the scene. Played into an oscilloscope in XY mode it shows the same picture, in one colour.'
                : 'Studio mix is on: the video uses the full synth mix. The WAV below is always the scope-true signal: one stereo track (left = X, right = Y) that draws the layers in turn on an oscilloscope, so it sounds rawer than the mix and the picture flickers more than the layered view.'}
          </p>
          <label className="field">
            <span>Layers</span>
            <select value={solo ? soloId : ''} onChange={(e) => setSoloId(e.target.value)} aria-label="Layers to export" data-testid="export-layer">
              <option value="">All layers (composite)</option>
              {project.layers.slice(0, 4).map((l) => (
                <option key={l.id} value={l.id}>
                  Only {l.name}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            <button
              onClick={() => download(scopeWav(project, settings.durationSec, solo?.id), `${fileStem(project.name)}${solo ? `-${fileStem(solo.name)}` : ''}-scope.wav`)}
              disabled={project.layers.length === 0}
              data-testid="export-scope-wav"
            >
              Scope WAV ({settings.durationSec} s, stereo XY)
            </button>
            <button onClick={() => download(scopeStillPng(project, solo?.id), `${fileStem(project.name)}${solo ? `-${fileStem(solo.name)}` : ''}-still.png`)} disabled={project.layers.length === 0} data-testid="export-still">
              Still (PNG)
            </button>
            <button
              onClick={() => {
                const { wav, manifest } = layersToMultichannel(project, settings.durationSec);
                download(wav, `${fileStem(project.name)}-layers.wav`);
                download(new Blob([manifest], { type: 'application/json' }), `${fileStem(project.name)}-layers.json`);
              }}
              disabled={project.layers.length === 0}
              title="One X/Y pair per layer: each pair is exactly what that layer draws and plays"
              data-testid="export-multichannel"
            >
              Layers WAV ({settings.durationSec} s, one XY pair each) + layers.json
            </button>
          </div>
        </Section>
      </div>
      <Preview settings={settings} paused={busy} />
    </div>
  );
}
