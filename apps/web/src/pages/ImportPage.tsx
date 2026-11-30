import { useState } from 'react';

/** Phase 0 import stub: provenance + rights note. Full import (Suno stem auto-map) is Phase 1. */
export function ImportPage() {
  const [source, setSource] = useState('suno');
  const [rights, setRights] = useState(false);
  return (
    <div className="center-page">
      <h1>Import</h1>
      <div className="dropzone">Drop audio or Suno stems here (Phase 1). For now use the Stems page to split a file.</div>
      <p>
        <label>
          Source:{' '}
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="suno">Suno</option>
            <option value="own">My own</option>
            <option value="other">Other</option>
          </select>
        </label>{' '}
        <label>
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /> I have the rights to use this audio
        </label>
      </p>
      {source === 'suno' && (
        <p className="dim">
          Suno's terms (effective 3 September 2026) tie commercial rights to songs downloaded through Suno on a paid plan. Files from third-party scrapers carry no commercial
          rights.
        </p>
      )}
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
