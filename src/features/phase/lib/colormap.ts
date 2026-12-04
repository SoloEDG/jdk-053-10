// Color maps and canvas painting for the phase workbench.

export const PHASE_PALETTE: ReadonlyArray<[number, number, number]> = [
  [10, 8, 40],
  [30, 60, 150],
  [50, 130, 210],
  [90, 200, 190],
  [220, 230, 130],
  [245, 160, 60],
  [200, 50, 40],
  [90, 10, 30],
];

export const DOMAIN_PALETTE: ReadonlyArray<[number, number, number]> = [
  [120, 200, 255],
  [255, 180, 90],
  [170, 255, 170],
  [255, 140, 200],
  [200, 170, 255],
  [255, 240, 120],
  [120, 255, 220],
  [255, 120, 120],
  [150, 150, 255],
  [180, 255, 120],
  [255, 200, 150],
  [140, 230, 255],
];

export function samplePalette(t: number, palette: ReadonlyArray<[number, number, number]>, out: [number, number, number]): void {
  const clamped = Math.max(0, Math.min(1, t));
  const f = clamped * (palette.length - 1);
  const i = Math.min(palette.length - 2, Math.floor(f));
  const u = f - i;
  const a = palette[i];
  const b = palette[i + 1];
  out[0] = a[0] + (b[0] - a[0]) * u;
  out[1] = a[1] + (b[1] - a[1]) * u;
  out[2] = a[2] + (b[2] - a[2]) * u;
}

/** Paint a phase field into RGBA bytes using percentile-ish bounds. */
export function paintPhase(phase: Float32Array, lo: number, hi: number, target?: Uint8ClampedArray): Uint8ClampedArray {
  const pixels = target ?? new Uint8ClampedArray(phase.length * 4);
  const span = hi - lo || 1;
  const rgb: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < phase.length; i++) {
    samplePalette((phase[i] - lo) / span, PHASE_PALETTE, rgb);
    pixels[i * 4] = rgb[0];
    pixels[i * 4 + 1] = rgb[1];
    pixels[i * 4 + 2] = rgb[2];
    pixels[i * 4 + 3] = 255;
  }
  return pixels;
}

/** Paint grayscale intensity (DN, 0..255) into RGBA. */
export function paintGray(field: ArrayLike<number>, target?: Uint8ClampedArray): Uint8ClampedArray {
  const pixels = target ?? new Uint8ClampedArray(field.length * 4);
  for (let i = 0; i < field.length; i++) {
    const v = Math.max(0, Math.min(255, field[i]));
    pixels[i * 4] = v;
    pixels[i * 4 + 1] = v;
    pixels[i * 4 + 2] = v;
    pixels[i * 4 + 3] = 255;
  }
  return pixels;
}

/** Paint comparable-domain labels; label -1 / barrier pixels stay near-black. */
export function paintDomains(labels: Int32Array, intensity: Float32Array, tauDn: number, target?: Uint8ClampedArray): Uint8ClampedArray {
  const pixels = target ?? new Uint8ClampedArray(labels.length * 4);
  for (let i = 0; i < labels.length; i++) {
    const id = labels[i];
    if (id < 0) {
      // Barrier: dark neutral with a faint blue tint proportional to intensity.
      const v = Math.max(0, Math.min(255, intensity[i] * 0.35));
      pixels[i * 4] = v * 0.55;
      pixels[i * 4 + 1] = v * 0.65;
      pixels[i * 4 + 2] = v * 0.85 + 6;
    } else {
      const c = DOMAIN_PALETTE[id % DOMAIN_PALETTE.length];
      pixels[i * 4] = c[0];
      pixels[i * 4 + 1] = c[1];
      pixels[i * 4 + 2] = c[2];
    }
    pixels[i * 4 + 3] = 255;
  }
  void tauDn;
  return pixels;
}

/** Paint a signed difference field with a diverging red/blue map around zero. */
export function paintDifference(diff: Float32Array, scale: number, target?: Uint8ClampedArray): Uint8ClampedArray {
  const pixels = target ?? new Uint8ClampedArray(diff.length * 4);
  const s = scale || 1;
  for (let i = 0; i < diff.length; i++) {
    const t = Math.max(-1, Math.min(1, diff[i] / s));
    if (t >= 0) {
      pixels[i * 4] = 20 + 235 * t;
      pixels[i * 4 + 1] = 24 + 60 * (1 - t);
      pixels[i * 4 + 2] = 30 + 30 * (1 - t);
    } else {
      const u = -t;
      pixels[i * 4] = 20 + 20 * (1 - u);
      pixels[i * 4 + 1] = 24 + 110 * (1 - u);
      pixels[i * 4 + 2] = 30 + 225 * u;
    }
    pixels[i * 4 + 3] = 255;
  }
  return pixels;
}

/** Blend a phase colour map over an original grayscale/colour base. */
export function paintComposite(
  base: Uint8ClampedArray,
  phase: Float32Array,
  lo: number,
  hi: number,
  alpha: number,
  target?: Uint8ClampedArray,
): Uint8ClampedArray {
  const pixels = target ?? new Uint8ClampedArray(base.length);
  const span = hi - lo || 1;
  const rgb: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < phase.length; i++) {
    samplePalette((phase[i] - lo) / span, PHASE_PALETTE, rgb);
    const o = i * 4;
    pixels[o] = base[o] * (1 - alpha) + rgb[0] * alpha;
    pixels[o + 1] = base[o + 1] * (1 - alpha) + rgb[1] * alpha;
    pixels[o + 2] = base[o + 2] * (1 - alpha) + rgb[2] * alpha;
    pixels[o + 3] = 255;
  }
  return pixels;
}

/** Build an ImageData from a packed RGBA buffer (copies into a typed ArrayBuffer). */
export function toImageData(pixels: Uint8ClampedArray, width: number, height: number): ImageData {
  const image = new ImageData(width, height);
  image.data.set(pixels);
  return image;
}
