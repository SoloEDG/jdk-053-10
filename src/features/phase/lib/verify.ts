import { coverResample, shiftMad } from './intensity';
import { fieldMetrics } from './tie';
import type { VerifyMetrics } from '../model/types';

/**
 * Linear-TIE forward prediction of the reserved defocus photo:
 *   I_pred(z) = I_focus + z * dI/dz
 * (the same linear transport relation inverted for the phase).
 * The replacement/check frame is resampled to the reconstruction grid,
 * optionally translation-aligned, then scored against the prediction.
 */
export function verifyCheck(params: {
  predictedBase: Float32Array; // I_focus + z*g already computed on grid
  checkField: Float32Array; // intensity field at the check frame's native size
  checkWidth: number;
  checkHeight: number;
  checkName: string;
  gridWidth: number;
  gridHeight: number;
  zCheckUm: number;
  epsDn: number;
  fitResidualRmsDn: number;
  align: boolean;
}): VerifyMetrics {
  const {
    predictedBase,
    checkField,
    checkWidth,
    checkHeight,
    checkName,
    gridWidth: w,
    gridHeight: h,
    zCheckUm,
    epsDn,
    fitResidualRmsDn,
    align,
  } = params;

  // Resample the check field to the reconstruction grid (cover geometry).
  let actual = coverResample(checkField, checkWidth, checkHeight, w, h);
  let predicted = predictedBase.slice();

  let shiftX = 0;
  let shiftY = 0;
  if (align) {
    let bestMad = Infinity;
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const mad = shiftMad(predicted, actual, w, h, dx, dy);
        if (mad < bestMad) {
          bestMad = mad;
          shiftX = dx;
          shiftY = dy;
        }
      }
    }
    if (shiftX !== 0 || shiftY !== 0) {
      // Shift the actual field onto the prediction grid by the found offset.
      const shifted = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        const sy = y - shiftY;
        for (let x = 0; x < w; x++) {
          const sx = x - shiftX;
          if (sx >= 0 && sx < w && sy >= 0 && sy < h) shifted[y * w + x] = actual[sy * w + sx];
          else shifted[y * w + x] = predicted[y * w + x];
        }
      }
      actual = shifted;
    }
  }

  const m = fieldMetrics(predicted, actual);
  const difference = new Float32Array(w * h);
  let diffScale = 0;
  for (let i = 0; i < w * h; i++) {
    difference[i] = predicted[i] - actual[i];
    if (Math.abs(difference[i]) > diffScale) diffScale = Math.abs(difference[i]);
  }

  // Honest three-tier verdict against the acquisition uncertainty and the
  // linear-model mismatch measured on the three reconstruction planes. The
  // held-out plane sits at twice the step, so the trio residual is leveraged.
  const tolerance = 2 * fitResidualRmsDn + epsDn;
  let tier: VerifyMetrics['tier'];
  if (m.corr >= 0.8 && m.calibratedRmse <= tolerance) tier = 'good';
  else if (m.corr >= 0.55 || m.calibratedRmse <= tolerance * 2.2) tier = 'partial';
  else tier = 'poor';

  return {
    width: w,
    height: h,
    checkName,
    zCheckUm,
    shiftX,
    shiftY,
    rmseDn: m.rmse,
    corr: m.corr,
    calibratedRmseDn: m.calibratedRmse,
    calibratedCorr: m.calibratedCorr,
    gain: m.gain,
    offsetDn: m.offset,
    fitResidualRmsDn,
    tier,
    predicted,
    actual,
    difference,
  };
}
