import { ScopeEngine, FpsMeter, QualityGovernor, TIERS, type Tier } from '@phosphor/engine';
import { initialTier } from './device';
import { emptyStory, storyActive, storyLayersAt, type Layer, type Project, type Story } from '@phosphor/core';
import { OsciPlayer } from '../audio/player';
import { getTrack, trackPlayer } from '../audio/track';
import { LocalSource, frameScratch, ringSource, type SampleSource } from './sources';

export interface ScopeStats {
  fps: number;
  low: number;
  segments: number;
  pathMs: number;
  backend: string;
  width: number;
  height: number;
  audio: boolean;
  /** An imported track is driving the picture. */
  track: boolean;
  /** The picture is the scope-true signal (one beam). */
  scope: boolean;
  tier: Tier;
  tierLocked: boolean;
  /** Song time on screen, seconds. */
  songSec: number;
  /** Story section on screen (-1 = no story). */
  section: number;
}

const MAX_LAYERS = 4;
const RETABLE_HZ = 30;

/**
 * Runs the render loop: pull samples (live ring or silent local DSP), push them into the
 * engine, render, and periodically recompute animated wavetables. No React in here.
 */
export class ScopeController {
  readonly player = new OsciPlayer(MAX_LAYERS);
  private readonly local = new LocalSource(MAX_LAYERS);
  private readonly fps = new FpsMeter(120);
  private readonly scratch = frameScratch();
  private raf = 0;
  private last = 0;
  private angle = 0;
  private sinceRetable = Infinity;
  private layers: readonly Layer[] = [];
  /** The layers as the story shows them right now (= layers without a story). */
  private shown: readonly Layer[] = [];
  private story: Story = emptyStory();
  private section = -1;
  private pathMs = 0;
  rotate = true;
  /** Set when the viewport is off-screen: skip all render work. */
  paused = false;
  private readonly governor: QualityGovernor;
  private readonly tierLocked: boolean;
  onStats: ((s: ScopeStats) => void) | null = null;

  private constructor(
    private readonly engine: ScopeEngine,
    private readonly canvas: HTMLCanvasElement,
  ) {
    const { tier, locked } = initialTier();
    this.tierLocked = locked;
    this.governor = new QualityGovernor(tier, { locked });
    engine.setQuality(TIERS[tier]);
  }

  get tier(): Tier {
    return this.governor.tier;
  }

  static async mount(canvas: HTMLCanvasElement, forceWebGL = false): Promise<ScopeController> {
    const engine = await ScopeEngine.create(canvas, { forceWebGL, maxLayers: MAX_LAYERS });
    const c = new ScopeController(engine, canvas);
    c.resize();
    c.raf = requestAnimationFrame((t) => c.frame(t));
    return c;
  }

  get backend(): string {
    return this.engine.backend;
  }

  private bpm = 128;
  private signal: Project['signal'] = 'studio';
  private solo: number | null = null;

  /** scope = one beam draws the layers in turn and is the sound; studio = layered mix. */
  setSignal(signal: Project['signal']): void {
    this.signal = signal;
    this.applyOutput();
  }

  /** Hear one layer on its own (null = everything). */
  setSolo(index: number | null): void {
    this.solo = index;
    this.applyOutput();
  }

  private applyOutput(): void {
    this.local.scope = this.signal === 'scope';
    this.player.setOutput(this.solo !== null ? 'solo' : this.signal === 'scope' ? 'scope' : 'mix', this.solo ?? 0);
  }

  /** Song tempo for sequenced layers (preview and live audio). */
  setBpm(bpm: number): void {
    if (bpm === this.bpm) return;
    this.bpm = bpm;
    this.local.setBpm(bpm);
    this.player.setTransport(bpm);
  }

  setLayers(layers: readonly Layer[]): void {
    this.layers = layers;
    this.shown = [];
    this.applyLook(this.storyLayers());
    this.sinceRetable = Infinity;
  }

  /** Story Mode sections: the picture (and the sound's levels) follow them over song time. */
  setStory(story: Story): void {
    this.story = story;
    this.shown = [];
    this.sinceRetable = Infinity;
  }

  /** Song time on screen: the track's position, the live transport, or the silent preview's clock. */
  get songSec(): number {
    if (getTrack()) return trackPlayer.position;
    return this.player.running ? this.player.songSeconds : this.local.seconds;
  }

  /** Jump the silent preview to a song time (while stopped). */
  seek(sec: number): void {
    this.local.seek(sec);
    this.sinceRetable = Infinity;
  }

  private storyLayers(): readonly Layer[] {
    if (!storyActive(this.story)) {
      this.section = -1;
      return this.layers;
    }
    const f = storyLayersAt({ layers: this.layers, bpm: this.bpm, story: this.story }, this.songSec);
    this.section = f.section;
    return f.layers;
  }

  /** Push each layer's look to the engine when it changed. */
  private applyLook(layers: readonly Layer[]): void {
    const prev = this.shown;
    layers.slice(0, MAX_LAYERS).forEach((l, i) => {
      const p = prev[i];
      if (p && p.color === l.color && p.intensity === l.intensity && p.persistence === l.persistence && p.glow === l.glow && p.visible === l.visible) return;
      this.engine.setLayer(i, { color: l.color, intensity: l.intensity, persistence: l.persistence, glow: l.glow, visible: l.visible });
    });
    if (prev.length === 0 || prev.length !== layers.length) {
      for (let i = layers.length; i < MAX_LAYERS; i++) {
        this.engine.setLayer(i, { color: '#000000', intensity: 0, persistence: 0, glow: 0, visible: false });
      }
    }
    this.shown = layers;
  }

  /** Play: the imported track when there is one, else the layers' own song. fromSec starts part-way (Story sections). */
  async startAudio(fromSec = 0): Promise<void> {
    await this.player.start();
    const ctx = this.player.context;
    const input = this.player.input;
    if (getTrack() && ctx && input) {
      // The track is split into the layers' bands inside the worklet: each trace is its band.
      this.player.setTrack(true);
      this.sinceRetable = Infinity;
      this.retable();
      await trackPlayer.play(ctx, input, fromSec);
      return;
    }
    this.player.setTrack(false);
    this.applyOutput();
    this.player.setTransport(this.bpm, true, fromSec);
    this.sinceRetable = Infinity;
  }

  async stopAudio(): Promise<void> {
    trackPlayer.stop();
    await this.player.stop();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.engine.resize(Math.max(1, rect.width), Math.max(1, rect.height), devicePixelRatio || 1);
  }

  private retable(): void {
    const t0 = performance.now();
    const layers = this.storyLayers();
    if (layers !== this.shown) this.applyLook(layers);
    if (this.player.running) this.player.updateLayers(layers, this.angle);
    else this.local.updateLayers(layers, this.angle);
    this.pathMs = performance.now() - t0;
  }

  private frame(t: number): void {
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
    if (this.paused) {
      this.last = 0;
      return;
    }
    const dt = this.last ? (t - this.last) / 1000 : 1 / 60;
    this.last = t;
    this.fps.tick(dt * 1000);
    const changed = this.governor.onFrame(dt * 1000);
    if (changed) {
      this.engine.setQuality(TIERS[changed]);
      console.info(`[phosphor] render tier -> ${changed} (${this.fps.fps.toFixed(0)} fps)`);
    }
    // Bar angle: one turn per bar, so each layer's spin loops with the music.
    if (this.rotate) this.angle += (dt * this.bpm * 2 * Math.PI) / 240;
    this.sinceRetable += dt;
    if (this.sinceRetable >= 1 / RETABLE_HZ) {
      this.sinceRetable = 0;
      this.retable();
    }
    // With an imported track loaded, the picture follows it (at rest while it is stopped).
    const track = getTrack();
    // A track that has stopped (or ended) leaves nothing to hear, so nothing is drawn.
    if (track && !trackPlayer.playing && this.player.running) void this.player.stop();
    this.local.setSilent(track !== null);
    const source: SampleSource = this.player.running ? ringSource(this.player) : this.local;
    this.local.setFrameTime(dt);
    const n = Math.min(this.layers.length, MAX_LAYERS);
    for (let i = 0; i < n; i++) {
      const frames = source.read(i, this.scratch);
      this.engine.pushSamples(i, this.scratch, frames);
    }
    const segments = this.engine.render(dt);
    this.onStats?.({
      fps: this.fps.fps,
      low: this.fps.low,
      segments,
      pathMs: this.pathMs,
      backend: this.engine.backend,
      width: this.canvas.width,
      height: this.canvas.height,
      audio: this.player.running || trackPlayer.playing,
      track: track !== null,
      scope: this.signal === 'scope' && track === null && this.solo === null,
      tier: this.governor.tier,
      tierLocked: this.tierLocked,
      songSec: this.songSec,
      section: this.section,
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    trackPlayer.stop();
    void this.player.close();
    this.engine.dispose();
  }
}
