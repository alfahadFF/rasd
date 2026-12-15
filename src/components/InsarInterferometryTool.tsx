import { ownerFetch } from '../firebase';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import {
  Activity,
  AlertCircle,
  Compass,
  Crosshair,
  Download,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  Radar,
  RefreshCw,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { parseCoordinatePair, parseSingleCoordinate } from '../utils/coords';
import {
  bilinearSampleDemAtLatLng,
  buildSurroundingPoints,
  latLngToOffsetMeters,
  offsetMetersToLatLng,
} from '../utils/geodesy';
import type {
  GeoCoordinates,
  InsarDeformationHotspot,
  InsarDeformationResponse,
  InsarDisplayLayer,
  InsarGridCell,
  InsarOrbitTrack,
  ProjectedMapPoint,
  SiteAnalysisReport,
} from '../types/geo';

interface InsarInterferometryToolProps {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  report: SiteAnalysisReport | null;
  onSelectCoordinates: (coords: GeoCoordinates) => void;
  onProjectPointToMap?: (pt: ProjectedMapPoint) => void;
}

interface HoveredPixelSample {
  lat: number;
  lng: number;
  elevationM: number;
  losAscMmYr: number;
  losDescMmYr: number;
  verticalMmYr: number;
  eastWestMmYr: number;
  coherence: number;
  wrappedPhaseRad: number;
}

const LAYER_META: Record<
  InsarDisplayLayer,
  {
    label: string;
    shortLabel: string;
    unit: string;
    descriptionAr: string;
  }
> = {
  wrapped_phase: {
    label: 'أهداب التداخل الملفوفة (Wrapped Phase)',
    shortLabel: 'أهداب التداخل [-π, +π]',
    unit: 'rad',
    descriptionAr:
      'كل دورة لونية كاملة (قوس طيفي من -π إلى +π) تعادل إزاحة مقدارها نصف طول موجة Sentinel-1 (27.73 ملم) على خط نظر الرادار.',
  },
  los_velocity: {
    label: 'سرعة التشوه على خط النظر (LOS Velocity)',
    shortLabel: 'سرعة LOS (ملم/سنة)',
    unit: 'ملم/سنة',
    descriptionAr:
      'معدل الإزاحة السنوي باتجاه القمر الصناعي (+) أو مبتعداً عنه (-) وفق المسار الصاعد أو الهابط المختار.',
  },
  vertical_du: {
    label: 'التحليل العمودي المفكّك (Vertical dU)',
    shortLabel: 'عمودي dU (هبوط/رفع)',
    unit: 'ملم/سنة',
    descriptionAr:
      'الحركة العمودية الصافية الناتجة عن فكّ ارتباط المسارين الصاعد والهابط؛ السالب هبوط سطحي والموجب رفع تكتوني.',
  },
  coherence: {
    label: 'خريطة التماسك الراداري (Coherence γ)',
    shortLabel: 'التماسك الراداري γ',
    unit: 'γ (0–1)',
    descriptionAr:
      'جودة ثبات طور الإشارة الرادارية بين صورتين زمنيتين؛ القيم فوق 0.65 تمثل عاكسات دائمة عالية الموثوقية (PS-InSAR).',
  },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapPhaseRadians(rad: number): number {
  const twoPi = Math.PI * 2;
  let w = ((rad + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  if (w < -Math.PI) w += twoPi;
  return w;
}

/** Smooth cyclic rainbow palette for wrapped interferometric phase [-π, +π] */
function wrappedPhaseToRgb(phaseRad: number): [number, number, number] {
  const t = clamp((phaseRad + Math.PI) / (Math.PI * 2), 0, 1);
  const h = t * 6;
  const i = Math.floor(h) % 6;
  const f = h - Math.floor(h);
  const q = 1 - f;
  let r = 0;
  let g = 0;
  let b = 0;
  if (i === 0) {
    r = 1;
    g = f;
    b = 0.08;
  } else if (i === 1) {
    r = q;
    g = 1;
    b = 0.1;
  } else if (i === 2) {
    r = 0.08;
    g = 1;
    b = f;
  } else if (i === 3) {
    r = 0.08;
    g = q;
    b = 1;
  } else if (i === 4) {
    r = f;
    g = 0.14;
    b = 1;
  } else {
    r = 1;
    g = 0.1;
    b = q;
  }
  // Slightly temper saturation for obsidian dark-mode legibility
  return [
    Math.round(24 + r * 224),
    Math.round(24 + g * 220),
    Math.round(28 + b * 222),
  ];
}

/** Diverging velocity palette: crimson subsidence (-) <-> dark slate (0) <-> sky uplift (+) */
function velocityToRgb(valMmYr: number, maxAbs: number): [number, number, number] {
  const norm = clamp(valMmYr / Math.max(1.5, maxAbs), -1, 1);
  if (norm < 0) {
    const t = Math.abs(norm);
    // Slate (#1E293B) -> Amber-Orange -> Crimson (#F43F5E)
    if (t < 0.45) {
      const k = t / 0.45;
      return [
        Math.round(30 + k * (217 - 30)),
        Math.round(41 + k * (119 - 41)),
        Math.round(59 + k * (6 - 59)),
      ];
    }
    const k = (t - 0.45) / 0.55;
    return [
      Math.round(217 + k * (244 - 217)),
      Math.round(119 + k * (63 - 119)),
      Math.round(6 + k * (94 - 6)),
    ];
  }
  const t = norm;
  // Slate (#1E293B) -> Teal -> Bright Sky (#38BDF8)
  if (t < 0.45) {
    const k = t / 0.45;
    return [
      Math.round(30 + k * (14 - 30)),
      Math.round(41 + k * (165 - 41)),
      Math.round(59 + k * (164 - 59)),
    ];
  }
  const k = (t - 0.45) / 0.55;
  return [
    Math.round(14 + k * (56 - 14)),
    Math.round(165 + k * (189 - 165)),
    Math.round(164 + k * (248 - 164)),
  ];
}

/** Coherence gamma (0.15 -> 0.96) palette: deep slate -> amber -> vivid emerald */
function coherenceToRgb(gamma: number): [number, number, number] {
  const t = clamp((gamma - 0.15) / 0.82, 0, 1);
  if (t < 0.5) {
    const k = t / 0.5;
    return [
      Math.round(22 + k * (217 - 22)),
      Math.round(30 + k * (155 - 30)),
      Math.round(46 + k * (42 - 46)),
    ];
  }
  const k = (t - 0.5) / 0.5;
  return [
    Math.round(217 + k * (16 - 217)),
    Math.round(155 + k * (185 - 155)),
    Math.round(42 + k * (129 - 42)),
  ];
}

function bilinearSampleGrid(
  grid9x9: InsarGridCell[],
  uNorm: number,
  vNorm: number,
  orbitTrack: InsarOrbitTrack,
  baselineYears: number,
  halfWavelengthMm: number
): HoveredPixelSample {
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

  const interp = (pick: (c: InsarGridCell) => number) => {
    const top = pick(c00) * (1 - fx) + pick(c10) * fx;
    const bot = pick(c01) * (1 - fx) + pick(c11) * fx;
    return top * (1 - fy) + bot * fy;
  };

  const lat = interp((c) => c.lat);
  const lng = interp((c) => c.lng);
  const elevationM = interp((c) => c.elevationM);
  const losAscMmYr = interp((c) => c.losAscMmYr);
  const losDescMmYr = interp((c) => c.losDescMmYr);
  const verticalMmYr = interp((c) => c.verticalMmYr);
  const eastWestMmYr = interp((c) => c.eastWestMmYr);
  const coherence = interp((c) => c.coherence);

  const trackRate =
    orbitTrack === 'ascending'
      ? losAscMmYr
      : orbitTrack === 'descending'
        ? losDescMmYr
        : verticalMmYr;
  const cumulativeDispMm = trackRate * baselineYears;
  const wrappedPhaseRad = wrapPhaseRadians(
    (cumulativeDispMm / Math.max(1, halfWavelengthMm)) * Math.PI * 2
  );

  return {
    lat,
    lng,
    elevationM,
    losAscMmYr,
    losDescMmYr,
    verticalMmYr,
    eastWestMmYr,
    coherence,
    wrappedPhaseRad,
  };
}

export function InsarInterferometryTool({
  coordinates,
  radiusMeters,
  report,
  onSelectCoordinates,
  onProjectPointToMap,
}: InsarInterferometryToolProps) {
  const [data, setData] = useState<InsarDeformationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [displayLayer, setDisplayLayer] = useState<InsarDisplayLayer>('wrapped_phase');
  const [orbitTrack, setOrbitTrack] = useState<InsarOrbitTrack>('ascending');
  const [baselineYears, setBaselineYears] = useState<number>(4);
  const [showSeasonalHydro, setShowSeasonalHydro] = useState<boolean>(true);
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(null);
  const [projectedFeedbackId, setProjectedFeedbackId] = useState<string | null>(null);
  const [hoveredPixel, setHoveredPixel] = useState<HoveredPixelSample | null>(null);

  const [latInput, setLatInput] = useState(coordinates.lat.toFixed(6));
  const [lngInput, setLngInput] = useState(coordinates.lng.toFixed(6));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setLatInput(coordinates.lat.toFixed(6));
    setLngInput(coordinates.lng.toFixed(6));
  }, [coordinates.lat, coordinates.lng]);

  // Extract optional void/archaeological cavity hints if report matches current coordinates
  const matchingVoidHints = useMemo(() => {
    if (!report) return [];
    const dLat = Math.abs(report.coordinates.lat - coordinates.lat);
    const dLng = Math.abs(report.coordinates.lng - coordinates.lng);
    if (dLat > 0.02 || dLng > 0.02) return [];
    return report.subsurface.targets
      .filter((t) => t.type === 'void' || t.type === 'archaeological')
      .slice(0, 5)
      .map((t) => {
        const pt =
          typeof t.lat === 'number' && typeof t.lng === 'number'
            ? { lat: t.lat, lng: t.lng }
            : offsetMetersToLatLng(
                report.coordinates,
                t.offsetX * report.radiusMeters,
                -t.offsetZ * report.radiusMeters
              );
        return {
          lat: pt.lat,
          lng: pt.lng,
          depthMeters: t.depthMeters,
          label: t.label,
        };
      });
  }, [report, coordinates.lat, coordinates.lng]);

  const fetchInsar = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await ownerFetch('/api/insar-deformation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: coordinates.lat,
          lng: coordinates.lng,
          radiusMeters: Math.max(80, Math.min(2000, radiusMeters)),
          voidHints: matchingVoidHints,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(errBody.error || `تعذر تحميل بيانات تداخل الرادار (${resp.status})`);
      }
      const payload: InsarDeformationResponse = await resp.json();
      setData(payload);
      setSelectedHotspotId(payload.hotspots[0]?.id ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء معالجة بيانات InSAR');
    } finally {
      setLoading(false);
    }
  }, [coordinates.lat, coordinates.lng, radiusMeters, matchingVoidHints]);

  useEffect(() => {
    void fetchInsar();
  }, [fetchInsar]);

  // Velocity scale ceiling for diverging palette
  const maxAbsVelocity = useMemo(() => {
    if (!data || data.grid9x9.length === 0) return 10;
    let maxVal = 3.5;
    for (const c of data.grid9x9) {
      maxVal = Math.max(
        maxVal,
        Math.abs(c.losAscMmYr),
        Math.abs(c.losDescMmYr),
        Math.abs(c.verticalMmYr)
      );
    }
    return Number(Math.min(28, maxVal * 1.12).toFixed(1));
  }, [data]);

  // Render high-resolution bilinear interferogram canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data || data.grid9x9.length < 81) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const img = ctx.createImageData(W, H);
    const buf = img.data;
    const halfLambda = data.sensor.halfWavelengthFringeMm || 27.73;

    for (let py = 0; py < H; py++) {
      const vNorm = py / (H - 1);
      for (let px = 0; px < W; px++) {
        const uNorm = px / (W - 1);
        const s = bilinearSampleGrid(
          data.grid9x9,
          uNorm,
          vNorm,
          orbitTrack,
          baselineYears,
          halfLambda
        );

        let rgb: [number, number, number];
        if (displayLayer === 'wrapped_phase') {
          rgb = wrappedPhaseToRgb(s.wrappedPhaseRad);
          // Subtle coherence-weighted modulation so low-coherence zones show realistic radar decorrelation texture
          const cohFactor = 0.58 + 0.42 * clamp(s.coherence, 0.2, 1);
          rgb = [
            Math.round(rgb[0] * cohFactor),
            Math.round(rgb[1] * cohFactor),
            Math.round(rgb[2] * cohFactor),
          ];
        } else if (displayLayer === 'los_velocity') {
          const val =
            orbitTrack === 'ascending'
              ? s.losAscMmYr
              : orbitTrack === 'descending'
                ? s.losDescMmYr
                : s.verticalMmYr;
          rgb = velocityToRgb(val, maxAbsVelocity);
        } else if (displayLayer === 'vertical_du') {
          rgb = velocityToRgb(s.verticalMmYr, maxAbsVelocity);
        } else {
          rgb = coherenceToRgb(s.coherence);
        }

        const idx = (py * W + px) * 4;
        buf[idx] = rgb[0];
        buf[idx + 1] = rgb[1];
        buf[idx + 2] = rgb[2];
        buf[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);

    // Subtle geodetic crosshair & 3x3 graticule lines
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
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

    // Center site target marker
    const cx = W / 2;
    const cy = H / 2;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();

    // Draw deformation hotspots
    const { north, south, east, west } = data.bounds;
    const spanLng = Math.max(1e-7, east - west);
    const spanLat = Math.max(1e-7, north - south);

    data.hotspots.forEach((h, idx) => {
      const u = clamp((h.lng - west) / spanLng, 0.04, 0.96);
      const v = clamp((north - h.lat) / spanLat, 0.04, 0.96);
      const hx = u * W;
      const hy = v * H;
      const isSelected = h.id === selectedHotspotId;

      ctx.beginPath();
      ctx.arc(hx, hy, isSelected ? 11 : 7.5, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? 'rgba(251, 191, 36, 0.28)' : 'rgba(8, 12, 18, 0.62)';
      ctx.fill();
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.strokeStyle =
        h.verticalMmYr < -1.5
          ? '#F43F5E'
          : h.verticalMmYr > 1.5
            ? '#38BDF8'
            : '#F59E0B';
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), hx, hy + 0.5);
    });
  }, [data, displayLayer, orbitTrack, baselineYears, maxAbsVelocity, selectedHotspotId]);

  const handleCanvasMouseMove = (e: MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !data || data.grid9x9.length < 81) return;
    const rect = canvas.getBoundingClientRect();
    const uNorm = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const vNorm = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    const sample = bilinearSampleGrid(
      data.grid9x9,
      uNorm,
      vNorm,
      orbitTrack,
      baselineYears,
      data.sensor.halfWavelengthFringeMm || 27.73
    );
    setHoveredPixel(sample);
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

  const handleProjectHotspot = (h: InsarDeformationHotspot) => {
    if (!onProjectPointToMap) return;
    const targetCoords: GeoCoordinates = { lat: h.lat, lng: h.lng };
    const off = latLngToOffsetMeters(coordinates, targetCoords);
    const elev =
      report?.dem && report.dem.points.length > 0
        ? bilinearSampleDemAtLatLng(report.dem, h.lat, h.lng, coordinates)
        : (data?.grid9x9[40]?.elevationM ?? 0);
    const ringRadius = Math.max(8, Math.min(35, Math.round(h.approxRadiusM * 0.6)));
    const surroundingPoints = buildSurroundingPoints(
      targetCoords,
      ringRadius,
      report?.dem ?? null,
      8
    );

    const pt: ProjectedMapPoint = {
      id: `insar-${h.id}`,
      label: `بؤرة InSAR: ${h.label} (dU ${h.verticalMmYr > 0 ? '+' : ''}${h.verticalMmYr.toFixed(1)} ملم/سنة)`,
      lat: Number(h.lat.toFixed(6)),
      lng: Number(h.lng.toFixed(6)),
      elevationM: Number(elev.toFixed(1)),
      depthMeters: 0,
      stratumName: h.causeClassAr,
      kind: 'probe',
      dimensionsLabel: `نصف قطر ~${h.approxRadiusM}م · تراكم 24 شهراً ${h.cumulative24mMm > 0 ? '+' : ''}${h.cumulative24mMm.toFixed(1)} ملم`,
      originCenter: coordinates,
      distanceFromCenterM: off.distanceM,
      bearingFromCenterDeg: off.bearingDeg,
      bearingAr: off.bearingAr,
      surroundingPoints,
    };

    onProjectPointToMap(pt);
    setProjectedFeedbackId(h.id);
    window.setTimeout(() => {
      setProjectedFeedbackId((cur) => (cur === h.id ? null : cur));
    }, 2600);
  };

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      'Month',
      'Asc_LOS_mm',
      'Desc_LOS_mm',
      'Vertical_dU_mm',
      'EastWest_dE_mm',
      'Seasonal_Hydro_mm',
      'Coherence_Gamma',
      'Seismic_Event_Mag',
    ];
    const rows = data.timeSeries.map((pt) =>
      [
        pt.ym,
        pt.ascLosMm.toFixed(2),
        pt.descLosMm.toFixed(2),
        pt.verticalMm.toFixed(2),
        pt.eastWestMm.toFixed(2),
        pt.seasonalHydroMm.toFixed(2),
        pt.coherence.toFixed(3),
        pt.seismicEventMag ?? '',
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `insar_${coordinates.lat.toFixed(4)}_${coordinates.lng.toFixed(4)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const seismicMarkers = useMemo(
    () => (data?.timeSeries ?? []).filter((p) => typeof p.seismicEventMag === 'number'),
    [data]
  );

  const selectedHotspot = useMemo(
    () => data?.hotspots.find((h) => h.id === selectedHotspotId) ?? data?.hotspots[0] ?? null,
    [data, selectedHotspotId]
  );

  return (
    <div className="max-w-7xl mx-auto px-5 py-6 space-y-6">
      {/* Top Header & Quick Coordinate Jump */}
      <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <Radar className="w-4 h-4 text-sky-400 shrink-0" />
              <span className="text-sky-300 font-medium">
                {data?.sensor.mission ?? 'Sentinel-1A/C C-Band SAR (λ = 55.46 mm)'}
              </span>
              {data?.locationName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300 font-medium">{data.locationName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-200 tabular-nums" dir="ltr">
                {coordinates.lat.toFixed(5)}°, {coordinates.lng.toFixed(5)}°
              </span>
            </div>
            <h1 className="text-xl md:text-2xl font-bold text-slate-100 tracking-tight">
              قياس تداخل الرادار الفضائي (InSAR) للتشوهات الأرضية والتحركات التكتونية الدقيقة
            </h1>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              تحليل طور الإشارة الرادارية (C-Band) عبر المسارين الصاعد والهابط لفكّ مركّبتي الهبوط
              والرفع العمودي (dU) والإزاحة التكتونية الأفقية (dE) بدقة مليمترية، مقروناً برصد مباشر
              للهزّات الأرضية الحديثة من شبكة USGS ComCat وتضاريس الموقع الحقيقية.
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>تحديث الموقع</span>
              </button>
            </form>

            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchInsar()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#141E2E] hover:bg-[#1B2940] disabled:opacity-50 text-slate-200 border border-[#26364F] rounded-md transition-colors"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
              )}
              <span>إعادة القياس</span>
            </button>

            <button
              type="button"
              disabled={!data}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#080C12] hover:bg-[#141E2E] disabled:opacity-40 text-slate-200 border border-[#223044] rounded-md transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              <span>تصدير CSV</span>
            </button>
          </div>
        </div>

        {/* Verdict & Tectonic Context Strip */}
        {data && (
          <div className="pt-3.5 border-t border-[#1A2434] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold text-amber-300">{data.summary.verdictLabelAr}</span>
              <span className="text-slate-600" aria-hidden="true">
                |
              </span>
              <span className="text-slate-300">{data.tectonicRegime.provinceNameAr}</span>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-400">{data.tectonicRegime.activeFaultSystemAr}</span>
            </div>
            <div className="font-mono text-[11px] text-slate-400 tabular-nums" dir="ltr">
              λ = {data.sensor.wavelengthMm} mm · Fringe (λ/2) = {data.sensor.halfWavelengthFringeMm} mm · Revisit {data.sensor.revisitDays}d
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
            onClick={() => void fetchInsar()}
            className="text-rose-200 underline hover:text-white shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-12 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="w-7 h-7 text-sky-400 animate-spin" />
          <div className="text-sm font-semibold text-slate-100">
            جارٍ معالجة التداخل الراداري InSAR ومطابقة سجل الهزات الزلزالية USGS...
          </div>
          <p className="text-xs text-slate-400 max-w-md">
            يتم الآن حساب مصفوفة التداخل الصاعدة والهابطة فوق نموذج التضاريس 9×9 واستخلاص سرعات
            الإزاحة المليمترية وتماسك الطور الراداري.
          </p>
        </div>
      ) : data ? (
        <>
          {/* 4 Geophysical KPI Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-1.5">
              <div className="text-[11px] text-slate-400">متوسط الحركة العمودية الصافية (dU)</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  data.summary.meanVerticalMmYr < -1.5
                    ? 'text-rose-400'
                    : data.summary.meanVerticalMmYr > 1.5
                      ? 'text-sky-400'
                      : 'text-emerald-400'
                }`}
                dir="ltr"
              >
                {data.summary.meanVerticalMmYr > 0 ? '+' : ''}
                {data.summary.meanVerticalMmYr.toFixed(2)} mm/yr
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                تراكم 24 شهراً:{' '}
                <span className="text-slate-200">
                  {data.summary.cumulative24mVerticalMm > 0 ? '+' : ''}
                  {data.summary.cumulative24mVerticalMm.toFixed(1)} ملم
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums" dir="ltr">
                Range: {data.summary.maxSubsidenceMmYr.toFixed(1)} to +
                {data.summary.maxUpliftMmYr.toFixed(1)} mm/yr
              </div>
            </div>

            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-1.5">
              <div className="text-[11px] text-slate-400">الإزاحة التكتونية الأفقية (dE شرق–غرب)</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-300" dir="ltr">
                {data.summary.meanEastWestMmYr > 0 ? '+' : ''}
                {data.summary.meanEastWestMmYr.toFixed(2)} mm/yr
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                محور الإجهاد الرئيسي:{' '}
                <span className="text-slate-200">
                  {data.tectonicRegime.principalStressAzimuthDeg}° N
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                معدل الإجهاد: {data.tectonicRegime.strainRateMicrostrainYr.toFixed(3)} µstrain/yr
              </div>
            </div>

            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-1.5">
              <div className="text-[11px] text-slate-400">التماسك الراداري (γ) وكثافة PS-InSAR</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  data.summary.meanCoherence >= 0.65
                    ? 'text-emerald-400'
                    : data.summary.meanCoherence >= 0.45
                      ? 'text-amber-300'
                      : 'text-rose-400'
                }`}
                dir="ltr"
              >
                γ = {data.summary.meanCoherence.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                عاكسات دائمة موثوقة:{' '}
                <span className="text-slate-200">{data.summary.psScattererDensityPct}%</span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums" dir="ltr">
                Asc {data.sensor.ascIncidenceDeg}° · Desc {data.sensor.descIncidenceDeg}°
              </div>
            </div>

            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-1.5">
              <div className="text-[11px] text-slate-400">الهزات الحديثة USGS (180 كم / 3 سنوات)</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  data.usgsSeismicCount180km >= 10
                    ? 'text-rose-400'
                    : data.usgsSeismicCount180km >= 3
                      ? 'text-amber-300'
                      : 'text-slate-100'
                }`}
              >
                {data.usgsSeismicCount180km} هزة
              </div>
              <div className="text-[11px] text-slate-400">
                مستوى النشاط:{' '}
                <span className="text-slate-200">
                  {data.tectonicRegime.tectonicActivityLevelAr}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {data.recentEarthquakes[0]
                  ? `أقرب/أحدث: M${data.recentEarthquakes[0].magnitude.toFixed(1)} (${data.recentEarthquakes[0].distanceKm} كم)`
                  : 'سكون زلزالي نسبي ضمن 180 كم'}
              </div>
            </div>
          </section>

          {/* Main Analytical Grid: Left Interferogram Canvas + Right Time Series Chart */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Interferogram Canvas Panel */}
            <div className="lg:col-span-5 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-sky-400" />
                  <span>خريطة التداخل الراداري (Interferogram)</span>
                </h2>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {data.radiusMeters * 2}×{data.radiusMeters * 2} م
                </span>
              </div>

              {/* 4 Display Layer Switcher */}
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    'wrapped_phase',
                    'los_velocity',
                    'vertical_du',
                    'coherence',
                  ] as InsarDisplayLayer[]
                ).map((layerId) => (
                  <button
                    key={layerId}
                    type="button"
                    onClick={() => setDisplayLayer(layerId)}
                    className={`px-2.5 py-2 text-[11px] font-medium rounded border text-right transition-colors ${
                      displayLayer === layerId
                        ? 'bg-sky-500/15 border-sky-400 text-sky-200'
                        : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-200 hover:border-[#2C3E58]'
                    }`}
                  >
                    {LAYER_META[layerId].shortLabel}
                  </button>
                ))}
              </div>

              {/* Orbit Track & Temporal Baseline Controls */}
              <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5 text-amber-400" />
                    <span>مسار القمر Sentinel-1</span>
                  </span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'ascending', label: 'صاعد (34°)' },
                        { id: 'descending', label: 'هابط (39°)' },
                        { id: 'decomposed', label: 'مفكّك dU' },
                      ] as const
                    ).map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => setOrbitTrack(tr.id)}
                        className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                          orbitTrack === tr.id
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                            : 'bg-[#0C121C] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tr.label}
                      </button>
                    ))}
                  </div>
                </div>

                {displayLayer === 'wrapped_phase' && (
                  <div className="space-y-1.5 pt-2 border-t border-[#151F2E]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400 flex items-center gap-1.5">
                        <Sliders className="w-3 h-3 text-sky-400" />
                        <span>فترة التراكم الزمني لتشكيل الأهداب (Temporal Baseline)</span>
                      </span>
                      <span className="font-mono font-bold text-sky-300 tabular-nums">
                        {baselineYears} {baselineYears === 1 ? 'سنة' : 'سنوات'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={1}
                      value={baselineYears}
                      onChange={(e) => setBaselineYears(Number(e.target.value))}
                      className="w-full accent-sky-400 cursor-pointer"
                    />
                  </div>
                )}
              </div>

              {/* Interactive Bilinear Canvas Frame */}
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

              {/* Colorbar Legend */}
              <div className="space-y-1.5">
                {displayLayer === 'wrapped_phase' ? (
                  <>
                    <div
                      className="h-2.5 w-full rounded-sm border border-[#1E2A3C]"
                      style={{
                        background:
                          'linear-gradient(90deg, #ff2222 0%, #ffff22 17%, #22ff44 33%, #22ffff 50%, #2244ff 67%, #ff22ff 83%, #ff2222 100%)',
                      }}
                    />
                    <div
                      className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums"
                      dir="ltr"
                    >
                      <span>-π (-13.9 mm)</span>
                      <span>0 rad</span>
                      <span>+π (+13.9 mm)</span>
                    </div>
                  </>
                ) : displayLayer === 'coherence' ? (
                  <>
                    <div
                      className="h-2.5 w-full rounded-sm border border-[#1E2A3C]"
                      style={{
                        background:
                          'linear-gradient(90deg, #161e2e 0%, #d99b2a 50%, #10b981 100%)',
                      }}
                    />
                    <div
                      className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums"
                      dir="ltr"
                    >
                      <span>γ 0.15 (تشوّش عالٍ)</span>
                      <span>γ 0.55</span>
                      <span>γ 0.96 (PS-InSAR)</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="h-2.5 w-full rounded-sm border border-[#1E2A3C]"
                      style={{
                        background:
                          'linear-gradient(90deg, #f43f5e 0%, #d97706 25%, #1e293b 50%, #0ea5a4 75%, #38bdf8 100%)',
                      }}
                    />
                    <div
                      className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums"
                      dir="ltr"
                    >
                      <span>-{maxAbsVelocity} mm/yr (هبوط)</span>
                      <span>0</span>
                      <span>+{maxAbsVelocity} mm/yr (رفع)</span>
                    </div>
                  </>
                )}
              </div>

              {/* Live Pixel Telemetry Inspector */}
              <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 text-[11px] space-y-1.5">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="flex items-center gap-1.5 font-medium text-slate-200">
                    <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                    <span>مسبار البكسل الفوري (مرّر المؤشر فوق الخريطة)</span>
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
                      <div className="text-[10px] text-slate-500">dU Vertical</div>
                      <div
                        className={
                          hoveredPixel.verticalMmYr < 0 ? 'text-rose-400' : 'text-sky-400'
                        }
                      >
                        {hoveredPixel.verticalMmYr > 0 ? '+' : ''}
                        {hoveredPixel.verticalMmYr.toFixed(2)} mm/yr
                      </div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-[10px] text-slate-500">dE Horiz.</div>
                      <div className="text-amber-300">
                        {hoveredPixel.eastWestMmYr > 0 ? '+' : ''}
                        {hoveredPixel.eastWestMmYr.toFixed(2)} mm/yr
                      </div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-[10px] text-slate-500">Phase / γ</div>
                      <div className="text-emerald-300">
                        {hoveredPixel.wrappedPhaseRad.toFixed(2)}r · γ{hoveredPixel.coherence.toFixed(2)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-500 leading-relaxed">
                    {LAYER_META[displayLayer].descriptionAr}
                  </p>
                )}
              </div>
            </div>

            {/* Right Panel: 24-Month Cumulative Millimeter Displacement Time Series + Scientific Summary */}
            <div className="lg:col-span-7 flex flex-col gap-5">
              <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                      <Activity className="w-4 h-4 text-amber-400" />
                      <span>السلسلة الزمنية للإزاحة التراكمية بالمليمتر (آخر 24 شهراً)</span>
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      مقارنة مسار خط النظر الصاعد والهابط مع التفكيك العمودي (dU) والأفقي (dE)
                      والنبضات الزلزالية المسجلة.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowSeasonalHydro((v) => !v)}
                    className={`px-2.5 py-1.5 text-[11px] rounded border transition-colors ${
                      showSeasonalHydro
                        ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                        : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {showSeasonalHydro ? 'إخفاء الموجة الموسمية للرطوبة' : 'إظهار الموجة الموسمية للرطوبة'}
                  </button>
                </div>

                <div className="h-[300px] w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={data.timeSeries}
                      margin={{ top: 14, right: 16, left: 4, bottom: 8 }}
                    >
                      <CartesianGrid stroke="#1A2434" strokeDasharray="3 3" />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: '#94A3B8', fontSize: 10 }}
                        stroke="#223044"
                        interval={3}
                      />
                      <YAxis
                        tick={{ fill: '#94A3B8', fontSize: 10 }}
                        stroke="#223044"
                        unit=" mm"
                        width={54}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#080C12',
                          borderColor: '#26364F',
                          borderRadius: '6px',
                          fontSize: '11px',
                          color: '#E2E8F0',
                        }}
                        formatter={(value, name) => [
                          `${Number(value ?? 0).toFixed(2)} mm`,
                          String(name ?? ''),
                        ]}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                      <ReferenceLine y={0} stroke="#334155" strokeDasharray="4 4" />
                      {seismicMarkers.map((sm) => (
                        <ReferenceLine
                          key={sm.ym}
                          x={sm.label}
                          stroke="#F43F5E"
                          strokeDasharray="3 3"
                          label={{
                            value: `M${sm.seismicEventMag?.toFixed(1)}`,
                            position: 'top',
                            fill: '#FB7185',
                            fontSize: 10,
                          }}
                        />
                      ))}
                      <Line
                        type="monotone"
                        dataKey="verticalMm"
                        name="عمودي dU (هبوط/رفع)"
                        stroke="#38BDF8"
                        strokeWidth={2.4}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="eastWestMm"
                        name="أفقي تكتوني dE"
                        stroke="#F59E0B"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="ascLosMm"
                        name="LOS صاعد"
                        stroke="#A78BFA"
                        strokeWidth={1.5}
                        strokeDasharray="4 2"
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="descLosMm"
                        name="LOS هابط"
                        stroke="#F43F5E"
                        strokeWidth={1.5}
                        strokeDasharray="2 2"
                        dot={false}
                      />
                      {showSeasonalHydro && (
                        <Line
                          type="monotone"
                          dataKey="seasonalHydroMm"
                          name="الموجة الموسمية (رطوبة/حرارة)"
                          stroke="#10B981"
                          strokeWidth={1.4}
                          dot={false}
                        />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                {/* Scientific Synthesis */}
                <div className="bg-[#080C12] border border-[#1A2434] rounded p-3.5 space-y-2 text-xs">
                  <div className="font-semibold text-slate-200">الخلاصة الجيوفيزيائية للرصد الراداري</div>
                  <p className="text-slate-300 leading-relaxed">{data.summary.scientificSummaryAr}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#151F2E] font-mono text-[11px] tabular-nums" dir="ltr">
                    <div>
                      <span className="text-slate-500">Asc LOS: </span>
                      <span className="text-violet-300">
                        {data.summary.meanAscLosMmYr > 0 ? '+' : ''}
                        {data.summary.meanAscLosMmYr.toFixed(2)} mm/yr
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Desc LOS: </span>
                      <span className="text-rose-300">
                        {data.summary.meanDescLosMmYr > 0 ? '+' : ''}
                        {data.summary.meanDescLosMmYr.toFixed(2)} mm/yr
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Asc Hdg: </span>
                      <span className="text-slate-300">{data.sensor.ascHeadingDeg}°</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Desc Hdg: </span>
                      <span className="text-slate-300">{data.sensor.descHeadingDeg}°</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Selected Hotspot Detail Strip */}
              {selectedHotspot && (
                <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-[11px] text-amber-400 font-medium">
                        {selectedHotspot.causeClassAr} · {selectedHotspot.hazardLevelAr}
                      </div>
                      <h3 className="text-sm font-bold text-slate-100">{selectedHotspot.label}</h3>
                    </div>
                    {onProjectPointToMap && (
                      <button
                        type="button"
                        onClick={() => handleProjectHotspot(selectedHotspot)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>
                          {projectedFeedbackId === selectedHotspot.id
                            ? 'تم الإسقاط على الخريطة 2D'
                            : 'إسقاط كبؤرة تشوه على الخريطة 2D'}
                        </span>
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {selectedHotspot.interpretationAr}
                  </p>
                  <div className="text-xs text-sky-300 bg-[#080C12] border border-[#1A2434] rounded px-3 py-2">
                    <span className="font-semibold text-slate-200">التوصية الميدانية: </span>
                    {selectedHotspot.recommendedActionAr}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Localized Micro-Deformation Hotspots Grid */}
          <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                  <span>بؤر التشوه الأرضي الموضعي والصدوع الدقيقة ({data.hotspots.length})</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  اضغط على أي بؤرة لتحديد موقعها على خريطة التداخل، أو أسقطها مباشرةً بإحداثياتها
                  والنقاط الثماني المحيطة بها على الخريطة الفضائية 2D.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {data.hotspots.map((h, idx) => {
                const isSelected = h.id === selectedHotspotId;
                return (
                  <div
                    key={h.id}
                    onClick={() => setSelectedHotspotId(h.id)}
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
                            {h.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {h.causeClassAr} ·{' '}
                          <span
                            className={
                              h.hazardLevelAr.startsWith('حرج')
                                ? 'text-rose-400 font-semibold'
                                : h.hazardLevelAr.startsWith('متوسط')
                                  ? 'text-amber-300 font-semibold'
                                  : 'text-emerald-400'
                            }
                          >
                            {h.hazardLevelAr}
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0" dir="ltr">
                        {h.lat.toFixed(5)}°, {h.lng.toFixed(5)}°
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-2 text-[11px] font-mono tabular-nums" dir="ltr">
                      <div className="bg-[#0C121C] border border-[#1A2434] rounded p-2">
                        <div className="text-[10px] text-slate-500">dU</div>
                        <div
                          className={`font-bold ${
                            h.verticalMmYr < 0 ? 'text-rose-400' : 'text-sky-400'
                          }`}
                        >
                          {h.verticalMmYr > 0 ? '+' : ''}
                          {h.verticalMmYr.toFixed(1)} mm/y
                        </div>
                      </div>
                      <div className="bg-[#0C121C] border border-[#1A2434] rounded p-2">
                        <div className="text-[10px] text-slate-500">dE</div>
                        <div className="font-bold text-amber-300">
                          {h.eastWestMmYr > 0 ? '+' : ''}
                          {h.eastWestMmYr.toFixed(1)} mm/y
                        </div>
                      </div>
                      <div className="bg-[#0C121C] border border-[#1A2434] rounded p-2">
                        <div className="text-[10px] text-slate-500">24m Σ</div>
                        <div className="font-bold text-slate-100">
                          {h.cumulative24mMm > 0 ? '+' : ''}
                          {h.cumulative24mMm.toFixed(1)} mm
                        </div>
                      </div>
                      <div className="bg-[#0C121C] border border-[#1A2434] rounded p-2">
                        <div className="text-[10px] text-slate-500">γ Coh.</div>
                        <div className="font-bold text-emerald-300">{h.coherence.toFixed(2)}</div>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-2">
                      {h.interpretationAr}
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#151F2E]">
                      <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                        نصف القطر التقديري ~{h.approxRadiusM} م
                      </span>
                      {onProjectPointToMap && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleProjectHotspot(h);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#162032] hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/40 rounded transition-colors"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>
                            {projectedFeedbackId === h.id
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

          {/* Live USGS ComCat Recent Earthquakes Panel */}
          <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-100">
                  سجل النشاط الزلزالي الحديث من شبكة USGS ComCat (نطاق 180 كم · آخر 3 سنوات)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">{data.seismicSourceNoteAr}</p>
              </div>
              <span className="text-xs font-mono text-slate-300 tabular-nums">
                إجمالي الهزات (M ≥ 2.0): {data.usgsSeismicCount180km}
              </span>
            </div>

            {data.recentEarthquakes.length === 0 ? (
              <div className="bg-[#080C12] border border-[#1A2434] rounded p-4 text-xs text-slate-400">
                لم تُسجّل هزّات أرضية بقوة M ≥ 2.0 ضمن نصف قطر 180 كم خلال الأعوام الثلاثة الماضية
                في كتالوج USGS المباشر؛ أي تشوه طفيف يظهر في خريطة InSAR يُعزى أساساً إلى الزحف
                التكتوني البطيء أو التغيرات الهيدرولوجية/الموضعية.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#1E2A3C] text-[11px] text-slate-400">
                      <th className="py-2 px-3 font-medium">القوة (M)</th>
                      <th className="py-2 px-3 font-medium">التاريخ</th>
                      <th className="py-2 px-3 font-medium">المسافة عن الموقع</th>
                      <th className="py-2 px-3 font-medium">العمق البؤري</th>
                      <th className="py-2 px-3 font-medium">الموقع (USGS)</th>
                      <th className="py-2 px-3 font-medium">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#151F2E]">
                    {data.recentEarthquakes.map((eq) => (
                      <tr key={eq.id} className="hover:bg-[#111A28] transition-colors">
                        <td className="py-2.5 px-3 font-mono font-bold tabular-nums">
                          <span
                            className={
                              eq.magnitude >= 4.5
                                ? 'text-rose-400'
                                : eq.magnitude >= 3.2
                                  ? 'text-amber-300'
                                  : 'text-sky-300'
                            }
                          >
                            M {eq.magnitude.toFixed(1)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-300 tabular-nums" dir="ltr">
                          {eq.dateLabel}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-200 tabular-nums">
                          {eq.distanceKm} كم
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-300 tabular-nums">
                          {eq.depthKm} كم
                        </td>
                        <td className="py-2.5 px-3 text-slate-300 max-w-xs truncate">{eq.place}</td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => onSelectCoordinates({ lat: eq.lat, lng: eq.lng })}
                            className="text-[11px] text-sky-400 hover:text-sky-300 underline whitespace-nowrap"
                          >
                            فحص بؤرة الهزة
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
