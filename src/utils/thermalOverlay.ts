import type {
  ThermalAnomalyGridCell,
  ThermalAnomalyPhase,
  ThermalInfraredAnomalyData,
} from '../types/geo';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Scientific FLIR Ironbow palette (0 = cool / high thermal inertia -> 1 = intense void anomaly / hot spot)
 */
export function thermalIronbowRgb(norm: number): [number, number, number] {
  const t = clamp(norm, 0, 1);
  const stops: [number, [number, number, number]][] = [
    [0.0, [13, 21, 68]],     // Deep indigo (cool / wet / dense bedrock)
    [0.24, [14, 116, 178]],  // Cyan-blue (normal rock baseline)
    [0.48, [16, 185, 129]],  // Emerald (neutral transition)
    [0.7, [245, 158, 11]],   // Amber (moderate low-ATI thermal anomaly)
    [0.88, [239, 68, 68]],   // Crimson red (strong void/cavity roof contrast)
    [1.0, [254, 240, 138]],  // Incandescent pale gold (peak cavity core)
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
 * Extracts the normalized 0..1 intensity for a single TIR grid cell under the selected phase mode.
 */
export function normalizeThermalCellValue(
  cell: ThermalAnomalyGridCell,
  phase: ThermalAnomalyPhase
): number {
  if (phase === 'diurnal_inversion') {
    // Combine diurnal inversion contrast (dayAnomaly - nightAnomaly) & void probability
    const invNorm = clamp((cell.inversionContrastC + 0.6) / 4.4, 0, 1);
    const voidNorm = clamp((cell.voidProbabilityPct - 15) / 72, 0, 1);
    return clamp(invNorm * 0.58 + voidNorm * 0.42, 0, 1);
  }
  if (phase === 'day_peak') {
    // Positive daytime thermal anomaly over air cavities (+0.8 .. +3.0 °C)
    return clamp((cell.dayAnomalyC + 0.9) / 3.6, 0, 1);
  }
  // pre_dawn: strong negative anomaly (-0.7 .. -2.6 °C) maps to high anomaly intensity
  return clamp((-cell.nightAnomalyC + 0.6) / 3.1, 0, 1);
}

/**
 * Renders a smooth, bilinearly interpolated 216x216 Thermal Infrared Anomaly canvas
 * with subtle isotherm contour emphasis and circular scan edge feathering.
 * Reusable for both 2D Leaflet L.imageOverlay and 3D Three.js CanvasTexture draping.
 */
export function buildThermalAnomalyCanvas(
  data: ThermalInfraredAnomalyData,
  phase: ThermalAnomalyPhase,
  options?: { featherEdges?: boolean }
): HTMLCanvasElement | null {
  const n = Math.round(Math.sqrt(data.grid9x9.length)) || 9;
  const grid: number[][] = Array.from({ length: n }, () => Array(n).fill(0.25));

  for (const cell of data.grid9x9) {
    if (cell.row >= 0 && cell.row < n && cell.col >= 0 && cell.col < n) {
      grid[cell.row][cell.col] = normalizeThermalCellValue(cell, phase);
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
    const v = y / (size - 1); // 0 = north (row 0), 1 = south (row n-1)
    const gy = v * (n - 1);
    const r0 = Math.floor(gy);
    const r1 = Math.min(n - 1, r0 + 1);
    const fy = gy - r0;

    for (let x = 0; x < size; x++) {
      const u = x / (size - 1); // 0 = west (col 0), 1 = east (col n-1)
      const gx = u * (n - 1);
      const c0 = Math.floor(gx);
      const c1 = Math.min(n - 1, c0 + 1);
      const fx = gx - c0;

      const v00 = grid[r0][c0];
      const v10 = grid[r0][c1];
      const v01 = grid[r1][c0];
      const v11 = grid[r1][c1];
      const top = lerp(v00, v10, fx);
      const bot = lerp(v01, v11, fx);
      const val = lerp(top, bot, fy);

      const [r, g, b] = thermalIronbowRgb(val);

      // Circular soft vignette feathering so the heatmap integrates organically into satellite imagery
      let edgeFade = 1;
      if (feather) {
        const dx = (u - 0.5) * 2;
        const dy = (v - 0.5) * 2;
        const dist = Math.hypot(dx, dy);
        edgeFade = clamp(1 - (dist - 0.78) / 0.24, 0, 1);
      }

      // Subtle isotherm contour brightening around strong anomaly bands (0.65 & 0.80)
      const nearIso =
        Math.abs(val - 0.65) < 0.016 || Math.abs(val - 0.8) < 0.016 ? 1 : 0;

      const idx = (y * size + x) * 4;
      px[idx] = nearIso ? Math.min(255, r + 48) : r;
      px[idx + 1] = nearIso ? Math.min(255, g + 44) : g;
      px[idx + 2] = nearIso ? Math.min(255, b + 36) : b;
      // Stronger opacity on thermal anomalies, softer on neutral background
      const intensityAlpha = lerp(148, 232, clamp(val * 1.15, 0, 1));
      px[idx + 3] = Math.round(intensityAlpha * edgeFade);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Renders a smooth, bilinearly interpolated 216x216 Thermal Infrared Anomaly PNG data URL
 * with subtle isotherm contour emphasis and circular scan edge feathering for Leaflet L.imageOverlay.
 */
export function buildThermalAnomalyOverlayDataUrl(
  data: ThermalInfraredAnomalyData,
  phase: ThermalAnomalyPhase
): string {
  const canvas = buildThermalAnomalyCanvas(data, phase, { featherEdges: true });
  return canvas ? canvas.toDataURL('image/png') : '';
}

/**
 * Bilinearly samples the nearest/interpolated thermal metrics at a clicked lat/lng inside bounds.
 */
export function sampleThermalAtLatLng(
  data: ThermalInfraredAnomalyData,
  lat: number,
  lng: number
): ThermalAnomalyGridCell | null {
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
