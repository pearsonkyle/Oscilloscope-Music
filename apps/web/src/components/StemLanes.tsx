import { useEffect, useRef } from 'react';
import { STEM_COLORS, STEM_GLYPHS } from '@phosphor/core';
import { useStems, type StemAudio } from '../stems/split-controller';

const ORDER = ['drums', 'bass', 'vocals', 'other'] as const;

function Lane({ name, audio }: { name: (typeof ORDER)[number]; audio: StemAudio }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const w = (c.width = c.clientWidth * devicePixelRatio);
    const h = (c.height = c.clientHeight * devicePixelRatio);
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    g.fillStyle = STEM_COLORS[name];
    const step = Math.max(1, Math.floor(audio.left.length / w));
    for (let x = 0; x < w; x++) {
      let peak = 0;
      for (let i = x * step; i < (x + 1) * step && i < audio.left.length; i += 8) peak = Math.max(peak, Math.abs(audio.left[i]!), Math.abs(audio.right[i]!));
      const ph = Math.min(1, peak) * h;
      g.fillRect(x, (h - ph) / 2, 1, ph);
    }
  }, [audio, name]);
  return (
    <div className="lane" data-testid={`lane-${name}`}>
      <span style={{ color: STEM_COLORS[name] }}>
        {STEM_GLYPHS[name]} {name}
      </span>
      <canvas ref={ref} aria-label={`${name} stem waveform`} />
    </div>
  );
}

/** Colored waveform lanes for separated stems. */
export function StemLanes() {
  const stems = useStems((s) => s.stems);
  const present = ORDER.filter((n) => stems[n]);
  if (present.length === 0) return null;
  return (
    <div className="lanes">
      {present.map((n) => (
        <Lane key={n} name={n} audio={stems[n]!} />
      ))}
    </div>
  );
}
