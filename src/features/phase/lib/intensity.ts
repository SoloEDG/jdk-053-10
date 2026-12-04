import type { ChannelKind } from '../model/types';

/** Extract one intensity channel (0..255 DN) from decoded RGBA pixels. */
export function extractIntensity(
  pixels: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  channel: ChannelKind,
  linearize: boolean,
): Float32Array {
  const out = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = pixels[i * 4];
    const g = pixels[i * 4 + 1];
    const b = pixels[i * 4 + 2];
    let v: number;
    switch (channel) {
      case 'r': v = r; break;
      case 'g': v = g; break;
      case 'b': v = b; break;
      default: v = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    if (linearize) {
      const c = v / 255;
      v = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      v *= 255;
    }
    out[i] = v;
  }
  return out;
}

/** Bilinear cover-resample of a field to a target grid (centre-crop then stretch). */
export function coverResample(
  src: Float32Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Float32Array {
  if (sw === dw && sh === dh) return src.slice();
  const scale = Math.max(dw / sw, dh / sh);
  const cropW = dw / scale;
  const cropH = dh / scale;
  const x0 = (sw - cropW) / 2;
  const y0 = (sh - cropH) / 2;
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const sy = y0 + ((y + 0.5) / dh) * cropH;
    const y0i = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
    const y1i = Math.max(0, Math.min(sh - 1, y0i + 1));
    const fy = Math.max(0, Math.min(1, sy - y0i));
    for (let x = 0; x < dw; x++) {
      const sx = x0 + ((x + 0.5) / dw) * cropW;
      const x0i = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
      const x1i = Math.max(0, Math.min(sw - 1, x0i + 1));
      const fx = Math.max(0, Math.min(1, sx - x0i));
      const v00 = src[y0i * sw + x0i];
      const v10 = src[y0i * sw + x1i];
      const v01 = src[y1i * sw + x0i];
      const v11 = src[y1i * sw + x1i];
      const top = v00 + (v10 - v00) * fx;
      const bottom = v01 + (v11 - v01) * fx;
      out[y * dw + x] = top + (bottom - top) * fy;
    }
  }
  return out;
}

/** Sample a frame's intensity at a grid point, mapping through cover geometry. */
export function sampleFrameAt(
  pixels: Uint8ClampedArray | Uint8Array,
  fw: number,
  fh: number,
  channel: ChannelKind,
  linearize: boolean,
  gx: number,
  gy: number,
  gw: number,
  gh: number,
): number | null {
  // Map reconstruction-grid coordinates into the frame's cover crop.
  const scale = Math.max(gw / fw, gh / fh);
  const cropW = gw / scale;
  const cropH = gh / scale;
  const x0 = (fw - cropW) / 2;
  const y0 = (fh - cropH) / 2;
  const fx = x0 + ((gx + 0.5) / gw) * cropW;
  const fy = y0 + ((gy + 0.5) / gh) * cropH;
  const x = Math.max(0, Math.min(fw - 1, Math.round(fx)));
  const y = Math.max(0, Math.min(fh - 1, Math.round(fy)));
  const i = (y * fw + x) * 4;
  if (channel === 'r') return pixels[i];
  if (channel === 'g') return pixels[i + 1];
  if (channel === 'b') return pixels[i + 2];
  let v = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
  if (linearize) {
    const c = v / 255;
    v = (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)) * 255;
  }
  return v;
}

/** Mean absolute difference over overlapping region for integer shift search. */
export function shiftMad(pred: Float32Array, actual: Float32Array, w: number, h: number, dx: number, dy: number): number {
  let sum = 0;
  let count = 0;
  const xStart = Math.max(0, dx);
  const xEnd = Math.min(w, w + dx);
  const yStart = Math.max(0, dy);
  const yEnd = Math.min(h, h + dy);
  for (let y = yStart; y < yEnd; y++) {
    const ay = y - dy;
    for (let x = xStart; x < xEnd; x++) {
      const ax = x - dx;
      sum += Math.abs(pred[y * w + x] - actual[ay * w + ax]);
      count++;
    }
  }
  return count ? sum / count : Infinity;
}
