import {
  Color,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Float32BufferAttribute,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  NoBlending,
  OrthographicCamera,
  QuadMesh,
  RenderPipeline,
  RenderTarget,
  Scene,
  ACESFilmicToneMapping,
  WebGPURenderer,
  type Node,
} from 'three/webgpu';
import { float, texture, uniform, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { createBeamMaterial, type BeamUniforms } from './beam-material.js';
import { SEG_STRIDE, SegmentBuffer, decayFactor } from './segments.js';

export interface LayerVisual {
  readonly color: string;
  readonly intensity: number;
  /** Persistence time constant in seconds. */
  readonly persistence: number;
  readonly glow: number;
  readonly visible: boolean;
}

export interface EngineOptions {
  /** Max beam segments drawn per layer per frame. 48 kHz / 30 fps = 1600; default 4096. */
  readonly maxSegments?: number;
  /** Force the WebGL2 backend (for testing the fallback). */
  readonly forceWebGL?: boolean;
  /** Persistence buffer resolution scale, first knob to lower under load. Default 1. */
  readonly bufferScale?: number;
  readonly maxLayers?: number;
}

type Target = RenderTarget;

interface LayerSlot {
  readonly segments: SegmentBuffer;
  readonly geometry: InstancedBufferGeometry;
  readonly start: InstancedBufferAttribute;
  readonly end: InstancedBufferAttribute;
  readonly z: InstancedBufferAttribute;
  readonly beam: BeamUniforms;
  readonly scene: Scene;
  readonly decay: ReturnType<typeof makeDecay>;
  readonly decayQuad: QuadMesh;
  readonly prevTex: ReturnType<typeof texture>;
  readonly outTex: ReturnType<typeof texture>;
  targets: [Target, Target];
  visual: LayerVisual;
}

const makeDecay = () => uniform(0.9);

const quadCorners = (): Float32BufferAttribute =>
  new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 0, 1, 0], 3);

/**
 * Imperative oscilloscope renderer: one additive half-float accumulation buffer per layer
 * with exponential persistence, composited additively with bloom and tone mapping.
 */
export class ScopeEngine {
  private readonly layers: LayerSlot[] = [];
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, -1, 1);
  private readonly pipeline: RenderPipeline;
  
  private scale: number;
  private cssWidth = 1;
  private cssHeight = 1;
  private pixelRatio = 1;
  private pixelRatioCap = 2;
  private bloomOn = true;
  private beamScale = 1;
  private readonly composite: Node<'vec4'>;
  private readonly withBloom: Node<'vec4'>;
  private width = 1;
  private height = 1;

  private constructor(
    readonly renderer: WebGPURenderer,
    readonly backend: 'webgpu' | 'webgl2',
    private readonly opts: Required<EngineOptions>,
  ) {
    this.scale = opts.bufferScale;
    for (let i = 0; i < opts.maxLayers; i++) this.layers.push(this.createSlot());
    let sum: Node<'vec4'> = vec4(0, 0, 0, 1);
    for (const slot of this.layers) sum = sum.add(slot.outTex as unknown as Node<'vec4'>);
    const composite = vec4(sum.rgb, float(1));
    const glow = bloom(composite, 0.6, 0.4, 0.05);
    this.composite = composite;
    this.withBloom = composite.add(glow as unknown as Node<'vec4'>);
    this.pipeline = new RenderPipeline(renderer, this.withBloom);
  }

  static async create(canvas: HTMLCanvasElement, options: EngineOptions = {}): Promise<ScopeEngine> {
    const opts: Required<EngineOptions> = {
      maxSegments: options.maxSegments ?? 4096,
      forceWebGL: options.forceWebGL ?? false,
      bufferScale: options.bufferScale ?? 1,
      maxLayers: options.maxLayers ?? 4,
    };
    const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL: opts.forceWebGL, alpha: false });
    await renderer.init();
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.setClearColor(new Color(0x05070a), 1);
    renderer.autoClear = false;
    const isWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
    const engine = new ScopeEngine(renderer, isWebGPU ? 'webgpu' : 'webgl2', opts);
    engine.resize(canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height, 1);
    return engine;
  }

  private createSlot(): LayerSlot {
    const cap = this.opts.maxSegments;
    const segments = new SegmentBuffer(cap);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', quadCorners());
    const start = new InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    const end = new InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    const z = new InstancedBufferAttribute(new Float32Array(cap), 1);
    for (const attr of [start, end, z]) attr.setUsage(35048 /* DynamicDrawUsage */);
    geometry.setAttribute('segStart', start);
    geometry.setAttribute('segEnd', end);
    geometry.setAttribute('segZ', z);
    geometry.instanceCount = 0;
    const { material, uniforms } = createBeamMaterial();
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new Scene();
    scene.add(mesh);

    const targets: [Target, Target] = [this.makeTarget(), this.makeTarget()];
    const decay = makeDecay();
    const prevTex = texture(targets[0].texture);
    const decayMat = new MeshBasicNodeMaterial();
    decayMat.colorNode = vec4(prevTex.rgb.mul(decay), float(1));
    decayMat.blending = NoBlending;
    decayMat.depthTest = false;
    const decayQuad = new QuadMesh(decayMat);
    const outTex = texture(targets[1].texture);
    return {
      segments, geometry, start, end, z, beam: uniforms, scene, decay, decayQuad, prevTex, outTex, targets,
      visual: { color: '#39ff88', intensity: 1, persistence: 0.35, glow: 0.5, visible: false },
    };
  }

  private makeTarget(): Target {
    return new RenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  }

  get layerCount(): number {
    return this.layers.length;
  }

  setLayer(index: number, visual: LayerVisual): void {
    const slot = this.layers[index];
    if (!slot) return;
    slot.visual = visual;
    slot.beam.color.value.set(visual.color);
    slot.beam.intensity.value = visual.intensity;
  }

  /** Feed new XYZ frames (interleaved) for a layer; drawn on the next render(). */
  pushSamples(index: number, frames: Float32Array, n: number): void {
    this.layers[index]?.segments.push(frames, n);
  }

  /**
   * Apply a quality tier: device-pixel-ratio cap, persistence buffer scale and bloom.
   * Cheap to call; only resizes targets / swaps the composite when something changed.
   */
  setQuality(q: { pixelRatioCap: number; bufferScale: number; bloom: boolean }): void {
    const changedSize = q.pixelRatioCap !== this.pixelRatioCap || q.bufferScale !== this.scale;
    this.pixelRatioCap = Math.min(4, Math.max(0.5, q.pixelRatioCap));
    this.scale = Math.min(1, Math.max(0.25, q.bufferScale));
    if (q.bloom !== this.bloomOn) {
      this.bloomOn = q.bloom;
      this.pipeline.outputNode = q.bloom ? this.withBloom : this.composite;
      this.pipeline.needsUpdate = true;
    }
    if (changedSize) this.resize(this.cssWidth, this.cssHeight, this.pixelRatio);
  }

  /**
   * Widen the beam relative to the default (~0.6 buffer px). Large offline renders use this so
   * lines keep the same visual weight as the live view instead of thinning with resolution.
   */
  setBeamScale(scale: number): void {
    this.beamScale = Math.min(8, Math.max(0.25, scale));
  }

  get quality(): { pixelRatio: number; bufferScale: number; bloom: boolean } {
    return { pixelRatio: Math.min(this.pixelRatio, this.pixelRatioCap), bufferScale: this.scale, bloom: this.bloomOn };
  }

  resize(cssWidth: number, cssHeight: number, devicePixelRatio = globalThis.devicePixelRatio ?? 1): void {
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.pixelRatio = devicePixelRatio;
    const pixelRatio = Math.min(devicePixelRatio, this.pixelRatioCap);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(cssWidth, cssHeight, false);
    this.width = Math.max(1, Math.round(cssWidth * pixelRatio * this.scale));
    this.height = Math.max(1, Math.round(cssHeight * pixelRatio * this.scale));
    const aspect = cssWidth / Math.max(1, cssHeight);
    const sx = Math.max(1, aspect) * 1.08;
    const sy = Math.max(1, 1 / aspect) * 1.08;
    Object.assign(this.camera, { left: -sx, right: sx, top: sy, bottom: -sy });
    this.camera.updateProjectionMatrix();
    for (const slot of this.layers) for (const t of slot.targets) t.setSize(this.width, this.height);
  }

  /** Draw one frame. Returns the number of segments drawn across layers. */
  render(dtSec: number): number {
    const r = this.renderer;
    // ~0.6 buffer pixels: the narrowest beam the persistence buffer can hold without aliasing.
    const sigma = (1.2 * this.beamScale) / Math.min(this.width, this.height);
    let drawn = 0;
    for (const slot of this.layers) {
      const [prev, curr] = slot.targets;
      slot.decay.value = slot.visual.visible ? decayFactor(slot.visual.persistence, dtSec) : 0;
      slot.prevTex.value = prev.texture;
      r.setRenderTarget(curr);
      slot.decayQuad.render(r);
      const count = slot.visual.visible ? slot.segments.count : 0;
      if (count > 0) {
        this.upload(slot, count);
        slot.beam.sigma.value = sigma * (1 + slot.visual.glow);
        r.render(slot.scene, this.camera);
      }
      drawn += count;
      slot.segments.clear();
      slot.outTex.value = curr.texture;
      slot.targets = [curr, prev];
    }
    r.setRenderTarget(null);
    // Note: no r.clear() here. Clearing the canvas before RenderPipeline.render() on the
    // WebGL2 backend blanks the output (three r187); the composite covers every pixel anyway.
    this.pipeline.render();
    return drawn;
  }

  private upload(slot: LayerSlot, count: number): void {
    const d = slot.segments.data;
    const s = slot.start.array as Float32Array;
    const e = slot.end.array as Float32Array;
    const z = slot.z.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const o = i * SEG_STRIDE;
      s[i * 2] = d[o]!;
      s[i * 2 + 1] = d[o + 1]!;
      e[i * 2] = d[o + 2]!;
      e[i * 2 + 1] = d[o + 3]!;
      z[i] = d[o + 4]!;
    }
    for (const attr of [slot.start, slot.end, slot.z]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * attr.itemSize);
      attr.needsUpdate = true;
    }
    slot.geometry.instanceCount = count;
  }

  dispose(): void {
    for (const slot of this.layers) {
      slot.geometry.dispose();
      for (const t of slot.targets) t.dispose();
    }
    this.renderer.dispose();
  }
}
