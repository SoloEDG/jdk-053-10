import type {
  ConnectionCandidate,
  DomainRelief,
  DomainStat,
  PairEvaluation,
  Point,
  VerdictKind,
} from '../model/types';

interface HeapEntry {
  node: number;
  key: number;
}

/** Binary max-heap for the widest-path Dijkstra. */
class MaxHeap {
  private entries: HeapEntry[] = [];
  get size(): number {
    return this.entries.length;
  }
  push(node: number, key: number): void {
    const e = this.entries;
    e.push({ node, key });
    let c = e.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (e[p].key >= e[c].key) break;
      [e[p], e[c]] = [e[c], e[p]];
      c = p;
    }
  }
  pop(): number {
    const e = this.entries;
    const top = e[0].node;
    const last = e.pop()!;
    if (e.length > 0) {
      e[0] = last;
      let p = 0;
      for (;;) {
        const l = 2 * p + 1;
        const r = l + 1;
        let b = p;
        if (l < e.length && e[l].key > e[b].key) b = l;
        if (r < e.length && e[r].key > e[b].key) b = r;
        if (b === p) break;
        [e[p], e[b]] = [e[b], e[p]];
        p = b;
      }
    }
    return top;
  }
}

export interface WidestPathResult {
  bottleneck: number;
  path: Point[];
  bottleneckPoint: Point;
}

/**
 * Widest (maximum-bottleneck) path between two pixels.
 * The bottleneck is the minimum intensity along the route; maximising it
 * answers "what is the brightest weak link of any light route between A/B".
 */
export function widestPath(
  intensity: Float32Array,
  width: number,
  height: number,
  a: Point,
  b: Point,
): WidestPathResult {
  const n = width * height;
  const start = a.y * width + a.x;
  const goal = b.y * width + b.x;
  if (start === goal) {
    return { bottleneck: intensity[start], path: [a], bottleneckPoint: a };
  }
  const best = new Float64Array(n).fill(-1);
  const prev = new Int32Array(n).fill(-2);
  const heap = new MaxHeap();
  best[start] = intensity[start];
  heap.push(start, intensity[start]);

  while (heap.size > 0) {
    const u = heap.pop();
    const bu = best[u];
    if (u === goal) break;
    const ux = u % width;
    const uy = (u / width) | 0;
    const neighbors = [
      ux > 0 ? u - 1 : -1,
      ux < width - 1 ? u + 1 : -1,
      uy > 0 ? u - width : -1,
      uy < height - 1 ? u + width : -1,
    ];
    for (const q of neighbors) {
      if (q < 0) continue;
      const candidate = Math.min(bu, intensity[q]);
      if (candidate > best[q] + 1e-9) {
        best[q] = candidate;
        prev[q] = u;
        heap.push(q, candidate);
      }
    }
  }

  if (best[goal] < 0) {
    return { bottleneck: -1, path: [], bottleneckPoint: a };
  }
  const indices: number[] = [];
  let cur = goal;
  let guard = 0;
  while (cur !== -2 && cur !== start && guard++ < n + 4) {
    indices.push(cur);
    cur = prev[cur];
  }
  indices.push(start);
  indices.reverse();
  const path: Point[] = indices.map(i => ({ x: i % width, y: (i / width) | 0 }));
  let bottleneckPoint = path[0];
  let bv = Infinity;
  for (const p of path) {
    const v = intensity[p.y * width + p.x];
    if (v < bv) {
      bv = v;
      bottleneckPoint = p;
    }
  }
  return { bottleneck: best[goal], path, bottleneckPoint };
}

/**
 * Three-state comparability verdict under a bounded reading error.
 *
 * tau  : opacity decision threshold (DN); below it a pixel is treated as
 *        part of a blocking line/slit.
 * eps  : reading-error bound (DN) on each intensity sample.
 *
 * The best route has bottleneck b; its true weakest link lies in
 * [b-eps, b+eps]. Therefore:
 *   b - eps >= tau           -> comparable (route proven at the pessimistic bound)
 *   b + eps <  tau           -> blocked    (no route even at the optimistic bound)
 *   otherwise                -> pending    (connection exists only at an error extreme)
 */
export function classifyVerdict(bottleneck: number, tauDn: number, epsDn: number): VerdictKind {
  if (bottleneck - epsDn >= tauDn) return 'comparable';
  if (bottleneck + epsDn < tauDn) return 'blocked';
  return 'pending';
}

export function evaluatePair(
  intensity: Float32Array,
  width: number,
  height: number,
  a: Point,
  b: Point,
  tauDn: number,
  epsDn: number,
  phase?: Float32Array,
  labelsRob?: Int32Array,
  domains?: DomainStat[],
): PairEvaluation {
  const wp = widestPath(intensity, width, height, a, b);
  const verdict = classifyVerdict(wp.bottleneck, tauDn, epsDn);
  const indexA = a.y * width + a.x;
  const indexB = b.y * width + b.x;
  const sameRobustDomain =
    labelsRob && labelsRob[indexA] >= 0 && labelsRob[indexA] === labelsRob[indexB];

  let deltaPhaseRad: number | null = null;
  let deltaOpdNm: number | null = null;
  if (verdict === 'comparable' && phase && sameRobustDomain) {
    deltaPhaseRad = phase[indexB] - phase[indexA];
    deltaOpdNm = (deltaPhaseRad * 550) / (2 * Math.PI); // wavelength filled by caller via override? see below
  }

  const domainReliefAt = (p: Point): DomainRelief | undefined => {
    if (!labelsRob || !domains || !phase) return undefined;
    const validIds = new Set(domains.map(dm => dm.id));
    let id = labelsRob[p.y * width + p.x];
    if (id < 0 || !validIds.has(id)) {
      // The point may sit on the error fringe of a barrier; attach it to the
      // nearest robust comparable domain on its side of the line.
      let bestId = -1;
      let bestD = Infinity;
      const radius = 42;
      for (let y = Math.max(0, p.y - radius); y <= Math.min(height - 1, p.y + radius); y++) {
        for (let x = Math.max(0, p.x - radius); x <= Math.min(width - 1, p.x + radius); x++) {
          const lid = labelsRob[y * width + x];
          if (lid < 0 || !validIds.has(lid)) continue;
          const d = (x - p.x) ** 2 + (y - p.y) ** 2;
          if (d < bestD) {
            bestD = d;
            bestId = lid;
          }
        }
      }
      id = bestId;
    }
    if (id < 0) return undefined;
    const d = domains.find(dm => dm.id === id);
    if (!d) return undefined;
    const pv = phase[p.y * width + p.x];
    return {
      domainId: id,
      phaseAtPoint: pv,
      median: d.phaseMedian,
      reliefRad: pv - d.phaseMedian,
      reliefNm: ((pv - d.phaseMedian) * 550) / (2 * Math.PI),
      spanRad: d.reliefRad,
      spanNm: d.reliefNm,
    };
  };

  return {
    verdict,
    a,
    b,
    bottleneck: wp.bottleneck,
    boundLow: wp.bottleneck - epsDn,
    boundHigh: wp.bottleneck + epsDn,
    tauDn,
    epsDn,
    path: wp.path,
    pathLength: wp.path.length,
    bottleneckPoint: wp.bottleneckPoint,
    deltaPhaseRad,
    deltaOpdNm,
    domainA: domainReliefAt(a),
    domainB: domainReliefAt(b),
  };
}

/** Override the wavelength-dependent OPD conversion after evaluation. */
export function withWavelength(evaluation: PairEvaluation, wavelengthNm: number): PairEvaluation {
  if (evaluation.deltaPhaseRad !== null) {
    evaluation.deltaOpdNm = (evaluation.deltaPhaseRad * wavelengthNm) / (2 * Math.PI);
  }
  if (evaluation.domainA) {
    evaluation.domainA.reliefNm = (evaluation.domainA.reliefRad * wavelengthNm) / (2 * Math.PI);
    evaluation.domainA.spanNm = (evaluation.domainA.spanRad * wavelengthNm) / (2 * Math.PI);
  }
  if (evaluation.domainB) {
    evaluation.domainB.reliefNm = (evaluation.domainB.reliefRad * wavelengthNm) / (2 * Math.PI);
    evaluation.domainB.spanNm = (evaluation.domainB.spanRad * wavelengthNm) / (2 * Math.PI);
  }
  return evaluation;
}

export interface LabeledComponents {
  labels: Int32Array;
  components: DomainStat[];
}

/** 4-connectivity component labelling with bounding boxes. */
export function labelComponents(mask: Uint8Array, width: number, height: number): { labels: Int32Array; areas: number[]; boxes: Array<[number, number, number, number]> } {
  const n = width * height;
  const labels = new Int32Array(n).fill(-1);
  const areas: number[] = [];
  const boxes: Array<[number, number, number, number]> = [];
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i] || labels[i] !== -1) continue;
    const id = areas.length;
    let area = 0;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;
    labels[i] = id;
    stack.length = 0;
    stack.push(i);
    while (stack.length > 0) {
      const p = stack.pop()!;
      const px = p % width;
      const py = (p / width) | 0;
      area++;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      const neighbors = [p - 1, p + 1, p - width, p + width];
      for (const q of neighbors) {
        if (q < 0 || q >= n || !mask[q] || labels[q] !== -1) continue;
        if (Math.abs((q % width) - px) > 1) continue;
        labels[q] = id;
        stack.push(q);
      }
    }
    areas.push(area);
    boxes.push([minX, minY, maxX, maxY]);
  }
  return { labels, areas, boxes };
}

export interface CrossingSeed {
  labels: [number, number];
  pixels: number[];
}

/**
 * Find barrier segments (pixels below tau) that touch two distinct open
 * components of the nominal mask. Each seed is a candidate line/slit crossing.
 */
export function findCrossingSeeds(intensity: Float32Array, width: number, height: number, tauDn: number): CrossingSeed[] {
  const n = width * height;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = intensity[i] >= tauDn ? 1 : 0;
  const { labels } = labelComponents(mask, width, height);
  const map = new Map<string, CrossingSeed>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (mask[i]) continue;
      const nearby = new Set<number>();
      if (x > 0 && mask[i - 1]) nearby.add(labels[i - 1]);
      if (x < width - 1 && mask[i + 1]) nearby.add(labels[i + 1]);
      if (y > 0 && mask[i - width]) nearby.add(labels[i - width]);
      if (y < height - 1 && mask[i + width]) nearby.add(labels[i + width]);
      if (nearby.size < 2) continue;
      const arr = [...nearby].sort((a, b) => a - b);
      const key = arr.join('-');
      let seed = map.get(key);
      if (!seed) {
        seed = { labels: [arr[0], arr[1]], pixels: [] };
        map.set(key, seed);
      }
      seed.pixels.push(i);
    }
  }
  return [...map.values()].filter(s => s.pixels.length >= 3);
}

function nearestOpenPixel(
  labels: Int32Array,
  width: number,
  height: number,
  label: number,
  cx: number,
  cy: number,
  radius = 90,
): Point | null {
  let best: Point | null = null;
  let bestD = Infinity;
  const y0 = Math.max(0, cy - radius);
  const y1 = Math.min(height - 1, cy + radius);
  const x0 = Math.max(0, cx - radius);
  const x1 = Math.min(width - 1, cx + radius);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (labels[y * width + x] !== label) continue;
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  }
  return best;
}

/** PCA orientation of a barrier seed; returns centroid and ridge tangent/normal. */
function seedGeometry(pixels: number[], width: number): { cx: number; cy: number; nx: number; ny: number } {
  let cx = 0;
  let cy = 0;
  for (const i of pixels) {
    cx += i % width;
    cy += (i / width) | 0;
  }
  cx /= pixels.length;
  cy /= pixels.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const i of pixels) {
    const x = (i % width) - cx;
    const y = ((i / width) | 0) - cy;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const tx = Math.cos(theta);
  const ty = Math.sin(theta);
  return { cx, cy, nx: -ty, ny: tx };
}

/** Snap a target coordinate to the nearest pixel whose intensity clears tau. */
function snapOpen(
  intensity: Float32Array,
  width: number,
  height: number,
  tx: number,
  ty: number,
  tauDn: number,
  radius = 14,
): Point | null {
  const cx = Math.round(tx);
  const cy = Math.round(ty);
  let best: Point | null = null;
  let bestD = Infinity;
  for (let y = Math.max(0, cy - radius); y <= Math.min(height - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
      if (intensity[y * width + x] < tauDn) continue;
      const d = (x - tx) ** 2 + (y - ty) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  }
  return best;
}

/**
 * Place two well-separated probes on opposite sides of a barrier seed along
 * its PCA normal, snapping each side onto a transmissive pixel.
 */
function placeCrossingProbes(
  intensity: Float32Array,
  width: number,
  height: number,
  seed: CrossingSeed,
  tauDn: number,
): { a: Point; b: Point } | null {
  const g = seedGeometry(seed.pixels, width);
  for (const distance of [26, 20, 14]) {
    const a = snapOpen(intensity, width, height, g.cx + g.nx * distance, g.cy + g.ny * distance, tauDn);
    const b = snapOpen(intensity, width, height, g.cx - g.nx * distance, g.cy - g.ny * distance, tauDn);
    if (a && b && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 >= 121) return { a, b };
  }
  return null;
}

export interface DiscoveryResult {
  candidates: ConnectionCandidate[];
  scenarios: {
    line: ConnectionCandidate | null;
    slit: ConnectionCandidate | null;
    same: { a: Point; b: Point } | null;
  };
  unresolved: ConnectionCandidate[];
  domains: DomainStat[];
  labelsRob: Int32Array;
}

/**
 * Full domain + crossing discovery used by the worker.
 * Builds the robust comparable-domain mask (threshold tau+eps), labels it,
 * ranks barrier crossings and classifies them under the error bound.
 */
export function discoverConnectivity(params: {
  intensity: Float32Array;
  phase: Float32Array;
  width: number;
  height: number;
  tauDn: number;
  epsDn: number;
  wavelengthNm: number;
}): DiscoveryResult {
  const { intensity, phase, width, height, tauDn, epsDn, wavelengthNm } = params;
  const n = width * height;

  // Robust comparable domains: pixels reliably above the threshold even after
  // subtracting the reading error.
  const robustThreshold = Math.max(0, tauDn + epsDn);
  const robustMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) robustMask[i] = intensity[i] >= robustThreshold ? 1 : 0;
  const robust = labelComponents(robustMask, width, height);

  const domains: DomainStat[] = [];
  for (let id = 0; id < robust.areas.length; id++) {
    if (robust.areas[id] < 64) continue;
    const [minX, minY, maxX, maxY] = robust.boxes[id];
    const values: number[] = [];
    let pmin = Infinity;
    let pmax = -Infinity;
    for (let i = 0; i < n; i++) {
      if (robust.labels[i] !== id) continue;
      const v = phase[i];
      values.push(v);
      if (v < pmin) pmin = v;
      if (v > pmax) pmax = v;
    }
    values.sort((a, b) => a - b);
    const median = values[Math.floor(values.length / 2)] ?? 0;
    const reliefRad = pmax - pmin;
    domains.push({
      id,
      area: robust.areas[id],
      minX,
      minY,
      maxX,
      maxY,
      phaseMedian: median,
      phaseMin: pmin === Infinity ? 0 : pmin,
      phaseMax: pmax === -Infinity ? 0 : pmax,
      reliefRad,
      reliefNm: (reliefRad * wavelengthNm) / (2 * Math.PI),
    });
  }
  domains.sort((a, b) => b.area - a.area);
  // Re-map ids to compact ranks used by the palette; keep original label ids
  // in labelsRob but expose ranked domains.
  const rankById = new Map(domains.map((d, rank) => [d.id, rank]));
  void rankById;

  const seeds = findCrossingSeeds(intensity, width, height, tauDn);
  // Nominal open-mask labels are used to place probe points on each side.
  const nominalMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) nominalMask[i] = intensity[i] >= tauDn ? 1 : 0;
  const nominal = labelComponents(nominalMask, width, height).labels;

  // Rank seeds: long barriers first, but keep thin candidates for the slit.
  const ranked = seeds
    .map(s => {
      let minI = 255;
      let sum = 0;
      for (const i of s.pixels) {
        if (intensity[i] < minI) minI = intensity[i];
        sum += intensity[i];
      }
      const cx = s.pixels.reduce((acc, i) => acc + (i % width), 0) / s.pixels.length;
      const cy = s.pixels.reduce((acc, i) => acc + ((i / width) | 0), 0) / s.pixels.length;
      return { seed: s, minI, meanI: sum / s.pixels.length, cx, cy };
    })
    .sort((a, b) => b.seed.pixels.length - a.seed.pixels.length)
    .slice(0, 14);

  const endpointDistance = (c: ConnectionCandidate): number =>
    Math.hypot(c.a.x - c.b.x, c.a.y - c.b.y);
  const prominence = (c: ConnectionCandidate): number =>
    c.segmentPixels * Math.max(1, tauDn - c.barrierMinDn + 1);

  const candidates: ConnectionCandidate[] = [];
  for (let idx = 0; idx < ranked.length; idx++) {
    const r = ranked[idx];
    // Prefer geometrically separated probes straddling the ridge normal.
    let pair = placeCrossingProbes(intensity, width, height, r.seed, tauDn);
    if (!pair) {
      const [l1, l2] = r.seed.labels;
      const pa = nearestOpenPixel(nominal, width, height, l1, Math.round(r.cx), Math.round(r.cy));
      const pb = nearestOpenPixel(nominal, width, height, l2, Math.round(r.cx), Math.round(r.cy));
      if (pa && pb) pair = { a: pa, b: pb };
    }
    if (!pair) continue;
    const evaluation = withWavelength(
      evaluatePair(intensity, width, height, pair.a, pair.b, tauDn, epsDn, phase, robust.labels, domains),
      wavelengthNm,
    );
    candidates.push({
      id: `cross-${idx}`,
      kind: 'crossing',
      verdict: evaluation.verdict,
      a: pair.a,
      b: pair.b,
      segmentPixels: r.seed.pixels.length,
      barrierMinDn: r.minI,
      barrierMeanDn: r.meanI,
      bottleneck: evaluation.bottleneck,
      tauDn,
      epsDn,
      evaluation,
    });
  }

  // Scenario selection: a prominent long line (blocked preferred) and a
  // thin error-band-critical slit (pending, bottleneck close to tau).
  const separated = candidates.filter(c => endpointDistance(c) >= 18);
  const blocked = separated
    .filter(c => c.verdict === 'blocked')
    .sort((a, b) => prominence(b) - prominence(a));
  const pending = separated.filter(c => c.verdict === 'pending');
  const line =
    blocked[0]
    ?? [...separated].sort((a, b) => prominence(b) - prominence(a))[0]
    ?? [...candidates].sort((a, b) => prominence(b) - prominence(a))[0]
    ?? null;
  const slit =
    pending
      .filter(c => Math.abs(c.bottleneck - tauDn) <= epsDn * 2)
      .sort((a, b) => a.segmentPixels - b.segmentPixels || Math.abs(a.bottleneck - tauDn) - Math.abs(b.bottleneck - tauDn))[0]
    ?? pending.sort((a, b) => Math.abs(a.bottleneck - tauDn) - Math.abs(b.bottleneck - tauDn))[0]
    ?? null;

  // Same-domain pair: two well-separated points inside the largest robust domain.
  let same: { a: Point; b: Point } | null = null;
  const largest = domains[0];
  if (largest) {
    const cx = (largest.minX + largest.maxX) / 2;
    const cy = (largest.minY + largest.maxY) / 2;
    const rx = (largest.maxX - largest.minX) / 2;
    const ry = (largest.maxY - largest.minY) / 2;
    const nominal2 = robust.labels;
    const pa = nearestOpenPixel(nominal2, width, height, largest.id, Math.round(cx - rx * 0.5), Math.round(cy - ry * 0.3));
    const pb = nearestOpenPixel(nominal2, width, height, largest.id, Math.round(cx + rx * 0.5), Math.round(cy + ry * 0.3));
    if (pa && pb) same = { a: pa, b: pb };
  }

  const unresolved = candidates.filter(c => c.verdict !== 'comparable');
  // Rank suggestions: blocked long lines first, then pending slits.
  const suggestions = [...candidates].sort((a, b) => {
    const order = { blocked: 0, pending: 1, comparable: 2 } as const;
    if (order[a.verdict] !== order[b.verdict]) return order[a.verdict] - order[b.verdict];
    return b.segmentPixels - a.segmentPixels;
  }).slice(0, 8);

  return { candidates: suggestions, scenarios: { line, slit, same }, unresolved, domains, labelsRob: robust.labels };
}
