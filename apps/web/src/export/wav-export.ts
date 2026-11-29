import { tableForShape, type Layer } from '@phosphor/core';
import { encodeWav, renderOffline } from '@phosphor/audio';

/** Scope-correct stereo WAV (L = X, R = Y) of one layer: 48 kHz / 24-bit, no processing. */
export function layerToWav(layer: Layer, seconds = 10, sampleRate = 48000): Blob {
  const { table } = tableForShape(layer.shape, sampleRate, layer.freqHz, 0);
  const { left, right } = renderOffline({ table, freqHz: layer.freqHz, sampleRate, seconds });
  return new Blob([encodeWav({ channels: [left, right], sampleRate, format: 'pcm24' }) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' });
}

/** 2N-channel WAV (one XY pair per layer) + layers.json colour manifest. */
export function layersToMultichannel(layers: readonly Layer[], seconds = 10, sampleRate = 48000): { wav: Blob; manifest: string } {
  const channels: Float32Array[] = [];
  for (const layer of layers) {
    const { table } = tableForShape(layer.shape, sampleRate, layer.freqHz, 0);
    const { left, right } = renderOffline({ table, freqHz: layer.freqHz, sampleRate, seconds });
    channels.push(left, right);
  }
  const manifest = JSON.stringify(
    { version: '0.1.0', sampleRate, layers: layers.map((l, i) => ({ id: l.id, name: l.name, color: l.color, channels: [2 * i, 2 * i + 1], zChannel: null })) },
    null,
    2,
  );
  return { wav: new Blob([encodeWav({ channels, sampleRate, format: 'float32' }) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }), manifest };
}

export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
