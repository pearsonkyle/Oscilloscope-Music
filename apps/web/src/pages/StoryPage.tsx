import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ARC_ROLES,
  NARRATIVE_ROLE,
  SNAP_UNITS,
  barFeatures,
  barSeconds,
  sectionSpans,
  sectionStartSec,
  storyLengthBars,
  type ArcRole,
  type Layer,
  type Section,
  type SectionLayer,
} from '@phosphor/core';
import { bus, callTool, useStore } from '../state/store';
import { ScopeViewport, getScope } from '../components/ScopeViewport';
import { glyphFor } from '../components/glyphs';
import { getTrack, useTrack } from '../audio/track';
import { Slider } from '../components/Slider';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const ROLE_LABEL: Record<ArcRole, string> = {
  intro: 'Intro',
  build: 'Build',
  drop: 'Drop',
  breakdown: 'Breakdown',
  drop2: 'Drop 2',
  outro: 'Outro',
};
/** Text marks for roles, so the strip never relies on shade alone. */
const ROLE_MARK: Record<ArcRole, string> = {
  intro: '◜',
  build: '◢',
  drop: '▮',
  breakdown: '◡',
  drop2: '▮▮',
  outro: '◞',
};

/** Run a story tool from a button; errors show in the page instead of throwing. */
function useRun(): [string | null, (name: string, args: unknown) => void] {
  const [err, setErr] = useState<string | null>(null);
  const run = (name: string, args: unknown) => {
    try {
      callTool(name, args, 'ui');
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  return [err, run];
}

const asItems = (sections: readonly Section[]) => sections.map(({ id, role, bars, label }) => ({ id, role, bars, label }));

/** The role a new section after `prev` most likely has in a techno arc. */
const nextRole = (prev: ArcRole | undefined): ArcRole =>
  prev === undefined
    ? 'intro'
    : (
        {
          intro: 'build',
          build: 'drop',
          drop: 'breakdown',
          breakdown: 'drop2',
          drop2: 'outro',
          outro: 'outro',
        } as const
      )[prev];

function Bible() {
  const story = useStore((s) => s.project.story);
  const layers = useStore((s) => s.project.layers);
  const [err, run] = useRun();
  const motifFor = (id: string) => story.motifs.find((m) => m.layerId === id);
  const setMotif = (layer: Layer, name: string) => {
    const rest = story.motifs.filter((m) => m.layerId !== layer.id);
    run('story_set_bible', {
      motifs: name.trim()
        ? [
            ...rest,
            {
              layerId: layer.id,
              name: name.trim().slice(0, 40),
              meaning: motifFor(layer.id)?.meaning ?? '',
            },
          ]
        : rest,
    });
  };
  return (
    <section className="story-bible" aria-label="Story bible">
      <label className="bible-title">
        <span className="dim small">Story</span>
        <input
          key={`t-${story.title}`}
          defaultValue={story.title}
          maxLength={80}
          placeholder="Title"
          aria-label="Story title"
          onBlur={(e) => e.target.value !== story.title && run('story_set_bible', { title: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          data-testid="story-title"
        />
      </label>
      <label className="bible-theme">
        <span className="dim small">Theme</span>
        <input
          key={`th-${story.theme}`}
          defaultValue={story.theme}
          maxLength={400}
          placeholder="A lone signal crossing a dead city"
          aria-label="Story theme"
          onBlur={(e) => e.target.value !== story.theme && run('story_set_bible', { theme: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <div className="motifs" role="group" aria-label="Motifs: what each layer stands for">
        {layers.slice(0, 4).map((l) => (
          <label key={l.id} className="motif">
            <span className="glyph" style={{ color: l.color }} aria-hidden="true">
              {glyphFor(l.id)}
            </span>
            <input
              key={`m-${l.id}-${motifFor(l.id)?.name ?? ''}`}
              defaultValue={motifFor(l.id)?.name ?? ''}
              placeholder={`${l.name} = …`}
              maxLength={40}
              aria-label={`Motif for ${l.name}`}
              onBlur={(e) => e.target.value !== (motifFor(l.id)?.name ?? '') && setMotif(l, e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </label>
        ))}
      </div>
      {err && <span className="error small">{err}</span>}
    </section>
  );
}

/** Moves along the strip with the song; positioned directly (no React render per frame). */
function Playhead({ totalBars, offsetSec, bpm }: { totalBars: number; offsetSec: number; bpm: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = ref.current;
      const scope = getScope();
      if (!el || !scope || totalBars <= 0) return;
      const bar = (scope.songSec - offsetSec) / barSeconds(bpm);
      el.style.left = `${Math.min(100, Math.max(0, (bar / totalBars) * 100))}%`;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [totalBars, offsetSec, bpm]);
  return <div ref={ref} className="playhead" aria-hidden="true" />;
}

/** Planned energy per section (steps) against the imported track's loudness per bar (line). */
function EnergyLane({ sections, totalBars }: { sections: readonly Section[]; totalBars: number }) {
  const bpm = useStore((s) => s.project.bpm);
  const offset = useStore((s) => s.project.story.offsetSec);
  const info = useTrack((s) => s.info);
  const audio = useMemo(() => {
    const track = getTrack();
    if (!track || !info) return null;
    const feats = barFeatures(track.analysis, bpm, offset).slice(0, totalBars);
    return feats.map((f) => (1.5 * f[0]! + 1.2 * f[1]! + f[2]! + 0.8 * f[3]!) / 4.5);
  }, [info, bpm, offset, totalBars]);
  if (totalBars <= 0) return null;
  const H = 40;
  const planned = sectionSpans(sections)
    .map((s) => `M${s.startBar},${H - s.section.energy * (H - 4) - 2} H${s.endBar}`)
    .join(' ');
  const peak = audio ? Math.max(1e-6, ...audio) : 1;
  const line = audio?.map((v, b) => `${b === 0 ? 'M' : 'L'}${b + 0.5},${H - (v / peak) * (H - 4) - 2}`).join(' ');
  return (
    <svg
      className="energy-lane"
      viewBox={`0 0 ${totalBars} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={audio ? 'Energy: planned per section (solid) and the track (dotted)' : 'Planned energy per section'}
    >
      <path d={planned} stroke="var(--phosphor)" strokeWidth={2} fill="none" vectorEffect="non-scaling-stroke" />
      {line && <path d={line} stroke="var(--bass)" strokeWidth={1.5} strokeDasharray="2 3" fill="none" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

function Strip({ selected, onSelect, playing }: { selected: string | null; onSelect: (id: string) => void; playing: number }) {
  const story = useStore((s) => s.project.story);
  const bpm = useStore((s) => s.project.bpm);
  const layers = useStore((s) => s.project.layers);
  const spans = sectionSpans(story.sections);
  const total = storyLengthBars(story.sections);
  const bar = barSeconds(bpm);
  return (
    <div className="story-strip-wrap">
      <div className="story-track" style={{ ['--bars' as string]: total }}>
        <div className="story-strip" role="listbox" aria-label="Sections" data-testid="story-strip">
          {spans.map(({ section: s, startBar, index }) => (
            <button
              key={s.id}
              role="option"
              aria-selected={s.id === selected}
              className={`section-block role-${s.role}${index === playing ? ' playing' : ''}`}
              style={{ flexGrow: s.bars }}
              onClick={() => onSelect(s.id)}
              data-testid={`section-${s.id}`}
            >
              <span className="sec-role">
                <span aria-hidden="true">{ROLE_MARK[s.role]} </span>
                {ROLE_LABEL[s.role]}
              </span>
              <span className="sec-label">{s.label || NARRATIVE_ROLE[s.role]}</span>
              <span className="sec-time mono">
                {clock(story.offsetSec + startBar * bar)} · {s.bars} bars
              </span>
              <span className="sec-layers" aria-label="Layers on screen">
                {layers.slice(0, 4).map((l) => {
                  const on = s.layers[l.id]?.visible ?? l.visible;
                  return (
                    <span key={l.id} style={{ color: on ? l.color : undefined }} className={on ? '' : 'off'} title={`${l.name} ${on ? 'on' : 'off'}`}>
                      {glyphFor(l.id)}
                    </span>
                  );
                })}
              </span>
            </button>
          ))}
          {total > 0 && <Playhead totalBars={total} offsetSec={story.offsetSec} bpm={bpm} />}
        </div>
        <EnergyLane sections={story.sections} totalBars={total} />
      </div>
    </div>
  );
}

function LayerRow({ layer, state, sectionId }: { layer: Layer; state: SectionLayer | undefined; sectionId: string }) {
  const set = (st: SectionLayer) => callTool('story_update_section', { sectionId, patch: { layers: { [layer.id]: st } } }, 'ui');
  const visible = state?.visible ?? layer.visible;
  const intensity = state?.intensity ?? layer.intensity;
  const scale = state?.picture?.scale ?? layer.picture.scale;
  return (
    <div className="sec-layer-row">
      <label className="check">
        <input type="checkbox" checked={visible} onChange={(e) => set({ visible: e.target.checked })} data-testid={`sec-visible-${layer.id}`} />
        <span className="glyph" style={{ color: layer.color }} aria-hidden="true">
          {glyphFor(layer.id)}
        </span>{' '}
        {layer.name}
      </label>
      <label className="mini">
        <span className="dim small">bright</span>
        <Slider  min={0} max={2} step={0.05} value={intensity} onChange={(e) => set({ intensity: Number(e.target.value) })} aria-label={`${layer.name} brightness`} disabled={!visible} />
      </label>
      <label className="mini">
        <span className="dim small">size</span>
        <Slider  min={0.05} max={1} step={0.01} value={scale} onChange={(e) => set({ picture: { scale: Number(e.target.value) } })} aria-label={`${layer.name} size`} disabled={!visible} />
      </label>
    </div>
  );
}

function SectionCard({ section, index, onPlay, onSelect }: { section: Section; index: number; onPlay: (index: number) => void; onSelect: (id: string | null) => void }) {
  const layers = useStore((s) => s.project.layers);
  const sections = useStore((s) => s.project.story.sections);
  const [err, run] = useRun();
  const patch = (p: Record<string, unknown>) => run('story_update_section', { sectionId: section.id, patch: p });
  const remove = () => {
    run('story_set_sections', {
      sections: asItems(sections.filter((s) => s.id !== section.id)),
      snap: 1,
    });
    onSelect(sections[index + 1]?.id ?? sections[index - 1]?.id ?? null);
  };
  return (
    <aside className="panel right section-card" aria-label="Section card" data-testid="section-card">
      <h2>
        {ROLE_LABEL[section.role]} <span className="dim">· {NARRATIVE_ROLE[section.role]}</span>
      </h2>
      <label className="field">
        <span>label</span>
        <input
          key={`${section.id}-${section.label}`}
          defaultValue={section.label}
          maxLength={60}
          placeholder={NARRATIVE_ROLE[section.role]}
          onBlur={(e) => e.target.value !== section.label && patch({ label: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label="Section label"
        />
      </label>
      <label className="field">
        <span>role</span>
        <select value={section.role} onChange={(e) => patch({ role: e.target.value })} aria-label="Section role">
          {ARC_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]} ({NARRATIVE_ROLE[r]})
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>bars</span>
        <span className="bars-edit">
          <button onClick={() => patch({ bars: Math.max(1, section.bars - 8) })} aria-label="8 bars shorter" disabled={section.bars <= 1}>
            −8
          </button>
          <input
            type="number"
            min={1}
            max={512}
            value={section.bars}
            onChange={(e) =>
              e.target.value &&
              patch({
                bars: Math.min(512, Math.max(1, Math.round(Number(e.target.value)))),
              })
            }
            aria-label="Bars"
            data-testid="section-bars"
          />
          <button onClick={() => patch({ bars: Math.min(512, section.bars + 8) })} aria-label="8 bars longer">
            +8
          </button>
        </span>
      </label>
      <label className="field">
        <span>energy</span>
        <Slider  min={0} max={1} step={0.05} value={section.energy} onChange={(e) => patch({ energy: Number(e.target.value) })} aria-label="Energy" data-testid="section-energy" />
      </label>
      <label className="field">
        <span>enter</span>
        <select value={section.transition} onChange={(e) => patch({ transition: e.target.value })} aria-label="Transition">
          <option value="cut">Cut</option>
          <option value="morph">Morph (blend over a bar)</option>
          <option value="flash">Flash (one flash-safe swell)</option>
        </select>
      </label>
      <label className="field">
        <span>palette</span>
        <select value={section.palette} onChange={(e) => patch({ palette: e.target.value })} aria-label="Palette">
          <option value="full">Full color</option>
          <option value="mono">Mono phosphor</option>
          <option value="rotate">Rotate colors</option>
        </select>
      </label>
      <label className="note-field">
        <span className="dim small">Scene / story beat</span>
        <textarea
          key={`${section.id}-${section.note}`}
          defaultValue={section.note}
          maxLength={600}
          rows={3}
          onBlur={(e) => e.target.value !== section.note && patch({ note: e.target.value })}
          aria-label="Scene note"
        />
      </label>
      <h2 style={{ marginTop: 12 }}>On screen</h2>
      {layers.slice(0, 4).map((l) => (
        <LayerRow key={l.id} layer={l} state={section.layers[l.id]} sectionId={section.id} />
      ))}
      <p className="card-actions">
        <button className="primary" onClick={() => onPlay(index)} data-testid="play-section">
          ▶ Play from here
        </button>
        <button className="danger-btn" onClick={remove} data-testid="delete-section">
          Delete section
        </button>
      </p>
      {err && <p className="error small">{err}</p>}
    </aside>
  );
}

export function StoryPage() {
  const story = useStore((s) => s.project.story);
  const layers = useStore((s) => s.project.layers);
  const bpm = useStore((s) => s.project.bpm);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const track = useTrack((s) => s.info);
  const [selected, setSelected] = useState<string | null>(story.sections[0]?.id ?? null);
  const [unit, setUnit] = useState<number>(8);
  const [audio, setAudio] = useState(false);
  const [playing, setPlaying] = useState(-1);
  const [err, run] = useRun();
  const [playErr, setPlayErr] = useState<string | null>(null);
  const trackPlaying = useTrack((s) => s.playing);
  useEffect(() => {
    if (track && !trackPlaying) setAudio(false);
  }, [track, trackPlaying]);
  // Highlight the section on screen (4 updates a second is plenty for a label).
  useEffect(() => {
    const id = setInterval(() => {
      const s = (globalThis as { __phosphorStats?: { section: number } }).__phosphorStats;
      setPlaying(s?.section ?? -1);
    }, 250);
    return () => clearInterval(id);
  }, []);
  const index = story.sections.findIndex((s) => s.id === selected);
  const section = index >= 0 ? story.sections[index] : story.sections[0];
  const total = storyLengthBars(story.sections);
  const lengthSec = total * barSeconds(bpm);

  const play = async (fromIndex: number | null) => {
    const scope = getScope();
    if (!scope) return;
    try {
      if (audio && fromIndex === null) {
        await scope.stopAudio();
        setAudio(false);
        return;
      }
      const from = fromIndex === null ? 0 : sectionStartSec(story, bpm, fromIndex);
      if (audio) await scope.stopAudio();
      scope.seek(from);
      await scope.startAudio(from);
      setAudio(true);
      setPlayErr(null);
    } catch (e) {
      setPlayErr(e instanceof Error ? e.message : String(e));
    }
  };
  const addSection = () => {
    const last = story.sections.at(-1);
    run('story_set_sections', {
      sections: [...asItems(story.sections), { role: nextRole(last?.role), bars: unit }],
      snap: 1,
    });
  };
  const afterTemplate = () => setSelected(useStore.getState().project.story.sections[0]?.id ?? null);

  return (
    <div className="story-page">
      <Bible />
      <div className="story-tools" role="toolbar" aria-label="Story tools">
        <button
          onClick={() => {
            run(
              'story_template',
              track
                ? {
                    bars: Math.max(16, Math.round(track.durationSec / barSeconds(bpm) / 8) * 8),
                  }
                : {},
            );
            afterTemplate();
          }}
          data-testid="story-template"
        >
          Classic arc
        </button>
        <button
          onClick={() => {
            run('story_detect_sections', { unit });
            afterTemplate();
          }}
          disabled={!track}
          title={track ? 'Find sections in the imported track' : 'Import a track first (Import page)'}
          data-testid="story-detect"
        >
          Detect sections
        </button>
        <label>
          Snap{' '}
          <select value={unit} onChange={(e) => setUnit(Number(e.target.value))} aria-label="Snap unit">
            {SNAP_UNITS.map((u) => (
              <option key={u} value={u}>
                {u} {u === 1 ? 'bar' : 'bars'}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() =>
            run('story_set_sections', {
              sections: asItems(story.sections),
              snap: unit,
            })
          }
          disabled={!story.sections.length}
          title="Round every boundary to the snap grid"
        >
          Snap all
        </button>
        <button onClick={addSection} disabled={story.sections.length >= 48} data-testid="add-section">
          + Section
        </button>
        <label className="check">
          <input type="checkbox" checked={story.enabled} onChange={(e) => run('story_set_timing', { enabled: e.target.checked })} data-testid="story-enabled" /> Play story
        </label>
        <label title="Song time of the first downbeat, so boundaries land on the beat of an imported track">
          Downbeat{' '}
          <input
            type="number"
            min={0}
            max={60}
            step={0.01}
            value={story.offsetSec}
            onChange={(e) =>
              e.target.value &&
              run('story_set_timing', {
                offsetSec: Math.min(60, Math.max(0, Number(e.target.value))),
              })
            }
            className="mono offset-input"
            aria-label="First downbeat, seconds"
          />{' '}
          s
        </label>
        <span className="dim small mono" data-testid="story-length">
          {total} bars · {clock(lengthSec)} @ {bpm} BPM
        </span>
      </div>
      {story.sections.length ? (
        <Strip selected={section?.id ?? null} onSelect={setSelected} playing={playing} />
      ) : (
        <div className="story-empty" data-testid="story-empty">
          <p>
            <b>No story yet.</b> Start from the classic techno arc (intro, build, drop, breakdown, drop 2, outro)
            {track ? ', or detect the sections of your track' : ''}. Each section decides which layers are on screen, how bright and in what colors, and how it enters.
          </p>
          <p className="dim small">Or ask the assistant: "Write a story about a lone signal crossing a dead city."</p>
        </div>
      )}
      <ScopeViewport />
      {section ? (
        <SectionCard key={section.id} section={section} index={Math.max(0, index)} onPlay={(i) => void play(i)} onSelect={setSelected} />
      ) : (
        <aside className="panel right section-card dim">Pick a section to edit its card.</aside>
      )}
      <div className="transport">
        <button className="primary" onClick={() => void play(null)} aria-pressed={audio} data-testid="story-play">
          {audio ? '■ Stop' : track ? '▶ Play track' : '▶ Play'}
        </button>
        <button onClick={() => bus.undo()} disabled={!canUndo}>
          Undo
        </button>
        <button onClick={() => bus.redo()} disabled={!canRedo}>
          Redo
        </button>
        {(err ?? playErr) && <span className="error">{err ?? playErr}</span>}
        <span className="dim">
          {layers.length > 4 ? 'Only the first 4 layers are drawn. ' : ''}
          Sections change only how layers look, so a scope WAV still draws what you see.
        </span>
      </div>
    </div>
  );
}
