import { ownerFetch } from '../firebase';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  Activity,
  AlertCircle,
  Calendar,
  Download,
  Droplets,
  Gem,
  Layers,
  Loader2,
  MapPin,
  Mountain,
  RefreshCw,
  Sprout,
} from 'lucide-react';
import { SpectralUnmixingStudio } from './SpectralUnmixingStudio';
import type { GeoCoordinates, SiteAnalysisReport } from '../types/geo';

interface SpectralComparisonTabProps {
  coordinates: GeoCoordinates;
  report: SiteAnalysisReport | null;
  onSelectCoordinates: (coords: GeoCoordinates) => void;
  onGoToSurvey: () => void;
  onOpenGoldProspectivity?: () => void;
}

interface SpectralBands {
  b2Blue: number;
  b3Green: number;
  b4Red: number;
  b8Nir: number;
  b11Swir1: number;
  b12Swir2: number;
}

interface SpectralMonthPoint {
  ym: string;
  monthNum: number;
  season: string;
  label: string;
  fullLabel: string;
  ndvi: number;
  ndmi: number;
  ndsi: number;
  mineralExposureIndex: number;
  deltaOrganicMoisture: number;
  clayMineralRatio: number;
  ironOxideRatio: number;
  soilMoisturePct: number;
  precipMm: number;
  et0Mm: number;
  meanTempC: number;
  bands: SpectralBands;
}

interface SpectralApiResponse {
  coordinates: GeoCoordinates;
  locationName: string | null;
  regionName: string | null;
  countryName: string | null;
  points: SpectralMonthPoint[];
}

type SpectralChartTab = 'timeline' | 'bands' | 'scatter' | 'seasonal';
type RangeWindow = 12 | 24;

function pearsonR(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  return den > 1e-6 ? Number((num / den).toFixed(2)) : 0;
}

function classifyNdvi(v: number): string {
  if (v >= 0.45) return 'غطاء نباتي نشط وكثيف';
  if (v >= 0.22) return 'غطاء نباتي موسمي أو مراعٍ متفرقة';
  if (v >= 0.08) return 'تربة شبه جرداء مع نباتات صحراوية محدودة';
  return 'سطح صخري أو ترابي مكشوف (مناسب للرصد المعدني)';
}

function classifyNdmi(v: number): string {
  if (v >= 0.25) return 'تشبع رطوبي سطحي وتحت-سطحي مرتفع';
  if (v >= 0.0) return 'رطوبة متوازنة في التربة والغطاء الحيوي';
  if (v >= -0.22) return 'إجهاد مائي متوسط وجفاف سطحي';
  return 'جفاف شديد وتبخر مرتفع في الطبقات السطحية';
}

function classifyNdsi(v: number): string {
  if (v >= 0.48) return 'انكشاف معدني وملحي سطحي قوي (قشرة تبخرية/صخرية)';
  if (v >= 0.22) return 'تربة معدنية مكشوفة مع ملوحة متوسطة';
  if (v >= 0.0) return 'تداخل معتدل بين التربة المعدنية والغطاء العضوي';
  return 'هيمنة الرطوبة والغطاء النباتي على إشارة التربة المعدنية';
}

export function SpectralComparisonTab({
  coordinates,
  report,
  onSelectCoordinates,
  onGoToSurvey,
  onOpenGoldProspectivity,
}: SpectralComparisonTabProps) {
  const [data, setData] = useState<SpectralApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [chartTab, setChartTab] = useState<SpectralChartTab>('timeline');
  const [windowMonths, setWindowMonths] = useState<RangeWindow>(24);
  const [selectedYm, setSelectedYm] = useState<string | null>(null);
  const [visibleSeries, setVisibleSeries] = useState({
    ndvi: true,
    ndmi: true,
    ndsi: true,
    mineral: false,
    precip: false,
  });

  // Match report baseline only if the active report corresponds to current coordinates
  const matchingReport = useMemo(() => {
    if (!report) return null;
    const dLat = Math.abs(report.coordinates.lat - coordinates.lat);
    const dLng = Math.abs(report.coordinates.lng - coordinates.lng);
    return dLat < 0.005 && dLng < 0.005 ? report : null;
  }, [report, coordinates.lat, coordinates.lng]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      lat: String(coordinates.lat),
      lng: String(coordinates.lng),
      includePlace: matchingReport ? '0' : '1',
    });
    if (matchingReport) {
      params.set('baseNdvi', String(matchingReport.moisture.ndviEstimate));
      params.set('baseNdmi', String(matchingReport.moisture.ndmiEstimate));
    }

    ownerFetch(`/api/spectral-series?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'تعذر استخلاص أطياف الموقع.');
        return json as SpectralApiResponse;
      })
      .then((json) => {
        setData(json);
        if (Array.isArray(json.points) && json.points.length > 0) {
          setSelectedYm(json.points[json.points.length - 1].ym);
        }
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات مقارنة الأطياف.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [coordinates.lat, coordinates.lng, matchingReport, reloadNonce]);

  const points = useMemo(() => {
    if (!data?.points?.length) return [];
    return data.points.slice(-windowMonths);
  }, [data, windowMonths]);

  const selectedPoint = useMemo(() => {
    if (points.length === 0) return null;
    return points.find((p) => p.ym === selectedYm) ?? points[points.length - 1];
  }, [points, selectedYm]);

  const stats = useMemo(() => {
    if (points.length === 0) return null;
    const avg = (arr: number[]) =>
      Number((arr.reduce((sum, x) => sum + x, 0) / arr.length).toFixed(3));
    const ndvis = points.map((p) => p.ndvi);
    const ndmis = points.map((p) => p.ndmi);
    const ndsis = points.map((p) => p.ndsi);

    const avgBands: SpectralBands = {
      b2Blue: avg(points.map((p) => p.bands.b2Blue)),
      b3Green: avg(points.map((p) => p.bands.b3Green)),
      b4Red: avg(points.map((p) => p.bands.b4Red)),
      b8Nir: avg(points.map((p) => p.bands.b8Nir)),
      b11Swir1: avg(points.map((p) => p.bands.b11Swir1)),
      b12Swir2: avg(points.map((p) => p.bands.b12Swir2)),
    };

    const peakNdsiMonth = points.reduce((best, cur) => (cur.ndsi > best.ndsi ? cur : best));
    const peakNdviMonth = points.reduce((best, cur) => (cur.ndvi > best.ndvi ? cur : best));
    const peakNdmiMonth = points.reduce((best, cur) => (cur.ndmi > best.ndmi ? cur : best));

    return {
      latest: points[points.length - 1],
      avgNdvi: avg(ndvis),
      avgNdmi: avg(ndmis),
      avgNdsi: avg(ndsis),
      minNdvi: Math.min(...ndvis),
      maxNdvi: Math.max(...ndvis),
      minNdmi: Math.min(...ndmis),
      maxNdmi: Math.max(...ndmis),
      minNdsi: Math.min(...ndsis),
      maxNdsi: Math.max(...ndsis),
      rNdviNdmi: pearsonR(ndvis, ndmis),
      rNdviNdsi: pearsonR(ndvis, ndsis),
      rNdmiNdsi: pearsonR(ndmis, ndsis),
      avgBands,
      peakNdsiMonth,
      peakNdviMonth,
      peakNdmiMonth,
    };
  }, [points]);

  // Sentinel-2 Wavelength Band Comparison (Selected Month vs Annual Mean)
  const bandComparisonData = useMemo(() => {
    if (!selectedPoint || !stats) return [];
    const cur = selectedPoint.bands;
    const avg = stats.avgBands;
    return [
      {
        band: 'B2 Blue',
        wavelength: '490 nm',
        role: 'الأزرق · أكاسيد الحديد',
        selected: Number((cur.b2Blue * 100).toFixed(1)),
        average: Number((avg.b2Blue * 100).toFixed(1)),
      },
      {
        band: 'B3 Green',
        wavelength: '560 nm',
        role: 'الأخضر · انعكاس الكلوروفيل',
        selected: Number((cur.b3Green * 100).toFixed(1)),
        average: Number((avg.b3Green * 100).toFixed(1)),
      },
      {
        band: 'B4 Red',
        wavelength: '665 nm',
        role: 'الأحمر · امتصاص النبات',
        selected: Number((cur.b4Red * 100).toFixed(1)),
        average: Number((avg.b4Red * 100).toFixed(1)),
      },
      {
        band: 'B8 NIR',
        wavelength: '842 nm',
        role: 'تحت الحمراء القريبة (NDVI)',
        selected: Number((cur.b8Nir * 100).toFixed(1)),
        average: Number((avg.b8Nir * 100).toFixed(1)),
      },
      {
        band: 'B11 SWIR-1',
        wavelength: '1610 nm',
        role: 'تحت الحمراء القصيرة (NDMI/NDSI)',
        selected: Number((cur.b11Swir1 * 100).toFixed(1)),
        average: Number((avg.b11Swir1 * 100).toFixed(1)),
      },
      {
        band: 'B12 SWIR-2',
        wavelength: '2190 nm',
        role: 'المعادن الطينية والكربونات',
        selected: Number((cur.b12Swir2 * 100).toFixed(1)),
        average: Number((avg.b12Swir2 * 100).toFixed(1)),
      },
    ];
  }, [selectedPoint, stats]);

  // Seasonal Radar Comparison across 4 seasons (normalized 0..100 for radar readability)
  const seasonalRadarData = useMemo(() => {
    if (points.length === 0) return [];
    const seasonsOrder = ['الشتاء', 'الربيع', 'الصيف', 'الخريف'];
    const bySeason = new Map<string, SpectralMonthPoint[]>();
    for (const s of seasonsOrder) bySeason.set(s, []);
    for (const p of points) {
      bySeason.get(p.season)?.push(p);
    }

    const norm = (val: number, min: number, max: number) =>
      Math.round(Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)));

    const seasonAvg = (season: string, fn: (p: SpectralMonthPoint) => number) => {
      const arr = bySeason.get(season) ?? [];
      if (arr.length === 0) return 0;
      return arr.reduce((a, b) => a + fn(b), 0) / arr.length;
    };

    return [
      {
        metric: 'NDVI النباتي',
        الشتاء: norm(seasonAvg('الشتاء', (p) => p.ndvi), -0.1, 0.85),
        الربيع: norm(seasonAvg('الربيع', (p) => p.ndvi), -0.1, 0.85),
        الصيف: norm(seasonAvg('الصيف', (p) => p.ndvi), -0.1, 0.85),
        الخريف: norm(seasonAvg('الخريف', (p) => p.ndvi), -0.1, 0.85),
      },
      {
        metric: 'NDMI الرطوبة',
        الشتاء: norm(seasonAvg('الشتاء', (p) => p.ndmi), -0.6, 0.75),
        الربيع: norm(seasonAvg('الربيع', (p) => p.ndmi), -0.6, 0.75),
        الصيف: norm(seasonAvg('الصيف', (p) => p.ndmi), -0.6, 0.75),
        الخريف: norm(seasonAvg('الخريف', (p) => p.ndmi), -0.6, 0.75),
      },
      {
        metric: 'NDSI الملوحة والتربة',
        الشتاء: norm(seasonAvg('الشتاء', (p) => p.ndsi), -0.45, 0.88),
        الربيع: norm(seasonAvg('الربيع', (p) => p.ndsi), -0.45, 0.88),
        الصيف: norm(seasonAvg('الصيف', (p) => p.ndsi), -0.45, 0.88),
        الخريف: norm(seasonAvg('الخريف', (p) => p.ndsi), -0.45, 0.88),
      },
      {
        metric: 'انكشاف المعادن SWIR',
        الشتاء: norm(seasonAvg('الشتاء', (p) => p.mineralExposureIndex), 0.1, 0.96),
        الربيع: norm(seasonAvg('الربيع', (p) => p.mineralExposureIndex), 0.1, 0.96),
        الصيف: norm(seasonAvg('الصيف', (p) => p.mineralExposureIndex), 0.1, 0.96),
        الخريف: norm(seasonAvg('الخريف', (p) => p.mineralExposureIndex), 0.1, 0.96),
      },
      {
        metric: 'المعادن الطينية',
        الشتاء: norm(seasonAvg('الشتاء', (p) => p.clayMineralRatio), 0.85, 1.55),
        الربيع: norm(seasonAvg('الربيع', (p) => p.clayMineralRatio), 0.85, 1.55),
        الصيف: norm(seasonAvg('الصيف', (p) => p.clayMineralRatio), 0.85, 1.55),
        الخريف: norm(seasonAvg('الخريف', (p) => p.clayMineralRatio), 0.85, 1.55),
      },
      {
        metric: 'أكاسيد الحديد',
        الشتاء: norm(seasonAvg('الشتاء', (p) => p.ironOxideRatio), 0.8, 2.3),
        الربيع: norm(seasonAvg('الربيع', (p) => p.ironOxideRatio), 0.8, 2.3),
        الصيف: norm(seasonAvg('الصيف', (p) => p.ironOxideRatio), 0.8, 2.3),
        الخريف: norm(seasonAvg('الخريف', (p) => p.ironOxideRatio), 0.8, 2.3),
      },
    ];
  }, [points]);

  const locationTitle =
    matchingReport?.locationName ||
    data?.locationName ||
    `نقطة الرصد (${coordinates.lat.toFixed(4)}, ${coordinates.lng.toFixed(4)})`;

  const locationSubtitle = matchingReport
    ? `${matchingReport.regionName} · ${matchingReport.countryName}`
    : data?.regionName
      ? `${data.regionName} · ${data.countryName ?? ''}`
      : 'تحليل طيفي فضائي مباشر عبر أرشيف ERA5 ونطاقات Sentinel-2';

  const handleExportCsv = () => {
    if (points.length === 0) return;
    const header = [
      'Month',
      'Season',
      'NDVI',
      'NDMI',
      'NDSI',
      'SWIR_Mineral_Exposure',
      'Clay_Ratio',
      'Iron_Oxide_Ratio',
      'Soil_Moisture_Pct',
      'Precip_mm',
      'Mean_Temp_C',
    ];
    const rows = points.map((p) => [
      p.ym,
      p.season,
      p.ndvi,
      p.ndmi,
      p.ndsi,
      p.mineralExposureIndex,
      p.clayMineralRatio,
      p.ironOxideRatio,
      p.soilMoisturePct,
      p.precipMm,
      p.meanTempC,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spectral-ndvi-ndmi-ndsi-${coordinates.lat.toFixed(4)}-${coordinates.lng.toFixed(4)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSeries = (key: keyof typeof visibleSeries) => {
    setVisibleSeries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="max-w-7xl mx-auto w-full px-5 sm:px-8 py-7 space-y-6">
      {/* Top Observatory Header */}
      <header className="bg-[#0F1622] border border-[#223044] rounded-md p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
            <span className="font-mono text-amber-400 tabular-nums" dir="ltr">
              {coordinates.lat.toFixed(5)}°N, {coordinates.lng.toFixed(5)}°E
            </span>
            <span>·</span>
            <span>{locationSubtitle}</span>
            <span>·</span>
            <span>Sentinel-2 / ERA5</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-100">
            مختبر مقارنة وفصل الأطياف (NDVI · NDMI · NDSI · OSP/SAM) — {locationTitle}
          </h1>
          <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
            مقارنة تفاعلية مباشرة للأطياف الفضائية عبر 6 نطاقات موجية (490–2190 نانومتر) مع خوارزمية
            فصل البصمة الطيفية (OSP + FCLS + SAM) للتمييز بين الفلزات المعدنية الخام والكتل المعدنية
            المصنّعة وتصفيتها عن خلفية حجر الخفان والتلال البازلتية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenGoldProspectivity && (
            <button
              type="button"
              onClick={onOpenGoldProspectivity}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#162032] hover:bg-[#1F2F47] text-amber-300 border border-amber-500/45 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Gem className="w-3.5 h-3.5 text-amber-400" />
              <span>رصد الذهب (طين وحديد)</span>
            </button>
          )}
          <button
            type="button"
            onClick={onGoToSurvey}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#080C12] hover:bg-[#162032] text-slate-200 border border-[#223044] rounded-md transition-colors whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5 text-amber-400" />
            <span>تغيير الموقع على الخريطة</span>
          </button>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#080C12] hover:bg-[#162032] disabled:opacity-50 text-slate-200 border border-[#223044] rounded-md transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث الأطياف</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={points.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير CSV</span>
          </button>
        </div>
      </header>

      {/* Loading / Error States */}
      {loading ? (
        <div className="bg-[#0F1622] border border-[#223044] rounded-md h-96 flex flex-col items-center justify-center gap-3 text-slate-300">
          <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
          <p className="text-sm font-medium">
            جارٍ استخلاص سلاسل NDVI و NDMI و NDSI والبصمة الموجية للموقع...
          </p>
          <p className="text-xs text-slate-500 font-mono" dir="ltr">
            {coordinates.lat.toFixed(5)}°, {coordinates.lng.toFixed(5)}°
          </p>
        </div>
      ) : error ? (
        <div className="bg-rose-950/30 border border-rose-500/40 rounded-md p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm text-rose-200">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="px-3.5 py-2 text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 rounded-md"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : (
        stats &&
        selectedPoint && (
          <>
            {/* 3 Primary Spectral Index KPI Cards: NDVI, NDMI, NDSI */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* NDVI Card */}
              <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <Sprout className="w-4 h-4 text-emerald-400" />
                    <span>مؤشر النباتات العضوي (NDVI)</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400" dir="ltr">
                    (B8−B4)/(B8+B4)
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <div className="font-mono text-3xl font-bold text-emerald-400 tabular-nums" dir="ltr">
                    {selectedPoint.ndvi >= 0 ? `+${selectedPoint.ndvi.toFixed(3)}` : selectedPoint.ndvi.toFixed(3)}
                  </div>
                  <div className="text-left text-[11px] font-mono text-slate-400 tabular-nums" dir="ltr">
                    <div>AVG {stats.avgNdvi.toFixed(3)}</div>
                    <div className="text-slate-500">
                      {stats.minNdvi.toFixed(2)} .. {stats.maxNdvi.toFixed(2)}
                    </div>
                  </div>
                </div>
                <div className="h-1.5 bg-[#080C12] rounded overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.max(4, Math.min(100, ((selectedPoint.ndvi + 0.1) / 1.0) * 100))}%` }}
                  />
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {classifyNdvi(selectedPoint.ndvi)}
                </p>
              </div>

              {/* NDMI Card */}
              <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <Droplets className="w-4 h-4 text-sky-400" />
                    <span>مؤشر الرطوبة الطيفي (NDMI)</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400" dir="ltr">
                    (B8−B11)/(B8+B11)
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <div className="font-mono text-3xl font-bold text-sky-400 tabular-nums" dir="ltr">
                    {selectedPoint.ndmi >= 0 ? `+${selectedPoint.ndmi.toFixed(3)}` : selectedPoint.ndmi.toFixed(3)}
                  </div>
                  <div className="text-left text-[11px] font-mono text-slate-400 tabular-nums" dir="ltr">
                    <div>AVG {stats.avgNdmi.toFixed(3)}</div>
                    <div className="text-slate-500">
                      {stats.minNdmi.toFixed(2)} .. {stats.maxNdmi.toFixed(2)}
                    </div>
                  </div>
                </div>
                <div className="h-1.5 bg-[#080C12] rounded overflow-hidden">
                  <div
                    className="h-full bg-sky-500 transition-all"
                    style={{ width: `${Math.max(4, Math.min(100, ((selectedPoint.ndmi + 0.6) / 1.4) * 100))}%` }}
                  />
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {classifyNdmi(selectedPoint.ndmi)}
                </p>
              </div>

              {/* NDSI Card */}
              <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <Mountain className="w-4 h-4 text-amber-400" />
                    <span>مؤشر التربة والملوحة والمعادن (NDSI)</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400" dir="ltr">
                    SWIR / Salinity
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <div className="font-mono text-3xl font-bold text-amber-400 tabular-nums" dir="ltr">
                    {selectedPoint.ndsi >= 0 ? `+${selectedPoint.ndsi.toFixed(3)}` : selectedPoint.ndsi.toFixed(3)}
                  </div>
                  <div className="text-left text-[11px] font-mono text-slate-400 tabular-nums" dir="ltr">
                    <div>AVG {stats.avgNdsi.toFixed(3)}</div>
                    <div className="text-slate-500">
                      {stats.minNdsi.toFixed(2)} .. {stats.maxNdsi.toFixed(2)}
                    </div>
                  </div>
                </div>
                <div className="h-1.5 bg-[#080C12] rounded overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all"
                    style={{ width: `${Math.max(4, Math.min(100, ((selectedPoint.ndsi + 0.45) / 1.35) * 100))}%` }}
                  />
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {classifyNdsi(selectedPoint.ndsi)}
                </p>
              </div>
            </section>

            {/* Interactive Chart Studio + Month Inspector */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Primary Interactive Chart Canvas (8 cols) */}
              <div className="lg:col-span-8 bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-5">
                {/* Chart Mode Tabs & Range Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D2A3D] pb-4">
                  <div className="flex flex-wrap items-center bg-[#080C12] border border-[#223044] rounded p-0.5 gap-0.5">
                    {(
                      [
                        { id: 'timeline', label: 'المسار الزمني المقارن' },
                        { id: 'bands', label: 'البصمة الموجية (6 نطاقات)' },
                        { id: 'scatter', label: 'تبعثر NDVI × NDSI' },
                        { id: 'seasonal', label: 'رادار الفصول الأربعة' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setChartTab(t.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                          chartTab === t.id
                            ? 'bg-amber-500 text-slate-950 font-semibold'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center bg-[#080C12] border border-[#223044] rounded p-0.5">
                    {([12, 24] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setWindowMonths(m)}
                        className={`px-2.5 py-1.5 text-xs font-mono rounded transition-colors whitespace-nowrap tabular-nums ${
                          windowMonths === m
                            ? 'bg-[#1B2940] text-sky-300 font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {m} شهراً
                      </button>
                    ))}
                  </div>
                </div>

                {/* Series Filter Toggles (Timeline mode) */}
                {chartTab === 'timeline' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { key: 'ndvi', label: 'NDVI (النباتات)', color: '#10B981' },
                          { key: 'ndmi', label: 'NDMI (الرطوبة)', color: '#0EA5E9' },
                          { key: 'ndsi', label: 'NDSI (الملوحة والتربة)', color: '#D99B26' },
                          { key: 'mineral', label: 'انكشاف SWIR المعدني', color: '#A78BFA' },
                          { key: 'precip', label: 'الأمطار (ملم)', color: '#6366F1' },
                        ] as const
                      ).map((item) => {
                        const active = visibleSeries[item.key];
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => toggleSeries(item.key)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-[#141E2E] border-[#2C3F5C] text-slate-100'
                                : 'bg-[#080C12] border-[#1A2434] text-slate-500'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: active ? item.color : '#334155' }}
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <span className="text-[11px] text-slate-500">
                      انقر على أي شهر في الرسم لتفحص بصمته الطيفية
                    </span>
                  </div>
                )}

                {/* Chart Render Area */}
                <div className="h-[360px] w-full bg-[#080C12] border border-[#1E2A3C] rounded-md p-3" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    {chartTab === 'timeline' ? (
                      <ComposedChart
                        data={points}
                        margin={{ top: 14, right: visibleSeries.precip ? 12 : 16, left: -12, bottom: 4 }}
                        onClick={(state) => {
                          const idx = state?.activeTooltipIndex;
                          if (typeof idx === 'number' && points[idx]) {
                            setSelectedYm(points[idx].ym);
                          }
                        }}
                      >
                        <defs>
                          <linearGradient id="tabNdviGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10B981" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                          </linearGradient>
                          <linearGradient id="tabNdmiGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.22} />
                            <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.02} />
                          </linearGradient>
                          <linearGradient id="tabNdsiGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#D99B26" stopOpacity={0.24} />
                            <stop offset="95%" stopColor="#D99B26" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                        <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                        <YAxis
                          yAxisId="idx"
                          domain={[-0.65, 1.0]}
                          stroke="#94A3B8"
                          fontSize={11}
                          tickCount={7}
                        />
                        {visibleSeries.precip && (
                          <YAxis
                            yAxisId="rain"
                            orientation="right"
                            stroke="#818CF8"
                            fontSize={11}
                            unit="mm"
                          />
                        )}
                        <ReferenceLine yAxisId="idx" y={0} stroke="#475569" strokeDasharray="4 4" />
                        {selectedPoint && (
                          <ReferenceLine
                            yAxisId="idx"
                            x={selectedPoint.label}
                            stroke="#F59E0B"
                            strokeDasharray="3 3"
                            strokeOpacity={0.7}
                          />
                        )}
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0F1622',
                            borderColor: '#223044',
                            color: '#F1F5F9',
                            fontSize: '12px',
                          }}
                          labelFormatter={(_l, payload) => {
                            const pt = payload?.[0]?.payload as SpectralMonthPoint | undefined;
                            return pt
                              ? `${pt.fullLabel} (${pt.season}) · رطوبة ${pt.soilMoisturePct}% · حرارة ${pt.meanTempC}°م`
                              : '';
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        {visibleSeries.precip && (
                          <Bar
                            yAxisId="rain"
                            dataKey="precipMm"
                            name="الأمطار (ملم)"
                            fill="#6366F1"
                            fillOpacity={0.35}
                            radius={[2, 2, 0, 0]}
                          />
                        )}
                        {visibleSeries.ndvi && (
                          <Area
                            yAxisId="idx"
                            type="monotone"
                            dataKey="ndvi"
                            name="NDVI (النباتات)"
                            stroke="#10B981"
                            strokeWidth={2.2}
                            fill="url(#tabNdviGrad)"
                            dot={{ r: 2.5, fill: '#10B981' }}
                            activeDot={{ r: 5 }}
                          />
                        )}
                        {visibleSeries.ndmi && (
                          <Area
                            yAxisId="idx"
                            type="monotone"
                            dataKey="ndmi"
                            name="NDMI (الرطوبة)"
                            stroke="#0EA5E9"
                            strokeWidth={2.2}
                            fill="url(#tabNdmiGrad)"
                            dot={{ r: 2.5, fill: '#0EA5E9' }}
                            activeDot={{ r: 5 }}
                          />
                        )}
                        {visibleSeries.ndsi && (
                          <Area
                            yAxisId="idx"
                            type="monotone"
                            dataKey="ndsi"
                            name="NDSI (التربة والملوحة)"
                            stroke="#D99B26"
                            strokeWidth={2.4}
                            fill="url(#tabNdsiGrad)"
                            dot={{ r: 2.5, fill: '#D99B26' }}
                            activeDot={{ r: 5 }}
                          />
                        )}
                        {visibleSeries.mineral && (
                          <Line
                            yAxisId="idx"
                            type="monotone"
                            dataKey="mineralExposureIndex"
                            name="انكشاف المعادن SWIR"
                            stroke="#A78BFA"
                            strokeWidth={2}
                            strokeDasharray="5 3"
                            dot={{ r: 2, fill: '#A78BFA' }}
                          />
                        )}
                      </ComposedChart>
                    ) : chartTab === 'bands' ? (
                      <AreaChart
                        data={bandComparisonData}
                        margin={{ top: 16, right: 20, left: -6, bottom: 8 }}
                      >
                        <defs>
                          <linearGradient id="bandSelectedGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#D99B26" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#D99B26" stopOpacity={0.03} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                        <XAxis dataKey="band" stroke="#94A3B8" fontSize={11} />
                        <YAxis
                          stroke="#94A3B8"
                          fontSize={11}
                          unit="%"
                          domain={[0, 65]}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0F1622',
                            borderColor: '#223044',
                            color: '#F1F5F9',
                            fontSize: '12px',
                          }}
                          labelFormatter={(_l, payload) => {
                            const row = payload?.[0]?.payload as
                              | { band: string; wavelength: string; role: string }
                              | undefined;
                            return row ? `${row.band} (${row.wavelength}) · ${row.role}` : '';
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Area
                          type="monotone"
                          dataKey="selected"
                          name={`انعكاس ${selectedPoint.fullLabel} (%)`}
                          stroke="#D99B26"
                          strokeWidth={2.5}
                          fill="url(#bandSelectedGrad)"
                          dot={{ r: 4, fill: '#D99B26' }}
                        />
                        <Line
                          type="monotone"
                          dataKey="average"
                          name={`المتوسط السنوي (${windowMonths} شهراً) (%)`}
                          stroke="#38BDF8"
                          strokeWidth={2}
                          strokeDasharray="5 4"
                          dot={{ r: 3, fill: '#38BDF8' }}
                        />
                      </AreaChart>
                    ) : chartTab === 'scatter' ? (
                      <ScatterChart margin={{ top: 18, right: 20, bottom: 18, left: -4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                        <XAxis
                          type="number"
                          dataKey="ndvi"
                          name="NDVI"
                          domain={[-0.1, 0.9]}
                          stroke="#10B981"
                          fontSize={11}
                          label={{
                            value: 'NDVI (الغطاء النباتي)',
                            position: 'insideBottom',
                            offset: -10,
                            fill: '#10B981',
                            fontSize: 11,
                          }}
                        />
                        <YAxis
                          type="number"
                          dataKey="ndsi"
                          name="NDSI"
                          domain={[-0.45, 0.9]}
                          stroke="#D99B26"
                          fontSize={11}
                          label={{
                            value: 'NDSI (الملوحة/المعادن)',
                            angle: -90,
                            position: 'insideLeft',
                            offset: 12,
                            fill: '#D99B26',
                            fontSize: 11,
                          }}
                        />
                        <ZAxis type="number" dataKey="soilMoisturePct" range={[55, 220]} name="رطوبة التربة %" />
                        <ReferenceLine x={0.2} stroke="#334155" strokeDasharray="4 4" />
                        <ReferenceLine y={0.25} stroke="#334155" strokeDasharray="4 4" />
                        <Tooltip
                          cursor={{ strokeDasharray: '3 3', stroke: '#64748B' }}
                          contentStyle={{
                            backgroundColor: '#0F1622',
                            borderColor: '#223044',
                            color: '#F1F5F9',
                            fontSize: '12px',
                          }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0].payload as SpectralMonthPoint;
                            return (
                              <div
                                className="bg-[#0F1622] border border-[#223044] rounded p-2.5 text-xs space-y-1 text-right"
                                dir="rtl"
                              >
                                <div className="font-semibold text-slate-100">
                                  {pt.fullLabel} ({pt.season})
                                </div>
                                <div className="font-mono text-emerald-400 tabular-nums">
                                  NDVI: {pt.ndvi}
                                </div>
                                <div className="font-mono text-amber-400 tabular-nums">
                                  NDSI: {pt.ndsi}
                                </div>
                                <div className="font-mono text-sky-400 tabular-nums">
                                  NDMI: {pt.ndmi} · رطوبة {pt.soilMoisturePct}%
                                </div>
                              </div>
                            );
                          }}
                        />
                        <Scatter
                          name="الأشهر المرصودة (ملوّنة حسب الرطوبة NDMI)"
                          data={points}
                          onClick={(pt) => {
                            const payload = (pt as { payload?: SpectralMonthPoint } | undefined)?.payload;
                            if (payload?.ym) setSelectedYm(payload.ym);
                          }}
                        >
                          {points.map((pt) => {
                            const fill =
                              pt.ndmi >= 0.15
                                ? '#0EA5E9'
                                : pt.ndmi >= -0.1
                                  ? '#10B981'
                                  : '#D99B26';
                            const isSel = pt.ym === selectedPoint.ym;
                            return (
                              <Cell
                                key={pt.ym}
                                fill={fill}
                                stroke={isSel ? '#FFFFFF' : '#080C12'}
                                strokeWidth={isSel ? 2.5 : 1}
                                fillOpacity={0.85}
                              />
                            );
                          })}
                        </Scatter>
                      </ScatterChart>
                    ) : (
                      <RadarChart cx="50%" cy="50%" outerRadius="72%" data={seasonalRadarData}>
                        <PolarGrid stroke="#1E293B" />
                        <PolarAngleAxis dataKey="metric" tick={{ fill: '#CBD5E1', fontSize: 11 }} />
                        <PolarRadiusAxis
                          angle={30}
                          domain={[0, 100]}
                          tick={{ fill: '#64748B', fontSize: 10 }}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0F1622',
                            borderColor: '#223044',
                            color: '#F1F5F9',
                            fontSize: '12px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Radar
                          name="الشتاء"
                          dataKey="الشتاء"
                          stroke="#0EA5E9"
                          fill="#0EA5E9"
                          fillOpacity={0.22}
                        />
                        <Radar
                          name="الربيع"
                          dataKey="الربيع"
                          stroke="#10B981"
                          fill="#10B981"
                          fillOpacity={0.22}
                        />
                        <Radar
                          name="الصيف"
                          dataKey="الصيف"
                          stroke="#D99B26"
                          fill="#D99B26"
                          fillOpacity={0.26}
                        />
                        <Radar
                          name="الخريف"
                          dataKey="الخريف"
                          stroke="#A78BFA"
                          fill="#A78BFA"
                          fillOpacity={0.18}
                        />
                      </RadarChart>
                    )}
                  </ResponsiveContainer>
                </div>

                {/* Month Scrubber Selector */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-amber-400" />
                      <span>اختر شهراً لمقارنة بصمته الطيفية مع المتوسط السنوي:</span>
                    </span>
                    <span className="font-semibold text-amber-300">{selectedPoint.fullLabel}</span>
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {points.map((pt) => {
                      const active = pt.ym === selectedPoint.ym;
                      return (
                        <button
                          key={pt.ym}
                          type="button"
                          onClick={() => setSelectedYm(pt.ym)}
                          className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                            active
                              ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                              : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-100 hover:border-slate-500'
                          }`}
                        >
                          {pt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Column: Selected Month Spectral Dossier & Correlation Matrix (4 cols) */}
              <aside className="lg:col-span-4 space-y-5">
                {/* Selected Month Inspector */}
                <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-[#1D2A3D] pb-3">
                    <div>
                      <div className="text-[11px] text-slate-400">بطاقة الفحص الطيفي للشهر</div>
                      <h2 className="text-base font-bold text-slate-100 mt-0.5">
                        {selectedPoint.fullLabel} · {selectedPoint.season}
                      </h2>
                    </div>
                    <Layers className="w-4 h-4 text-amber-400 shrink-0" />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                      <div className="text-[11px] text-slate-400">انكشاف المعادن SWIR</div>
                      <div className="font-mono text-sm font-semibold text-violet-300 mt-0.5 tabular-nums">
                        {(selectedPoint.mineralExposureIndex * 100).toFixed(0)}%
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                      <div className="text-[11px] text-slate-400">رطوبة التربة المقاسة</div>
                      <div className="font-mono text-sm font-semibold text-sky-300 mt-0.5 tabular-nums">
                        {selectedPoint.soilMoisturePct}%
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                      <div className="text-[11px] text-slate-400">نسبة المعادن الطينية</div>
                      <div className="font-mono text-sm font-semibold text-amber-300 mt-0.5 tabular-nums" dir="ltr">
                        {selectedPoint.clayMineralRatio} (B11/B12)
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                      <div className="text-[11px] text-slate-400">مؤشر أكاسيد الحديد</div>
                      <div className="font-mono text-sm font-semibold text-orange-300 mt-0.5 tabular-nums" dir="ltr">
                        {selectedPoint.ironOxideRatio} (B4/B2)
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                      <div className="text-[11px] text-slate-400">متوسط الحرارة</div>
                      <div className="font-mono text-sm font-semibold text-slate-100 mt-0.5 tabular-nums">
                        {selectedPoint.meanTempC}°م
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                      <div className="text-[11px] text-slate-400">الأمطار / التبخر</div>
                      <div className="font-mono text-sm font-semibold text-slate-100 mt-0.5 tabular-nums">
                        {selectedPoint.precipMm} / {selectedPoint.et0Mm} ملم
                      </div>
                    </div>
                  </div>
                </div>

                {/* Spectral Correlation Matrix */}
                <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3.5">
                  <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-400" />
                    <span>مصفوفة الارتباط بين الأطياف الثلاثة (r)</span>
                  </h3>
                  <div className="space-y-2.5 text-xs">
                    {[
                      {
                        pair: 'NDVI × NDMI',
                        desc: 'النباتات مقابل الرطوبة',
                        val: stats.rNdviNdmi,
                        color: 'text-emerald-400',
                      },
                      {
                        pair: 'NDVI × NDSI',
                        desc: 'النباتات مقابل الملوحة والانكشاف',
                        val: stats.rNdviNdsi,
                        color: 'text-amber-400',
                      },
                      {
                        pair: 'NDMI × NDSI',
                        desc: 'الرطوبة مقابل التربة المعدنية',
                        val: stats.rNdmiNdsi,
                        color: 'text-sky-400',
                      },
                    ].map((row) => (
                      <div
                        key={row.pair}
                        className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-mono font-semibold text-slate-200" dir="ltr">
                            {row.pair}
                          </div>
                          <div className="text-[11px] text-slate-400">{row.desc}</div>
                        </div>
                        <span
                          className={`font-mono text-sm font-bold tabular-nums ${row.color}`}
                          dir="ltr"
                        >
                          r = {row.val >= 0 ? `+${row.val.toFixed(2)}` : row.val.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Peak Windows Summary */}
                <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3 text-xs">
                  <h3 className="text-sm font-semibold text-slate-100">
                    نوافذ الرصد المثلى عبر السلسلة ({windowMonths} شهراً)
                  </h3>
                  <div className="space-y-2 divide-y divide-[#1D2A3D]">
                    <div className="pt-1 flex items-center justify-between gap-2">
                      <span className="text-slate-400">ذروة الانكشاف المعدني (NDSI)</span>
                      <span className="font-semibold text-amber-300">
                        {stats.peakNdsiMonth.fullLabel} ({stats.peakNdsiMonth.ndsi})
                      </span>
                    </div>
                    <div className="pt-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">ذروة النشاط النباتي (NDVI)</span>
                      <span className="font-semibold text-emerald-300">
                        {stats.peakNdviMonth.fullLabel} ({stats.peakNdviMonth.ndvi})
                      </span>
                    </div>
                    <div className="pt-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">ذروة الرطوبة الطيفية (NDMI)</span>
                      <span className="font-semibold text-sky-300">
                        {stats.peakNdmiMonth.fullLabel} ({stats.peakNdmiMonth.ndmi})
                      </span>
                    </div>
                  </div>
                </div>
              </aside>
            </section>

            {/* Full Interactive 6-Band OSP + FCLS + SAM Spectral Unmixing & Basalt/Scoria Filter */}
            <SpectralUnmixingStudio
              bands={selectedPoint.bands}
              locationLabel={locationTitle}
              monthLabel={`${selectedPoint.fullLabel} (${selectedPoint.season})`}
              metallicTargets={
                matchingReport?.subsurface.targets.filter(
                  (t) => t.type === 'metallic' || t.type === 'mineral_vein'
                ) ?? []
              }
            />
          </>
        )
      )}
    </div>
  );
}
