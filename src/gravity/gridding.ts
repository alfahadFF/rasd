import { solveLinearSystem } from './corrections';

export interface RegularGrid2D {
  nx: number;
  ny: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  values: number[]; // row-major [iy * nx + ix]
  minVal: number;
  maxVal: number;
}

/**
 * Thin-Plate Spline (Minimum Curvature) 2D RBF interpolation for VISUALIZATION ONLY.
 * Per SPEC Section 3.7: Gridding is NEVER used as input to inversion (inversion runs on raw stations).
 */
export function gridScatteredFieldMinimumCurvature(
  xs: number[],
  ys: number[],
  zs: number[],
  nx = 48,
  ny = 48
): RegularGrid2D {
  const n = xs.length;
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  if (n < 3) {
    return {
      nx,
      ny,
      minX,
      maxX,
      minY,
      maxY,
      values: new Array(nx * ny).fill(0),
      minVal: 0,
      maxVal: 0,
    };
  }

  // Normalize coordinates to [-1, 1] for crisp TPS conditioning
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const scale = Math.max(1.0, 0.5 * Math.max(maxX - minX, maxY - minY));
  const ux = xs.map((x) => (x - cx) / scale);
  const uy = ys.map((y) => (y - cy) / scale);

  const tpsKernel = (r2: number): number => (r2 < 1e-12 ? 0 : 0.5 * r2 * Math.log(r2));

  // If very large station count (> 220), use smooth IDW-Gaussian hybrid to stay instant in browser
  if (n > 220) {
    const values = new Array<number>(nx * ny);
    let minVal = Infinity;
    let maxVal = -Infinity;
    const h2 = Math.pow(2.4 / Math.sqrt(n), 2);
    for (let iy = 0; iy < ny; iy++) {
      const py = (minY + (iy / (ny - 1)) * (maxY - minY) - cy) / scale;
      for (let ix = 0; ix < nx; ix++) {
        const px = (minX + (ix / (nx - 1)) * (maxX - minX) - cx) / scale;
        let wSum = 0;
        let vSum = 0;
        for (let k = 0; k < n; k++) {
          const d2 = (px - ux[k]) ** 2 + (py - uy[k]) ** 2;
          const w = 1 / (d2 + h2);
          wSum += w;
          vSum += w * zs[k];
        }
        const v = vSum / wSum;
        values[iy * nx + ix] = v;
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }
    return { nx, ny, minX, maxX, minY, maxY, values, minVal, maxVal };
  }

  // Build (n + 3) x (n + 3) Thin-Plate Spline (minimum curvature) system
  const dim = n + 3;
  const A: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const b = new Array<number>(dim).fill(0);
  const smoothing = 1e-4;

  for (let i = 0; i < n; i++) {
    b[i] = zs[i];
    A[i][i] = smoothing;
    for (let j = i + 1; j < n; j++) {
      const r2 = (ux[i] - ux[j]) ** 2 + (uy[i] - uy[j]) ** 2;
      const k = tpsKernel(r2);
      A[i][j] = k;
      A[j][i] = k;
    }
    A[i][n] = 1;
    A[i][n + 1] = ux[i];
    A[i][n + 2] = uy[i];
    A[n][i] = 1;
    A[n + 1][i] = ux[i];
    A[n + 2][i] = uy[i];
  }

  const coeff = solveLinearSystem(A, b, 1e-10);
  const values = new Array<number>(nx * ny);
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (let iy = 0; iy < ny; iy++) {
    const py = (minY + (iy / (ny - 1)) * (maxY - minY) - cy) / scale;
    for (let ix = 0; ix < nx; ix++) {
      const px = (minX + (ix / (nx - 1)) * (maxX - minX) - cx) / scale;
      let val = coeff[n] + coeff[n + 1] * px + coeff[n + 2] * py;
      for (let k = 0; k < n; k++) {
        const r2 = (px - ux[k]) ** 2 + (py - uy[k]) ** 2;
        val += coeff[k] * tpsKernel(r2);
      }
      values[iy * nx + ix] = val;
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
  }

  return { nx, ny, minX, maxX, minY, maxY, values, minVal, maxVal };
}
