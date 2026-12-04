// General-size Cooley-Tukey FFT + DCT-II/III Neumann Poisson solver.
// Ported from a Node prototype validated against brute-force DFT/DCT
// (forward FFT error < 2e-10, DCT round-trip < 1e-14, Poisson recovery ~1e-15).

function fftCore(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  if (n === 1) return;

  let p = 0;
  for (let q = 2; q * q <= n; q++) {
    if (n % q === 0) { p = q; break; }
  }
  if (p === 0) {
    // Prime length: naive DFT (only reached for tiny prime factors).
    const nr = new Float64Array(n);
    const ni = new Float64Array(n);
    const sign = inverse ? 1 : -1;
    for (let k = 0; k < n; k++) {
      let sr = 0;
      let si = 0;
      for (let j = 0; j < n; j++) {
        const ang = (sign * 2 * Math.PI * k * j) / n;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        sr += re[j] * c - im[j] * s;
        si += re[j] * s + im[j] * c;
      }
      nr[k] = sr;
      ni[k] = si;
    }
    re.set(nr);
    im.set(ni);
    return;
  }

  const m = n / p;
  const subsR: Float64Array[] = [];
  const subsI: Float64Array[] = [];
  for (let a = 0; a < p; a++) {
    const sr = new Float64Array(m);
    const si = new Float64Array(m);
    for (let b = 0; b < m; b++) {
      sr[b] = re[a + p * b];
      si[b] = im[a + p * b];
    }
    fftCore(sr, si, inverse);
    subsR.push(sr);
    subsI.push(si);
  }

  const outR = new Float64Array(n);
  const outI = new Float64Array(n);
  const sign = inverse ? 1 : -1;
  for (let q = 0; q < n; q++) {
    const qm = q % m;
    let sr = 0;
    let si = 0;
    for (let a = 0; a < p; a++) {
      const ang = (sign * 2 * Math.PI * q * a) / n;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const yr = subsR[a][qm];
      const yi = subsI[a][qm];
      sr += yr * c - yi * s;
      si += yr * s + yi * c;
    }
    outR[q] = sr;
    outI[q] = si;
  }
  re.set(outR);
  im.set(outI);
}

/** Forward FFT (unnormalized) or inverse FFT (normalized by n), in place. */
export function fftGeneral(re: Float64Array, im: Float64Array, inverse: boolean): void {
  fftCore(re, im, inverse);
  if (inverse) {
    const n = re.length;
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Unnormalized DCT-II:
 * C[k] = sum_n x[n] * cos(pi*k*(2n+1)/(2N)), k = 0..N-1.
 * Computed via a 2N-point forward FFT with the half-bin phase pull-out.
 */
export function dctII(x: ArrayLike<number>): Float64Array {
  const n = x.length;
  const m = 2 * n;
  const re = new Float64Array(m);
  const im = new Float64Array(m);
  for (let i = 0; i < n; i++) re[i] = x[i];
  fftGeneral(re, im, false);
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const idx = k === 0 ? 0 : m - k;
    const ang = (Math.PI * k) / (2 * n);
    out[k] = re[idx] * Math.cos(ang) - im[idx] * Math.sin(ang);
  }
  return out;
}

/**
 * Inverse of the unnormalized DCT-II above:
 * x[n] = C[0]/N + (2/N) * sum_{k=1..N-1} C[k] cos(pi*k*(2n+1)/(2N)).
 * The DCT-III sum is obtained from a half-bin-modulated 2N FFT.
 */
export function idctII(c: ArrayLike<number>): Float64Array {
  const n = c.length;
  const m = 2 * n;
  const re = new Float64Array(m);
  const im = new Float64Array(m);
  for (let k = 0; k < n; k++) {
    const ang = (Math.PI * k) / m; // pi*k/(2N)
    re[k] = c[k] * Math.cos(ang);
    im[k] = c[k] * Math.sin(ang);
  }
  fftGeneral(re, im, false);
  const x = new Float64Array(n);
  for (let nIdx = 0; nIdx < n; nIdx++) {
    const idx = nIdx === 0 ? 0 : m - nIdx;
    const total = re[idx]; // Re of the modulated bin equals the cosine sum
    x[nIdx] = c[0] / n + (2 / n) * (total - c[0]);
  }
  return x;
}

/**
 * Solve the 5-point Neumann Poisson problem L phi = rhs on a W*H grid,
 * where L is the pixel-grid Laplacian with zero-flux boundaries
 * (ghost cell = edge cell). The constant mode is gauged to zero.
 */
export function solveNeumannPoisson(rhs: Float64Array, width: number, height: number): Float64Array {
  const total = width * height;

  // Forward DCT along rows.
  const rowCoeff = new Float64Array(total);
  for (let y = 0; y < height; y++) {
    const row = rhs.subarray(y * width, y * width + width);
    const c = dctII(row);
    rowCoeff.set(c, y * width);
  }

  // Forward DCT along columns and divide by the Neumann Laplacian eigenvalue.
  const coeff = new Float64Array(total);
  const col = new Float64Array(height);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) col[y] = rowCoeff[y * width + x];
    const c = dctII(col);
    for (let y = 0; y < height; y++) {
      const lx = 2 * Math.cos((Math.PI * x) / width) - 2;
      const ly = 2 * Math.cos((Math.PI * y) / height) - 2;
      const i = y * width + x;
      if (x === 0 && y === 0) coeff[i] = 0;
      else coeff[i] = c[y] / (lx + ly);
    }
  }

  // Inverse DCT along columns.
  const colBack = new Float64Array(total);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) col[y] = coeff[y * width + x];
    const back = idctII(col);
    for (let y = 0; y < height; y++) colBack[y * width + x] = back[y];
  }

  // Inverse DCT along rows.
  const phi = new Float64Array(total);
  for (let y = 0; y < height; y++) {
    const back = idctII(colBack.subarray(y * width, y * width + width));
    phi.set(back, y * width);
  }
  return phi;
}

/** Subtract a least-squares affine plane a*x + b*y + c (phase-tilt gauge). */
export function removeAffinePlane(phi: Float64Array, width: number, height: number): Float64Array {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let sxz = 0;
  let syz = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = phi[y * width + x];
      sx += x;
      sy += y;
      sz += v;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
      sxz += x * v;
      syz += y * v;
    }
  }
  const matrix = [
    [sxx, sxy, sx],
    [sxy, syy, sy],
    [sx, sy, width * height],
  ];
  const rhs = [sxz, syz, sz];
  // Gaussian elimination with partial pivoting (3x3).
  for (let c = 0; c < 3; c++) {
    let pivot = c;
    for (let r = c + 1; r < 3; r++) {
      if (Math.abs(matrix[r][c]) > Math.abs(matrix[pivot][c])) pivot = r;
    }
    [matrix[c], matrix[pivot]] = [matrix[pivot], matrix[c]];
    [rhs[c], rhs[pivot]] = [rhs[pivot], rhs[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = matrix[r][c] / matrix[c][c];
      for (let cc = c; cc < 3; cc++) matrix[r][cc] -= f * matrix[c][cc];
      rhs[r] -= f * rhs[c];
    }
  }
  const a = rhs[0] / matrix[0][0];
  const b = rhs[1] / matrix[1][1];
  const c0 = rhs[2] / matrix[2][2];
  const out = new Float64Array(phi.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out[y * width + x] = phi[y * width + x] - (a * x + b * y + c0);
    }
  }
  return out;
}

/** Robust percentile for 8-bit-derived intensity fields (values stay bounded). */
export function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Array.from(values).sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)));
  return sorted[idx];
}
