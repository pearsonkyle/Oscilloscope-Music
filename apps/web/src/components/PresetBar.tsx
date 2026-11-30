import { PRESETS } from '@phosphor/core';
import { callTool, useStore } from '../state/store';

const GENRE_GLYPH: Record<string, string> = { trance: '▲', acid: '◆', psytrance: '✿', techno: '■', phonk: '●', melodic: '◎' };

/** Factory presets: one tap loads sound + visuals (undoable). */
export function PresetBar() {
  const name = useStore((s) => s.project.name);
  return (
    <nav className="preset-bar" aria-label="Presets">
      <span className="preset-label">Presets</span>
      {PRESETS.map((p) => (
        <button
          key={p.id}
          className="preset-card"
          aria-pressed={name === p.name}
          title={p.description}
          onClick={() => callTool('preset_load', { presetId: p.id }, 'ui')}
          data-testid={`preset-${p.id}`}
        >
          <span className="preset-glyph" aria-hidden="true">
            {GENRE_GLYPH[p.genre] ?? '✦'}
          </span>
          <span className="preset-text">
            <b>{p.name}</b>
            <span className="dim small">
              {p.genre} · {p.bpm} BPM
            </span>
          </span>
        </button>
      ))}
    </nav>
  );
}
