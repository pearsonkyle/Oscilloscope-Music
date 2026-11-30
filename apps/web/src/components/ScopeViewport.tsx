import { useEffect, useRef, useState } from 'react';
import { ScopeController, type ScopeStats } from '../scope/controller';
import { useStore } from '../state/store';

let shared: ScopeController | null = null;
/** The mounted scope controller (transport and export use it). */
export const getScope = (): ScopeController | null => shared;

const forceWebGL = new URLSearchParams(location.search).has('webgl');

/** Thin React mount for the imperative engine. */
export function ScopeViewport() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stats, setStats] = useState<ScopeStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const layers = useStore((s) => s.project.layers);
  const bpm = useStore((s) => s.project.bpm);
  const signal = useStore((s) => s.project.signal);
  const story = useStore((s) => s.project.story);

  useEffect(() => {
    let disposed = false;
    let ctrl: ScopeController | null = null;
    let lastUi = 0;
    const el = canvas.current!;
    ScopeController.mount(el, forceWebGL)
      .then((c) => {
        if (disposed) return c.dispose();
        ctrl = shared = c;
        if (new URLSearchParams(location.search).has('debug')) (globalThis as unknown as { __phosphorScope?: ScopeController }).__phosphorScope = c;
        c.setBpm(useStore.getState().project.bpm);
        c.setSignal(useStore.getState().project.signal);
        c.setStory(useStore.getState().project.story);
        c.setLayers(useStore.getState().project.layers);
        c.onStats = (s) => {
          const g = globalThis as unknown as { __phosphorFrames?: number };
          g.__phosphorFrames = (g.__phosphorFrames ?? 0) + 1;
          const now = performance.now();
          if (now - lastUi > 250) {
            lastUi = now;
            setStats(s);
            (globalThis as unknown as { __phosphorStats?: ScopeStats }).__phosphorStats = s;
          }
        };
      })
      .catch((e: unknown) => setError(String(e)));
    const ro = new ResizeObserver(() => ctrl?.resize());
    ro.observe(el);
    // Stop rendering while the scope is scrolled off-screen (mobile stacks panels).
    const io = new IntersectionObserver(([e]) => {
      if (ctrl) ctrl.paused = !e?.isIntersecting;
    });
    io.observe(el);
    return () => {
      disposed = true;
      ro.disconnect();
      io.disconnect();
      ctrl?.dispose();
      shared = null;
    };
  }, []);

  useEffect(() => shared?.setLayers(layers), [layers]);
  useEffect(() => shared?.setBpm(bpm), [bpm]);
  useEffect(() => shared?.setSignal(signal), [signal]);
  useEffect(() => shared?.setStory(story), [story]);

  return (
    <div className="viewport" data-testid="scope-viewport">
      <canvas ref={canvas} aria-label="Oscilloscope viewport" role="img" />
      <svg className="graticule" viewBox="-1.08 -1.08 2.16 2.16" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        {[-0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8].map((v) => (
          <g key={v} stroke="#1a2a22" strokeWidth={v === 0 ? 0.006 : 0.003}>
            <line x1={v} y1={-1} x2={v} y2={1} />
            <line x1={-1} y1={v} x2={1} y2={v} />
          </g>
        ))}
        <rect x={-1} y={-1} width={2} height={2} fill="none" stroke="#1a2a22" strokeWidth={0.006} />
      </svg>
      <div className="hud" data-testid="fps-overlay" aria-live="off">
        {error
          ? `renderer error: ${error}`
          : stats
            ? `${stats.fps.toFixed(0)} fps (low ${stats.low.toFixed(0)})  ${stats.backend}  ${stats.width}×${stats.height}\n${stats.segments} seg/frame  path ${stats.pathMs.toFixed(2)} ms  ${stats.track ? (stats.audio ? 'audio: track' : 'audio: track (stopped)') : stats.audio ? 'audio: live' : 'audio: preview'}  ${stats.scope ? 'scope-true' : stats.track ? 'follows track' : 'studio'}\nquality: ${stats.tier}${stats.tierLocked ? ' (locked)' : ' (auto)'}${stats.section >= 0 && story.sections[stats.section] ? `\nstory: ${story.sections[stats.section]!.label || story.sections[stats.section]!.role}` : ''}`
            : 'starting renderer…'}
      </div>
    </div>
  );
}
