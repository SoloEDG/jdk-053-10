import { percentile, removeAffinePlane, solveNeumannPoisson } from './fft';

export interface DerivativeField {
  /** Axial intensity derivative dI/dz in DN per micrometre. */
  g: Float32Array;
  /** RMS residual of the per-pixel linear fit across the three planes (DN). */
  fitResidualRms: number;
  /** RMS magnitude of the derivative field. */
  derivativeRms: number;
}

/**
 * Linear least-squares fit of I(z) = a + g*z over the three assigned planes.
 * For symmetric z = (-dz, 0, +dz) the slope is exactly (I_post - I_pre)/(2 dz),
 * i.e. the linear (central-difference) TIE derivative.
 */
export function derivativeFromTriple(
  pre: Float32Array,
  focus: Float32Array,
  post: Float32Array,
  zPre: number,
  zFocus: number,
  zPost: number,
): DerivativeField {
  const n = pre.length;
  const z = [zPre, zFocus, zPost];
  const zMean = (zPre + zFocus + zPost) / 3;
  const szz = z.reduce((s, zi) => s + (zi - zMean) ** 2, 0) || 1;
  const g = new Float32Array(n);
  let residualSq = 0;
  let gSq = 0;
  for (let i = 0; i < n; i++) {
    const values = [pre[i], focus[i], post[i]];
    const iMean = (values[0] + values[1] + values[2]) / 3;
    let slope = 0;
    for (let k = 0; k < 3; k++) slope += (z[k] - zMean) * (values[k] - iMean);
    slope /= szz;
    g[i] = slope;
    gSq += slope * slope;
    let intercept = iMean - slope * zMean;
    for (let k = 0; k < 3; k++) {
      const fit = intercept + slope * z[k];
      const e = values[k] - fit;
      residualSq += e * e;
    }
  }
  return {
    g,
    fitResidualRms: Math.sqrt(residualSq / (3 * n)),
    derivativeRms: Math.sqrt(gSq / n),
  };
}

export interface PhaseSolveOptions {
  width: number;
  height: number;
  pitchUm: number;
  wavelengthNm: number;
  /** Reference intensity (DN) for the weak-phase constant-I TIE linearisation. */
  iRef: number;
  detrend: boolean;
}

/**
 * Linear-intensity TIE reconstruction:
 *   (1/p^2) div_perp(I_ref grad phi) = -k dI/dz,  k = 2pi/lambda
 * with the weak-contrast approximation I_ref constant, giving the Neumann
 * Poisson equation  L_pixel phi = -k p^2 g / I_ref.
 * Returns the projected phase in radians (and percentile display bounds).
 */
export function reconstructPhase(g: Float32Array, options: PhaseSolveOptions): {
  phase: Float32Array;
  lo: number;
  hi: number;
  rawRange: [number, number];
} {
  const { width, height, pitchUm, wavelengthNm, iRef, detrend } = options;
  const lambdaUm = wavelengthNm / 1000;
  const k = (2 * Math.PI) / lambdaUm;
  const rhs = new Float64Array(g.length);
  const denom = iRef > 1e-6 ? iRef : 128;
  for (let i = 0; i < g.length; i++) {
    rhs[i] = (-k * pitchUm * pitchUm * g[i]) / denom;
  }
  let phase64 = solveNeumannPoisson(rhs, width, height);
  if (detrend) phase64 = removeAffinePlane(phase64, width, height);

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < phase64.length; i++) {
    const v = phase64[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const lo = percentile(phase64, 0.02);
  const hi = percentile(phase64, 0.98);
  const phase = new Float32Array(phase64.length);
  for (let i = 0; i < phase64.length; i++) phase[i] = phase64[i];
  return { phase, lo, hi, rawRange: [min, max] };
}

/** Convert radians of projected phase to optical-path difference in nm. */
export function phaseToOpdNm(phaseRad: number, wavelengthNm: number): number {
  return (phaseRad * wavelengthNm) / (2 * Math.PI);
}

export interface FieldMetrics {
  rmse: number;
  corr: number;
  calibratedRmse: number;
  calibratedCorr: number;
  gain: number;
  offset: number;
}

export function fieldMetrics(pred: Float32Array | Float64Array, actual: Float32Array | Float64Array): FieldMetrics {
  const n = pred.length;
  let mp = 0;
  let ma = 0;
  for (let i = 0; i < n; i++) {
    mp += pred[i];
    ma += actual[i];
  }
  mp /= n;
  ma /= n;
  let cp = 0;
  let ca = 0;
  let cpa = 0;
  let sqErr = 0;
  for (let i = 0; i < n; i++) {
    const dp = pred[i] - mp;
    const da = actual[i] - ma;
    cp += dp * dp;
    ca += da * da;
    cpa += dp * da;
    sqErr += (pred[i] - actual[i]) ** 2;
  }
  const corr = cpa / Math.sqrt(cp * ca || 1);
  const gain = cpa / (cp || 1);
  const offset = ma - gain * mp;
  let calSq = 0;
  for (let i = 0; i < n; i++) {
    const e = gain * pred[i] + offset - actual[i];
    calSq += e * e;
  }
  return {
    rmse: Math.sqrt(sqErr / n),
    corr,
    calibratedRmse: Math.sqrt(calSq / n),
    calibratedCorr: corr,
    gain,
    offset,
  };
}
