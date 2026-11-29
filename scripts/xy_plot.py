"""Independent XY scope check: plot a stereo WAV as X (left) vs Y (right).

Deliberately shares no code with PHOSPHOR: it reads the WAV with the standard library and
accumulates sample density like a phosphor screen.

Usage: python3 scripts/xy_plot.py input.wav output.png [seconds]
"""

from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np
from PIL import Image


def read_wav(path: Path, seconds: float) -> tuple[np.ndarray, np.ndarray, int]:
    with wave.open(str(path), "rb") as w:
        rate, width, channels = w.getframerate(), w.getsampwidth(), w.getnchannels()
        raw = w.readframes(int(rate * seconds))
    if width == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
        lo, mid, hi = (b[:, i].astype(np.int32) for i in range(3))
        ints = lo | (mid << 8) | (hi << 16)
        ints = np.where(ints >= 1 << 23, ints - (1 << 24), ints)
        data = ints / float(1 << 23)
    elif width == 2:
        data = np.frombuffer(raw, dtype="<i2") / 32768.0
    else:
        raise ValueError(f"unsupported sample width {width}")
    data = data.reshape(-1, channels)
    return data[:, 0], data[:, 1], rate


def plot(x: np.ndarray, y: np.ndarray, size: int = 512) -> Image.Image:
    px = np.clip(((x + 1) / 2 * (size - 1)).astype(int), 0, size - 1)
    py = np.clip(((1 - (y + 1) / 2) * (size - 1)).astype(int), 0, size - 1)
    acc = np.zeros((size, size), dtype=np.float64)
    np.add.at(acc, (py, px), 1.0)
    img = np.log1p(acc) / max(np.log1p(acc).max(), 1e-9)
    rgb = np.stack([img * 0.22, img, img * 0.53], axis=-1)
    return Image.fromarray((rgb * 255).astype(np.uint8))


def main() -> None:
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    seconds = float(sys.argv[3]) if len(sys.argv) > 3 else 0.5
    x, y, rate = read_wav(src, seconds)
    plot(x, y).save(dst)
    x_range = f"x∈[{x.min():.3f},{x.max():.3f}]"
    y_range = f"y∈[{y.min():.3f},{y.max():.3f}]"
    print(f"{src.name}: {len(x)} samples @ {rate} Hz, {x_range} {y_range} -> {dst}")


if __name__ == "__main__":
    main()
