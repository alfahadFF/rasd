import { ownerFetch } from '../firebase';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import {
  AlertCircle,
  Crosshair,
  Download,
  Gem,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Waves,
} from 'lucide-react';
import {
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { parseCoordinatePair, parseSingleCoordinate } from '../utils/coords';
import {
  bilinearSampleDemAtLatLng,
  buildSurroundingPoints,
  latLngToOffsetMeters,
} from '../utils/geodesy';
import {
  DEFAULT_GOLD_WEIGHTS,
  recalibrateGoldProspectivity,
} from '../utils/goldProspectivity';
import type {
  GeoCoordinates,
  GoldCalibrationWeights,
  GoldDepositType,
  GoldDisplayLayer,
  GoldGridCell,
  GoldProspectivityResponse,
  GoldTargetCandidate,
  ProjectedMapPoint,
  SiteAnalysisReport,
} from '../types/geo';

interface GoldProspectivityToolProps {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  report: SiteAnalysisReport | null;
  onSelectCoordinates: (coords: GeoCoordinates) => void;
  onProjectPointToMap?: (pt: ProjectedMapPoint) => void;
}

interface HoveredGoldSample {
  lat: number;
  lng: number;
  elevationM: number;
  slopeDeg: number;
  flowAccumulation: number;
  clayHydroxylIndex: number;
  ferricIronIndex: number;
  ferrousBlackSandIndex: number;
  quartzSilicaIndex: number;
  veinGoldScore: number;
  placerGoldScore: number;
  basaltPenaltyPct: number;
}

const LAYER_CONFIG: Record<
  GoldDisplayLayer,
  {
    shortLabel: string;
    descriptionAr: string;
  }
> = {
  combined: {
    shortLabel: 'مركّب (عروق + غريني)',
    descriptionAr:
      'يعرض عروق الذهب الحرة باللون الذهبي/العنبري فوق المرتفعات ومصائد الذهب الغريني النزحي (Placer) بالأزرق السماوي في مجاري الأودية.',
  },
  vein: {
    shortLabel: 'عروق الذهب الحرة',
    descriptionAr:
      'احتمالية عروق المرو الحاملة للذهب بناءً على اقتران التحول الطيني (B11/B12) والقبعة الحديدية (Fe³⁺) والبروز البنيوي.',
  },
  placer: {
    shortLabel: 'الذهب الغريني (Placer)',
    descriptionAr:
      'مصائد الترسيب النزحي الناتجة عن التباطؤ الهيدروليكي (Slope Break) وتراكم التصريف D8 ومؤشر الرمال السوداء الثقيلة (Fe²⁺).',
  },
  clay_index: {
    shortLabel: 'مؤشر الطين (B11/B12)',
    descriptionAr:
      'امتصاص الهيدروكسيل (OH⁻ عند 2190 نانومتر) الدال على الكاؤولينيت والإيليت والسيريسيت المرافق للتحول الهيدروحراري.',
  },
  iron_gossan: {
    shortLabel: 'مؤشر الحديد (Fe³⁺/Fe²⁺)',
    descriptionAr:
      'شدة أكاسيد الحديديك المؤكسدة (الهيماتيت/الجيوثيت/الليمونيت B4/B2) والرمال السوداء الحديدية المرافقة للذهب.',
  },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): [number, number, number] {
  const k = clamp(t, 0, 1);
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * k),
    Math.round(c1[1] + (c2[1] - c1[1]) * k),
    Math.round(c1[2] + (c2[2] - c1[2]) * k),
  ];
}

function veinRampRgb(score: number): [number, number, number] {
  const t = clamp(score / 100, 0, 1);
  if (t < 0.4) return lerpRgb([14, 21, 34], [120, 53, 15], t / 0.4);
  if (t < 0.72) return lerpRgb([120, 53, 15], [245, 158, 11], (t - 0.4) / 0.32);
  return lerpRgb([245, 158, 11], [254, 240, 138], (t - 0.72) / 0.28);
}

function placerRampRgb(score: number): [number, number, number] {
  const t = clamp(score / 100, 0, 1);
  if (t < 0.4) return lerpRgb([12, 20, 32], [15, 118, 110], t / 0.4);
  if (t < 0.72) return lerpRgb([15, 118, 110], [14, 165, 233], (t - 0.4) / 0.32);
  return lerpRgb([14, 165, 233], [186, 230, 253], (t - 0.72) / 0.28);
}

function clayRampRgb(val: number): [number, number, number] {
  const t = clamp((val - 0.92) / 0.95, 0, 1);
  if (t < 0.5) return lerpRgb([18, 25, 38], [180, 115, 34], t / 0.5);
  return lerpRgb([180, 115, 34], [253, 224, 71], (t - 0.5) / 0.5);
}

function ironRampRgb(val: number): [number, number, number] {
  const t = clamp((val - 1.0) / 1.45, 0, 1);
  if (t < 0.5) return lerpRgb([20, 24, 36], [190, 52, 46], t / 0.5);
  return lerpRgb([190, 52, 46], [251, 146, 60], (t - 0.5) / 0.5);
}

function combinedGoldRgb(veinScore: number, placerScore: number): [number, number, number] {
  const v = clamp(veinScore / 100, 0, 1);
  const p = clamp(placerScore / 100, 0, 1);
  const peak = Math.max(v, p);
  if (peak < 0.36) {
    return lerpRgb([12, 18, 28], [30, 41, 59], peak / 0.36);
  }
  if (v >= p + 0.06) {
    return veinRampRgb(veinScore);
  }
  if (p >= v + 0.06) {
    return placerRampRgb(placerScore);
  }
  // Hybrid eluvial transition zone (emerald-gold)
  return lerpRgb([16, 185, 129], [250, 204, 21], clamp((peak - 0.36) / 0.64, 0, 1));
}

function bilinearSampleGoldGrid(
  grid9x9: GoldGridCell[],
  uNorm: number,
  vNorm: number
): HoveredGoldSample {
  const n = 9;
  const gx = clamp(uNorm, 0, 1) * (n - 1);
  const gy = clamp(vNorm, 0, 1) * (n - 1);
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(n - 1, x0 + 1);
  const y1 = Math.min(n - 1, y0 + 1);
  const fx = gx - x0;
  const fy = gy - y0;

  const c00 = grid9x9[y0 * n + x0];
  const c10 = grid9x9[y0 * n + x1];
  const c01 = grid9x9[y1 * n + x0];
  const c11 = grid9x9[y1 * n + x1];

  const interp = (pick: (c: GoldGridCell) => number) => {
    const top = pick(c00) * (1 - fx) + pick(c10) * fx;
    const bot = pick(c01) * (1 - fx) + pick(c11) * fx;
    return top * (1 - fy) + bot * fy;
  };

  return {
    lat: interp((c) => c.lat),
    lng: interp((c) => c.lng),
    elevationM: interp((c) => c.elevationM),
    slopeDeg: interp((c) => c.slopeDeg),
    flowAccumulation: interp((c) => c.flowAccumulation),
    clayHydroxylIndex: interp((c) => c.clayHydroxylIndex),
    ferricIronIndex: interp((c) => c.ferricIronIndex),
    ferrousBlackSandIndex: interp((c) => c.ferrousBlackSandIndex),
    quartzSilicaIndex: interp((c) => c.quartzSilicaIndex),
    veinGoldScore: interp((c) => c.veinGoldScore),
    placerGoldScore: interp((c) => c.placerGoldScore),
    basaltPenaltyPct: interp((c) => c.basaltPenaltyPct),
  };
}

export function GoldProspectivityTool({
  coordinates,
  radiusMeters,
  report,
  onSelectCoordinates,
  onProjectPointToMap,
}: GoldProspectivityToolProps) {
  const [rawData, setRawData] = useState<GoldProspectivityResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [displayLayer, setDisplayLayer] = useState<GoldDisplayLayer>('combined');
  const [weights, setWeights] = useState<GoldCalibrationWeights>(DEFAULT_GOLD_WEIGHTS);
  const [targetFilter, setTargetFilter] = useState<'all' | GoldDepositType>('all');
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [projectedFeedbackId, setProjectedFeedbackId] = useState<string | null>(null);
  const [hoveredPixel, setHoveredPixel] = useState<HoveredGoldSample | null>(null);

  const [latInput, setLatInput] = useState(coordinates.lat.toFixed(6));
  const [lngInput, setLngInput] = useState(coordinates.lng.toFixed(6));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setLatInput(coordinates.lat.toFixed(6));
    setLngInput(coordinates.lng.toFixed(6));
  }, [coordinates.lat, coordinates.lng]);

  const fetchGoldProspectivity = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await ownerFetch('/api/gold-prospectivity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: coordinates.lat,
          lng: coordinates.lng,
          radiusMeters: Math.max(80, Math.min(2000, radiusMeters)),
        }),
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.error || `تعذر تشغيل خوارزمية رصد الذهب (${resp.status})`);
      }
      const payload: GoldProspectivityResponse = await resp.json();
      setRawData(payload);
      setSelectedTargetId(payload.targets[0]?.id ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء تحليل مؤشرات الذهب الطيفية');
    } finally {
      setLoading(false);
    }
  }, [coordinates.lat, coordinates.lng, radiusMeters]);

  useEffect(() => {
    void fetchGoldProspectivity();
  }, [fetchGoldProspectivity]);

  // Live instant recalibration whenever the user tunes Clay, Iron, Hydraulic Trap, or Basalt Suppression sliders
  const data = useMemo(() => {
    if (!rawData) return null;
    return recalibrateGoldProspectivity(rawData, weights);
  }, [rawData, weights]);

  // Render interactive bilinear prospectivity map canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data || data.grid9x9.length < 81) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const img = ctx.createImageData(W, H);
    const buf = img.data;

    for (let py = 0; py < H; py++) {
      const vNorm = py / (H - 1);
      for (let px = 0; px < W; px++) {
        const uNorm = px / (W - 1);
        const s = bilinearSampleGoldGrid(data.grid9x9, uNorm, vNorm);

        let rgb: [number, number, number];
        if (displayLayer === 'combined') {
          rgb = combinedGoldRgb(s.veinGoldScore, s.placerGoldScore);
        } else if (displayLayer === 'vein') {
          rgb = veinRampRgb(s.veinGoldScore);
        } else if (displayLayer === 'placer') {
          rgb = placerRampRgb(s.placerGoldScore);
        } else if (displayLayer === 'clay_index') {
          rgb = clayRampRgb(s.clayHydroxylIndex);
        } else {
          rgb = ironRampRgb(s.ferricIronIndex);
        }

        const idx = (py * W + px) * 4;
        buf[idx] = rgb[0];
        buf[idx + 1] = rgb[1];
        buf[idx + 2] = rgb[2];
        buf[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);

    // Subtle 3x3 survey graticule
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 2; i++) {
      const x = Math.round((W * i) / 3) + 0.5;
      const y = Math.round((H * i) / 3) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Highlight strong D8 drainage channel cells on 'placer' or 'combined' layers
    if (displayLayer === 'placer' || displayLayer === 'combined') {
      const { north, south, east, west } = data.bounds;
      const spanLng = Math.max(1e-7, east - west);
      const spanLat = Math.max(1e-7, north - south);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
      for (const c of data.grid9x9) {
        if (c.flowAccumulation >= 5) {
          const cx = clamp((c.lng - west) / spanLng, 0.02, 0.98) * W;
          const cy = clamp((north - c.lat) / spanLat, 0.02, 0.98) * H;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.min(5, 2 + Math.log2(c.flowAccumulation) * 0.7), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Center crosshair
    const cx = W / 2;
    const cy = H / 2;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy);
    ctx.lineTo(cx + 9, cy);
    ctx.moveTo(cx, cy - 9);
    ctx.lineTo(cx, cy + 9);
    ctx.stroke();

    // Target candidate markers
    const { north, south, east, west } = data.bounds;
    const spanLng = Math.max(1e-7, east - west);
    const spanLat = Math.max(1e-7, north - south);

    data.targets.forEach((t, idx) => {
      const tx = clamp((t.lng - west) / spanLng, 0.05, 0.95) * W;
      const ty = clamp((north - t.lat) / spanLat, 0.05, 0.95) * H;
      const isSelected = t.id === selectedTargetId;
      const strokeColor =
        t.depositType === 'free_gold_vein'
          ? '#FACC15'
          : t.depositType === 'placer_gold'
            ? '#38BDF8'
            : '#34D399';

      ctx.beginPath();
      ctx.arc(tx, ty, isSelected ? 11.5 : 8, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? 'rgba(8, 12, 18, 0.85)' : 'rgba(8, 12, 18, 0.65)';
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), tx, ty + 0.5);
    });
  }, [data, displayLayer, selectedTargetId]);

  const handleCanvasMouseMove = (e: MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !data || data.grid9x9.length < 81) return;
    const rect = canvas.getBoundingClientRect();
    const uNorm = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const vNorm = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    setHoveredPixel(bilinearSampleGoldGrid(data.grid9x9, uNorm, vNorm));
  };

  const handleCoordSubmit = (e: FormEvent) => {
    e.preventDefault();
    const pairFromLat = parseCoordinatePair(latInput);
    if (pairFromLat) {
      onSelectCoordinates(pairFromLat);
      return;
    }
    const lat = parseSingleCoordinate(latInput, 'lat');
    const lng = parseSingleCoordinate(lngInput, 'lng');
    if (lat !== null && lng !== null) {
      onSelectCoordinates({ lat, lng });
    }
  };

  const handleProjectTarget = (target: GoldTargetCandidate) => {
    if (!onProjectPointToMap) return;
    const ptCoords: GeoCoordinates = { lat: target.lat, lng: target.lng };
    const off = latLngToOffsetMeters(coordinates, ptCoords);
    const elev =
      report?.dem && report.dem.points.length > 0
        ? bilinearSampleDemAtLatLng(report.dem, target.lat, target.lng, coordinates)
        : target.elevationM;
    const surroundingPoints = buildSurroundingPoints(ptCoords, 15, report?.dem ?? null, 8);

    const projected: ProjectedMapPoint = {
      id: `gold-${target.id}`,
      label: `${target.label} (${target.scorePct}%)`,
      lat: Number(target.lat.toFixed(6)),
      lng: Number(target.lng.toFixed(6)),
      elevationM: Number(elev.toFixed(1)),
      depthMeters: target.depositType === 'placer_gold' ? 2.5 : 6.0,
      stratumName: target.depositTypeAr,
      kind: 'target',
      dimensionsLabel: `طين B11/B12=${target.clayHydroxylIndex.toFixed(2)} · حديد Fe³⁺=${target.ferricIronIndex.toFixed(2)}`,
      originCenter: coordinates,
      distanceFromCenterM: off.distanceM,
      bearingFromCenterDeg: off.bearingDeg,
      bearingAr: off.bearingAr,
      surroundingPoints,
      shapeKind: target.depositType === 'free_gold_vein' ? 'ore_vein_network' : 'disseminated_ore_lens',
      metalCategory: 'natural_ore',
    };

    onProjectPointToMap(projected);
    setProjectedFeedbackId(target.id);
    window.setTimeout(() => {
      setProjectedFeedbackId((cur) => (cur === target.id ? null : cur));
    }, 2600);
  };

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      'Row',
      'Col',
      'Lat',
      'Lng',
      'Elevation_m',
      'Slope_deg',
      'FlowAccum_D8',
      'Clay_B11_B12',
      'Ferric_B4_B2',
      'Ferrous_BlackSand',
      'Quartz_Silica',
      'Vein_Gold_Pct',
      'Placer_Gold_Pct',
      'Basalt_Penalty_Pct',
      'Class',
    ];
    const rows = data.grid9x9.map((c) =>
      [
        c.row,
        c.col,
        c.lat.toFixed(6),
        c.lng.toFixed(6),
        c.elevationM.toFixed(1),
        c.slopeDeg.toFixed(1),
        c.flowAccumulation,
        c.clayHydroxylIndex.toFixed(3),
        c.ferricIronIndex.toFixed(3),
        c.ferrousBlackSandIndex.toFixed(3),
        c.quartzSilicaIndex.toFixed(3),
        c.veinGoldScore.toFixed(1),
        c.placerGoldScore.toFixed(1),
        c.basaltPenaltyPct.toFixed(1),
        `"${c.dominantClassAr}"`,
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gold_clay_iron_${coordinates.lat.toFixed(4)}_${coordinates.lng.toFixed(4)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredTargets = useMemo(() => {
    if (!data) return [];
    if (targetFilter === 'all') return data.targets;
    return data.targets.filter((t) => t.depositType === targetFilter);
  }, [data, targetFilter]);

  const scatterPoints = useMemo(() => {
    if (!data) return [];
    return data.grid9x9.map((c) => ({
      clay: c.clayHydroxylIndex,
      iron: c.ferricIronIndex,
      size: Math.max(30, Math.round(Math.max(c.veinGoldScore, c.placerGoldScore) * 1.4)),
      vein: c.veinGoldScore,
      placer: c.placerGoldScore,
      classLabel: c.dominantClassAr,
      color: c.dominantClassAr.startsWith('عرق ذهب')
        ? '#FACC15'
        : c.dominantClassAr.startsWith('مصيدة ذهب')
          ? '#38BDF8'
          : c.dominantClassAr.startsWith('هالة تشتت')
            ? '#34D399'
            : '#475569',
    }));
  }, [data]);

  const selectedTarget = useMemo(
    () => data?.targets.find((t) => t.id === selectedTargetId) ?? data?.targets[0] ?? null,
    [data, selectedTargetId]
  );

  return (
    <div className="max-w-7xl mx-auto px-5 py-6 space-y-6">
      {/* Header & Quick Coordinates Jump */}
      <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <Gem className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-amber-300 font-medium">
                خوارزمية التحول الطيني والحديد الطيفي (Sentinel-2 / ASTER + DEM D8)
              </span>
              {data?.locationName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-200 font-medium">{data.locationName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-300 tabular-nums" dir="ltr">
                {coordinates.lat.toFixed(5)}°, {coordinates.lng.toFixed(5)}°
              </span>
            </div>
            <h1 className="text-xl md:text-2xl font-bold text-slate-100 tracking-tight">
              رصد عروق الذهب الحرة والرواسب الغرينية النزحية (Placer Gold)
            </h1>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              تدمج الخوارزمية مؤشر الطين الهيدروكسيلي (B11/B12 للكاؤولينيت والسيريسيت) مع مؤشرات
              أكاسيد الحديد والقبعة الحديدية (Fe³⁺ B4/B2) لفصل هالات عروق المرو الحرة عن خلفية
              البازلت، وتقرنها بتحليل التصريف الهيدروليكي D8 والرمال السوداء (Fe²⁺) لتحديد مصائد
              الذهب الغريني النزحي.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2 shrink-0">
            <form
              onSubmit={handleCoordSubmit}
              className="flex flex-wrap items-end gap-2 bg-[#080C12] border border-[#1E2A3C] rounded-md p-2.5"
            >
              <div className="space-y-1">
                <label className="block text-[11px] text-slate-400">خط العرض</label>
                <input
                  type="text"
                  dir="ltr"
                  value={latInput}
                  onChange={(e) => {
                    const p = parseCoordinatePair(e.target.value);
                    if (p) onSelectCoordinates(p);
                    else setLatInput(e.target.value);
                  }}
                  className="w-28 bg-[#0C121C] border border-[#223044] focus:border-amber-500 rounded px-2 py-1.5 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] text-slate-400">خط الطول</label>
                <input
                  type="text"
                  dir="ltr"
                  value={lngInput}
                  onChange={(e) => {
                    const p = parseCoordinatePair(e.target.value);
                    if (p) onSelectCoordinates(p);
                    else setLngInput(e.target.value);
                  }}
                  className="w-28 bg-[#0C121C] border border-[#223044] focus:border-amber-500 rounded px-2 py-1.5 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>فحص الموقع</span>
              </button>
            </form>

            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchGoldProspectivity()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#141E2E] hover:bg-[#1B2940] disabled:opacity-50 text-slate-200 border border-[#26364F] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>تحديث</span>
            </button>

            <button
              type="button"
              disabled={!data}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#080C12] hover:bg-[#141E2E] disabled:opacity-40 text-slate-200 border border-[#223044] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              <span>تصدير CSV</span>
            </button>
          </div>
        </div>

        {data && (
          <div className="pt-3.5 border-t border-[#1A2434] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-semibold text-amber-300">{data.summary.verdictLabelAr}</span>
              <span className="text-slate-600" aria-hidden="true">
                |
              </span>
              <span className="text-slate-300">{data.metallogenicContext.beltNameAr}</span>
            </div>
            <div className="text-[11px] text-slate-400">
              خطر التداخل البازلتي:{' '}
              <span
                className={`font-semibold ${
                  data.metallogenicContext.basaltInterferenceRiskAr === 'مرتفع'
                    ? 'text-rose-400'
                    : data.metallogenicContext.basaltInterferenceRiskAr === 'متوسط'
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                }`}
              >
                {data.metallogenicContext.basaltInterferenceRiskAr}
              </span>
            </div>
          </div>
        )}
      </section>

      {errorMsg && (
        <div className="bg-rose-950/60 border border-rose-500/40 rounded-md p-4 flex items-center justify-between gap-3 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchGoldProspectivity()}
            className="underline text-rose-100 hover:text-white shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-12 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
          <div className="text-sm font-semibold text-slate-100">
            جارٍ تشغيل خوارزمية التحول الطيني والحديد الطيفي ونموذج التصريف D8...
          </div>
          <p className="text-xs text-slate-400 max-w-md">
            يتم تحليل نسب B11/B12 (الطين الهيدروكسيلي) و B4/B2 (القبعة الحديدية) والرمال السوداء
            Fe²⁺ مع استخلاص مصائد التباطؤ الهيدروليكي للذهب الغريني.
          </p>
        </div>
      ) : data ? (
        <>
          {/* 4 Calibrated Geophysical KPI Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-1.5">
              <div className="text-[11px] text-slate-400">ذروة احتمالية عروق الذهب الحرة</div>
              <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums">
                {data.summary.peakVeinGoldScore}%
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                خلايا تحول واعدة:{' '}
                <span className="text-slate-200">{data.summary.veinZoneCellsCount} / 81</span>
              </div>
              <div className="text-[11px] text-slate-500">
                مؤشر Crosta H-F: <span className="font-mono text-slate-300">{data.summary.meanCrostaScore}/100</span>
              </div>
            </div>

            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-1.5">
              <div className="text-[11px] text-slate-400">ذروة مصائد الذهب الغريني (Placer)</div>
              <div className="text-2xl font-bold font-mono text-sky-400 tabular-nums">
                {data.summary.peakPlacerGoldScore}%
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                خلايا مصائد وديان:{' '}
                <span className="text-slate-200">{data.summary.placerZoneCellsCount} / 81</span>
              </div>
              <div className="text-[11px] text-slate-500">
                الرمال السوداء Fe²⁺: <span className="font-mono text-slate-300">{data.siteSpectralBaseline.meanFerrousBlackSand}</span>
              </div>
            </div>

            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-1.5">
              <div className="text-[11px] text-slate-400">مؤشر الطين الهيدروكسيلي (B11/B12)</div>
              <div className="text-2xl font-bold font-mono text-yellow-300 tabular-nums" dir="ltr">
                {data.siteSpectralBaseline.peakClayIndex.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                متوسط الموقع:{' '}
                <span className="text-slate-200">
                  {data.siteSpectralBaseline.meanClayIndex.toFixed(2)}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">كاؤولينيت / إيليت / سيريسيت (OH⁻)</div>
            </div>

            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-1.5">
              <div className="text-[11px] text-slate-400">مؤشر الحديد والقبعة الحديدية (B4/B2)</div>
              <div className="text-2xl font-bold font-mono text-rose-400 tabular-nums" dir="ltr">
                {data.siteSpectralBaseline.peakFerricIndex.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                متوسط Fe³⁺:{' '}
                <span className="text-slate-200">
                  {data.siteSpectralBaseline.meanFerricIndex.toFixed(2)}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                كبح البازلت النشط:{' '}
                <span className="font-mono text-emerald-400">{weights.basaltSuppressionPct}%</span>
              </div>
            </div>
          </section>

          {/* Main Asymmetric Split Console */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left/Right Column 1: Interactive Bilinear Prospectivity Map + Calibration Sliders */}
            <div className="lg:col-span-5 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-400" />
                  <span>خريطة احتمالية الذهب الطيفية والهيدروليكية</span>
                </h2>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {data.radiusMeters * 2}×{data.radiusMeters * 2} م
                </span>
              </div>

              {/* 5 Scientific Layer Buttons */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {(
                  [
                    'combined',
                    'vein',
                    'placer',
                    'clay_index',
                    'iron_gossan',
                  ] as GoldDisplayLayer[]
                ).map((layerId) => (
                  <button
                    key={layerId}
                    type="button"
                    onClick={() => setDisplayLayer(layerId)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded border text-center transition-colors whitespace-nowrap truncate ${
                      displayLayer === layerId
                        ? 'bg-amber-500/15 border-amber-400 text-amber-200'
                        : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-200 hover:border-[#2C3E58]'
                    }`}
                  >
                    {LAYER_CONFIG[layerId].shortLabel}
                  </button>
                ))}
              </div>

              {/* Interactive Canvas Viewport */}
              <div className="relative bg-[#06090F] border border-[#223044] rounded overflow-hidden">
                <div className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[10px] font-mono text-slate-300/80 bg-[#080C12]/75 px-1.5 py-0.5 rounded pointer-events-none z-10">
                  N · شمال
                </div>
                <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] font-mono text-slate-300/80 bg-[#080C12]/75 px-1.5 py-0.5 rounded pointer-events-none z-10">
                  S · جنوب
                </div>
                <canvas
                  ref={canvasRef}
                  width={320}
                  height={320}
                  onMouseMove={handleCanvasMouseMove}
                  onMouseLeave={() => setHoveredPixel(null)}
                  className="w-full aspect-square block cursor-crosshair"
                />
              </div>

              {/* Dynamic Colorbar Legend */}
              <div className="space-y-1.5">
                {displayLayer === 'combined' ? (
                  <>
                    <div
                      className="h-2.5 w-full rounded-sm border border-[#1E2A3C]"
                      style={{
                        background:
                          'linear-gradient(90deg, #0ea5e9 0%, #10b981 32%, #1e293b 50%, #f59e0b 75%, #fef08a 100%)',
                      }}
                    />
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span className="text-sky-300">مصائد غرينية (Placer)</span>
                      <span>خلفية</span>
                      <span className="text-amber-300">عروق ذهب حرة</span>
                    </div>
                  </>
                ) : displayLayer === 'placer' ? (
                  <>
                    <div
                      className="h-2.5 w-full rounded-sm border border-[#1E2A3C]"
                      style={{
                        background: 'linear-gradient(90deg, #0c1420 0%, #0f766e 45%, #0ea5e9 75%, #bae6fd 100%)',
                      }}
                    />
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400" dir="ltr">
                      <span>0%</span>
                      <span>50% (تجمع طميي)</span>
                      <span>100% (مصيدة غريني)</span>
                    </div>
                  </>
                ) : displayLayer === 'iron_gossan' ? (
                  <>
                    <div
                      className="h-2.5 w-full rounded-sm border border-[#1E2A3C]"
                      style={{
                        background: 'linear-gradient(90deg, #141824 0%, #be342e 50%, #fb923c 100%)',
                      }}
                    />
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400" dir="ltr">
                      <span>1.0 (ضعيف)</span>
                      <span>1.75 (أكسدة حديد)</span>
                      <span>2.45+ (قبعة حديدية)</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="h-2.5 w-full rounded-sm border border-[#1E2A3C]"
                      style={{
                        background: 'linear-gradient(90deg, #0e1522 0%, #9a4a12 45%, #f59e0b 75%, #fef08a 100%)',
                      }}
                    />
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400" dir="ltr">
                      <span>{displayLayer === 'clay_index' ? '0.92' : '0%'}</span>
                      <span>{displayLayer === 'clay_index' ? '1.38 (تحول طيني)' : '50%'}</span>
                      <span>{displayLayer === 'clay_index' ? '1.88+ (كاؤولينيت قوي)' : '100%'}</span>
                    </div>
                  </>
                )}
              </div>

              {/* Live Pixel Telemetry Inspector */}
              <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 text-[11px] space-y-1.5">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="flex items-center gap-1.5 font-medium text-slate-200">
                    <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                    <span>مسبار البكسل الطيفي</span>
                  </span>
                  {hoveredPixel && (
                    <span className="font-mono text-slate-300 tabular-nums" dir="ltr">
                      {hoveredPixel.lat.toFixed(5)}°, {hoveredPixel.lng.toFixed(5)}°
                    </span>
                  )}
                </div>
                {hoveredPixel ? (
                  <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums" dir="ltr">
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-[10px] text-slate-500">Vein / Placer</div>
                      <div>
                        <span className="text-amber-300">{hoveredPixel.veinGoldScore.toFixed(0)}%</span>
                        <span className="text-slate-600"> / </span>
                        <span className="text-sky-400">{hoveredPixel.placerGoldScore.toFixed(0)}%</span>
                      </div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-[10px] text-slate-500">Clay / Fe³⁺</div>
                      <div>
                        <span className="text-yellow-300">{hoveredPixel.clayHydroxylIndex.toFixed(2)}</span>
                        <span className="text-slate-600"> · </span>
                        <span className="text-rose-400">{hoveredPixel.ferricIronIndex.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-[10px] text-slate-500">Fe²⁺ / FlowD8</div>
                      <div>
                        <span className="text-emerald-300">{hoveredPixel.ferrousBlackSandIndex.toFixed(2)}</span>
                        <span className="text-slate-600"> · </span>
                        <span className="text-sky-300">{hoveredPixel.flowAccumulation.toFixed(0)}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-500 leading-relaxed">
                    {LAYER_CONFIG[displayLayer].descriptionAr}
                  </p>
                )}
              </div>

              {/* Interactive Algorithm Weight Calibration Sliders */}
              <div className="bg-[#080C12] border border-[#1A2434] rounded p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-amber-400" />
                    <span>معايرة أوزان الخوارزمية لحظياً</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setWeights(DEFAULT_GOLD_WEIGHTS)}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-amber-300 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>ضبط قياسي</span>
                  </button>
                </div>

                <div className="space-y-2.5 text-[11px]">
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-400">وزن مؤشر الطين الهيدروكسيلي (OH⁻ B11/B12)</span>
                      <span className="font-mono text-yellow-300 tabular-nums">
                        ×{weights.clayWeight.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={1.8}
                      step={0.05}
                      value={weights.clayWeight}
                      onChange={(e) =>
                        setWeights((w) => ({ ...w, clayWeight: Number(e.target.value) }))
                      }
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-400">وزن أكاسيد الحديد والرمال السوداء (Fe³⁺/Fe²⁺)</span>
                      <span className="font-mono text-rose-400 tabular-nums">
                        ×{weights.ironWeight.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={1.8}
                      step={0.05}
                      value={weights.ironWeight}
                      onChange={(e) =>
                        setWeights((w) => ({ ...w, ironWeight: Number(e.target.value) }))
                      }
                      className="w-full accent-rose-400 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-400">وزن مصائد التباطؤ الهيدروليكي (DEM Placer)</span>
                      <span className="font-mono text-sky-400 tabular-nums">
                        ×{weights.hydraulicTrapWeight.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={1.8}
                      step={0.05}
                      value={weights.hydraulicTrapWeight}
                      onChange={(e) =>
                        setWeights((w) => ({ ...w, hydraulicTrapWeight: Number(e.target.value) }))
                      }
                      className="w-full accent-sky-400 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-400">كبح خلفية البازلت وحجر الخفان (False-Positive Guard)</span>
                      <span className="font-mono text-emerald-400 tabular-nums">
                        {weights.basaltSuppressionPct}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={weights.basaltSuppressionPct}
                      onChange={(e) =>
                        setWeights((w) => ({ ...w, basaltSuppressionPct: Number(e.target.value) }))
                      }
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Clay vs Iron Phase Diagram + Alteration Zone Breakdown + Selected Target */}
            <div className="lg:col-span-7 flex flex-col gap-5">
              {/* Clay vs Ferric Iron Alteration Phase Scatter Diagram */}
              <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-100">
                      مخطط طور التحول الطيني مقابل أكسيد الحديد (Clay B11/B12 × Ferric Fe³⁺)
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      النطاق العلوي الأيمن (طين ≥ 1.36 وحديد ≥ 1.78) يمثل البؤرة المثلى لهالات عروق
                      المرو المؤكسدة، بينما تميل مصائد الغريني (الأزرق) نحو تجمع الرمال السوداء بالأودية.
                    </p>
                  </div>
                </div>

                <div className="h-[260px] w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 12, right: 18, left: 4, bottom: 16 }}>
                      <CartesianGrid stroke="#1A2434" strokeDasharray="3 3" />
                      <XAxis
                        type="number"
                        dataKey="clay"
                        name="Clay B11/B12"
                        domain={['auto', 'auto']}
                        tick={{ fill: '#94A3B8', fontSize: 10 }}
                        stroke="#223044"
                        label={{
                          value: 'Clay Hydroxyl Index (B11/B12)',
                          position: 'insideBottom',
                          offset: -8,
                          fill: '#94A3B8',
                          fontSize: 10,
                        }}
                      />
                      <YAxis
                        type="number"
                        dataKey="iron"
                        name="Ferric B4/B2"
                        domain={['auto', 'auto']}
                        tick={{ fill: '#94A3B8', fontSize: 10 }}
                        stroke="#223044"
                        width={46}
                      />
                      <ZAxis type="number" dataKey="size" range={[28, 125]} />
                      <ReferenceLine
                        x={1.36}
                        stroke="#F59E0B"
                        strokeDasharray="4 4"
                        label={{ value: 'Clay OH⁻ ≥1.36', fill: '#FBBF24', fontSize: 10, position: 'top' }}
                      />
                      <ReferenceLine
                        y={1.78}
                        stroke="#F43F5E"
                        strokeDasharray="4 4"
                        label={{ value: 'Gossan Fe³⁺ ≥1.78', fill: '#FB7185', fontSize: 10, position: 'right' }}
                      />
                      <Tooltip
                        cursor={{ strokeDasharray: '3 3', stroke: '#475569' }}
                        contentStyle={{
                          backgroundColor: '#080C12',
                          borderColor: '#26364F',
                          borderRadius: '6px',
                          fontSize: '11px',
                          color: '#E2E8F0',
                        }}
                        formatter={(value, name) => [Number(value ?? 0).toFixed(2), String(name ?? '')]}
                      />
                      <Scatter name="خلايا الموقع (81)" data={scatterPoints}>
                        {scatterPoints.map((pt, i) => (
                          <Cell key={i} fill={pt.color} fillOpacity={0.85} />
                        ))}
                      </Scatter>
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400 pt-1">
                  <span className="text-yellow-300 font-medium">■ عرق ذهب حر</span>
                  <span className="text-sky-400 font-medium">■ مصيدة غريني (Placer)</span>
                  <span className="text-emerald-400 font-medium">■ نطاق إلوفيال مختلط</span>
                  <span className="text-slate-500">■ صخر خلفي / بازلت مكبوح</span>
                </div>
              </div>

              {/* Alteration Zones Diagnostic Breakdown */}
              <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-100">
                    توزيع نطاقات التحول الطيفي ومصائد الترسيب
                  </h2>
                  <span className="text-[11px] text-slate-400">
                    نسبة التغطية من إجمالي 81 خلية
                  </span>
                </div>

                <div className="space-y-3">
                  {data.alterationZones.map((zone) => (
                    <div key={zone.id} className="space-y-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="text-slate-200 font-medium">{zone.nameAr}</span>
                        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums" dir="ltr">
                          <span className="text-slate-500">{zone.diagnosticBandFormula}</span>
                          <span className="text-slate-200 font-semibold">{zone.coveragePct}%</span>
                        </div>
                      </div>
                      <div className="h-2 w-full bg-[#080C12] border border-[#1A2434] rounded-sm overflow-hidden">
                        <div
                          className="h-full transition-all duration-200"
                          style={{
                            width: `${clamp(zone.coveragePct, 3, 100)}%`,
                            backgroundColor: zone.colorHex,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-[#1A2434] text-xs text-slate-300 leading-relaxed space-y-1">
                  <div>{data.summary.scientificSummaryAr}</div>
                  <div className="text-[11px] text-slate-400">
                    الصخور المضيفة: <span className="text-slate-200">{data.metallogenicContext.hostLithologyAr}</span>
                    {' · '}
                    التحكم البنيوي: <span className="text-slate-200">{data.metallogenicContext.structuralControlAr}</span>
                  </div>
                </div>
              </div>

              {/* Active Selected Target Inspector */}
              {selectedTarget && (
                <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-[11px] text-slate-400">
                        <span
                          className={
                            selectedTarget.depositType === 'free_gold_vein'
                              ? 'text-amber-300 font-semibold'
                              : selectedTarget.depositType === 'placer_gold'
                                ? 'text-sky-400 font-semibold'
                                : 'text-emerald-400 font-semibold'
                          }
                        >
                          {selectedTarget.depositTypeAr}
                        </span>
                        <span className="mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span>الثقة: {selectedTarget.confidenceAr}</span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-100">{selectedTarget.label}</h3>
                    </div>

                    {onProjectPointToMap && (
                      <button
                        type="button"
                        onClick={() => handleProjectTarget(selectedTarget)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>
                          {projectedFeedbackId === selectedTarget.id
                            ? 'تم الإسقاط على الخريطة 2D'
                            : 'إسقاط نقطة التمعدن على الخريطة 2D'}
                        </span>
                      </button>
                    )}
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    {selectedTarget.geomorphologyNoteAr}
                  </p>
                  <div className="text-xs text-amber-200/90 bg-[#080C12] border border-[#1A2434] rounded px-3 py-2">
                    <span className="font-semibold text-slate-200">بروتوكول أخذ العينات الميداني: </span>
                    {selectedTarget.fieldSamplingActionAr}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Ranked Gold Exploration Targets Grid (Vein vs Placer vs Eluvial) */}
          <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <Waves className="w-4 h-4 text-sky-400" />
                  <span>الأهداف المرشحة للتحقق الميداني ({filteredTargets.length})</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  تصنيف آلي منفصل بين عروق المرو الحرة فوق الصدوع ومصائد الذهب الغريني في منعطفات
                  الأودية، مع إمكانية الإسقاط المباشر بإحداثيات WGS-84.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'الكل' },
                    { id: 'free_gold_vein', label: 'عروق ذهب حرة' },
                    { id: 'placer_gold', label: 'ذهب غريني (Placer)' },
                    { id: 'hybrid_eluvial', label: 'إلوفيال انتقالي' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTargetFilter(f.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                      targetFilter === f.id
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredTargets.map((t, idx) => {
                const isSelected = t.id === selectedTargetId;
                return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTargetId(t.id)}
                    className={`rounded-md p-4 border cursor-pointer transition-colors space-y-3 ${
                      isSelected
                        ? 'bg-[#121C2C] border-amber-400/70'
                        : 'bg-[#080C12] border-[#1E2A3C] hover:border-[#2E4260]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-sm bg-[#162032] border border-[#2B3D59] text-[11px] font-mono font-bold text-amber-300 flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="text-xs font-bold text-slate-100 truncate">
                            {t.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          <span
                            className={
                              t.depositType === 'free_gold_vein'
                                ? 'text-amber-300 font-semibold'
                                : t.depositType === 'placer_gold'
                                  ? 'text-sky-400 font-semibold'
                                  : 'text-emerald-400 font-semibold'
                            }
                          >
                            {t.depositTypeAr}
                          </span>
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          <span>العمق التقديري: {t.estimatedDepthRangeAr}</span>
                        </div>
                      </div>
                      <span
                        className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0"
                        dir="ltr"
                      >
                        {t.lat.toFixed(5)}°, {t.lng.toFixed(5)}°
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-2 text-[11px] font-mono tabular-nums" dir="ltr">
                      <div className="bg-[#0C121C] border border-[#1A2434] rounded p-2">
                        <div className="text-[10px] text-slate-500">Score</div>
                        <div
                          className={`font-bold ${
                            t.depositType === 'placer_gold' ? 'text-sky-400' : 'text-amber-300'
                          }`}
                        >
                          {t.scorePct}%
                        </div>
                      </div>
                      <div className="bg-[#0C121C] border border-[#1A2434] rounded p-2">
                        <div className="text-[10px] text-slate-500">Clay OH⁻</div>
                        <div className="font-bold text-yellow-300">
                          {t.clayHydroxylIndex.toFixed(2)}
                        </div>
                      </div>
                      <div className="bg-[#0C121C] border border-[#1A2434] rounded p-2">
                        <div className="text-[10px] text-slate-500">Fe³⁺ / Fe²⁺</div>
                        <div className="font-bold text-rose-300">
                          {t.ferricIronIndex.toFixed(2)}/{t.ferrousBlackSandIndex.toFixed(1)}
                        </div>
                      </div>
                      <div className="bg-[#0C121C] border border-[#1A2434] rounded p-2">
                        <div className="text-[10px] text-slate-500">Slope / D8</div>
                        <div className="font-bold text-slate-200">
                          {t.slopeDeg}° · {t.flowAccumulation}
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-300 leading-relaxed">{t.hostMineralogyAr}</p>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#151F2E]">
                      <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                        منسوب {t.elevationM} م · ثقة {t.confidenceAr}
                      </span>
                      {onProjectPointToMap && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleProjectTarget(t);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#162032] hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/40 rounded transition-colors whitespace-nowrap shrink-0"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>
                            {projectedFeedbackId === t.id
                              ? 'تم الإسقاط على 2D'
                              : 'إسقاط على الخريطة 2D'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Scientific Transparency Notice */}
          <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 flex items-start gap-3 text-xs text-slate-400">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">{data.methodologyNoteAr}</p>
          </section>
        </>
      ) : null}
    </div>
  );
}
