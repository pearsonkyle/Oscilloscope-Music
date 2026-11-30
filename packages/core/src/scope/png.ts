/**
 * Minimal PNG writer (8-bit RGB) with its own DEFLATE: fixed Huffman codes and run-length
 * matches (distance 1). Scope pictures are mostly black, so runs compress them well, and
 * this keeps core free of DOM and Node dependencies. Written from RFC 1950/1951/2083.
 */
const CRC_TABLE = /* @__PURE__ */ (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];

class BitWriter {
  private readonly out: Uint8Array;
  private pos = 0;
  private acc = 0;
  private bits = 0;

  constructor(capacity: number) {
    this.out = new Uint8Array(capacity);
  }

  /** Append `n` bits, least significant first (extra bits, block header). */
  write(value: number, n: number): void {
    this.acc |= value << this.bits;
    this.bits += n;
    while (this.bits >= 8) {
      this.out[this.pos++] = this.acc & 255;
      this.acc >>>= 8;
      this.bits -= 8;
    }
  }

  /** Append a Huffman code of `n` bits, most significant first. */
  code(value: number, n: number): void {
    let rev = 0;
    for (let i = 0; i < n; i++) rev |= ((value >> i) & 1) << (n - 1 - i);
    this.write(rev, n);
  }

  /** Fixed-Huffman literal/length symbol. */
  symbol(s: number): void {
    if (s < 144) this.code(0x30 + s, 8);
    else if (s < 256) this.code(0x190 + (s - 144), 9);
    else if (s < 280) this.code(s - 256, 7);
    else this.code(0xc0 + (s - 280), 8);
  }

  finish(): Uint8Array {
    if (this.bits > 0) this.write(0, 8 - this.bits);
    return this.out.subarray(0, this.pos);
  }
}

/** zlib stream (RFC 1950) holding one fixed-Huffman block with run-length matches. */
export function deflateRle(data: Uint8Array): Uint8Array {
  // Worst case is 9 bits per literal.
  const w = new BitWriter(Math.ceil((data.length * 9) / 8) + 16);
  w.write(0x78, 8);
  w.write(0x01, 8);
  w.write(1, 1); // final block
  w.write(1, 2); // fixed Huffman
  let i = 0;
  while (i < data.length) {
    const b = data[i]!;
    w.symbol(b);
    i++;
    let run = 0;
    while (i + run < data.length && data[i + run] === b) run++;
    while (run >= 3) {
      const len = Math.min(258, run);
      let c = LEN_BASE.length - 1;
      while (LEN_BASE[c]! > len) c--;
      w.symbol(257 + c);
      if (LEN_EXTRA[c]! > 0) w.write(len - LEN_BASE[c]!, LEN_EXTRA[c]!);
      w.code(0, 5); // distance 1
      i += len;
      run -= len;
    }
  }
  w.symbol(256);
  const body = w.finish();
  const out = new Uint8Array(body.length + 4);
  out.set(body);
  new DataView(out.buffer).setUint32(body.length, adler32(data));
  return out;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  v.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

/** Encode tightly packed 8-bit RGB rows (top row first) as a PNG. */
export function encodePng(rgb: Uint8Array, width: number, height: number): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 4096) {
    throw new RangeError(`PNG size must be 1..4096, received ${width}x${height}`);
  }
  if (rgb.length !== width * height * 3) throw new RangeError(`expected ${width * height * 3} RGB bytes, received ${rgb.length}`);
  const stride = width * 3;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', ihdr), chunk('IDAT', deflateRle(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    s += B64[a >> 2]! + B64[((a & 3) << 4) | ((b ?? 0) >> 4)]! + (b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]!) + (c === undefined ? '=' : B64[c & 63]!);
    if (s.length >= 8192) {
      parts.push(s);
      s = '';
    }
  }
  parts.push(s);
  return parts.join('');
}
