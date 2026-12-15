import {
  buildPolyRow,
  invertMatrix,
  solveLeastSquares,
} from './corrections';
import {
  equivalentRadiusFromMass,
  gravityFiniteCylinderUnitMgal,
  gravityPrismUnitMgal,
  gravitySphereUnitMgal,
} from './forward';
import { quantileSorted, rms, SeededRng } from './prng';
import type {
  CavityShape,
  GeometryParams,
  GravityPipelineConfig,
  SecondarySolution,
} from './types';

export interface StationObs {
  x: number;
  y: number;
  g: number; // Bouguer anomaly (or pre-removed residual if includePoly = false)
}

export interface PolyBasisContext {
  cx: number;
  cy: number;
  scale: number;
  degree: 2 | 3;
  Xpoly: number[][];
  nullBeta: number[];
  nullRss: number;
}

export function buildPolyBasisContext(
  stations: StationObs[],
  degree: 2 | 3
): PolyBasisContext {
  const xs = stations.map((s) => s.x);
  const ys = stations.map((s) => s.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const scale = Math.max(1.0, 0.5 * Math.max(maxX - minX, maxY - minY));

  const Xpoly = stations.map((s) => buildPolyRow(s.x, s.y, cx, cy, scale, degree));
  const y = stations.map((s) => s.g);
  const nullBeta = solveLeastSquares(Xpoly, y);
  let nullRss = 0;
  for (let i = 0; i < stations.length; i++) {
    let pred = 0;
    for (let j = 0; j < nullBeta.length; j++) pred += Xpoly[i][j] * nullBeta[j];
    const r = y[i] - pred;
    nullRss += r * r;
  }

  return { cx, cy, scale, degree, Xpoly, nullBeta, nullRss };
}

export interface VarProEvalResult {
  rss: number;
  massKg: number;
  polyBeta: number[];
  unitKernel: number[];
  modeledCavity: number[];
  modeledRegional: number[];
}

/**
 * Evaluates unit kernel for a given shape and nonlinear geometry vector.
 */
export function computeShapeUnitKernel(
  shape: CavityShape,
  stations: StationObs[],
  cx: number,
  cy: number,
  depthM: number,
  extra?: {
    azimuthDeg?: number;
    lengthM?: number;
    cylRadiusM?: number;
    prismDxM?: number;
    prismDyM?: number;
    prismDzM?: number;
  }
): number[] {
  const n = stations.length;
  const k = new Array<number>(n);

  if (shape === 'sphere') {
    for (let i = 0; i < n; i++) {
      k[i] = gravitySphereUnitMgal(stations[i].x, stations[i].y, cx, cy, depthM);
    }
    return k;
  }

  if (shape === 'cylinder') {
    const az = extra?.azimuthDeg ?? 0;
    const len = Math.max(2.0, extra?.lengthM ?? 12.0);
    const rad = Math.max(0.5, Math.min(depthM * 0.65, extra?.cylRadiusM ?? 1.5));
    for (let i = 0; i < n; i++) {
      k[i] = gravityFiniteCylinderUnitMgal(
        stations[i].x,
        stations[i].y,
        cx,
        cy,
        depthM,
        rad,
        len,
        az
      );
    }
    return k;
  }

  // Rectangular prism (room)
  const dx = Math.max(1.5, extra?.prismDxM ?? 4.0);
  const dy = Math.max(1.5, extra?.prismDyM ?? 4.0);
  const dz = Math.max(1.0, Math.min(depthM * 1.3, extra?.prismDzM ?? 2.5));
  for (let i = 0; i < n; i++) {
    k[i] = gravityPrismUnitMgal(
      stations[i].x,
      stations[i].y,
      cx,
      cy,
      depthM,
      dx,
      dy,
      dz
    );
  }
  return k;
}

/**
 * Variable Projection evaluation:
 * Solves regional polynomial + cavity mass linearly in closed form for fixed nonlinear geometry.
 * If includePoly === false (used for upward-continuation residual sensitivity check), solves only mass.
 */
export function evaluateVariableProjection(
  stations: StationObs[],
  polyCtx: PolyBasisContext,
  unitKernel: number[],
  includePoly = true
): VarProEvalResult {
  const n = stations.length;
  const y = stations.map((s) => s.g);

  if (!includePoly) {
    let ktk = 1e-24;
    let kty = 0;
    for (let i = 0; i < n; i++) {
      ktk += unitKernel[i] * unitKernel[i];
      kty += unitKernel[i] * y[i];
    }
    const massKg = kty / ktk;
    const modeledCavity = new Array<number>(n);
    const modeledRegional = new Array<number>(n).fill(0);
    let rss = 0;
    for (let i = 0; i < n; i++) {
      const c = massKg * unitKernel[i];
      modeledCavity[i] = c;
      const r = y[i] - c;
      rss += r * r;
    }
    return { rss, massKg, polyBeta: [], unitKernel, modeledCavity, modeledRegional };
  }

  const p = polyCtx.Xpoly[0].length;
  // Scale unitKernel to O(1) so normal equations stay perfectly conditioned
  let maxK = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(unitKernel[i]);
    if (a > maxK) maxK = a;
  }
  const kScale = maxK > 1e-18 ? maxK : 1.0;

  const Xfull: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    const row = new Array<number>(p + 1);
    for (let j = 0; j < p; j++) row[j] = polyCtx.Xpoly[i][j];
    row[p] = unitKernel[i] / kScale;
    Xfull[i] = row;
  }

  const theta = solveLeastSquares(Xfull, y, 1e-12);
  const polyBeta = theta.slice(0, p);
  const massKg = theta[p] / kScale;

  const modeledCavity = new Array<number>(n);
  const modeledRegional = new Array<number>(n);
  let rss = 0;
  for (let i = 0; i < n; i++) {
    let reg = 0;
    for (let j = 0; j < p; j++) reg += polyCtx.Xpoly[i][j] * polyBeta[j];
    const cav = massKg * unitKernel[i];
    modeledRegional[i] = reg;
    modeledCavity[i] = cav;
    const r = y[i] - reg - cav;
    rss += r * r;
  }

  return { rss, massKg, polyBeta, unitKernel, modeledCavity, modeledRegional };
}

/**
 * Bounded Nelder-Mead simplex optimizer for 3D to 6D nonlinear inversion refinement.
 */
function nelderMeadBounded(
  fn: (v: number[]) => number,
  start: number[],
  lower: number[],
  upper: number[],
  stepSizes: number[],
  maxIter = 95,
  tol = 1e-6
): { params: number[]; value: number } {
  const d = start.length;
  const clampVec = (v: number[]): number[] =>
    v.map((x, i) => Math.max(lower[i], Math.min(upper[i], x)));

  const simplex: Array<{ p: number[]; f: number }> = [];
  const p0 = clampVec(start);
  simplex.push({ p: p0, f: fn(p0) });

  for (let i = 0; i < d; i++) {
    const pi = [...p0];
    pi[i] = Math.min(upper[i], pi[i] + stepSizes[i]);
    if (Math.abs(pi[i] - p0[i]) < 1e-9) {
      pi[i] = Math.max(lower[i], p0[i] - stepSizes[i]);
    }
    simplex.push({ p: pi, f: fn(pi) });
  }

  for (let iter = 0; iter < maxIter; iter++) {
    simplex.sort((a, b) => a.f - b.f);
    const best = simplex[0];
    const worst = simplex[d];
    const secondWorst = simplex[d - 1];

    if (Math.abs(worst.f - best.f) < tol * Math.max(1e-12, Math.abs(best.f))) {
      break;
    }

    // Centroid of best d points
    const centroid = new Array<number>(d).fill(0);
    for (let i = 0; i < d; i++) {
      for (let j = 0; j < d; j++) centroid[j] += simplex[i].p[j];
    }
    for (let j = 0; j < d; j++) centroid[j] /= d;

    // Reflection
    const xr = clampVec(centroid.map((c, j) => c + 1.0 * (c - worst.p[j])));
    const fr = fn(xr);

    if (fr < best.f) {
      // Expansion
      const xe = clampVec(centroid.map((c, j) => c + 2.0 * (xr[j] - c)));
      const fe = fn(xe);
      simplex[d] = fe < fr ? { p: xe, f: fe } : { p: xr, f: fr };
    } else if (fr < secondWorst.f) {
      simplex[d] = { p: xr, f: fr };
    } else {
      // Contraction
      const xc =
        fr < worst.f
          ? clampVec(centroid.map((c, j) => c + 0.5 * (xr[j] - c)))
          : clampVec(centroid.map((c, j) => c + 0.5 * (worst.p[j] - c)));
      const fc = fn(xc);
      if (fc < Math.min(fr, worst.f)) {
        simplex[d] = { p: xc, f: fc };
      } else {
        // Shrink
        for (let i = 1; i <= d; i++) {
          const shrunk = clampVec(best.p.map((b, j) => b + 0.5 * (simplex[i].p[j] - b)));
          simplex[i] = { p: shrunk, f: fn(shrunk) };
        }
      }
    }
  }

  simplex.sort((a, b) => a.f - b.f);
  return { params: simplex[0].p, value: simplex[0].f };
}

export interface ShapeInversionResult {
  shape: CavityShape;
  x_m: number;
  y_m: number;
  depth_m: number;
  mass_kg: number;
  equivalent_radius_m: number;
  rss: number;
  null_rss: number;
  delta_chi2: number;
  rms_misfit_mgal: number;
  geometry_params?: GeometryParams;
  modeled_cavity: number[];
  modeled_regional: number[];
  secondary_solutions: SecondarySolution[];
  jacobian_sigma: {
    x_m: number;
    y_m: number;
    depth_m: number;
    mass_kg: number;
  };
  ci90: {
    x: [number, number];
    y: [number, number];
    depth: [number, number];
    mass_kg: [number, number];
    equivalent_radius_m: [number, number];
  };
}

export interface FastSphereFit {
  x_m: number;
  y_m: number;
  depth_m: number;
  mass_kg: number;
  delta_chi2: number;
  rss: number;
}

/**
 * Fast multi-start sphere fit used inside null-hypothesis Monte Carlo calibration & benchmarks.
 * Strictly deterministic given rng and station coordinates.
 */
export function fastSphereVariableProjectionFit(
  stations: StationObs[],
  polyCtx: PolyBasisContext,
  sigmaMgal: number,
  bounds: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number },
  includePoly = true,
  refine = true
): FastSphereFit {
  const sigma2 = Math.max(1e-12, sigmaMgal * sigmaMgal);
  const nullRss = includePoly
    ? polyCtx.nullRss
    : stations.reduce((acc, s) => acc + s.g * s.g, 0);

  // Compute baseline residual to locate strongest negative troughs as candidate starts
  const residual = new Array<number>(stations.length);
  if (includePoly) {
    for (let i = 0; i < stations.length; i++) {
      let reg = 0;
      for (let j = 0; j < polyCtx.nullBeta.length; j++) {
        reg += polyCtx.Xpoly[i][j] * polyCtx.nullBeta[j];
      }
      residual[i] = stations[i].g - reg;
    }
  } else {
    for (let i = 0; i < stations.length; i++) residual[i] = stations[i].g;
  }

  // Coarse 2D grid + top negative residual stations across 3 depth strata
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanY = Math.max(1, bounds.maxY - bounds.minY);
  const nx = 5;
  const ny = 5;
  const zGrid = [
    bounds.minZ + 0.2 * (bounds.maxZ - bounds.minZ),
    bounds.minZ + 0.5 * (bounds.maxZ - bounds.minZ),
    bounds.minZ + 0.8 * (bounds.maxZ - bounds.minZ),
  ];

  // Pick top 4 most negative residual stations
  const idxSorted = stations
    .map((_, i) => i)
    .sort((a, b) => residual[a] - residual[b])
    .slice(0, 4);

  const candidates: Array<{ x: number; y: number; z: number; rss: number; mass: number }> = [];

  const evalCandidate = (x: number, y: number, z: number) => {
    const k = computeShapeUnitKernel('sphere', stations, x, y, z);
    const res = evaluateVariableProjection(stations, polyCtx, k, includePoly);
    // Favor negative-mass cavities during search, but keep actual unconstrained RSS for valid stat
    const score = res.massKg < 0 ? res.rss : res.rss + (nullRss - res.rss) * 0.99;
    return { x, y, z, rss: res.rss, score, mass: res.massKg };
  };

  for (let ix = 0; ix < nx; ix++) {
    const x = bounds.minX + ((ix + 0.5) / nx) * spanX;
    for (let iy = 0; iy < ny; iy++) {
      const y = bounds.minY + ((iy + 0.5) / ny) * spanY;
      for (const z of zGrid) {
        const c = evalCandidate(x, y, z);
        if (c.mass < 0) {
          candidates.push({ x: c.x, y: c.y, z: c.z, rss: c.rss, mass: c.mass });
        }
      }
    }
  }
  for (const idx of idxSorted) {
    for (const z of zGrid) {
      const c = evalCandidate(stations[idx].x, stations[idx].y, z);
      if (c.mass < 0) {
        candidates.push({ x: c.x, y: c.y, z: c.z, rss: c.rss, mass: c.mass });
      }
    }
  }

  if (candidates.length === 0) {
    return {
      x_m: 0.5 * (bounds.minX + bounds.maxX),
      y_m: 0.5 * (bounds.minY + bounds.maxY),
      depth_m: 0.5 * (bounds.minZ + bounds.maxZ),
      mass_kg: 0,
      delta_chi2: 0,
      rss: nullRss,
    };
  }

  candidates.sort((a, b) => a.rss - b.rss);
  let best = candidates[0];

  if (refine) {
    const lower = [bounds.minX, bounds.minY, bounds.minZ];
    const upper = [bounds.maxX, bounds.maxY, bounds.maxZ];
    const steps = [spanX * 0.08, spanY * 0.08, Math.max(0.8, (bounds.maxZ - bounds.minZ) * 0.12)];
    const topStarts = candidates.slice(0, 3);

    for (const st of topStarts) {
      const opt = nelderMeadBounded(
        (v) => {
          const k = computeShapeUnitKernel('sphere', stations, v[0], v[1], v[2]);
          const ev = evaluateVariableProjection(stations, polyCtx, k, includePoly);
          return ev.massKg < 0 ? ev.rss : nullRss;
        },
        [st.x, st.y, st.z],
        lower,
        upper,
        steps,
        45,
        1e-5
      );
      const kBest = computeShapeUnitKernel('sphere', stations, opt.params[0], opt.params[1], opt.params[2]);
      const evBest = evaluateVariableProjection(stations, polyCtx, kBest, includePoly);
      if (evBest.massKg < 0 && evBest.rss < best.rss) {
        best = {
          x: opt.params[0],
          y: opt.params[1],
          z: opt.params[2],
          rss: evBest.rss,
          mass: evBest.massKg,
        };
      }
    }
  }

  const deltaChi2 = Math.max(0, (nullRss - best.rss) / sigma2);
  return {
    x_m: best.x,
    y_m: best.y,
    depth_m: best.z,
    mass_kg: best.mass,
    delta_chi2: deltaChi2,
    rss: best.rss,
  };
}

/**
 * Full SPEC Section 5.1 & 5.2 Inversion for any shape ('sphere' | 'cylinder' | 'prism'):
 * - >= 50 multi-start deterministic evaluations + top-candidate Nelder-Mead refinement
 * - Variable Projection for joint regional polynomial + mass
 * - Secondary local minima tracking (non-uniqueness check)
 * - Numerical Jacobian covariance (J^T W J)^-1
 * - Seeded Metropolis-Hastings MCMC posterior sampling -> exact 90% Credible Intervals (ci90)
 */
export function invertCavityShape(
  shape: CavityShape,
  stations: StationObs[],
  polyCtx: PolyBasisContext,
  sigmaMgal: number,
  config: GravityPipelineConfig,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  rng: SeededRng,
  includePoly = true
): ShapeInversionResult {
  const sigma2 = Math.max(1e-12, sigmaMgal * sigmaMgal);
  const nullRss = includePoly
    ? polyCtx.nullRss
    : stations.reduce((acc, s) => acc + s.g * s.g, 0);

  const minZ = Math.max(0.6, config.inversion.min_depth_m);
  const maxZ = Math.max(minZ + 0.5, config.inversion.max_depth_m);
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanY = Math.max(1, bounds.maxY - bounds.minY);
  const spanZ = maxZ - minZ;

  // Parameter vector layout per shape:
  // sphere:   [x, y, z]
  // cylinder: [x, y, z, azimuthDeg, lengthM]
  // prism:    [x, y, z, dxM, dyM, dzM]
  const lower =
    shape === 'sphere'
      ? [bounds.minX, bounds.minY, minZ]
      : shape === 'cylinder'
        ? [bounds.minX, bounds.minY, minZ, 0, 4.0]
        : [bounds.minX, bounds.minY, minZ, 1.5, 1.5, 1.0];

  const upper =
    shape === 'sphere'
      ? [bounds.maxX, bounds.maxY, maxZ]
      : shape === 'cylinder'
        ? [bounds.maxX, bounds.maxY, maxZ, 180, Math.min(40, Math.max(spanX, spanY) * 0.9)]
        : [
            bounds.maxX,
            bounds.maxY,
            maxZ,
            Math.min(18, spanX * 0.55),
            Math.min(18, spanY * 0.55),
            Math.min(8, maxZ * 0.8),
          ];

  const steps =
    shape === 'sphere'
      ? [spanX * 0.08, spanY * 0.08, spanZ * 0.12]
      : shape === 'cylinder'
        ? [spanX * 0.08, spanY * 0.08, spanZ * 0.12, 20, 3.0]
        : [spanX * 0.08, spanY * 0.08, spanZ * 0.12, 1.2, 1.2, 0.8];

  const evalVec = (v: number[]): VarProEvalResult => {
    const extra =
      shape === 'cylinder'
        ? { azimuthDeg: v[3], lengthM: v[4], cylRadiusM: Math.max(0.7, Math.min(v[2] * 0.45, 2.0)) }
        : shape === 'prism'
          ? { prismDxM: v[3], prismDyM: v[4], prismDzM: Math.min(v[5], v[2] * 1.45) }
          : undefined;
    const k = computeShapeUnitKernel(shape, stations, v[0], v[1], v[2], extra);
    return evaluateVariableProjection(stations, polyCtx, k, includePoly);
  };

  // Multi-start generation (>= 50 starts per SPEC Section 5.1)
  const nStarts = Math.max(50, config.inversion.multi_start_count);
  const startPool: number[][] = [];

  // Include top 6 most negative residual stations as informed starts
  const baseResidual = stations.map((s, i) => {
    if (!includePoly) return s.g;
    let reg = 0;
    for (let j = 0; j < polyCtx.nullBeta.length; j++) reg += polyCtx.Xpoly[i][j] * polyCtx.nullBeta[j];
    return s.g - reg;
  });
  const negIdx = stations
    .map((_, i) => i)
    .sort((a, b) => baseResidual[a] - baseResidual[b])
    .slice(0, 6);

  for (const idx of negIdx) {
    const sx = stations[idx].x;
    const sy = stations[idx].y;
    const sz = minZ + rng.uniform(0.15, 0.65) * spanZ;
    if (shape === 'sphere') {
      startPool.push([sx, sy, sz]);
    } else if (shape === 'cylinder') {
      startPool.push([sx, sy, sz, rng.uniform(0, 180), rng.uniform(6, Math.min(22, upper[4]))]);
    } else {
      startPool.push([
        sx,
        sy,
        sz,
        rng.uniform(2.5, Math.min(7, upper[3])),
        rng.uniform(2.5, Math.min(7, upper[4])),
        rng.uniform(1.8, Math.min(4.5, upper[5])),
      ]);
    }
  }

  // Stratified Latin-hypercube-style deterministic starts up to nStarts
  const remaining = Math.max(0, nStarts - startPool.length);
  for (let i = 0; i < remaining; i++) {
    const frac = (i + rng.next()) / Math.max(1, remaining);
    const sx = bounds.minX + rng.uniform(0.05, 0.95) * spanX;
    const sy = bounds.minY + rng.uniform(0.05, 0.95) * spanY;
    const sz = minZ + frac * spanZ;
    if (shape === 'sphere') {
      startPool.push([sx, sy, sz]);
    } else if (shape === 'cylinder') {
      startPool.push([sx, sy, sz, rng.uniform(0, 180), rng.uniform(lower[4], upper[4])]);
    } else {
      startPool.push([
        sx,
        sy,
        sz,
        rng.uniform(lower[3], Math.min(9, upper[3])),
        rng.uniform(lower[4], Math.min(9, upper[4])),
        rng.uniform(lower[5], Math.min(5.5, upper[5])),
      ]);
    }
  }

  // Score all multi-start candidates
  const scored = startPool.map((p) => {
    const ev = evalVec(p);
    // Prefer negative mass cavities while keeping raw rss
    const obj = ev.massKg < 0 ? ev.rss : nullRss + Math.abs(ev.massKg) * 1e-12;
    return { p, obj, ev };
  });
  scored.sort((a, b) => a.obj - b.obj);

  // Refine top 8 distinct starts via bounded Nelder-Mead
  const refinedSolutions: Array<{ params: number[]; ev: VarProEvalResult; deltaChi2: number }> = [];
  const topToRefine = scored.slice(0, 8);

  for (const cand of topToRefine) {
    const opt = nelderMeadBounded(
      (v) => {
        const ev = evalVec(v);
        return ev.massKg < 0 ? ev.rss : nullRss + 1e-6;
      },
      cand.p,
      lower,
      upper,
      steps,
      shape === 'sphere' ? 85 : 110,
      1e-6
    );
    const finalEv = evalVec(opt.params);
    const dChi2 = Math.max(0, (nullRss - finalEv.rss) / sigma2);
    refinedSolutions.push({
      params: opt.params,
      ev: finalEv,
      deltaChi2: finalEv.massKg < 0 ? dChi2 : 0,
    });
  }

  // Sort by highest deltaChi2 (lowest RSS with negative mass)
  refinedSolutions.sort((a, b) => b.deltaChi2 - a.deltaChi2);
  const primary = refinedSolutions[0];
  const bestP = primary.params;
  const bestEv = primary.ev;

  // Deduplicate secondary local minima separated by >= 1.5 m from primary & each other (SPEC 5.1)
  const secondarySolutions: SecondarySolution[] = [];
  for (let i = 1; i < refinedSolutions.length; i++) {
    const s = refinedSolutions[i];
    if (s.ev.massKg >= 0) continue;
    const distFromPrimary = Math.hypot(s.params[0] - bestP[0], s.params[1] - bestP[1], s.params[2] - bestP[2]);
    if (distFromPrimary < 1.5) continue;
    const tooCloseToExisting = secondarySolutions.some(
      (ex) => Math.hypot(ex.x_m - s.params[0], ex.y_m - s.params[1], ex.depth_m - s.params[2]) < 1.5
    );
    if (!tooCloseToExisting) {
      secondarySolutions.push({
        x_m: s.params[0],
        y_m: s.params[1],
        depth_m: s.params[2],
        mass_kg: s.ev.massKg,
        delta_chi2: s.deltaChi2,
        distance_from_primary_m: distFromPrimary,
      });
    }
    if (secondarySolutions.length >= 3) break;
  }

  // Compute numerical Jacobian covariance (J^T W J)^-1 for (x, y, depth, mass) — SPEC Section 5.2
  const jacobianSigma = computeJacobianUncertainties(
    shape,
    stations,
    bestP,
    bestEv.massKg,
    sigmaMgal
  );

  // Run seeded Metropolis-Hastings MCMC over (x, y, depth) with Variable Projection + density uncertainty — SPEC Section 5.2
  const ci90 = runMcmcPosteriorCi90(
    shape,
    stations,
    polyCtx,
    bestP,
    bestEv,
    jacobianSigma,
    sigmaMgal,
    config,
    lower,
    upper,
    includePoly,
    rng.fork(shape === 'sphere' ? 101 : shape === 'cylinder' ? 202 : 303)
  );

  const eqRadius = equivalentRadiusFromMass(bestEv.massKg, config.void_density_contrast_kg_m3);

  let geometryParams: GeometryParams | undefined;
  if (shape === 'cylinder') {
    const len = bestP[4];
    const vol = Math.abs(bestEv.massKg) / Math.max(100, Math.abs(config.void_density_contrast_kg_m3));
    const cylRad = Math.sqrt(vol / Math.max(1e-6, Math.PI * len));
    geometryParams = {
      azimuth_deg: bestP[3],
      length_m: len,
      cylinder_radius_m: cylRad,
    };
  } else if (shape === 'prism') {
    geometryParams = {
      prism_dx_m: bestP[3],
      prism_dy_m: bestP[4],
      prism_dz_m: Math.min(bestP[5], bestP[2] * 1.45),
    };
  }

  const residuals = stations.map(
    (s, i) => s.g - bestEv.modeledRegional[i] - bestEv.modeledCavity[i]
  );

  return {
    shape,
    x_m: bestP[0],
    y_m: bestP[1],
    depth_m: bestP[2],
    mass_kg: bestEv.massKg,
    equivalent_radius_m: eqRadius,
    rss: bestEv.rss,
    null_rss: nullRss,
    delta_chi2: primary.deltaChi2,
    rms_misfit_mgal: rms(residuals),
    geometry_params: geometryParams,
    modeled_cavity: bestEv.modeledCavity,
    modeled_regional: bestEv.modeledRegional,
    secondary_solutions: secondarySolutions,
    jacobian_sigma: jacobianSigma,
    ci90,
  };
}

/**
 * Computes central-difference Jacobian J for (x, y, depth, mass_scaled)
 * and returns 1-sigma parameter uncertainties from sigma^2 * (J^T J)^-1.
 */
function computeJacobianUncertainties(
  shape: CavityShape,
  stations: StationObs[],
  bestP: number[],
  massKg: number,
  sigmaMgal: number
): { x_m: number; y_m: number; depth_m: number; mass_kg: number } {
  const n = stations.length;
  const massScale = Math.max(1e3, Math.abs(massKg));

  const forwardModel = (x: number, y: number, z: number, mScaled: number): number[] => {
    const extra =
      shape === 'cylinder'
        ? { azimuthDeg: bestP[3], lengthM: bestP[4], cylRadiusM: Math.max(0.7, Math.min(z * 0.45, 2.0)) }
        : shape === 'prism'
          ? { prismDxM: bestP[3], prismDyM: bestP[4], prismDzM: Math.min(bestP[5], z * 1.45) }
          : undefined;
    const unit = computeShapeUnitKernel(shape, stations, x, y, Math.max(0.3, z), extra);
    const m = mScaled * massScale;
    return unit.map((u) => u * m);
  };

  const eps = [0.05, 0.05, 0.05, 1e-3];
  const base = [bestP[0], bestP[1], bestP[2], massKg / massScale];
  const J: number[][] = Array.from({ length: n }, () => new Array<number>(4).fill(0));

  for (let col = 0; col < 4; col++) {
    const pPlus = [...base];
    const pMinus = [...base];
    pPlus[col] += eps[col];
    pMinus[col] -= eps[col];
    const fPlus = forwardModel(pPlus[0], pPlus[1], pPlus[2], pPlus[3]);
    const fMinus = forwardModel(pMinus[0], pMinus[1], pMinus[2], pMinus[3]);
    for (let i = 0; i < n; i++) {
      J[i][col] = (fPlus[i] - fMinus[i]) / (2 * eps[col]);
    }
  }

  const JtJ: number[][] = Array.from({ length: 4 }, () => new Array<number>(4).fill(0));
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 4; a++) {
      for (let b = a; b < 4; b++) {
        JtJ[a][b] += J[i][a] * J[i][b];
      }
    }
  }
  for (let a = 0; a < 4; a++) {
    for (let b = 0; b < a; b++) JtJ[a][b] = JtJ[b][a];
  }

  const inv = invertMatrix(JtJ, 1e-10);
  const s2 = sigmaMgal * sigmaMgal;

  return {
    x_m: Math.min(25, Math.sqrt(Math.max(0, s2 * inv[0][0]))),
    y_m: Math.min(25, Math.sqrt(Math.max(0, s2 * inv[1][1]))),
    depth_m: Math.min(15, Math.sqrt(Math.max(0, s2 * inv[2][2]))),
    mass_kg: Math.sqrt(Math.max(0, s2 * inv[3][3])) * massScale,
  };
}

/**
 * Seeded Metropolis-Hastings MCMC posterior sampler over (x, y, depth)
 * with conditional Gaussian draw on mass and rock density uncertainty propagation (rho +/- sigma_rho).
 * Returns exact 5th & 95th percentiles (90% Credible Interval).
 */
function runMcmcPosteriorCi90(
  shape: CavityShape,
  stations: StationObs[],
  polyCtx: PolyBasisContext,
  bestP: number[],
  bestEv: VarProEvalResult,
  jacSigma: { x_m: number; y_m: number; depth_m: number; mass_kg: number },
  sigmaMgal: number,
  config: GravityPipelineConfig,
  lower: number[],
  upper: number[],
  includePoly: boolean,
  rng: SeededRng
): {
  x: [number, number];
  y: [number, number];
  depth: [number, number];
  mass_kg: [number, number];
  equivalent_radius_m: [number, number];
} {
  const totalSamples = Math.max(240, config.inversion.mcmc_samples);
  const burnIn = Math.floor(totalSamples * 0.25);
  const sigma2 = Math.max(1e-12, sigmaMgal * sigmaMgal);

  // Proposal step sizes scaled by Jacobian uncertainties with sensible bounds
  const propX = Math.max(0.08, Math.min(1.8, (jacSigma.x_m || 0.35) * 0.9));
  const propY = Math.max(0.08, Math.min(1.8, (jacSigma.y_m || 0.35) * 0.9));
  const propZ = Math.max(0.08, Math.min(1.8, (jacSigma.depth_m || 0.45) * 0.9));

  const evalAt = (x: number, y: number, z: number): VarProEvalResult => {
    const extra =
      shape === 'cylinder'
        ? { azimuthDeg: bestP[3], lengthM: bestP[4], cylRadiusM: Math.max(0.7, Math.min(z * 0.45, 2.0)) }
        : shape === 'prism'
          ? { prismDxM: bestP[3], prismDyM: bestP[4], prismDzM: Math.min(bestP[5], z * 1.45) }
          : undefined;
    const unit = computeShapeUnitKernel(shape, stations, x, y, z, extra);
    return evaluateVariableProjection(stations, polyCtx, unit, includePoly);
  };

  let curX = bestP[0];
  let curY = bestP[1];
  let curZ = bestP[2];
  let curEv = bestEv;
  let curLogL = -0.5 * (curEv.rss / sigma2);

  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const masses: number[] = [];
  const radii: number[] = [];

  const baseRho = Math.abs(config.void_density_contrast_kg_m3);
  const sigmaRho = Math.max(0, config.density.host_rock_sigma_kg_m3);

  for (let step = 0; step < totalSamples; step++) {
    const candX = curX + rng.normal(0, propX);
    const candY = curY + rng.normal(0, propY);
    const candZ = curZ + rng.normal(0, propZ);

    const inBounds =
      candX >= lower[0] &&
      candX <= upper[0] &&
      candY >= lower[1] &&
      candY <= upper[1] &&
      candZ >= lower[2] &&
      candZ <= upper[2];

    if (inBounds) {
      const candEv = evalAt(candX, candY, candZ);
      if (candEv.massKg < 0) {
        const candLogL = -0.5 * (candEv.rss / sigma2);
        const logAlpha = candLogL - curLogL;
        if (logAlpha >= 0 || Math.log(Math.max(1e-12, rng.next())) < logAlpha) {
          curX = candX;
          curY = candY;
          curZ = candZ;
          curEv = candEv;
          curLogL = candLogL;
        }
      }
    }

    if (step >= burnIn) {
      // Sample conditional mass around Variable Projection optimum using kernel Fisher info
      let ktk = 1e-24;
      for (let i = 0; i < curEv.unitKernel.length; i++) {
        ktk += curEv.unitKernel[i] * curEv.unitKernel[i];
      }
      const condMassSigma = sigmaMgal / Math.sqrt(ktk);
      const sampledMass = Math.min(0, curEv.massKg + rng.normal(0, condMassSigma));

      // Propagate host rock density uncertainty rho +/- sigma_rho into equivalent radius
      const sampledRho = Math.max(500, baseRho + rng.normal(0, sigmaRho));
      const sampledRadius = equivalentRadiusFromMass(sampledMass, sampledRho);

      xs.push(curX);
      ys.push(curY);
      zs.push(curZ);
      masses.push(sampledMass);
      radii.push(sampledRadius);
    }
  }

  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  zs.sort((a, b) => a - b);
  masses.sort((a, b) => a - b);
  radii.sort((a, b) => a - b);

  return {
    x: [quantileSorted(xs, 0.05), quantileSorted(xs, 0.95)],
    y: [quantileSorted(ys, 0.05), quantileSorted(ys, 0.95)],
    depth: [quantileSorted(zs, 0.05), quantileSorted(zs, 0.95)],
    mass_kg: [quantileSorted(masses, 0.05), quantileSorted(masses, 0.95)],
    equivalent_radius_m: [quantileSorted(radii, 0.05), quantileSorted(radii, 0.95)],
  };
}
