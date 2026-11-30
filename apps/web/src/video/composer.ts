import { ScopeEngine, TIERS } from '@phosphor/engine';
import { FrameRenderer, type RenderedFrame } from '@phosphor/audio';
import { formatSize, frameCount, layoutFrame, spectrumBands, type FrameLayout, type Layer, type Project, type Size, type VideoSettings } from '@phosphor/core';
import { getTrack, levelsFor, TRACK_SAMPLE_RATE, useTrack } from '../audio/track';
import { storyLayersFn } from '../export/wav-export';
import { drawBackground, drawGraticule, drawLegend, drawNoteRoll, drawTrackLanes, drawProgress, drawScopeFrame, drawSpectrum, drawTitle, type FrameInfo } from './overlays';

const MAX_LAYERS = 4;
const BANDS = 32;
const HISTORY = 2048;
/** Level of the scope signal in a video soundtrack: quieter is the same picture, drawn smaller. */
const SCOPE_VIDEO_LEVEL = 0.7;

export interface ComposerOptions {
  /** Override the short side (the preview renders small). Defaults to settings.resolution. */
  readonly shortSide?: number;
  readonly sampleRate?: number;
  readonly forceWebGL?: boolean;
}

/**
 * Draws video frames: beam layers from the scope engine plus overlays, composed on a 2D
 * canvas at the export size. Frame-locked: frame i always shows the same picture and
 * produces the same audio, so the preview and the encoder agree.
 */
export class VideoComposer {
  readonly canvas: HTMLCanvasElement;
  readonly size: Size;
  readonly layout: FrameLayout;
  readonly frames: number;
  readonly sampleRate: number;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly layers: readonly Layer[];
  private renderer: FrameRenderer;
  private readonly history = new Float32Array(HISTORY);
  private readonly bands = new Array<number>(BANDS).fill(0);
  private readonly peaks = new Array<number>(BANDS).fill(0);
  private next = 0;
  /** The layers as the story shows them on the last frame (legend colors follow). */
  private shownLayers: readonly Layer[] = [];

  private constructor(
    private readonly engine: ScopeEngine,
    private readonly scopeCanvas: HTMLCanvasElement,
    private readonly project: Project,
    readonly settings: VideoSettings,
    opts: ComposerOptions,
  ) {
    this.size = formatSize(settings.format, opts.shortSide ?? settings.resolution);
    this.layout = layoutFrame(settings.format, this.size, settings.overlays);
    this.frames = frameCount(settings.durationSec, settings.fps);
    this.sampleRate = opts.sampleRate ?? 48000;
    this.layers = project.layers.slice(0, MAX_LAYERS);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size.width;
    this.canvas.height = this.size.height;
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.renderer = this.newRenderer();
    this.layers.forEach((l, i) => engine.setLayer(i, { color: l.color, intensity: l.intensity, persistence: l.persistence, glow: l.glow, visible: l.visible }));
    for (let i = this.layers.length; i < engine.layerCount; i++) engine.setLayer(i, { color: '#000000', intensity: 0, persistence: 0, glow: 0, visible: false });
  }

  static async create(project: Project, settings: VideoSettings, opts: ComposerOptions = {}): Promise<VideoComposer> {
    const size = formatSize(settings.format, opts.shortSide ?? settings.resolution);
    const side = Math.max(2, Math.round(layoutFrame(settings.format, size, settings.overlays).scope.w));
    const scopeCanvas = document.createElement('canvas');
    scopeCanvas.width = side;
    scopeCanvas.height = side;
    const fps = settings.fps;
    // Up to sr/fps samples per frame per layer.
    const maxSegments = Math.ceil((opts.sampleRate ?? 48000) / fps) + 8;
    const engine = await ScopeEngine.create(scopeCanvas, { maxLayers: MAX_LAYERS, maxSegments, forceWebGL: opts.forceWebGL ?? false });
    engine.setQuality(TIERS.high);
    engine.resize(side, side, 1);
    // Keep the beam's visual weight the same as a ~480 px live scope at any export size.
    engine.setBeamScale(Math.max(1, side / 480));
    return new VideoComposer(engine, scopeCanvas, project, settings, opts);
  }

  private newRenderer(): FrameRenderer {
    const track = this.sampleRate === TRACK_SAMPLE_RATE ? getTrack() : null;
    const start = Math.round(useTrack.getState().exportStartSec * this.sampleRate);
    const follow = track ? { left: track.left, right: track.right, startSample: start, levelsAt: (sec: number) => levelsFor(track, this.layers, sec) } : undefined;
    // Video time 0 is the export start in the track (else the start of the song); the story runs on song time.
    const layersAt = storyLayersFn(this.project, track ? start / this.sampleRate : 0);
    return new FrameRenderer(this.layers, { sampleRate: this.sampleRate, fps: this.settings.fps, bpm: this.project.bpm, follow, scope: this.project.signal === 'scope', scopeGain: SCOPE_VIDEO_LEVEL, ...(layersAt ? { layersAt } : {}) });
  }

  /** True once every frame has been drawn (the preview rewinds then). */
  get done(): boolean {
    return this.next >= this.frames;
  }

  get backend(): string {
    return this.engine.backend;
  }

  /** Restart from frame 0 (the preview loops). */
  rewind(): void {
    this.renderer = this.newRenderer();
    this.history.fill(0);
    this.bands.fill(0);
    this.peaks.fill(0);
    this.next = 0;
  }

  /** Render the next frame onto `canvas` and return its audio. */
  step(): { index: number; audio: RenderedFrame } {
    const i = this.next++;
    const f = this.renderer.renderFrame(i);
    if (f.layers !== this.layers) this.applyLook(f.layers);
    for (let li = 0; li < this.layers.length; li++) this.engine.pushSamples(li, f.xyz[li]!, f.frames);
    this.engine.render(1 / this.settings.fps);
    this.pushHistory(f);
    this.draw(i / this.settings.fps);
    return { index: i, audio: f };
  }

  /** Story Mode: each layer's look on this frame. */
  private applyLook(layers: readonly Layer[]): void {
    layers.forEach((l, i) => this.engine.setLayer(i, { color: l.color, intensity: l.intensity, persistence: l.persistence, glow: l.glow, visible: l.visible }));
    this.shownLayers = layers;
  }

  private pushHistory(f: RenderedFrame): void {
    const n = Math.min(f.frames, HISTORY);
    this.history.copyWithin(0, n);
    for (let k = 0; k < n; k++) this.history[HISTORY - n + k] = (f.left[f.frames - n + k]! + f.right[f.frames - n + k]!) * 0.5;
    if (!this.settings.overlays.spectrum) return;
    const raw = spectrumBands(this.history, this.sampleRate, BANDS);
    for (let b = 0; b < BANDS; b++) {
      // Fast attack, slower release: smooth and never strobing.
      const cur = this.bands[b]!;
      this.bands[b] = raw[b]! > cur ? cur + (raw[b]! - cur) * 0.6 : cur + (raw[b]! - cur) * 0.15;
      this.peaks[b] = Math.max(this.bands[b]!, this.peaks[b]! - 0.012);
    }
  }

  private draw(t: number): void {
    const { ctx, layout: L, settings: s } = this;
    const info: FrameInfo = { t, duration: s.durationSec, bpm: this.project.bpm, key: this.project.key };
    drawBackground(ctx, this.size.width, this.size.height);
    drawGraticule(ctx, L.scope);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.scopeCanvas, L.scope.x, L.scope.y, L.scope.w, L.scope.h);
    ctx.restore();
    drawScopeFrame(ctx, L.scope);
    if (L.title) drawTitle(ctx, L.title, s.title || this.project.name, s.artist, info);
    if (L.legend) drawLegend(ctx, L.legend, this.shownLayers.length ? this.shownLayers : this.layers);
    const track = this.sampleRate === TRACK_SAMPLE_RATE ? getTrack() : null;
    if (L.noteRoll && track) {
      const start = useTrack.getState().exportStartSec;
      drawTrackLanes(ctx, L.noteRoll, this.layers, info, (sec) => levelsFor(track, this.layers, start + sec));
    } else if (L.noteRoll) {
      // A gentle swell on each beat (well under the 3 flashes/s limit: it never goes dark).
      const beat = (t * this.project.bpm) / 60;
      const pulse = 0.8 + 0.2 * Math.exp(-(beat - Math.floor(beat)) * 5);
      drawNoteRoll(ctx, L.noteRoll, this.layers, info, this.layers.map(() => pulse));
    }
    if (L.spectrum) drawSpectrum(ctx, L.spectrum, this.bands, this.peaks);
    if (L.progress) drawProgress(ctx, L.progress, info);
  }

  dispose(): void {
    this.engine.dispose();
  }
}
