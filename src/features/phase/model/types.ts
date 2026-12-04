import type { Point } from '../../../shared/document';

export type { Point };

export type ChannelKind = 'luma' | 'r' | 'g' | 'b';
export type ViewMode = 'composite' | 'phase' | 'domains' | 'verify';
export type VerdictKind = 'comparable' | 'pending' | 'blocked';

/** Acquisition + decision parameters entered by the operator. */
export interface PhaseConfig {
  /** Axial step from focus to the pre/post planes, micrometres. */
  dzUm: number;
  /** Axial position of the reserved check (held-out) photo, micrometres. */
  zCheckUm: number;
  /** Real length of one pixel, micrometres per pixel. */
  pitchUm: number;
  /** Illumination wavelength, nanometres. */
  wavelengthNm: number;
  /** Reading error bound on an 8-bit intensity sample, gray levels (DN). */
  errorDn: number;
  /** Opacity decision threshold as a fraction of the robust illumination level. */
  opacityFraction: number;
  /** Intensity channel used as the linear intensity field. */
  channel: ChannelKind;
  /** Linearise sRGB-encoded readings before the TIE. */
  linearize: boolean;
  /** Remove the unobservable affine phase tilt after the solve. */
  detrend: boolean;
  /** Align the replacement/check frame by a small translation search. */
  alignCheck: boolean;
  /** Assigned frame ids. */
  preId: string | null;
  inId: string | null;
  postId: string | null;
  checkId: string | null;
}

export const defaultPhaseConfig: PhaseConfig = {
  dzUm: 20,
  zCheckUm: 40,
  pitchUm: 0.5,
  wavelengthNm: 550,
  errorDn: 4,
  opacityFraction: 0.55,
  channel: 'luma',
  linearize: false,
  detrend: true,
  alignCheck: true,
  preId: null,
  inId: null,
  postId: null,
  checkId: null,
};

export interface DomainStat {
  id: number;
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Phase statistics inside the domain after gauge handling. */
  phaseMedian: number;
  phaseMin: number;
  phaseMax: number;
  reliefRad: number;
  reliefNm: number;
}

export interface PairEvaluation {
  verdict: VerdictKind;
  a: Point;
  b: Point;
  /** Widest-path bottleneck intensity (DN) of the best light route. */
  bottleneck: number;
  /** Error-bounded bottleneck interval [b - eps, b + eps]. */
  boundLow: number;
  boundHigh: number;
  tauDn: number;
  epsDn: number;
  /** Best route as pixel coordinates (for drawing). */
  path: Point[];
  pathLength: number;
  bottleneckPoint: Point;
  /** Phase difference a->b when the pair is provably comparable. */
  deltaPhaseRad: number | null;
  deltaOpdNm: number | null;
  /** Per-domain provable relief at each endpoint. */
  domainA?: DomainRelief;
  domainB?: DomainRelief;
}

export interface DomainRelief {
  domainId: number;
  phaseAtPoint: number;
  median: number;
  reliefRad: number;
  reliefNm: number;
  spanRad: number;
  spanNm: number;
}

export interface ConnectionCandidate {
  id: string;
  kind: 'line' | 'slit' | 'crossing';
  verdict: VerdictKind;
  a: Point;
  b: Point;
  segmentPixels: number;
  barrierMinDn: number;
  barrierMeanDn: number;
  bottleneck: number;
  tauDn: number;
  epsDn: number;
  evaluation: PairEvaluation;
}

export interface VerifyMetrics {
  width: number;
  height: number;
  checkName: string;
  zCheckUm: number;
  shiftX: number;
  shiftY: number;
  rmseDn: number;
  corr: number;
  calibratedRmseDn: number;
  calibratedCorr: number;
  gain: number;
  offsetDn: number;
  fitResidualRmsDn: number;
  tier: 'good' | 'partial' | 'poor';
  /** Prediction and actual fields on the reconstruction grid (DN). */
  predicted: Float32Array;
  actual: Float32Array;
  difference: Float32Array;
}

export interface PhaseResult {
  revision: number;
  width: number;
  height: number;
  phase: Float32Array;
  phaseLo: number;
  phaseHi: number;
  opdLoNm: number;
  opdHiNm: number;
  /** In-focus linear intensity field on the grid (DN), used for pair queries. */
  intensity: Float32Array;
  tauDn: number;
  epsDn: number;
  iBlack: number;
  iIllum: number;
  labelsRob: Int32Array;
  domains: DomainStat[];
  suggestions: ConnectionCandidate[];
  scenarios: { line: ConnectionCandidate | null; slit: ConnectionCandidate | null; same: { a: Point; b: Point } | null };
  unresolved: ConnectionCandidate[];
  verify: VerifyMetrics | null;
  derivativeRms: number;
  fitResidualRmsDn: number;
  elapsedMs: number;
  roleNames: { pre: string; in: string; post: string; check: string | null };
  warnings: string[];
}

export type WorkerOutcome =
  | ({ type: 'result' } & PhaseResult)
  | { type: 'error'; revision: number; message: string };
