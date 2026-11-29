import { HTDEMUCS } from '@phosphor/ml';
import { cancelSplit, loadFile, startSplit, useStems } from '../stems/split-controller';
import { StemLanes } from '../components/StemLanes';
import { setPage } from '../state/store';

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(0)} MB`;

export function StemsPage() {
  const s = useStems();
  const hasGpu = 'gpu' in navigator;
  return (
    <div className="center-page">
      <h1>Stem Splitter</h1>
      <p>
        Model: HTDemucs v4 (4 stems) in your browser · backend{' '}
        <span className="chip">{hasGpu ? 'WebGPU ✓ (WASM fallback)' : 'WASM'}</span>
      </p>
      <label className="dropzone" style={{ display: 'block' }}>
        <input type="file" accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a" onChange={(e) => e.target.files?.[0] && void loadFile(e.target.files[0])} data-testid="stem-file" />
        <div className="dim">MP3 / WAV / FLAC up to 200 MB and 15 minutes. Audio never leaves your device.</div>
      </label>
      {s.fileName && (
        <p>
          Track: <b>{s.fileName}</b> <span className="mono">{s.durationSec.toFixed(1)} s</span>
        </p>
      )}
      {s.phase === 'decoding' && <p>Decoding…</p>}
      {s.phase === 'consent' && (
        <div className="dialog" role="dialog" aria-labelledby="consent-title">
          <h2 id="consent-title">{s.modelCached ? 'Model cached' : 'Download the stem model?'}</h2>
          {s.modelCached ? (
            <p>HTDemucs is already in this browser's cache; nothing will be downloaded.</p>
          ) : (
            <p>
              Splitting needs a one-time download of about <b>{mb(HTDEMUCS.approxBytes)}</b> from Hugging Face ({new URL(HTDEMUCS.url).host}). It is cached in this
              browser for next time. Your audio is processed locally and never uploaded.
            </p>
          )}
          <button className="primary" onClick={() => startSplit('auto')} data-testid="consent-accept">
            {s.modelCached ? 'Split' : 'Download & split'}
          </button>{' '}
          <button onClick={() => startSplit('wasm')}>Force WASM</button> <button onClick={cancelSplit}>Cancel</button>
        </div>
      )}
      {s.phase === 'downloading' && (
        <p>
          Downloading model… <span className="mono">{mb(s.download.loaded)}</span>
          {s.download.total ? ` / ${mb(s.download.total)}` : ''}
          <progress value={s.download.loaded} max={s.download.total ?? HTDEMUCS.approxBytes} />
        </p>
      )}
      {s.phase === 'splitting' && (
        <p>
          Separating segment {s.progress.segment} / {s.progress.segments}
          <progress value={s.progress.segment} max={s.progress.segments || 1} />
          <button onClick={cancelSplit}>Cancel</button>
        </p>
      )}
      {s.error && <p className="error">{s.error}</p>}
      {s.timing && (
        <p className="mono" data-testid="split-timing">
          {s.timing.backend}: {(s.timing.splitMs / 1000).toFixed(1)} s for {s.timing.audioSec.toFixed(1)} s audio ({s.timing.realtimeFactor.toFixed(2)}× realtime) · model load{' '}
          {(s.timing.modelLoadMs / 1000).toFixed(1)} s
        </p>
      )}
      <StemLanes />
      {s.phase === 'done' && (
        <button className="primary" onClick={() => setPage('layers')}>
          Send to Layers ▸
        </button>
      )}
      {s.log.length > 0 && <pre className="log">{s.log.join('\n')}</pre>}
    </div>
  );
}
