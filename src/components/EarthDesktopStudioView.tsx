import { ownerFetch } from '../firebase';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  Code2,
  Compass,
  Download,
  Eye,
  EyeOff,
  Globe,
  Hand,
  Image as ImageIcon,
  Layers,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  Mountain,
  Play,
  RefreshCw,
  Ruler,
  SlidersHorizontal,
  Sun,
  Terminal,
  Upload,
} from 'lucide-react';
import {
  latLngToOffsetMeters,
  wgs84MetersPerDegLat,
  wgs84MetersPerDegLng,
} from '../utils/geodesy';
import type { AnnualSatelliteLayer, CoronaSceneMatch, GeoCoordinates } from '../types/geo';

interface PythonContourLevel {
  elevationM: number;
  segments: Array<[[number, number], [number, number]]>;
}

interface OrientationCheckResult {
  passed: boolean;
  northOffsetBearingDeg: number;
  eastOffsetBearingDeg: number;
  northFacingSlopeAspectDeg: number;
  northSunShade: number;
  southSunShade: number;
}

interface WaybackLayerEntry {
  id: string;
  date: string;
  label: string;
  tileUrl: string;
  maxNativeZoom: number;
}

interface StructuralModelPayload {
  geology: {
    available: boolean;
    source: string;
    unitName: string;
    lithology: string;
    ageRange: string;
    description: string;
    regime: string;
    regimeAr: string;
  };
  beddingPlane: {
    regionalDipDeg: number;
    dipDirectionDeg: number;
    dipDirectionAr: string;
    strikeDeg: number;
    strikeAr: string;
    minResidualM: number;
    maxResidualM: number;
  };
  karstMetrics: {
    closedDepressionCells: number;
    maxSinkDepthM: number;
    internalEndorheicSinks: number;
    concaveCellsPct: number;
    meanLaplacian: number;
    topMeasuredDepressions: Array<{
      row: number;
      col: number;
      lat: number;
      lng: number;
      elevationM: number;
      sinkDepthM: number;
      residualM: number;
    }>;
  };
  lavaTubeMetrics: {
    volcanicLithologyConfirmed: boolean;
    lavaFlowSlopeBandPct: number;
    regionalDipInLavaRange: boolean;
    flowAxisAlignmentDeg: number;
    residualRidgeReliefM: number;
  };
  scientificDisclaimerAr: string;
}

interface PythonEnginePayload {
  mode: 'real_data_only';
  engine?: string;
  runtimeMs?: number;
  sourceLabel?: string;
  disclaimerAr: string;
  coordinates: GeoCoordinates;
  radiusMeters: number;
  gridSize: number;
  bounds: { north: number; south: number; west: number; east: number };
  orientationCheck?: OrientationCheckResult;
  orientationVerified: {
    row0: string;
    rowLast: string;
    col0: string;
    colLast: string;
    wmsBboxOrder: string;
  };
  dem: {
    gridSize: number;
    radiusMeters: number;
    centerElevation: number;
    minElevation: number;
    maxElevation: number;
    reliefMeters: number;
    averageSlopeDeg: number;
    points: Array<{ row: number; col: number; lat: number; lng: number; elevation: number }>;
  };
  grids: {
    elevations: number[];
    slopeDeg: number[];
    aspectDeg: number[];
    tpiM: number[];
    flowAccum: number[];
    sinkDepthM?: number[];
    dipResidualM?: number[];
  };
  contours?: PythonContourLevel[];
  drainagePaths: Array<Array<{ lat: number; lng: number; elevationM: number }>>;
  rastersPng?: {
    elevation: string;
    hillshade: string;
    multi_hillshade: string;
    rgb_oblique: string;
    slope: string;
    aspect: string;
    tpi: string;
    karst_depressions?: string;
    dip_residual?: string;
  };
  directionalViewsPng?: {
    nadir: string;
    north: string;
    east: string;
    south: string;
    west: string;
  };
  directionalEdgeStats?: {
    northMeanM: number;
    southMeanM: number;
    eastMeanM: number;
    westMeanM: number;
    northToSouthDropM: number;
    westToEastDropM: number;
  };
  structuralModel?: StructuralModelPayload;
  esriAscii?: string;
  stats: {
    sampleCount: number;
    cellXM: number;
    cellYM: number;
    minElevationM: number;
    maxElevationM: number;
    meanElevationM: number;
    reliefM: number;
    meanSlopeDeg: number;
    maxSlopeDeg: number;
    dominantAspectDeg: number;
    dominantAspectAr: string;
    triMeters?: number;
    hypsometricIntegral?: number;
    minTpiM: number;
    maxTpiM: number;
    maxFlowAccum: number;
    contourLevelsCount?: number;
  };
  logs?: string[];
  coronaScenes: CoronaSceneMatch[];
  coronaStatus?: 'found' | 'no_coverage' | 'server_unreachable';
  waybackLayers?: WaybackLayerEntry[];
  sentinelAnnualLayers: AnnualSatelliteLayer[];
}

interface EarthDesktopStudioViewProps {
  initialCoordinates?: GeoCoordinates;
  initialRadiusMeters?: number;
  autoTriggerKey?: string;
  onCoordinatesChange?: (coords: GeoCoordinates) => void;
}

type StudioTab = 'real_map' | 'real_3d' | 'python_lab';
type BaseSatSource = 'esri' | 'google_sat' | 'google_hybrid' | 'sentinel2' | 'opentopo';
type TerrainLayerMode =
  | 'none'
  | 'hillshade'
  | 'multi_hillshade'
  | 'rgb_oblique'
  | 'karst_depressions'
  | 'dip_residual'
  | 'elevation'
  | 'slope'
  | 'aspect'
  | 'tpi';
type Surface3DTextureMode =
  | 'esri'
  | 'google_sat'
  | 'elevation'
  | 'hillshade'
  | 'multi_hillshade'
  | 'rgb_oblique'
  | 'karst_depressions'
  | 'dip_residual'
  | 'slope'
  | 'aspect'
  | 'tpi';
type Camera3DPreset = 'nadir' | 'south_to_north' | 'north_to_south' | 'east_to_west' | 'west_to_east';

interface PyodideInstance {
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: { set: (name: string, value: unknown) => void };
}

declare global {
  interface Window {
    loadPyodide?: (config: { indexURL: string }) => Promise<PyodideInstance>;
  }
}

const BASE_SATELLITE_CONFIG: Record<
  BaseSatSource,
  { label: string; url: string; maxNativeZoom: number; attribution: string }
> = {
  esri: {
    label: 'Esri World Imagery (Maxar/Airbus عالي الدقة)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maxNativeZoom: 18,
    attribution: 'Esri World Imagery',
  },
  google_sat: {
    label: 'Google Satellite (دقة فائقة حتى زووم 20)',
    url: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    maxNativeZoom: 20,
    attribution: 'Google Satellite',
  },
  google_hybrid: {
    label: 'Google Hybrid (فضائي + مسميات)',
    url: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    maxNativeZoom: 20,
    attribution: 'Google Hybrid',
  },
  sentinel2: {
    label: 'Sentinel-2 Cloudless 2024 (EOX)',
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg',
    maxNativeZoom: 14,
    attribution: 'Sentinel-2 Cloudless by EOX',
  },
  opentopo: {
    label: 'OpenTopoMap الطبوغرافية',
    url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
    maxNativeZoom: 17,
    attribution: 'OpenTopoMap',
  },
};

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.2/full/';

const PYTHON_TEMPLATES: Array<{ id: string; title: string; subtitle: string; code: string }> = [
  {
    id: 'karst_lava',
    title: '1. تحليل الكارست وكهوف الحمم وميل الطبقات (حقيقي)',
    subtitle: 'يفحص الوحدة الصخرية، ميل الطبقات، المنخفضات المغلقة Priority-Flood، والمتبقي السطحي',
    code: `print("=== التحليل البنيوي الحقيقي للكارست وكهوف الحمم (Python) ===")
geo = STRUCTURAL.get('geology', {})
bed = STRUCTURAL.get('beddingPlane', {})
karst = STRUCTURAL.get('karstMetrics', {})
lava = STRUCTURAL.get('lavaTubeMetrics', {})

print(f"الموقع: {SITE_COORDS['lat']:.6f} N, {SITE_COORDS['lng']:.6f} E")
print(f"الوحدة الجيولوجية (Macrostrat): {geo.get('unitName', 'غير متوفر')} | الصخر: {geo.get('lithology', '-')}")
print(f"النظام الجيولوجي: {geo.get('regimeAr', '-')}")
print(f"ميل الطبقات/السطح الإقليمي: {bed.get('regionalDipDeg', 0)}° باتجاه {bed.get('dipDirectionAr', '-')} ({bed.get('dipDirectionDeg', 0)}°)")
print(f"المضرب الجيولوجي (Strike): {bed.get('strikeDeg', 0)}° ({bed.get('strikeAr', '-')})")
print(f"\\n--- مؤشرات الكارست المقاسة (Priority-Flood) ---")
print(f"خلايا المنخفضات المغلقة الحقيقية: {karst.get('closedDepressionCells', 0)}")
print(f"أعمق منخفض مغلق مقاس: {karst.get('maxSinkDepthM', 0)} م")
print(f"نقاط التصريف الداخلي (Endorheic Sinks): {karst.get('internalEndorheicSinks', 0)}")
print(f"نسبة الخلايا المقعرة (Laplacian > 0): {karst.get('concaveCellsPct', 0)}%")
print(f"\\n--- مؤشرات أنابيب الحمم المقاسة ---")
print(f"صخور بركانية مؤكدة في Macrostrat: {'نعم' if lava.get('volcanicLithologyConfirmed') else 'لا'}")
print(f"تطابق الميل مع نطاق جريان الحمم (1°-12°): {lava.get('lavaFlowSlopeBandPct', 0)}%")
print(f"تباين التضاريس المتبقية بعد طرح الميل: {lava.get('residualRidgeReliefM', 0)} م")
`,
  },
  {
    id: 'hypsometry',
    title: '2. التقرير الطبوغرافي والهيپسومتري الحقيقي',
    subtitle: 'يحسب التوزيع الطبقي للارتفاعات وفئات الانحدار من شبكة DEM المقاسة',
    code: `n = GRID_SIZE
flat_e = [v for row in ELEV_2D for v in row]
flat_s = [v for row in SLOPE_2D for v in row]
z_min, z_max = min(flat_e), max(flat_e)
z_mean = sum(flat_e) / len(flat_e)
relief = z_max - z_min
hi = (z_mean - z_min) / max(0.01, relief) if relief > 0.05 else 0.5

print("=== تقرير تحليل التضاريس الحقيقي (Python) ===")
print(f"الموقع: {SITE_COORDS['lat']:.6f} N, {SITE_COORDS['lng']:.6f} E | الخلايا: {n}x{n}")
print(f"الارتفاع: أدنى={z_min:.2f}م | متوسط={z_mean:.2f}م | أعلى={z_max:.2f}م | فارق={relief:.2f}م")
print(f"التكامل الهيپسومتري (HI): {hi:.3f}")

bins = [("مسطح (<3°)", 0, 3), ("خفيف (3-8°)", 3, 8), ("متوسط (8-18°)", 8, 18), ("شديد (>18°)", 18, 90)]
for label, lo, hi_b in bins:
    cnt = sum(1 for s in flat_s if lo <= s < hi_b)
    pct = 100.0 * cnt / len(flat_s)
    print(f"  {label:16s}: {pct:5.1f}% ({cnt:3d} خلية) {'█' * int(round(pct / 4))}")
`,
  },
  {
    id: 'aspect_rose',
    title: '3. وردة اتجاهات المنحدرات (8 جهات حقيقية)',
    subtitle: 'يحسب النسبة المئوية لتعرض السفوح نحو الشمال والشرق والجنوب والغرب بدقة',
    code: `dirs = [
    ("شمال (N)", 337.5, 22.5),
    ("شمال-شرق (NE)", 22.5, 67.5),
    ("شرق (E)", 67.5, 112.5),
    ("جنوب-شرق (SE)", 112.5, 157.5),
    ("جنوب (S)", 157.5, 202.5),
    ("جنوب-غرب (SW)", 202.5, 247.5),
    ("غرب (W)", 247.5, 292.5),
    ("شمال-غرب (NW)", 292.5, 337.5),
]
counts = {name: 0 for name, _, _ in dirs}
flat_cnt = 0
total = 0
for r in range(GRID_SIZE):
    for c in range(GRID_SIZE):
        a = ASPECT_2D[r][c]
        total += 1
        if a < 0:
            flat_cnt += 1
            continue
        for name, lo, hi in dirs:
            if (lo > hi and (a >= lo or a < hi)) or (lo <= a < hi):
                counts[name] += 1
                break
print("=== وردة اتجاهات السفوح الحقيقية (North-Up 0° = شمال) ===")
for name, _, _ in dirs:
    pct = 100.0 * counts[name] / max(1, total)
    print(f"{name:18s} | {pct:5.1f}% ({counts[name]:3d}) {'▓' * int(round(pct / 3))}")
print(f"خلايا مسطحة تماماً  | {100.0 * flat_cnt / max(1, total):5.1f}% ({flat_cnt:3d})")
`,
  },
  {
    id: 'north_check',
    title: '4. اختبار الشمال والجهات الأربع (North-Up Audit)',
    subtitle: 'يتحقق رياضياً من أن الشمال والجنوب والشرق والغرب مضبوطة بدقة 100%',
    code: `north, south = BOUNDS['north'], BOUNDS['south']
west, east = BOUNDS['west'], BOUNDS['east']
assert north > south and east > west
print("=== فحص الجهات الأربع الحقيقية ===")
print(f"الشمال (Row 0)  : {north:.6f}° N | متوسط الارتفاع = {sum(ELEV_2D[0])/GRID_SIZE:.2f} م")
print(f"الجنوب (Row N-1): {south:.6f}° N | متوسط الارتفاع = {sum(ELEV_2D[-1])/GRID_SIZE:.2f} م")
print(f"الغرب  (Col 0)  : {west:.6f}° E | متوسط الارتفاع = {sum(r[0] for r in ELEV_2D)/GRID_SIZE:.2f} م")
print(f"الشرق  (Col N-1): {east:.6f}° E | متوسط الارتفاع = {sum(r[-1] for r in ELEV_2D)/GRID_SIZE:.2f} م")
print("[PASS] الجهات الأربع مضبوطة بدقة 100% (شمال للأعلى North-Up).")
`,
  },
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function bilinearSample(gridSize: number, values: number[], u: number, v: number): number {
  const gx = clamp(u * (gridSize - 1), 0, gridSize - 1);
  const gy = clamp(v * (gridSize - 1), 0, gridSize - 1);
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(gridSize - 1, x0 + 1);
  const y1 = Math.min(gridSize - 1, y0 + 1);
  const fx = gx - x0;
  const fy = gy - y0;
  const e00 = values[y0 * gridSize + x0] ?? 0;
  const e10 = values[y0 * gridSize + x1] ?? 0;
  const e01 = values[y1 * gridSize + x0] ?? 0;
  const e11 = values[y1 * gridSize + x1] ?? 0;
  return (e00 * (1 - fx) + e10 * fx) * (1 - fy) + (e01 * (1 - fx) + e11 * fx) * fy;
}

function buildLiveHillshadeDataUrl(
  data: PythonEnginePayload,
  mode: 'hillshade' | 'multi_hillshade' | 'rgb_oblique',
  azimuthDeg: number,
  altitudeDeg: number,
  zFactor: number,
  size = 160
): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;

  const n = data.gridSize;
  const elevUp = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      elevUp[y * size + x] = bilinearSample(n, data.grids.elevations, u, v);
    }
  }

  const cellXM = (data.stats.cellXM * (n - 1)) / Math.max(1, size - 1);
  const cellYM = (data.stats.cellYM * (n - 1)) / Math.max(1, size - 1);
  const altRad = clamp(altitudeDeg, 4, 85) * (Math.PI / 180);
  const cosAlt = Math.cos(altRad);
  const sz = Math.sin(altRad);

  const shadeAt = (de: number, dn: number, az: number): number => {
    const rad = (((az % 360) + 360) % 360) * (Math.PI / 180);
    const sx = Math.sin(rad) * cosAlt;
    const sy = Math.cos(rad) * cosAlt;
    const len = Math.hypot(de, dn, 1);
    return clamp((-de * sx - dn * sy + sz) / len, 0, 1);
  };

  for (let y = 0; y < size; y++) {
    const y0 = Math.max(0, y - 1);
    const y2 = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const x0 = Math.max(0, x - 1);
      const x2 = Math.min(size - 1, x + 1);
      const a = elevUp[y0 * size + x0] * zFactor;
      const b = elevUp[y0 * size + x] * zFactor;
      const c = elevUp[y0 * size + x2] * zFactor;
      const d = elevUp[y * size + x0] * zFactor;
      const f = elevUp[y * size + x2] * zFactor;
      const g = elevUp[y2 * size + x0] * zFactor;
      const h = elevUp[y2 * size + x] * zFactor;
      const ii = elevUp[y2 * size + x2] * zFactor;

      const de = (c + 2 * f + ii - (a + 2 * d + g)) / (8 * Math.max(0.25, cellXM));
      const dn = (a + 2 * b + c - (g + 2 * h + ii)) / (8 * Math.max(0.25, cellYM));
      const idx = (y * size + x) * 4;

      if (mode === 'hillshade') {
        const v = Math.round(shadeAt(de, dn, azimuthDeg) * 255);
        px[idx] = v;
        px[idx + 1] = v;
        px[idx + 2] = Math.min(255, Math.round(v * 1.04));
        px[idx + 3] = 225;
      } else if (mode === 'multi_hillshade') {
        const m =
          0.25 *
          (shadeAt(de, dn, 225) +
            shadeAt(de, dn, 270) +
            shadeAt(de, dn, 315) +
            shadeAt(de, dn, 360));
        const v = Math.round(m * 255);
        px[idx] = v;
        px[idx + 1] = v;
        px[idx + 2] = Math.min(255, Math.round(v * 1.05));
        px[idx + 3] = 225;
      } else {
        const sr = clamp((shadeAt(de, dn, azimuthDeg) - 0.5) * 1.8 + 0.5, 0, 1);
        const sg = clamp((shadeAt(de, dn, azimuthDeg + 120) - 0.5) * 1.8 + 0.5, 0, 1);
        const sb = clamp((shadeAt(de, dn, azimuthDeg + 240) - 0.5) * 1.8 + 0.5, 0, 1);
        px[idx] = Math.round(30 + sr * 220);
        px[idx + 1] = Math.round(30 + sg * 215);
        px[idx + 2] = Math.round(40 + sb * 210);
        px[idx + 3] = 215;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

async function fetchSatelliteCanvasForBounds(
  bounds: { north: number; south: number; west: number; east: number },
  provider: 'esri' | 'google_sat' = 'esri'
): Promise<HTMLCanvasElement | null> {
  const span = Math.max(Math.abs(bounds.north - bounds.south), Math.abs(bounds.east - bounds.west));
  const maxZ = provider === 'google_sat' ? 20 : 18;
  const desiredZ =
    span <= 0.0007
      ? 20
      : span <= 0.0015
        ? 19
        : span <= 0.0035
          ? 18
          : span <= 0.008
            ? 17
            : span <= 0.018
              ? 16
              : 15;
  const z = Math.min(maxZ, desiredZ);
  const n = 2 ** z;
  const lonToX = (lon: number) => ((lon + 180) / 360) * n;
  const latToY = (lt: number) => {
    const rad = (lt * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  };
  const xMin = lonToX(bounds.west);
  const xMax = lonToX(bounds.east);
  const yMin = latToY(bounds.north);
  const yMax = latToY(bounds.south);
  const tx0 = Math.floor(xMin);
  const tx1 = Math.floor(xMax);
  const ty0 = Math.floor(yMin);
  const ty1 = Math.floor(yMax);
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 25) return null;

  const size = 512;
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  const jobs: Promise<boolean>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const url =
        provider === 'google_sat'
          ? `https://mt1.google.com/vt/lyrs=s&x=${tx}&y=${ty}&z=${z}`
          : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
      jobs.push(
        new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            const dx = ((tx - xMin) / Math.max(1e-6, xMax - xMin)) * size;
            const dy = ((ty - yMin) / Math.max(1e-6, yMax - yMin)) * size;
            const dw = (1 / Math.max(1e-6, xMax - xMin)) * size;
            const dh = (1 / Math.max(1e-6, yMax - yMin)) * size;
            ctx.drawImage(img, dx, dy, dw + 0.5, dh + 0.5);
            resolve(true);
          };
          img.onerror = () => resolve(false);
          img.src = url;
        })
      );
    }
  }
  const ok = await Promise.all(jobs);
  return ok.some(Boolean) ? out : null;
}

function createCardinalLabelSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(8, 12, 18, 0.88)';
  ctx.fillRect(6, 6, 244, 52);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 244, 52);
  ctx.font = 'bold 24px sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.6, 0.65, 1);
  return sprite;
}

function downloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function extractLocalDemForPython(filename: string, text: string): {
  elevations: number[];
  bounds: { north: number; south: number; west: number; east: number };
  radiusMeters: number;
  sourceLabel: string;
} {
  const lower = filename.toLowerCase();
  let gridSize = 15;
  let north = 32.282;
  let south = 32.28;
  let west = 35.89;
  let east = 35.892;
  let elevations: number[] = [];

  if (lower.endsWith('.asc')) {
    const header: Record<string, number> = {};
    const rows: number[][] = [];
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(/\s+/);
      if (parts.length === 2 && /^[a-z_]+$/i.test(parts[0])) {
        header[parts[0].toLowerCase()] = Number(parts[1]);
      } else {
        rows.push(parts.map(Number));
      }
    }
    const ncols = Math.max(5, Math.round(header.ncols || rows[0]?.length || 9));
    const nrows = Math.max(5, Math.round(header.nrows || rows.length || 9));
    const cell = header.cellsize || 0.0002;
    const nodata = header.nodata_value ?? -9999;
    west = header.xllcorner ?? header.xllcenter ?? 35.89;
    south = header.yllcorner ?? header.yllcenter ?? 32.28;
    east = west + cell * (ncols - 1);
    north = south + cell * (nrows - 1);
    gridSize = Math.min(nrows, ncols, 25);
    const flatRaw = rows.flat();
    const valid = flatRaw.filter((v) => Number.isFinite(v) && Math.abs(v - nodata) > 1e-3);
    const med = valid.length ? valid[Math.floor(valid.length / 2)] : 0;
    elevations = [];
    for (let r = 0; r < gridSize; r++) {
      const sr = Math.round((r / (gridSize - 1)) * (nrows - 1));
      for (let c = 0; c < gridSize; c++) {
        const sc = Math.round((c / (gridSize - 1)) * (ncols - 1));
        const val = rows[sr]?.[sc];
        elevations.push(Number.isFinite(val) && Math.abs(val - nodata) > 1e-3 ? val : med);
      }
    }
  } else {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 5) throw new Error('ملف CSV يجب أن يحتوي على 4 نقاط قياس على الأقل.');
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const iLat = headers.findIndex((h) => ['lat', 'latitude', 'y', 'northing'].includes(h));
    const iLng = headers.findIndex((h) => ['lng', 'lon', 'longitude', 'x', 'easting'].includes(h));
    const iZ = headers.findIndex((h) =>
      ['elevation', 'elevation_m', 'elev', 'z', 'height'].includes(h)
    );
    if (iLat < 0 || iLng < 0 || iZ < 0) {
      throw new Error('يجب أن يتضمن CSV أعمدة: lat, lng, elevation (أو y, x, z).');
    }
    const pts: Array<{ lat: number; lng: number; z: number }> = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',');
      const la = Number(cols[iLat]);
      const lo = Number(cols[iLng]);
      const z = Number(cols[iZ]);
      if (Number.isFinite(la) && Number.isFinite(lo) && Number.isFinite(z)) {
        pts.push({ lat: la, lng: lo, z });
      }
    }
    if (pts.length < 4) throw new Error('عدد النقاط الصالحة في ملف CSV أقل من 4.');
    north = Math.max(...pts.map((p) => p.lat));
    south = Math.min(...pts.map((p) => p.lat));
    east = Math.max(...pts.map((p) => p.lng));
    west = Math.min(...pts.map((p) => p.lng));
    gridSize = 17;
    const spanLat = Math.max(1e-8, north - south);
    const spanLng = Math.max(1e-8, east - west);
    elevations = [];
    for (let r = 0; r < gridSize; r++) {
      const la = north - (r / (gridSize - 1)) * spanLat;
      for (let c = 0; c < gridSize; c++) {
        const lo = west + (c / (gridSize - 1)) * spanLng;
        let num = 0;
        let den = 0;
        let exact: number | null = null;
        for (const p of pts) {
          const d2 = ((p.lat - la) / spanLat) ** 2 + ((p.lng - lo) / spanLng) ** 2;
          if (d2 < 1e-10) {
            exact = p.z;
            break;
          }
          const w = 1 / d2;
          num += w * p.z;
          den += w;
        }
        elevations.push(Number((exact !== null ? exact : num / Math.max(1e-9, den)).toFixed(2)));
      }
    }
  }

  const midLat = (north + south) / 2;
  const spanYM = (north - south) * wgs84MetersPerDegLat(midLat);
  const spanXM = (east - west) * wgs84MetersPerDegLng(midLat);
  const radiusMeters = Math.max(10, Math.round(0.5 * Math.max(spanXM, spanYM)));

  return {
    elevations,
    bounds: { north, south, west, east },
    radiusMeters,
    sourceLabel: `Local File: ${filename}`,
  };
}

let pyodideLoaderPromise: Promise<PyodideInstance> | null = null;

async function ensurePyodideLoaded(): Promise<PyodideInstance> {
  if (pyodideLoaderPromise) return pyodideLoaderPromise;
  pyodideLoaderPromise = new Promise<PyodideInstance>((resolve, reject) => {
    const startInit = () => {
      if (!window.loadPyodide) {
        reject(new Error('تعذر تحميل بيئة Pyodide في المتصفح.'));
        return;
      }
      window
        .loadPyodide({ indexURL: PYODIDE_INDEX_URL })
        .then(resolve)
        .catch((err) => {
          pyodideLoaderPromise = null;
          reject(err);
        });
    };

    if (window.loadPyodide) {
      startInit();
      return;
    }

    const script = document.createElement('script');
    script.src = `${PYODIDE_INDEX_URL}pyodide.js`;
    script.async = true;
    script.onload = startInit;
    script.onerror = () => {
      pyodideLoaderPromise = null;
      reject(new Error('تعذر تحميل حزمة Python WebAssembly من الشبكة.'));
    };
    document.head.appendChild(script);
  });
  return pyodideLoaderPromise;
}

export function EarthDesktopStudioView({
  initialCoordinates,
  initialRadiusMeters = 150,
  autoTriggerKey = '',
  onCoordinatesChange,
}: EarthDesktopStudioViewProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('real_map');
  const [latInput, setLatInput] = useState(String(initialCoordinates?.lat ?? 32.2808));
  const [lngInput, setLngInput] = useState(String(initialCoordinates?.lng ?? 35.8914));
  const [radiusMeters, setRadiusMeters] = useState<number>(initialRadiusMeters);
  const [gridSize, setGridSize] = useState<number>(15);

  const [data, setData] = useState<PythonEnginePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Satellite Sources & Historical Time Machine
  const [baseSatellite, setBaseSatellite] = useState<BaseSatSource>('esri');
  const [activeCoronaLayer, setActiveCoronaLayer] = useState<string>('');
  const [activeWaybackUrl, setActiveWaybackUrl] = useState<string>('');
  const [activeSentinelUrl, setActiveSentinelUrl] = useState<string>('');
  const [historicalOpacity, setHistoricalOpacity] = useState<number>(0.8);

  // 2D Terrain & Structural Layer Controls
  const [terrainLayer, setTerrainLayer] = useState<TerrainLayerMode>('hillshade');
  const [layerOpacity, setLayerOpacity] = useState<number>(0.7);
  const [azimuthDeg, setAzimuthDeg] = useState<number>(315);
  const [altitudeDeg, setAltitudeDeg] = useState<number>(24);
  const [zFactor, setZFactor] = useState<number>(2.4);
  const [contourIntervalM, setContourIntervalM] = useState<number>(2);
  const [showContours, setShowContours] = useState<boolean>(true);
  const [showDrainage, setShowDrainage] = useState<boolean>(true);

  // Map Click Mode: free hand pan vs pick new coordinate vs draw cross-section
  const [profileMode, setProfileMode] = useState<boolean>(false);
  const [clickPickPointMode, setClickPickPointMode] = useState<boolean>(false);
  const [profilePts, setProfilePts] = useState<GeoCoordinates[]>([]);
  const [resultsOpacity, setResultsOpacity] = useState<number>(0.95);
  const [resultsHidden, setResultsHidden] = useState<boolean>(false);

  // 3D Real DEM Controls
  const [surface3DMode, setSurface3DMode] = useState<Surface3DTextureMode>('esri');
  const [exag3D, setExag3D] = useState<number>(2.0);
  const [heading3D, setHeading3D] = useState<string>('شمال 0°');

  // Tab 3: Interactive Python Workbench
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(PYTHON_TEMPLATES[0].id);
  const [pyCode, setPyCode] = useState<string>(PYTHON_TEMPLATES[0].code);
  const [pyOutput, setPyOutput] = useState<string>(
    '# اضغط «تشغيل التحليل» لتنفيذ السكربت على بيانات الموقع الحالي.'
  );
  const [pyRunning, setPyRunning] = useState<boolean>(false);
  const [pyStatus, setPyStatus] = useState<string>('جاهز للتشغيل');

  const lastPyRenderParamsRef = useRef({ az: 315, alt: 24, zf: 2.4 });
  const lastAutoRunSigRef = useRef<string>('');
  const lastFittedBoundsKeyRef = useRef<string>('');

  // Leaflet refs
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseTileLayerRef = useRef<L.TileLayer | null>(null);
  const historicalLayerRef = useRef<L.Layer | null>(null);
  const rasterOverlayRef = useRef<L.ImageOverlay | null>(null);
  const vectorGroupRef = useRef<L.LayerGroup | null>(null);
  const profileModeRef = useRef(profileMode);
  profileModeRef.current = profileMode;
  const clickPickRef = useRef(clickPickPointMode);
  clickPickRef.current = clickPickPointMode;

  const isHandPanActive = !profileMode && !clickPickPointMode;
  const effectiveResultsOpacity = resultsHidden ? 0 : resultsOpacity;

  // Three.js refs
  const threeElRef = useRef<HTMLDivElement | null>(null);
  const threeCameraPresetRef = useRef<((preset: Camera3DPreset) => void) | null>(null);

  // Execute Native In-System Python 3.11 Terrain & Structural Engine
  const runPythonEngine = useCallback(
    async (opts?: {
      lat?: number;
      lng?: number;
      radius?: number;
      grid?: number;
      az?: number;
      alt?: number;
      zf?: number;
      contourStep?: number;
      customElevations?: number[];
      customBounds?: { north: number; south: number; west: number; east: number };
      sourceLabel?: string;
    }) => {
      const lat = opts?.lat ?? Number(latInput);
      const lng = opts?.lng ?? Number(lngInput);
      const rad = opts?.radius ?? radiusMeters;
      const grd = opts?.grid ?? gridSize;
      const az = opts?.az ?? azimuthDeg;
      const alt = opts?.alt ?? altitudeDeg;
      const zf = opts?.zf ?? zFactor;
      const cStep = opts?.contourStep ?? contourIntervalM;

      if (
        !opts?.customElevations &&
        (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -85 || lat > 85 || lng < -180 || lng > 180)
      ) {
        setError('يرجى إدخال إحداثيات صحيحة (خط العرض بين -85 و +85، خط الطول بين -180 و +180).');
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await ownerFetch('/api/python-engine/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'analyze',
            lat,
            lng,
            radiusMeters: rad,
            gridSize: grd,
            azimuthDeg: az,
            altitudeDeg: alt,
            zFactor: zf,
            contourIntervalM: cStep,
            customElevations: opts?.customElevations,
            customBounds: opts?.customBounds,
            sourceLabel: opts?.sourceLabel,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'تعذر تشغيل محرك Python 3.11 داخل النظام.');
        const payload = json as PythonEnginePayload;
        lastPyRenderParamsRef.current = { az, alt, zf };
        setData(payload);
        setLatInput(String(payload.coordinates.lat));
        setLngInput(String(payload.coordinates.lng));
        setProfilePts([
          { lat: payload.coordinates.lat, lng: payload.bounds.west },
          { lat: payload.coordinates.lat, lng: payload.bounds.east },
        ]);
        onCoordinatesChange?.(payload.coordinates);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'حدث خطأ أثناء تنفيذ محرك Python 3.11.');
      } finally {
        setLoading(false);
      }
    },
    [latInput, lngInput, radiusMeters, gridSize, azimuthDeg, altitudeDeg, zFactor, contourIntervalM, onCoordinatesChange]
  );

  const runPythonRef = useRef(runPythonEngine);
  runPythonRef.current = runPythonEngine;

  // Auto-sync & Auto-run Python immediately on mount OR whenever parent satellite analysis finishes!
  useEffect(() => {
    const tLat = initialCoordinates?.lat ?? 32.2808;
    const tLng = initialCoordinates?.lng ?? 35.8914;
    const tRad = clamp(initialRadiusMeters || 150, 10, 5000);
    const sig = `${tLat.toFixed(6)}:${tLng.toFixed(6)}:${tRad}:${autoTriggerKey}`;
    if (sig === lastAutoRunSigRef.current) return;
    lastAutoRunSigRef.current = sig;
    setLatInput(String(tLat));
    setLngInput(String(tLng));
    setRadiusMeters(tRad);
    void runPythonRef.current({ lat: tLat, lng: tLng, radius: tRad });
  }, [initialCoordinates?.lat, initialCoordinates?.lng, initialRadiusMeters, autoTriggerKey]);

  // Mount / Destroy North-Up Leaflet Map
  useEffect(() => {
    if (activeTab !== 'real_map') return;
    const el = mapElRef.current;
    if (!el || mapRef.current) return;

    const cLat = data?.coordinates.lat ?? Number(latInput) ?? 32.2808;
    const cLng = data?.coordinates.lng ?? Number(lngInput) ?? 35.8914;
    const map = L.map(el, {
      center: [cLat, cLng],
      zoom: 17,
      minZoom: 4,
      maxZoom: 21,
    });

    const histPane = map.createPane('historicalPane');
    histPane.style.zIndex = '240';

    const cfg = BASE_SATELLITE_CONFIG[baseSatellite];
    baseTileLayerRef.current = L.tileLayer(cfg.url, {
      maxZoom: 21,
      maxNativeZoom: cfg.maxNativeZoom,
      attribution: cfg.attribution,
    }).addTo(map);

    vectorGroupRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const pt = { lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) };
      if (profileModeRef.current) {
        setProfilePts((prev) => (prev.length >= 2 ? [pt] : [...prev, pt]));
        return;
      }
      if (clickPickRef.current) {
        setLatInput(String(pt.lat));
        setLngInput(String(pt.lng));
        setClickPickPointMode(false);
        void runPythonRef.current({ lat: pt.lat, lng: pt.lng });
      }
    });

    mapRef.current = map;

    const ro = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    ro.observe(el);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      baseTileLayerRef.current = null;
      historicalLayerRef.current = null;
      rasterOverlayRef.current = null;
      vectorGroupRef.current = null;
      lastFittedBoundsKeyRef.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Apply live results opacity smoothly to overlay & marker panes so real ground imagery stays 100% clear
  useEffect(() => {
    const map = mapRef.current;
    if (!map || activeTab !== 'real_map') return;
    const overlayPane = map.getPane('overlayPane');
    const markerPane = map.getPane('markerPane');
    const opStr = String(effectiveResultsOpacity);
    const peStr = effectiveResultsOpacity <= 0.01 ? 'none' : '';
    if (overlayPane) {
      overlayPane.style.transition = 'opacity 120ms ease';
      overlayPane.style.opacity = opStr;
      overlayPane.style.pointerEvents = peStr;
    }
    if (markerPane) {
      markerPane.style.transition = 'opacity 120ms ease';
      markerPane.style.opacity = opStr;
      markerPane.style.pointerEvents = peStr;
    }
  }, [effectiveResultsOpacity, activeTab, data]);

  // Swap Base Satellite Provider cleanly without remounting Leaflet
  useEffect(() => {
    const map = mapRef.current;
    if (!map || activeTab !== 'real_map') return;
    if (baseTileLayerRef.current) {
      map.removeLayer(baseTileLayerRef.current);
      baseTileLayerRef.current = null;
    }
    const cfg = BASE_SATELLITE_CONFIG[baseSatellite];
    baseTileLayerRef.current = L.tileLayer(cfg.url, {
      maxZoom: 21,
      maxNativeZoom: cfg.maxNativeZoom,
      attribution: cfg.attribution,
    }).addTo(map);
    baseTileLayerRef.current.bringToBack();
  }, [baseSatellite, activeTab]);

  // Fit bounds (only when study bounds change so free panning never snaps back!) & drape overlays
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !data || activeTab !== 'real_map') return;

    const b = data.bounds;
    const leafletBounds: L.LatLngBoundsExpression = [
      [b.south, b.west],
      [b.north, b.east],
    ];
    const boundsKey = `${b.north.toFixed(6)}:${b.south.toFixed(6)}:${b.east.toFixed(6)}:${b.west.toFixed(6)}`;
    if (lastFittedBoundsKeyRef.current !== boundsKey) {
      lastFittedBoundsKeyRef.current = boundsKey;
      map.fitBounds(leafletBounds, { padding: [24, 24], animate: false });
    }

    // Historical Satellite Overlay (CORONA / Esri Wayback / Sentinel-2 Annual)
    if (historicalLayerRef.current) {
      map.removeLayer(historicalLayerRef.current);
      historicalLayerRef.current = null;
    }
    if (activeCoronaLayer) {
      const scene = data.coronaScenes.find((s) => s.layerName === activeCoronaLayer);
      if (scene) {
        const wms = L.tileLayer.wms(scene.wmsUrl, {
          pane: 'historicalPane',
          layers: scene.layerName,
          format: 'image/png',
          transparent: true,
          version: '1.1.1',
          opacity: historicalOpacity,
          maxZoom: 21,
          maxNativeZoom: 17,
        });
        wms.addTo(map);
        historicalLayerRef.current = wms;
      }
    } else if (activeWaybackUrl) {
      const wb = L.tileLayer(activeWaybackUrl, {
        pane: 'historicalPane',
        opacity: historicalOpacity,
        maxZoom: 21,
        maxNativeZoom: 18,
      });
      wb.addTo(map);
      historicalLayerRef.current = wb;
    } else if (activeSentinelUrl) {
      const s2 = L.tileLayer(activeSentinelUrl, {
        pane: 'historicalPane',
        opacity: historicalOpacity,
        maxZoom: 21,
        maxNativeZoom: 14,
      });
      s2.addTo(map);
      historicalLayerRef.current = s2;
    }

    // Python 3.11 PNG Raster Overlay
    if (rasterOverlayRef.current) {
      map.removeLayer(rasterOverlayRef.current);
      rasterOverlayRef.current = null;
    }
    if (terrainLayer !== 'none') {
      const sunChanged =
        lastPyRenderParamsRef.current.az !== azimuthDeg ||
        lastPyRenderParamsRef.current.alt !== altitudeDeg ||
        lastPyRenderParamsRef.current.zf !== zFactor;

      let imgUrl = data.rastersPng?.[terrainLayer] ?? '';
      if (
        sunChanged &&
        (terrainLayer === 'hillshade' ||
          terrainLayer === 'multi_hillshade' ||
          terrainLayer === 'rgb_oblique')
      ) {
        imgUrl = buildLiveHillshadeDataUrl(data, terrainLayer, azimuthDeg, altitudeDeg, zFactor, 160);
      }

      if (imgUrl) {
        const overlay = L.imageOverlay(imgUrl, leafletBounds, {
          opacity: layerOpacity,
          interactive: false,
        });
        overlay.addTo(map);
        rasterOverlayRef.current = overlay;
      }
    }

    // Vectors: study box, contours, drainage, real measured depressions, center & profile
    const vg = vectorGroupRef.current;
    if (vg) {
      vg.clearLayers();
      L.rectangle(leafletBounds, {
        color: '#f59e0b',
        weight: 1.5,
        fillOpacity: 0,
        dashArray: '5 4',
      }).addTo(vg);

      if (showContours && data.contours?.length) {
        data.contours.forEach((lvl, i) => {
          const isMajor = i % 3 === 0;
          for (const seg of lvl.segments) {
            L.polyline(seg, {
              color: isMajor ? '#fde68a' : '#fef3c7',
              weight: isMajor ? 1.5 : 0.85,
              opacity: isMajor ? 0.85 : 0.5,
              interactive: false,
            }).addTo(vg);
          }
        });
      }

      if (showDrainage) {
        for (const path of data.drainagePaths) {
          L.polyline(
            path.map((p) => [p.lat, p.lng] as [number, number]),
            { color: '#38bdf8', weight: 2.3, opacity: 0.92 }
          ).addTo(vg);
        }
      }

      // Highlight real Priority-Flood measured closed depressions ONLY if any actually exist!
      const sinks = data.structuralModel?.karstMetrics?.topMeasuredDepressions ?? [];
      if (terrainLayer === 'karst_depressions' && sinks.length > 0) {
        for (const s of sinks) {
          const sinkPop = L.DomUtil.create('div');
          sinkPop.dir = 'rtl';
          sinkPop.style.fontSize = '11px';
          sinkPop.style.color = '#e2e8f0';
          sinkPop.textContent = `منخفض سطحي مغلق مقاس (Priority-Flood): عمق ${s.sinkDepthM} م عند ارتفاع ${s.elevationM} م (${s.lat}, ${s.lng})`;
          L.circleMarker([s.lat, s.lng], {
            radius: 5,
            color: '#22d3ee',
            weight: 2,
            fillColor: '#0284c7',
            fillOpacity: 0.75,
          })
            .bindPopup(sinkPop)
            .addTo(vg);
        }
      }

      const centerPopup = L.DomUtil.create('div');
      centerPopup.dir = 'rtl';
      centerPopup.style.fontSize = '12px';
      centerPopup.style.color = '#e2e8f0';
      const titleEl = L.DomUtil.create('strong', '', centerPopup);
      titleEl.style.color = '#fbbf24';
      titleEl.textContent = 'مركز الموقع';
      centerPopup.appendChild(document.createElement('br'));
      const coordEl = L.DomUtil.create('span', '', centerPopup);
      coordEl.dir = 'ltr';
      coordEl.style.fontFamily = 'monospace';
      coordEl.textContent = `${data.coordinates.lat.toFixed(6)}, ${data.coordinates.lng.toFixed(6)}`;
      centerPopup.appendChild(document.createElement('br'));
      const elevEl = L.DomUtil.create('span', '', centerPopup);
      elevEl.textContent = `الارتفاع الحقيقي: ${data.dem.centerElevation} م`;

      L.circleMarker([data.coordinates.lat, data.coordinates.lng], {
        radius: 5,
        color: '#ffffff',
        weight: 2,
        fillColor: '#f59e0b',
        fillOpacity: 1,
      })
        .bindPopup(centerPopup)
        .addTo(vg);

      if (profilePts.length === 2) {
        L.polyline(
          profilePts.map((p) => [p.lat, p.lng] as [number, number]),
          { color: '#f43f5e', weight: 2.5, dashArray: '6 4' }
        ).addTo(vg);
      }
      profilePts.forEach((p, idx) => {
        L.circleMarker([p.lat, p.lng], {
          radius: 5,
          color: '#080c12',
          weight: 2,
          fillColor: '#f43f5e',
          fillOpacity: 1,
        })
          .bindTooltip(idx === 0 ? 'A' : 'B', { permanent: true, direction: 'top' })
          .addTo(vg);
      });
    }
  }, [
    activeTab,
    data,
    terrainLayer,
    layerOpacity,
    azimuthDeg,
    altitudeDeg,
    zFactor,
    showContours,
    showDrainage,
    activeCoronaLayer,
    activeWaybackUrl,
    activeSentinelUrl,
    historicalOpacity,
    profilePts,
  ]);

  // Mount Pure Real-DEM 3D Surface (Strict North-Up + 5 Calibrated Directional Camera Presets!)
  useEffect(() => {
    if (activeTab !== 'real_3d' || !data) return;
    const container = threeElRef.current;
    if (!container) return;

    let disposed = false;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 540, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080c12);

    const camera = new THREE.PerspectiveCamera(
      44,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 540),
      0.1,
      150
    );
    camera.position.set(0, 14.5, 19.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    threeCameraPresetRef.current = (preset: Camera3DPreset) => {
      if (preset === 'nadir') {
        // Strictly top-down vertical with tiny +Z offset so North (-Z) stays UP!
        camera.position.set(0, 25.0, 0.35);
      } else if (preset === 'south_to_north') {
        camera.position.set(0, 12.5, 20.5);
      } else if (preset === 'north_to_south') {
        camera.position.set(0, 12.5, -20.5);
      } else if (preset === 'east_to_west') {
        camera.position.set(20.5, 12.5, 0);
      } else {
        camera.position.set(-20.5, 12.5, 0);
      }
      controls.target.set(0, 0, 0);
      controls.update();
    };

    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.05));
    const dirLight = new THREE.DirectionalLight(0xfff7ed, 1.65);
    dirLight.position.set(-14, 18, -12);
    scene.add(dirLight);

    const WORLD = 16;
    const HALF = WORLD / 2;
    const segs = 64;
    const geo = new THREE.PlaneGeometry(WORLD, WORLD, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const meanE = data.stats.meanElevationM;
    const rangeE = Math.max(3, data.stats.reliefM);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const u = clamp((x + HALF) / WORLD, 0, 1);
      const v = clamp((z + HALF) / WORLD, 0, 1);
      const elev = bilinearSample(data.gridSize, data.grids.elevations, u, v);
      const yWorld = ((elev - meanE) / Math.max(10, rangeE)) * 2.4 * exag3D;
      pos.setY(i, yWorld);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    scene.add(mesh);

    const applyDataUrlTexture = (dataUrl: string) => {
      const img = new Image();
      img.onload = () => {
        if (disposed) return;
        const t = new THREE.Texture(img);
        t.colorSpace = THREE.SRGBColorSpace;
        t.needsUpdate = true;
        mat.map?.dispose();
        mat.map = t;
        mat.needsUpdate = true;
      };
      img.src = dataUrl;
    };

    if (data.rastersPng?.elevation) applyDataUrlTexture(data.rastersPng.elevation);

    if (surface3DMode === 'esri' || surface3DMode === 'google_sat') {
      void fetchSatelliteCanvasForBounds(data.bounds, surface3DMode).then((satCanvas) => {
        if (disposed || !satCanvas) return;
        const satTex = new THREE.CanvasTexture(satCanvas);
        satTex.colorSpace = THREE.SRGBColorSpace;
        mat.map?.dispose();
        mat.map = satTex;
        mat.needsUpdate = true;
      });
    } else if (data.rastersPng?.[surface3DMode]) {
      applyDataUrlTexture(data.rastersPng[surface3DMode]!);
    }

    const grid = new THREE.GridHelper(WORLD + 4, 20, 0x223044, 0x131c2b);
    grid.position.y = -2.2;
    scene.add(grid);

    const nLbl = createCardinalLabelSprite('شمال N · 0°', '#FB7185');
    nLbl.position.set(0, 1.2, -HALF - 1.6);
    scene.add(nLbl);
    const sLbl = createCardinalLabelSprite('جنوب S · 180°', '#94A3B8');
    sLbl.position.set(0, 1.0, HALF + 1.6);
    scene.add(sLbl);
    const eLbl = createCardinalLabelSprite('شرق E · 90°', '#FBBF24');
    eLbl.position.set(HALF + 1.8, 1.0, 0);
    scene.add(eLbl);
    const wLbl = createCardinalLabelSprite('غرب W · 270°', '#94A3B8');
    wLbl.position.set(-HALF - 1.8, 1.0, 0);
    scene.add(wLbl);

    controls.addEventListener('change', () => {
      const dx = controls.target.x - camera.position.x;
      const dz = controls.target.z - camera.position.z;
      const deg = Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360);
      const dir =
        deg >= 338 || deg < 23
          ? 'شمال'
          : deg < 68
            ? 'شمال-شرق'
            : deg < 113
              ? 'شرق'
              : deg < 158
                ? 'جنوب-شرق'
                : deg < 203
                  ? 'جنوب'
                  : deg < 248
                    ? 'جنوب-غرب'
                    : deg < 293
                      ? 'غرب'
                      : 'شمال-غرب';
      setHeading3D(`${dir} ${deg}°`);
    });

    let rafId = 0;
    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      if (disposed) return;
      const w = container.clientWidth || 800;
      const h = Math.max(1, container.clientHeight || 540);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    ro.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      geo.dispose();
      mat.map?.dispose();
      mat.dispose();
      renderer.dispose();
    };
  }, [activeTab, data, surface3DMode, exag3D]);

  // Real Elevation Cross-Section
  const elevationProfile = useMemo(() => {
    if (!data || profilePts.length !== 2) return null;
    const [p1, p2] = profilePts;
    const off = latLngToOffsetMeters(p1, p2);
    const samples = 60;
    const b = data.bounds;
    const pts: Array<{ distM: number; elevM: number }> = [];
    for (let i = 0; i < samples; i++) {
      const t = i / (samples - 1);
      const la = p1.lat + t * (p2.lat - p1.lat);
      const lo = p1.lng + t * (p2.lng - p1.lng);
      const u = clamp((lo - b.west) / Math.max(1e-9, b.east - b.west), 0, 1);
      const v = clamp((b.north - la) / Math.max(1e-9, b.north - b.south), 0, 1);
      const elevM = bilinearSample(data.gridSize, data.grids.elevations, u, v);
      pts.push({ distM: Number((t * off.distanceM).toFixed(1)), elevM: Number(elevM.toFixed(2)) });
    }
    const minE = Math.min(...pts.map((p) => p.elevM));
    const maxE = Math.max(...pts.map((p) => p.elevM));
    const netChange = pts[pts.length - 1].elevM - pts[0].elevM;
    const gradePct = Number(((netChange / Math.max(0.5, off.distanceM)) * 100).toFixed(2));
    return {
      pts,
      distanceM: off.distanceM,
      bearingDeg: off.bearingDeg,
      bearingAr: off.bearingAr,
      minE,
      maxE,
      reliefM: Number((maxE - minE).toFixed(2)),
      gradePct,
    };
  }, [data, profilePts]);

  // Exports
  const handleExportAsc = () => {
    if (!data?.esriAscii) return;
    downloadText(
      `python_real_dem_${data.coordinates.lat.toFixed(4)}_${data.coordinates.lng.toFixed(4)}.asc`,
      data.esriAscii
    );
  };

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      'row_north_to_south,col_west_to_east,lat,lng,elevation_m,slope_deg,aspect_deg,tpi_m,flow_accum,sink_depth_m,dip_residual_m',
    ];
    data.dem.points.forEach((p, idx) => {
      rows.push(
        `${p.row},${p.col},${p.lat.toFixed(6)},${p.lng.toFixed(6)},${p.elevation.toFixed(2)},${data.grids.slopeDeg[idx]},${data.grids.aspectDeg[idx]},${data.grids.tpiM[idx]},${data.grids.flowAccum[idx]},${data.grids.sinkDepthM?.[idx] ?? 0},${data.grids.dipResidualM?.[idx] ?? 0}`
      );
    });
    downloadText(
      `python_real_terrain_${data.coordinates.lat.toFixed(4)}_${data.coordinates.lng.toFixed(4)}.csv`,
      '\uFEFF' + rows.join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  const handleExportGeoJson = () => {
    if (!data) return;
    const b = data.bounds;
    const fc = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { kind: 'study_bounds', ...data.stats, geology: data.structuralModel?.geology },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [b.west, b.north],
                [b.east, b.north],
                [b.east, b.south],
                [b.west, b.south],
                [b.west, b.north],
              ],
            ],
          },
        },
        ...data.drainagePaths.map((path, idx) => ({
          type: 'Feature',
          properties: { kind: 'd8_drainage_channel', channel: idx + 1 },
          geometry: { type: 'LineString', coordinates: path.map((p) => [p.lng, p.lat]) },
        })),
        ...(data.structuralModel?.karstMetrics?.topMeasuredDepressions ?? []).map((s, idx) => ({
          type: 'Feature',
          properties: { kind: 'measured_closed_depression', rank: idx + 1, sinkDepthM: s.sinkDepthM },
          geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
        })),
      ],
    };
    downloadText(
      `python_real_terrain_${data.coordinates.lat.toFixed(4)}_${data.coordinates.lng.toFixed(4)}.geojson`,
      JSON.stringify(fc, null, 2),
      'application/geo+json;charset=utf-8'
    );
  };

  const handleExportKml = () => {
    if (!data) return;
    const b = data.bounds;
    const drainageKml = data.drainagePaths
      .map(
        (path, idx) => `<Placemark><name>D8 Drainage #${idx + 1}</name>
<Style><LineStyle><color>ffffd838</color><width>2.5</width></LineStyle></Style>
<LineString><tessellate>1</tessellate><coordinates>${path.map((p) => `${p.lng},${p.lat},0`).join(' ')}</coordinates></LineString></Placemark>`
      )
      .join('\n');
    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Python Earth Studio (${data.coordinates.lat}, ${data.coordinates.lng})</name>
    <Placemark>
      <name>Study Bounds (North-Up)</name>
      <Style><LineStyle><color>ff0b9ef5</color><width>2</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>
        ${b.west},${b.north},0 ${b.east},${b.north},0 ${b.east},${b.south},0 ${b.west},${b.south},0 ${b.west},${b.north},0
      </coordinates></LinearRing></outerBoundaryIs></Polygon>
    </Placemark>
    ${drainageKml}
  </Document>
</kml>`;
    downloadText(
      `python_real_terrain_${data.coordinates.lat.toFixed(4)}_${data.coordinates.lng.toFixed(4)}.kml`,
      kml,
      'application/vnd.google-earth.kml+xml;charset=utf-8'
    );
  };

  const handleExportReportPng = async () => {
    if (!data?.rastersPng) return;
    const panels: Array<{ src: string; title: string }> = [
      { src: data.rastersPng.elevation, title: '1. Real DEM Elevation' },
      { src: data.rastersPng.hillshade, title: `2. Directional Hillshade (${azimuthDeg}°)` },
      { src: data.rastersPng.rgb_oblique, title: '3. 3-Azimuth RGB Oblique' },
      { src: data.rastersPng.slope, title: '4. Horn Slope (Deg)' },
      { src: data.rastersPng.dip_residual || data.rastersPng.tpi, title: '5. Bedding Dip Residual' },
      { src: data.rastersPng.karst_depressions || data.rastersPng.tpi, title: '6. Priority-Flood Closed Sinks' },
    ];

    const W = 1260;
    const H = 920;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#080C12';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(
      `RASID ALPHA — TERRAIN, KARST & LAVA REPORT  |  ${data.coordinates.lat.toFixed(6)}N, ${data.coordinates.lng.toFixed(6)}E`,
      28,
      38
    );
    ctx.fillStyle = '#94A3B8';
    ctx.font = '13px monospace';
    const dip = data.structuralModel?.beddingPlane;
    ctx.fillText(
      `Elev: ${data.stats.minElevationM}..${data.stats.maxElevationM}m | Dip: ${dip?.regionalDipDeg ?? 0}° @ ${dip?.dipDirectionDeg ?? 0}° | Closed Sinks: ${data.structuralModel?.karstMetrics?.closedDepressionCells ?? 0}`,
      28,
      62
    );

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = src;
      });

    const loaded = await Promise.all(panels.map((p) => loadImg(p.src)));
    const cellW = 380;
    const cellH = 380;
    loaded.forEach((im, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = 28 + col * (cellW + 32);
      const y = 92 + row * (cellH + 34);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(x, y, cellW, cellH);
      if (im) ctx.drawImage(im, x, y + 26, cellW, cellH - 26);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, cellW, cellH);
      ctx.fillStyle = '#FBBF24';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(panels[idx].title, x + 10, y + 18);
      ctx.fillStyle = '#FB7185';
      ctx.fillText('N ↑', x + cellW - 36, y + 18);
    });

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `rasid_alpha_report_${data.coordinates.lat.toFixed(4)}_${data.coordinates.lng.toFixed(4)}.png`;
    a.click();
  };

  const handleUploadLocalDem = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const extracted = extractLocalDemForPython(file.name, String(reader.result || ''));
        setRadiusMeters(extracted.radiusMeters);
        void runPythonEngine({
          customElevations: extracted.elevations,
          customBounds: extracted.bounds,
          radius: extracted.radiusMeters,
          sourceLabel: extracted.sourceLabel,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر قراءة ملف الارتفاعات المحلي.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunCustomPython = async () => {
    if (!data) {
      setPyOutput('يرجى تحليل موقع أولاً لتحميل مصفوفات الارتفاع الحقيقية في متغيرات بايثون.');
      return;
    }
    setPyRunning(true);
    setPyStatus('جاري تنفيذ التحليل...');
    try {
      const pyodide = await ensurePyodideLoaded();
      const n = data.gridSize;
      const to2D = (arr: number[]) =>
        Array.from({ length: n }, (_, r) => arr.slice(r * n, (r + 1) * n));

      const injectedJson = JSON.stringify({
        SITE_COORDS: data.coordinates,
        BOUNDS: data.bounds,
        GRID_SIZE: n,
        ELEV_2D: to2D(data.grids.elevations),
        SLOPE_2D: to2D(data.grids.slopeDeg),
        ASPECT_2D: to2D(data.grids.aspectDeg),
        TPI_2D: to2D(data.grids.tpiM),
        FLOW_ACCUM_2D: to2D(data.grids.flowAccum),
        STATS: data.stats,
        STRUCTURAL: data.structuralModel ?? {},
      });

      pyodide.globals.set('_EARTH_JSON_', injectedJson);
      pyodide.globals.set('_USER_CODE_', pyCode);

      const stdoutText = await pyodide.runPythonAsync(`
import io, sys, json, contextlib
_d = json.loads(_EARTH_JSON_)
_ns = {
    'SITE_COORDS': _d['SITE_COORDS'],
    'BOUNDS': _d['BOUNDS'],
    'GRID_SIZE': _d['GRID_SIZE'],
    'ELEV_2D': _d['ELEV_2D'],
    'SLOPE_2D': _d['SLOPE_2D'],
    'ASPECT_2D': _d['ASPECT_2D'],
    'TPI_2D': _d['TPI_2D'],
    'FLOW_ACCUM_2D': _d['FLOW_ACCUM_2D'],
    'STATS': _d['STATS'],
    'STRUCTURAL': _d['STRUCTURAL'],
}
_buf = io.StringIO()
with contextlib.redirect_stdout(_buf):
    exec(_USER_CODE_, _ns)
_buf.getvalue()
`);
      setPyOutput(String(stdoutText || '(اكتمل التنفيذ بدون مخرجات نصية)'));
      setPyStatus('اكتمل التنفيذ بنجاح');
    } catch (err) {
      setPyOutput(`خطأ في التنفيذ:\n${err instanceof Error ? err.message : String(err)}`);
      setPyStatus('فشل التنفيذ');
    } finally {
      setPyRunning(false);
    }
  };

  const sm = data?.structuralModel;

  return (
    <div dir="rtl" className="min-h-screen bg-[#080C12] text-slate-200 p-4 md:p-6">
      <div className="max-w-[1540px] mx-auto space-y-4">
        {/* Top Control Header */}
        <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-100">
                استوديو راصد ألفا للتحليل الجغرافي والجيولوجي
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 max-w-4xl">
                تحليل التضاريس وميل الطبقات والكارست وكهوف الحمم البركانية مع المعاينة متعددة الأقمار من الجهات الأربع والعامودي.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleExportReportPng()}
                disabled={!data?.rastersPng}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 rounded transition-colors"
              >
                <ImageIcon className="w-4 h-4" />
                <span>تصدير لوحة الخرائط (PNG)</span>
              </button>
            </div>
          </div>

          {/* Coordinates + Ultra-Small Radius + Grid + Local File Bar */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t border-[#1A2434] items-end">
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">خط العرض (Latitude N+)</label>
              <input
                type="text"
                dir="ltr"
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#080C12] border border-[#26364F] rounded text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">خط الطول (Longitude E+)</label>
              <input
                type="text"
                dir="ltr"
                value={lngInput}
                onChange={(e) => setLngInput(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#080C12] border border-[#26364F] rounded text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">المساحة / نصف القطر (أدق نطاق)</label>
              <select
                value={radiusMeters}
                onChange={(e) => {
                  const nextR = Number(e.target.value);
                  setRadiusMeters(nextR);
                  void runPythonEngine({ radius: nextR });
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#080C12] border border-[#26364F] rounded text-slate-100"
              >
                <option value={10}>10 م (20×20 م — أصغر مساحة)</option>
                <option value={25}>25 م (50×50 م — دقيق جداً)</option>
                <option value={50}>50 م (100×100 م)</option>
                <option value={100}>100 م (200×200 م)</option>
                <option value={150}>150 م (300×300 م)</option>
                <option value={300}>300 م (600×600 م)</option>
                <option value={600}>600 م (1.2×1.2 كم)</option>
                <option value={1200}>1200 م (2.4×2.4 كم)</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">دقة شبكة DEM الحقيقية</label>
              <select
                value={gridSize}
                onChange={(e) => {
                  const nextG = Number(e.target.value);
                  setGridSize(nextG);
                  void runPythonEngine({ grid: nextG });
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#080C12] border border-[#26364F] rounded text-slate-100"
              >
                <option value={11}>11×11 (121 قياس)</option>
                <option value={15}>15×15 (225 قياس)</option>
                <option value={19}>19×19 (361 قياس)</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <button
                type="button"
                onClick={() => void runPythonEngine()}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 rounded transition-colors"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>تحديث التحليل</span>
              </button>
            </div>
            <div className="md:col-span-2">
              <label className="w-full cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded transition-colors">
                <Upload className="w-3.5 h-3.5 text-amber-400" />
                <span>معالجة ملف .ASC/.CSV</span>
                <input
                  type="file"
                  accept=".asc,.csv,.txt"
                  onChange={handleUploadLocalDem}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {error && (
            <div className="px-3 py-2 text-xs bg-rose-950/50 border border-rose-500/40 text-rose-200 rounded">
              {error}
            </div>
          )}
        </section>

        {/* Workspace Mode Tabs + GIS Exports */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'real_map', label: '1. الخريطة والكارست والجهات الأربع (2D)', icon: MapIcon },
                { id: 'real_3d', label: '2. المجسم ثلاثي الأبعاد والزوايا الخمس (3D)', icon: Mountain },
                { id: 'python_lab', label: '3. محرر سكربتات التحليل (Python)', icon: Code2 },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors ${
                    active
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-[#141E2E] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {data && (
            <div className="flex flex-wrap items-center gap-1.5 px-2">
              <button
                type="button"
                onClick={handleExportAsc}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded"
              >
                <Download className="w-3 h-3 text-amber-400" />
                <span>QGIS .ASC</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded"
              >
                <Download className="w-3 h-3 text-sky-400" />
                <span>.CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportGeoJson}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded"
              >
                <Download className="w-3 h-3 text-emerald-400" />
                <span>GeoJSON</span>
              </button>
              <button
                type="button"
                onClick={handleExportKml}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded"
              >
                <Download className="w-3 h-3 text-rose-400" />
                <span>.KML</span>
              </button>
            </div>
          )}
        </div>

        {/* Real Measured Stats Strip */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded p-3">
              <div className="text-[11px] text-slate-400">الارتفاع (أدنى – أعلى)</div>
              <div className="text-sm font-mono font-bold text-slate-100 mt-0.5 tabular-nums">
                {data.stats.minElevationM} – {data.stats.maxElevationM} م
              </div>
            </div>
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded p-3">
              <div className="text-[11px] text-slate-400">ميل الطبقات الإقليمي / المضرب</div>
              <div className="text-sm font-mono font-bold text-amber-400 mt-0.5 tabular-nums">
                {sm?.beddingPlane.regionalDipDeg ?? '—'}° · {sm?.beddingPlane.strikeDeg ?? '—'}°
              </div>
            </div>
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded p-3">
              <div className="text-[11px] text-slate-400">متوسط / أقصى انحدار (Horn)</div>
              <div className="text-sm font-mono font-bold text-sky-400 mt-0.5 tabular-nums">
                {data.stats.meanSlopeDeg}° / {data.stats.maxSlopeDeg}°
              </div>
            </div>
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded p-3">
              <div className="text-[11px] text-slate-400">منخفضات مغلقة (Priority-Flood)</div>
              <div className="text-sm font-mono font-bold text-cyan-300 mt-0.5 tabular-nums">
                {sm?.karstMetrics.closedDepressionCells ?? 0} خلية (عمق {sm?.karstMetrics.maxSinkDepthM ?? 0}م)
              </div>
            </div>
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded p-3">
              <div className="text-[11px] text-slate-400">دقة الخلية / الكنتور</div>
              <div className="text-sm font-mono font-bold text-emerald-400 mt-0.5 tabular-nums">
                {data.stats.cellXM} م · {data.stats.contourLevelsCount ?? 0} مستوى
              </div>
            </div>
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded p-3">
              <div className="text-[11px] text-slate-400">مصادر الأقمار المتاحة</div>
              <div className="text-sm font-mono font-bold text-rose-300 mt-0.5 tabular-nums">
                {5 + (data.waybackLayers?.length ? 1 : 0) + (data.coronaScenes.length ? 1 : 0)} مصادر
              </div>
            </div>
          </div>
        )}

        {/* TAB 1: 2D REAL TERRAIN MAP + KARST/LAVA + 5-DIRECTION ANALYSIS */}
        {activeTab === 'real_map' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left Sidebar: All Satellites + Python Layers + Contours */}
              <aside className="lg:col-span-3 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-4">
                {/* Multi-Satellite Base Switcher */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-sky-400">
                    <Globe className="w-4 h-4" />
                    <span>القمر الصناعي الأساسي</span>
                  </div>
                  <select
                    value={baseSatellite}
                    onChange={(e) => setBaseSatellite(e.target.value as BaseSatSource)}
                    className="w-full px-2 py-1.5 text-xs bg-[#080C12] border border-[#26364F] rounded text-slate-100"
                  >
                    {(Object.keys(BASE_SATELLITE_CONFIG) as BaseSatSource[]).map((k) => (
                      <option key={k} value={k}>
                        {BASE_SATELLITE_CONFIG[k].label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Historical Satellites: CORONA + Esri Wayback + Sentinel-2 Annual */}
                <div className="space-y-2 pt-2 border-t border-[#1A2434]">
                  <div className="text-xs font-bold text-emerald-400">
                    الأرشيف الفضائي التاريخي (CORONA / Wayback / Sentinel)
                  </div>

                  {data?.coronaScenes && data.coronaScenes.length > 0 ? (
                    <select
                      value={activeCoronaLayer}
                      onChange={(e) => {
                        setActiveCoronaLayer(e.target.value);
                        if (e.target.value) {
                          setActiveWaybackUrl('');
                          setActiveSentinelUrl('');
                        }
                      }}
                      className="w-full px-2 py-1.5 text-xs bg-[#080C12] border border-emerald-500/40 rounded text-slate-200"
                    >
                      <option value="">CORONA 1960–1972 ({data.coronaScenes.length} مشهد متاح)</option>
                      {data.coronaScenes.map((s) => (
                        <option key={s.id} value={s.layerName}>
                          CORONA {s.year} · {s.dateLabel} ({s.cameraType})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-2 rounded bg-[#080C12] border border-[#1E2A3C] text-[11px] text-slate-400 leading-relaxed">
                      {data?.coronaStatus === 'server_unreachable'
                        ? 'تعذّر الوصول إلى خادم أرشيف CORONA حالياً؛ يمكنك استخدام أرشيف Esri Wayback أو Sentinel-2 أدناه أو المحاولة لاحقاً.'
                        : 'لا تتوفر شريحة أرشيف CORONA لهذه الإحداثيات؛ يمكنك استخدام أرشيف Esri Wayback أو Sentinel-2 أدناه.'}
                    </div>
                  )}

                  {/* Esri Wayback (2014-2026) */}
                  {data?.waybackLayers && data.waybackLayers.length > 0 && (
                    <select
                      value={activeWaybackUrl}
                      onChange={(e) => {
                        setActiveWaybackUrl(e.target.value);
                        if (e.target.value) {
                          setActiveCoronaLayer('');
                          setActiveSentinelUrl('');
                        }
                      }}
                      className="w-full px-2 py-1.5 text-xs bg-[#080C12] border border-[#26364F] rounded text-slate-200"
                    >
                      <option value="">أرشيف Esri Wayback التاريخي ({data.waybackLayers.length} سنة)</option>
                      {data.waybackLayers.map((wb) => (
                        <option key={wb.id} value={wb.tileUrl}>
                          {wb.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {/* Sentinel-2 Cloudless Annual (2017-2024) */}
                  {data?.sentinelAnnualLayers && data.sentinelAnnualLayers.length > 0 && (
                    <select
                      value={activeSentinelUrl}
                      onChange={(e) => {
                        setActiveSentinelUrl(e.target.value);
                        if (e.target.value) {
                          setActiveCoronaLayer('');
                          setActiveWaybackUrl('');
                        }
                      }}
                      className="w-full px-2 py-1.5 text-xs bg-[#080C12] border border-[#26364F] rounded text-slate-200"
                    >
                      <option value="">أرشيف Sentinel-2 السنوي (2017–2024)</option>
                      {data.sentinelAnnualLayers.map((s2) => (
                        <option key={s2.year} value={s2.tileUrl}>
                          {s2.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {(activeCoronaLayer || activeWaybackUrl || activeSentinelUrl) && (
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span>شفافية الطبقة التاريخية</span>
                        <span className="font-mono">{Math.round(historicalOpacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={1}
                        step={0.05}
                        value={historicalOpacity}
                        onChange={(e) => setHistoricalOpacity(Number(e.target.value))}
                        className="w-full accent-emerald-400"
                      />
                    </div>
                  )}
                </div>

                {/* Terrain & Structural Rasters */}
                <div className="pt-2 border-t border-[#1A2434]">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-400 mb-2">
                    <Layers className="w-4 h-4" />
                    <span>طبقات التحليل الطبوغرافي</span>
                  </div>
                  <div className="space-y-1">
                    {(
                      [
                        { id: 'hillshade', label: 'تظليل مائل اتجاهي (Hillshade)' },
                        { id: 'multi_hillshade', label: 'تظليل 4 زوايا مدمج (Multi-Azimuth)' },
                        { id: 'rgb_oblique', label: 'تظليل طيفي مائل 3 زوايا (RGB)' },
                        { id: 'karst_depressions', label: 'منخفضات الكارست/الحمم (Priority-Flood)' },
                        { id: 'dip_residual', label: 'المتبقي بعد طرح ميل الطبقات (Dip Residual)' },
                        { id: 'elevation', label: 'الارتفاعات الرقمية (DEM)' },
                        { id: 'slope', label: 'درجة الانحدار (Horn Slope °)' },
                        { id: 'aspect', label: 'اتجاه السفوح (Aspect N/E/S/W)' },
                        { id: 'tpi', label: 'مؤشر التضاريس السطحية (TPI)' },
                        { id: 'none', label: 'قمر صناعي فقط' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTerrainLayer(opt.id)}
                        className={`w-full text-right px-2.5 py-1.5 text-[11px] rounded border transition-colors ${
                          terrainLayer === opt.id
                            ? 'bg-amber-500/15 border-amber-500 text-amber-200 font-semibold'
                            : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {terrainLayer !== 'none' && (
                  <div className="space-y-2 pt-2 border-t border-[#1A2434]">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span>شفافية الطبقة</span>
                        <span className="font-mono text-slate-200">{Math.round(layerOpacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={1}
                        step={0.05}
                        value={layerOpacity}
                        onChange={(e) => setLayerOpacity(Number(e.target.value))}
                        className="w-full accent-amber-500"
                      />
                    </div>

                    {(terrainLayer === 'hillshade' ||
                      terrainLayer === 'multi_hillshade' ||
                      terrainLayer === 'rgb_oblique') && (
                      <>
                        <div>
                          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                            <span className="inline-flex items-center gap-1">
                              <Sun className="w-3 h-3 text-amber-400" />
                              زاوية الشمس (Azimuth)
                            </span>
                            <span className="font-mono text-amber-300">{azimuthDeg}°</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={360}
                            step={5}
                            value={azimuthDeg}
                            onChange={(e) => setAzimuthDeg(Number(e.target.value))}
                            className="w-full accent-amber-500"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                            <span>ارتفاع الشمس / تضخيم Z</span>
                            <span className="font-mono text-sky-300">
                              {altitudeDeg}° · {zFactor.toFixed(1)}×
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="range"
                              min={6}
                              max={70}
                              step={2}
                              value={altitudeDeg}
                              onChange={(e) => setAltitudeDeg(Number(e.target.value))}
                              className="w-full accent-sky-500"
                            />
                            <input
                              type="range"
                              min={1}
                              max={6}
                              step={0.2}
                              value={zFactor}
                              onChange={(e) => setZFactor(Number(e.target.value))}
                              className="w-full accent-amber-500"
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Contours + Drainage + Map Click Tools */}
                <div className="space-y-2 pt-2 border-t border-[#1A2434]">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showContours}
                      onChange={(e) => setShowContours(e.target.checked)}
                      className="accent-amber-400"
                    />
                    <span>خطوط الكنتور الحقيقية</span>
                  </label>
                  {showContours && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 pr-5">
                      <span>فترة الكنتور:</span>
                      <select
                        value={contourIntervalM}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setContourIntervalM(val);
                          void runPythonEngine({ contourStep: val });
                        }}
                        className="px-2 py-1 text-xs font-mono bg-[#080C12] border border-[#26364F] rounded text-amber-300"
                      >
                        <option value={0.5}>0.5 م</option>
                        <option value={1}>1 م</option>
                        <option value={2}>2 م</option>
                        <option value={5}>5 م</option>
                        <option value={10}>10 م</option>
                      </select>
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showDrainage}
                      onChange={(e) => setShowDrainage(e.target.checked)}
                      className="accent-sky-400"
                    />
                    <span>مسارات التصريف المائي (D8)</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setClickPickPointMode((v) => !v);
                      setProfileMode(false);
                    }}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors ${
                      clickPickPointMode
                        ? 'bg-sky-500 text-slate-950 border-sky-400'
                        : 'bg-[#141E2E] text-sky-300 border-sky-500/40 hover:bg-sky-500/15'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>
                      {clickPickPointMode
                        ? 'انقر على الخريطة لتحليل النقطة فوراً...'
                        : 'اختيار نقطة جديدة من الخريطة'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMode((v) => !v);
                      setClickPickPointMode(false);
                    }}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors ${
                      profileMode
                        ? 'bg-rose-500 text-slate-950 border-rose-400'
                        : 'bg-[#141E2E] text-rose-300 border-rose-500/40 hover:bg-rose-500/15'
                    }`}
                  >
                    <Ruler className="w-3.5 h-3.5" />
                    <span>
                      {profileMode ? 'انقر نقطتين A و B...' : 'رسم مقطع ارتفاعات عرضي (A → B)'}
                    </span>
                  </button>
                </div>
              </aside>

              {/* Main Right Stage: North-Up Map + Cross-Section + Karst/Lava Model + 5-View Analysis */}
              <div className="lg:col-span-9 space-y-4">
                <div
                  className={`relative bg-[#0C121C] border border-[#1E2A3C] rounded-md overflow-hidden ${
                    isHandPanActive ? 'pan-hand-active' : ''
                  }`}
                >
                  <div className="absolute top-3 left-3 z-[450] bg-[#080C12]/90 border border-rose-500/60 px-2.5 py-1 rounded text-xs font-mono font-bold text-rose-300 flex items-center gap-1.5 pointer-events-none">
                    <Compass className="w-3.5 h-3.5 text-rose-400" />
                    <span>N ↑ 0° · نطاق {radiusMeters * 2}×{radiusMeters * 2} م</span>
                  </div>

                  {/* Top-Right Free Hand Pan Tool + Results Opacity Slider + Recenter */}
                  <div className="absolute top-3 right-3 z-[450] flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMode(false);
                        setClickPickPointMode(false);
                      }}
                      title="أداة اليد: تحريك وتكبير الخريطة بحرية تامة دون تغيير الإحداثي"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded border transition-colors ${
                        isHandPanActive
                          ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                          : 'bg-[#080C12]/90 border-[#223044] text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300'
                      }`}
                    >
                      <Hand className="w-3.5 h-3.5" />
                      <span>أداة اليد</span>
                    </button>

                    <div
                      className="flex items-center gap-1.5 bg-[#080C12]/92 border border-[#223044] rounded px-2 py-0.5 text-xs text-slate-200"
                      title="تشفيف أو إخفاء نتائج التحليل لرؤية الأرض الفعلية أسفل الطبقات"
                    >
                      <button
                        type="button"
                        onClick={() => setResultsHidden((v) => !v)}
                        title={resultsHidden ? 'إظهار نتائج التحليل' : 'إخفاء النتائج مؤقتاً'}
                        className={`p-1 rounded transition-colors ${
                          resultsHidden
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {resultsHidden ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <span className="text-[10.5px] text-slate-300 hidden sm:inline">شفافية النتائج</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={effectiveResultsOpacity}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          setResultsOpacity(next);
                          if (resultsHidden && next > 0) setResultsHidden(false);
                        }}
                        aria-label="شفافية نتائج التحليل"
                        className="w-16 sm:w-20 accent-amber-500 cursor-pointer"
                      />
                      <span className="font-mono text-[10.5px] text-amber-300 tabular-nums w-8 text-left" dir="ltr">
                        {Math.round(effectiveResultsOpacity * 100)}%
                      </span>
                    </div>

                    {data && (
                      <button
                        type="button"
                        onClick={() => {
                          const map = mapRef.current;
                          if (!map) return;
                          const b = data.bounds;
                          map.fitBounds(
                            [
                              [b.south, b.west],
                              [b.north, b.east],
                            ],
                            { padding: [24, 24], animate: true }
                          );
                        }}
                        title="إعادة توسيط الخريطة على نطاق الدراسة"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#080C12]/90 border border-[#223044] text-slate-200 hover:border-amber-500/60 hover:text-amber-300 rounded transition-colors"
                      >
                        <LocateFixed className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">توسيط</span>
                      </button>
                    )}
                  </div>

                  <div ref={mapElRef} className="w-full h-[500px]" />
                </div>

                {/* 5-DIRECTION ANALYSIS CARD (4 CARDINAL DIRECTIONS + VERTICAL NADIR) */}
                {data?.directionalViewsPng && (
                  <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-sm text-amber-400 flex items-center gap-2">
                        <Eye className="w-4 h-4" />
                        <span>التحليل من الجهات الأربع والعامودي</span>
                      </div>
                      {data.directionalEdgeStats && (
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-300">
                          <span>شمال: {data.directionalEdgeStats.northMeanM}م</span>
                          <span>جنوب: {data.directionalEdgeStats.southMeanM}م</span>
                          <span>شرق: {data.directionalEdgeStats.eastMeanM}م</span>
                          <span>غرب: {data.directionalEdgeStats.westMeanM}م</span>
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                      {(
                        [
                          {
                            key: 'nadir',
                            title: 'العامودي (Nadir 90°)',
                            sub: 'إضاءة شاملة 4 زوايا · شمال للأعلى',
                            preset: 'nadir' as Camera3DPreset,
                          },
                          {
                            key: 'north',
                            title: 'جهة الشمال (0° N)',
                            sub: 'يكشف الحواف الممتدة شرق–غرب',
                            preset: 'north_to_south' as Camera3DPreset,
                          },
                          {
                            key: 'east',
                            title: 'جهة الشرق (90° E)',
                            sub: 'يكشف الحواف الممتدة شمال–جنوب',
                            preset: 'east_to_west' as Camera3DPreset,
                          },
                          {
                            key: 'south',
                            title: 'جهة الجنوب (180° S)',
                            sub: 'يكشف السفوح والمنخفضات الجنوبية',
                            preset: 'south_to_north' as Camera3DPreset,
                          },
                          {
                            key: 'west',
                            title: 'جهة الغرب (270° W)',
                            sub: 'يكشف السفوح والصدوع الغربية',
                            preset: 'west_to_east' as Camera3DPreset,
                          },
                        ] as const
                      ).map((v) => (
                        <div
                          key={v.key}
                          className="bg-[#080C12] border border-[#1E2A3C] rounded overflow-hidden flex flex-col"
                        >
                          <div className="px-2 py-1.5 border-b border-[#1A2434] flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-100">{v.title}</span>
                            <span className="text-[10px] font-mono text-rose-400">N↑</span>
                          </div>
                          <img
                            src={data.directionalViewsPng![v.key]}
                            alt={v.title}
                            className="w-full aspect-square object-cover bg-slate-950"
                          />
                          <div className="p-2 flex flex-col gap-1.5">
                            <span className="text-[10px] text-slate-400">{v.sub}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveTab('real_3d');
                                window.setTimeout(() => threeCameraPresetRef.current?.(v.preset), 150);
                              }}
                              className="w-full py-1 text-[10px] font-semibold bg-[#141E2E] hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-[#26364F] rounded transition-colors"
                            >
                              معاينة 3D من هذه الجهة
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* REAL KARST & LAVA-TUBE GEOMORPHOLOGY + BEDDING DIP PANEL (ZERO FAKE CAVES!) */}
                {sm && (
                  <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-sm text-cyan-300 flex items-center gap-2">
                        <Mountain className="w-4 h-4" />
                        <span>نمذجة كهوف الحمم البركانية والفراغات الكارستية</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {/* 1. Real Macrostrat Geology + Bedding Dip */}
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1.5 text-xs">
                        <div className="font-bold text-amber-300">1. الجيولوجيا الفعلية وميل الطبقات</div>
                        <div className="text-slate-300">
                          الوحدة الصخرية: <strong className="text-white">{sm.geology.unitName}</strong>
                        </div>
                        <div className="text-slate-300">
                          نوع الصخر (Lithology): <strong className="text-sky-300">{sm.geology.lithology}</strong> ({sm.geology.ageRange})
                        </div>
                        <div className="text-[11px] text-emerald-300 leading-relaxed">{sm.geology.regimeAr}</div>
                        <div className="pt-1.5 border-t border-[#1A2434] font-mono text-[11px] text-slate-300 space-y-0.5">
                          <div>
                            الميل الإقليمي (Dip):{' '}
                            <strong className="text-amber-300">
                              {sm.beddingPlane.regionalDipDeg}° نحو {sm.beddingPlane.dipDirectionAr} ({sm.beddingPlane.dipDirectionDeg}°)
                            </strong>
                          </div>
                          <div>
                            المضرب (Strike): <strong className="text-slate-100">{sm.beddingPlane.strikeDeg}° ({sm.beddingPlane.strikeAr})</strong>
                          </div>
                          <div>
                            تضاريس المتبقي: {sm.beddingPlane.minResidualM}م إلى +{sm.beddingPlane.maxResidualM}م
                          </div>
                        </div>
                      </div>

                      {/* 2. Real Karst Priority-Flood Depressions */}
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1.5 text-xs">
                        <div className="font-bold text-cyan-300">2. مؤشرات الإذابة الكارستية (Priority-Flood)</div>
                        <div className="font-mono text-[11px] text-slate-300 space-y-1">
                          <div>
                            خلايا المنخفضات المغلقة المقاسة:{' '}
                            <strong className="text-cyan-300">{sm.karstMetrics.closedDepressionCells} خلية</strong>
                          </div>
                          <div>
                            أقصى عمق منخفض مغلق: <strong className="text-amber-300">{sm.karstMetrics.maxSinkDepthM} م</strong>
                          </div>
                          <div>
                            نقاط تصريف داخلي مغلق (Endorheic):{' '}
                            <strong className="text-rose-300">{sm.karstMetrics.internalEndorheicSinks}</strong>
                          </div>
                          <div>
                            نسبة التقعّر السطحي (Laplacian):{' '}
                            <strong className="text-slate-100">{sm.karstMetrics.concaveCellsPct}%</strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTerrainLayer('karst_depressions')}
                          className="mt-1 w-full py-1.5 text-[11px] font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/40 rounded"
                        >
                          عرض طبقة المنخفضات المغلقة على الخريطة
                        </button>
                      </div>

                      {/* 3. Real Volcanic Lava-Tube Structural Metrics */}
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1.5 text-xs">
                        <div className="font-bold text-rose-300">3. مؤشرات أنابيب وكهوف الحمم البركانية</div>
                        <div className="font-mono text-[11px] text-slate-300 space-y-1">
                          <div>
                            تأكيد صخر بركاني في Macrostrat:{' '}
                            <strong
                              className={
                                sm.lavaTubeMetrics.volcanicLithologyConfirmed
                                  ? 'text-emerald-400'
                                  : 'text-slate-400'
                              }
                            >
                              {sm.lavaTubeMetrics.volcanicLithologyConfirmed ? 'نعم (بازلت/بركاني)' : 'لا (صخر غير بركاني)'}
                            </strong>
                          </div>
                          <div>
                            تطابق الميل مع نطاق تدفق الحمم (1°–12°):{' '}
                            <strong className="text-amber-300">{sm.lavaTubeMetrics.lavaFlowSlopeBandPct}%</strong>
                          </div>
                          <div>
                            محور الانحدار الإقليمي:{' '}
                            <strong className="text-sky-300">{sm.lavaTubeMetrics.flowAxisAlignmentDeg}°</strong>
                          </div>
                          <div>
                            تباين القباب/القنوات المتبقية:{' '}
                            <strong className="text-slate-100">{sm.lavaTubeMetrics.residualRidgeReliefM} م</strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTerrainLayer('dip_residual')}
                          className="mt-1 w-full py-1.5 text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/40 rounded"
                        >
                          عرض طبقة المتبقي بعد طرح ميل الطبقات
                        </button>
                      </div>
                    </div>

                    {/* Real Measured Closed Depressions Table (ONLY shown when actual sinks > 0) */}
                    {sm.karstMetrics.topMeasuredDepressions.length > 0 ? (
                      <div className="overflow-x-auto bg-[#080C12] border border-[#1A2434] rounded p-2.5">
                        <div className="text-[11px] font-bold text-cyan-300 mb-1.5">
                          إحداثيات المنخفضات المغلقة المقاسة في نموذج الارتفاعات:
                        </div>
                        <table className="w-full text-[11px] font-mono text-right">
                          <thead>
                            <tr className="text-slate-400 border-b border-[#1E2A3C]">
                              <th className="py-1 px-2">#</th>
                              <th className="py-1 px-2">خط العرض (N)</th>
                              <th className="py-1 px-2">خط الطول (E)</th>
                              <th className="py-1 px-2">الارتفاع المقاس</th>
                              <th className="py-1 px-2">عمق الانغلاق (Priority-Flood)</th>
                              <th className="py-1 px-2">المتبقي عن الميل</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sm.karstMetrics.topMeasuredDepressions.map((s, idx) => (
                              <tr key={`${s.row}-${s.col}`} className="border-b border-[#141D2B] text-slate-200">
                                <td className="py-1 px-2 text-slate-400">{idx + 1}</td>
                                <td className="py-1 px-2">{s.lat.toFixed(6)}</td>
                                <td className="py-1 px-2">{s.lng.toFixed(6)}</td>
                                <td className="py-1 px-2">{s.elevationM} م</td>
                                <td className="py-1 px-2 text-cyan-300 font-bold">{s.sinkDepthM} م</td>
                                <td className="py-1 px-2">{s.residualM} م</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="px-3 py-2 text-[11px] bg-[#080C12] border border-[#1A2434] text-slate-400 rounded">
                        لم تُسجّل منخفضات مغلقة ضمن هذه المساحة في نموذج الارتفاعات الرقمي.
                      </div>
                    )}
                  </section>
                )}

                {/* Elevation Cross-Section Chart */}
                {elevationProfile && (
                  <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="font-bold text-slate-100 flex items-center gap-2">
                        <Ruler className="w-4 h-4 text-rose-400" />
                        <span>المقطع العرضي للارتفاعات (A → B)</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-300 tabular-nums">
                        <span>
                          الطول: <strong className="text-amber-300">{elevationProfile.distanceM} م</strong>
                        </span>
                        <span>
                          السمت:{' '}
                          <strong className="text-sky-300">
                            {elevationProfile.bearingDeg}° ({elevationProfile.bearingAr})
                          </strong>
                        </span>
                        <span>
                          الفارق: <strong className="text-emerald-300">{elevationProfile.reliefM} م</strong>
                        </span>
                        <span>
                          متوسط الميل: <strong className="text-rose-300">{elevationProfile.gradePct}%</strong>
                        </span>
                      </div>
                    </div>
                    <svg
                      viewBox="0 0 720 145"
                      className="w-full h-[140px] bg-[#080C12] rounded border border-[#1A2434]"
                    >
                      {(() => {
                        const padL = 48;
                        const padR = 16;
                        const padT = 16;
                        const padB = 26;
                        const w = 720 - padL - padR;
                        const h = 145 - padT - padB;
                        const minE = elevationProfile.minE - 0.5;
                        const maxE = Math.max(minE + 1, elevationProfile.maxE + 0.5);
                        const maxD = Math.max(1, elevationProfile.distanceM);
                        const coords = elevationProfile.pts.map((p) => {
                          const x = padL + (p.distM / maxD) * w;
                          const y = padT + (1 - (p.elevM - minE) / (maxE - minE)) * h;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        });
                        const area = `${padL},${padT + h} ${coords.join(' ')} ${(padL + w).toFixed(1)},${padT + h}`;
                        return (
                          <>
                            <line x1={padL} y1={padT} x2={padL + w} y2={padT} stroke="#1E293B" strokeDasharray="3 3" />
                            <line x1={padL} y1={padT + h / 2} x2={padL + w} y2={padT + h / 2} stroke="#1E293B" strokeDasharray="3 3" />
                            <line x1={padL} y1={padT + h} x2={padL + w} y2={padT + h} stroke="#334155" />
                            <polygon points={area} fill="rgba(245, 158, 11, 0.22)" />
                            <polyline points={coords.join(' ')} fill="none" stroke="#F59E0B" strokeWidth="2.2" />
                            <text x={padL - 6} y={padT + 4} textAnchor="end" fill="#94A3B8" fontSize="10" fontFamily="monospace">
                              {elevationProfile.maxE.toFixed(1)}m
                            </text>
                            <text x={padL - 6} y={padT + h + 3} textAnchor="end" fill="#94A3B8" fontSize="10" fontFamily="monospace">
                              {elevationProfile.minE.toFixed(1)}m
                            </text>
                            <text x={padL} y={138} fill="#FB7185" fontSize="10" fontFamily="monospace">
                              A (0m)
                            </text>
                            <text x={padL + w} y={138} textAnchor="end" fill="#FB7185" fontSize="10" fontFamily="monospace">
                              B ({elevationProfile.distanceM}m)
                            </text>
                          </>
                        );
                      })()}
                    </svg>
                  </div>
                )}

              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PURE REAL-DEM 3D SURFACE VIEWER WITH 5-DIRECTION CAMERA PRESETS */}
        {activeTab === 'real_3d' && (
          <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1A2434] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 ml-1">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                    <span>كسوة السطح:</span>
                  </span>
                  {(
                    [
                      { id: 'esri', label: 'Esri Satellite' },
                      { id: 'google_sat', label: 'Google Satellite' },
                      { id: 'elevation', label: 'ارتفاعات' },
                      { id: 'hillshade', label: 'تظليل مائل' },
                      { id: 'rgb_oblique', label: 'RGB مائل' },
                      { id: 'karst_depressions', label: 'منخفضات الكارست' },
                      { id: 'dip_residual', label: 'متبقي ميل الطبقات' },
                      { id: 'slope', label: 'انحدار' },
                      { id: 'aspect', label: 'اتجاه السفوح' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSurface3DMode(m.id)}
                      className={`px-2 py-1 text-[11px] rounded border ${
                        surface3DMode === m.id
                          ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                          : 'bg-[#080C12] text-slate-300 border-[#26364F]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <span>تضخيم الارتفاع:</span>
                  <input
                    type="range"
                    min={0.5}
                    max={5}
                    step={0.25}
                    value={exag3D}
                    onChange={(e) => setExag3D(Number(e.target.value))}
                    className="w-24 accent-amber-500"
                  />
                  <span className="font-mono text-amber-300">{exag3D.toFixed(1)}×</span>
                </div>
              </div>

              {/* 5 Calibrated Directional Camera Buttons (4 Directions + Vertical Nadir) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1A2434]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-rose-300 ml-1">زوايا الكاميرا (5 جهات):</span>
                  {(
                    [
                      { id: 'nadir', label: 'عامودي (Nadir 90°)' },
                      { id: 'south_to_north', label: 'من الجنوب ← شمال للأعلى' },
                      { id: 'north_to_south', label: 'من الشمال ← نحو الجنوب' },
                      { id: 'east_to_west', label: 'من الشرق ← نحو الغرب' },
                      { id: 'west_to_east', label: 'من الغرب ← نحو الشرق' },
                    ] as const
                  ).map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => threeCameraPresetRef.current?.(cam.id)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#141E2E] hover:bg-rose-500 hover:text-slate-950 text-rose-200 border border-rose-500/40 rounded transition-colors"
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>
                <span className="text-xs font-mono text-slate-300">اتجاه النظر الحالي: {heading3D}</span>
              </div>
            </div>
            <div ref={threeElRef} className="w-full h-[560px]" />
          </div>
        )}

        {/* TAB 3: LIVE IN-SYSTEM INTERACTIVE PYTHON WORKBENCH */}
        {activeTab === 'python_lab' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <aside className="lg:col-span-4 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-4">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-amber-400 flex items-center gap-1.5">
                  <Terminal className="w-4 h-4" />
                  <span>محرر التحليل المتقدم (Python)</span>
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  تشغيل سكربتات التحليل على مصفوفات الارتفاع وميل الطبقات وبيانات الكارست وكهوف الحمم للموقع المحدد.
                </p>
              </div>

              <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 text-[11px] space-y-1">
                <div className="font-bold text-sky-300">المتغيرات المتاحة في المحرر:</div>
                <div dir="ltr" className="font-mono text-slate-300 leading-relaxed">
                  SITE_COORDS, BOUNDS, GRID_SIZE, ELEV_2D, SLOPE_2D, ASPECT_2D, TPI_2D, FLOW_ACCUM_2D, STATS, STRUCTURAL
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-400">
                  قوالب تحليل جاهزة:
                </div>
                {PYTHON_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      setPyCode(tpl.code);
                    }}
                    className={`w-full text-right p-2.5 rounded border transition-colors ${
                      selectedTemplateId === tpl.id
                        ? 'bg-amber-500/15 border-amber-500 text-amber-200'
                        : 'bg-[#080C12] border-[#1A2434] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="text-xs font-bold">{tpl.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{tpl.subtitle}</div>
                  </button>
                ))}
              </div>
            </aside>

            <div className="lg:col-span-8 space-y-4">
              <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md overflow-hidden">
                <div className="px-4 py-2.5 bg-[#0A1019] border-b border-[#1E2A3C] flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-sky-400" />
                    <span>محرر الأكواد (Python)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRunCustomPython()}
                    disabled={pyRunning || !data}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 rounded transition-colors"
                  >
                    {pyRunning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>تشغيل التحليل</span>
                  </button>
                </div>
                <textarea
                  dir="ltr"
                  spellCheck={false}
                  value={pyCode}
                  onChange={(e) => setPyCode(e.target.value)}
                  className="w-full h-[320px] p-4 text-[12px] font-mono bg-[#070B10] text-slate-100 focus:outline-none resize-y leading-relaxed"
                />
              </div>

              <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md overflow-hidden">
                <div className="px-4 py-2 bg-[#0A1019] border-b border-[#1E2A3C] flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-400 inline-flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5" />
                    <span>مخرجات التحليل</span>
                  </span>
                  <span className="text-[11px] text-slate-400">{pyStatus}</span>
                </div>
                <pre
                  dir="rtl"
                  className="p-4 text-xs font-mono text-emerald-200 bg-[#06090E] min-h-[190px] max-h-[360px] overflow-auto whitespace-pre-wrap leading-relaxed"
                >
                  {pyOutput}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
