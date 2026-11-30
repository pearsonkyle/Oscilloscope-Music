import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  type AudioCodec,
  type VideoCodec,
} from 'mediabunny';
import type { Project, VideoSettings } from '@phosphor/core';
import { VideoComposer } from './composer';

export interface ExportProgress {
  readonly frame: number;
  readonly frames: number;
  readonly elapsedMs: number;
}

export interface ExportResult {
  readonly blob: Blob;
  readonly filename: string;
  readonly mime: string;
  readonly videoCodec: VideoCodec;
  readonly audioCodec: AudioCodec | null;
  readonly width: number;
  readonly height: number;
  readonly seconds: number;
  readonly ms: number;
}

export class ExportUnsupportedError extends Error {}

/** Pick MP4 (H.264) when the browser can encode it, else WebM (VP9 / VP8). */
async function pickCodecs(width: number, height: number) {
  const video = await getFirstEncodableVideoCodec(['avc', 'vp9', 'vp8', 'av1'], { width, height });
  if (!video) throw new ExportUnsupportedError('This browser cannot encode video (WebCodecs). Try a recent Chrome, Edge or Safari.');
  const mp4 = video === 'avc' || video === 'av1';
  const audio = await getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus', 'vorbis']);
  return { video, audio, mp4 };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'phosphor';

/** Render and encode the whole video in the browser. Nothing is uploaded. */
export async function exportVideo(project: Project, settings: VideoSettings, onProgress: (p: ExportProgress) => void, signal?: AbortSignal): Promise<ExportResult> {
  if (typeof VideoEncoder === 'undefined') throw new ExportUnsupportedError('This browser has no WebCodecs VideoEncoder. Try a recent Chrome, Edge or Safari.');
  const t0 = performance.now();
  const composer = await VideoComposer.create(project, settings);
  try {
    const { width, height } = composer.size;
    const { video, audio, mp4 } = await pickCodecs(width, height);
    const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() });
    const videoSource = new CanvasSource(composer.canvas, { codec: video, quality: QUALITY_HIGH, keyFrameInterval: 2 });
    output.addVideoTrack(videoSource, { frameRate: settings.fps });
    const audioSource = audio ? new AudioSampleSource({ codec: audio, quality: QUALITY_HIGH }) : null;
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();
    const dt = 1 / settings.fps;
    for (let i = 0; i < composer.frames; i++) {
      if (signal?.aborted) {
        await output.cancel();
        throw new DOMException('Export cancelled', 'AbortError');
      }
      const { audio: a } = composer.step();
      await videoSource.add(i * dt, dt);
      if (audioSource) {
        const data = new Float32Array(a.frames * 2);
        data.set(a.left.subarray(0, a.frames), 0);
        data.set(a.right.subarray(0, a.frames), a.frames);
        const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: composer.sampleRate, timestamp: i * dt });
        await audioSource.add(sample);
        sample.close();
      }
      onProgress({ frame: i + 1, frames: composer.frames, elapsedMs: performance.now() - t0 });
    }
    await output.finalize();
    const buffer = (output.target as BufferTarget).buffer!;
    const mime = mp4 ? 'video/mp4' : 'video/webm';
    const name = `${slug(settings.title || project.name)}-${settings.format.replace('_', '-')}.${mp4 ? 'mp4' : 'webm'}`;
    return { blob: new Blob([buffer], { type: mime }), filename: name, mime, videoCodec: video, audioCodec: audio, width, height, seconds: composer.frames / settings.fps, ms: performance.now() - t0 };
  } finally {
    composer.dispose();
  }
}
