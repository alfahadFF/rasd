import type {
  MagneticAnomalyData,
  MagneticAnomalyGridCell,
  MagneticAnomalyMode,
} from '../types/geo';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Bipolar geophysical magnetic palette (0 = negative magnetic trough -> 0.5 = neutral -> 1 = intense positive ferromagnetic peak)
 * Deep Cobalt -> Cyan -> Slate-Emerald -> Amber -> Crimson -> Bright Magenta-White
 */
export function magneticBipolarRgb(norm: number): [number, number, number] {
  const t = clamp(norm, 0, 1);
  const stops: [number, [number, number, number]][] = [
    [0.0, [29, 78, 216]],     // Deep cobalt (negative dipole trough)
    [0.25, [14, 165, 233]],   // Sky-cyan (mild negative)
    [0.5, [15, 118, 110]],    // Muted teal (0 nT neutral background)
    [0.7, [245, 158, 11]],    // Amber (elevated susceptibility)
    [0.86, [225, 29, 72]],    // Crimson (strong iron/magnetite concentration)
    [1.0, [244, 114, 182]],   // Incandescent magenta-pink (peak ferromagnetic core)
  ];

  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t >= t0 && t <= t1) {
      const f = (t - t0) / Math.max(1e-5, t1 - t0);
      return [
        Math.round(lerp(c0[0], c1[0], f)),
        Math.round(lerp(c0[1], c1[1], f)),
        Math.round(lerp(c0[2], c1[2], f)),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

/**
 * Unipolar 3D Analytic Signal palette (0 = non-magnetic host rock -> 1 = intense centered magnetic edge/body)
 */
export function magneticAnalyticRgb(norm: number): [number, number, number] {
  const t = clamp(norm, 0, 1);
  const stops: [number, [number, number, number]][] = [
    [0.0, [15, 23, 42]],      // Dark obsidian slate
    [0.3, [79, 70, 229]],     // Indigo
    [0.58, [168, 85, 247]],   // Violet
    [0.8, [236, 72, 153]],    // Magenta-rose
    [1.0, [254, 240, 138]],   // Bright gold-white core
  ];

  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t >= t0 && t <= t1) {
      const f = (t - t0) / Math.max(1e-5, t1 - t0);
      return [
        Math.round(lerp(c0[0], c1[0], f)),
        Math.round(lerp(c0[1], c1[1], f)),
        Math.round(lerp(c0[2], c1[2], f)),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

export function normalizeMagneticCellValue(
  cell: MagneticAnomalyGridCell,
  mode: MagneticAnomalyMode,
  scaleCeilings: { maxAbsNt: number; maxAs: number; maxAbs1Vd: number }
): number {
  if (mode === 'analytic_signal') {
    return clamp(cell.analyticSignalNtM / Math.max(4, scaleCeilings.maxAs), 0, 1);
  }
  if (mode === 'vertical_gradient') {
    return clamp(0.5 + (cell.verticalGradientNtM / Math.max(3, scaleCeilings.maxAbs1Vd)) * 0.5, 0, 1);
  }
  if (mode === 'tmi') {
    return clamp(0.5 + (cell.tmiAnomalyNt / Math.max(25, scaleCeilings.maxAbsNt)) * 0.5, 0, 1);
  }
  // rtp (Reduction-to-Pole)
  return clamp(0.5 + (cell.rtpAnomalyNt / Math.max(25, scaleCeilings.maxAbsNt)) * 0.5, 0, 1);
}

/**
 * Renders a smooth bilinear 216x216 Magnetic Anomaly Canvas with subtle isomagnetic contour lines.
 * Shared across both 2D Leaflet L.imageOverlay and 3D Three.js CanvasTexture surface draping.
 */
export function buildMagneticAnomalyCanvas(
  data: MagneticAnomalyData,
  mode: MagneticAnomalyMode,
  options?: { featherEdges?: boolean }
): HTMLCanvasElement | null {
  const n = Math.round(Math.sqrt(data.grid9x9.length)) || 9;
  if (data.grid9x9.length < 4) return null;

  let maxAbsNt = 35;
  let maxAs = 6;
  let maxAbs1Vd = 4;
  for (const c of data.grid9x9) {
    maxAbsNt = Math.max(maxAbsNt, Math.abs(c.tmiAnomalyNt), Math.abs(c.rtpAnomalyNt));
    maxAs = Math.max(maxAs, c.analyticSignalNtM);
    maxAbs1Vd = Math.max(maxAbs1Vd, Math.abs(c.verticalGradientNtM));
  }
  const ceilings = {
    maxAbsNt: maxAbsNt * 1.05,
    maxAs: maxAs * 1.05,
    maxAbs1Vd: maxAbs1Vd * 1.05,
  };

  const grid: number[][] = Array.from({ length: n }, () => Array(n).fill(0.5));
  for (const cell of data.grid9x9) {
    if (cell.row >= 0 && cell.row < n && cell.col >= 0 && cell.col < n) {
      grid[cell.row][cell.col] = normalizeMagneticCellValue(cell, mode, ceilings);
    }
  }

  const size = 216;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const feather = options?.featherEdges ?? true;
  const img = ctx.createImageData(size, size);
  const px = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    const gy = v * (n - 1);
    const r0 = Math.floor(gy);
    const r1 = Math.min(n - 1, r0 + 1);
    const fy = gy - r0;

    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const gx = u * (n - 1);
      const c0 = Math.floor(gx);
      const c1 = Math.min(n - 1, c0 + 1);
      const fx = gx - c0;

      const top = lerp(grid[r0][c0], grid[r0][c1], fx);
      const bot = lerp(grid[r1][c0], grid[r1][c1], fx);
      const val = lerp(top, bot, fy);

      const [r, g, b] =
        mode === 'analytic_signal' ? magneticAnalyticRgb(val) : magneticBipolarRgb(val);

      let edgeFade = 1;
      if (feather) {
        const dx = (u - 0.5) * 2;
        const dy = (v - 0.5) * 2;
        const dist = Math.hypot(dx, dy);
        edgeFade = clamp(1 - (dist - 0.78) / 0.24, 0, 1);
      }

      // Subtle isomagnetic contour line brightening
      const contourHit =
        mode === 'analytic_signal'
          ? Math.abs(val - 0.55) < 0.014 || Math.abs(val - 0.78) < 0.014
          : Math.abs(val - 0.25) < 0.013 ||
            Math.abs(val - 0.72) < 0.013 ||
            Math.abs(val - 0.86) < 0.013;

      const contrastWeight =
        mode === 'analytic_signal' ? clamp(val * 1.18, 0, 1) : clamp(Math.abs(val - 0.5) * 2.1, 0, 1);

      const idx = (y * size + x) * 4;
      px[idx] = contourHit ? Math.min(255, r + 52) : r;
      px[idx + 1] = contourHit ? Math.min(255, g + 46) : g;
      px[idx + 2] = contourHit ? Math.min(255, b + 52) : b;
      const alpha = lerp(128, 232, contrastWeight);
      px[idx + 3] = Math.round(alpha * edgeFade);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function buildMagneticAnomalyOverlayDataUrl(
  data: MagneticAnomalyData,
  mode: MagneticAnomalyMode
): string {
  const canvas = buildMagneticAnomalyCanvas(data, mode, { featherEdges: true });
  return canvas ? canvas.toDataURL('image/png') : '';
}

export function sampleMagneticAtLatLng(
  data: MagneticAnomalyData,
  lat: number,
  lng: number
): MagneticAnomalyGridCell | null {
  if (!data.grid9x9.length) return null;
  let best = data.grid9x9[0];
  let bestDist = Infinity;
  for (const cell of data.grid9x9) {
    const d = Math.hypot(cell.lat - lat, cell.lng - lng);
    if (d < bestDist) {
      bestDist = d;
      best = cell;
    }
  }
  return best;
}
