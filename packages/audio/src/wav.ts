/** WAV encode/decode for scope-correct export: no dithering, limiting or normalisation. */
export type WavFormat = 'pcm16' | 'pcm24' | 'float32';

export interface WavInput {
  readonly channels: readonly Float32Array[];
  readonly sampleRate: number;
  readonly format: WavFormat;
}

export interface WavData {
  readonly channels: Float32Array[];
  readonly sampleRate: number;
}

const BITS: Record<WavFormat, number> = { pcm16: 16, pcm24: 24, float32: 32 };
// KSDATAFORMAT_SUBTYPE_{PCM,IEEE_FLOAT} GUID tail.
const GUID_TAIL = [0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71];

export function encodeWav({ channels, sampleRate, format }: WavInput): Uint8Array {
  if (channels.length < 1 || channels.length > 32) throw new RangeError(`need 1..32 channels, received ${channels.length}`);
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 384000) {
    throw new RangeError(`sampleRate must be an integer 8000..384000, received ${sampleRate}`);
  }
  const frames = channels[0]!.length;
  if (channels.some((c) => c.length !== frames)) throw new RangeError('all channels must have the same length');
  const bits = BITS[format];
  const bytesPer = bits / 8;
  const blockAlign = bytesPer * channels.length;
  const extensible = channels.length > 2 || bits > 16;
  const fmtSize = extensible ? 40 : 16;
  const dataSize = frames * blockAlign;
  const buf = new ArrayBuffer(12 + 8 + fmtSize + 8 + dataSize);
  const v = new DataView(buf);
  const ascii = (o: number, s: string): void => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  v.setUint32(4, buf.byteLength - 8, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  v.setUint32(16, fmtSize, true);
  const tag = format === 'float32' ? 3 : 1;
  v.setUint16(20, extensible ? 0xfffe : tag, true);
  v.setUint16(22, channels.length, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * blockAlign, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bits, true);
  let o = 36;
  if (extensible) {
    v.setUint16(36, 22, true);
    v.setUint16(38, bits, true);
    v.setUint32(40, 0, true); // channel mask: unspecified (each pair = one XY layer)
    v.setUint16(44, tag, true);
    GUID_TAIL.forEach((b, i) => v.setUint8(46 + i, b));
    o = 60;
  }
  ascii(o, 'data');
  v.setUint32(o + 4, dataSize, true);
  o += 8;
  for (let i = 0; i < frames; i++) {
    for (const ch of channels) {
      const s = Math.max(-1, Math.min(1, ch[i]!));
      if (format === 'float32') v.setFloat32(o, s, true);
      else if (format === 'pcm16') v.setInt16(o, Math.round(s < 0 ? s * 32768 : s * 32767), true);
      else {
        const n = Math.round(s < 0 ? s * 8388608 : s * 8388607);
        v.setUint8(o, n & 255);
        v.setUint8(o + 1, (n >> 8) & 255);
        v.setUint8(o + 2, (n >> 16) & 255);
      }
      o += bytesPer;
    }
  }
  return new Uint8Array(buf);
}

export function decodeWav(bytes: Uint8Array): WavData {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag4 = (o: number): string => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (bytes.byteLength < 44 || tag4(0) !== 'RIFF' || tag4(8) !== 'WAVE') throw new Error('not a RIFF/WAVE file');
  let o = 12;
  let fmt: { tag: number; channels: number; sampleRate: number; bits: number } | null = null;
  while (o + 8 <= bytes.byteLength) {
    const id = tag4(o);
    const size = v.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ') {
      let tag = v.getUint16(body, true);
      if (tag === 0xfffe) tag = v.getUint16(body + 24, true);
      fmt = { tag, channels: v.getUint16(body + 2, true), sampleRate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
    } else if (id === 'data') {
      if (!fmt) throw new Error('data chunk before fmt chunk');
      const { tag, channels: nc, bits, sampleRate } = fmt;
      if (!((tag === 1 && (bits === 16 || bits === 24)) || (tag === 3 && bits === 32))) {
        throw new Error(`unsupported WAV encoding tag=${tag} bits=${bits}`);
      }
      const bytesPer = bits / 8;
      const frames = Math.floor(Math.min(size, bytes.byteLength - body) / (bytesPer * nc));
      const channels = Array.from({ length: nc }, () => new Float32Array(frames));
      let p = body;
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < nc; c++) {
          let s: number;
          if (tag === 3) s = v.getFloat32(p, true);
          else if (bits === 16) {
            const n = v.getInt16(p, true);
            s = n < 0 ? n / 32768 : n / 32767;
          } else {
            const n = (v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16));
            s = n < 0 ? n / 8388608 : n / 8388607;
          }
          channels[c]![i] = s;
          p += bytesPer;
        }
      }
      return { channels, sampleRate };
    }
    o = body + size + (size & 1);
  }
  throw new Error('no data chunk');
}
