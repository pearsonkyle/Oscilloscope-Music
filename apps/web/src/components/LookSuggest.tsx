import { useState } from 'react';
import type { Layer } from '@phosphor/core';
import { callTool } from '../state/store';

interface Suggestion {
  readonly lookId: string;
  readonly name: string;
  readonly score: number;
  readonly reason: string;
}
interface MatchResult {
  readonly source: 'track' | 'pattern';
  readonly suggestions: readonly Suggestion[];
}

/** "Suggest look": measure how the layer sounds and offer the nearest looks from the table. */
export function LookSuggest({ layer }: { layer: Layer }) {
  const [match, setMatch] = useState<{ layerId: string; result: MatchResult; summary: string } | null>(null);
  const current = match && match.layerId === layer.id ? match : null;
  const suggest = () => {
    const out = callTool('visual_match', { layerId: layer.id, k: 3 }, 'ui');
    setMatch({ layerId: layer.id, result: out.result as MatchResult, summary: out.summary });
  };
  return (
    <div className="look-suggest" data-testid="look-suggest">
      <button onClick={suggest} title="Measure how this layer sounds and suggest how it should look" data-testid="suggest-look">
        Suggest look
      </button>
      {current && (
        <>
          <p className="dim small" data-testid="look-summary">
            {current.summary.split(':')[0]} (from {current.result.source === 'track' ? 'the imported track' : 'its pattern'})
          </p>
          <div className="look-options" role="group" aria-label="Suggested looks">
            {current.result.suggestions.map((s) => (
              <button key={s.lookId} onClick={() => callTool('visual_match', { layerId: layer.id, apply: true, lookId: s.lookId }, 'ui')} title={s.reason} data-testid={`look-${s.lookId}`}>
                {s.name} <span className="dim mono small">{Math.round(s.score * 100)}%</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
