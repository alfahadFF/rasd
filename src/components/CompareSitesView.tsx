import { ownerFetch } from '../firebase';
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowLeftRight,
  Droplets,
  GitCompare,
  Loader2,
  Mountain,
  ShieldCheck,
  Sprout,
} from 'lucide-react';
import { parseSingleCoordinate } from '../utils/coords';
import type { DualSiteComparisonResponse, GeoCoordinates } from '../types/geo';

interface CompareSitesViewProps {
  initialSiteA: GeoCoordinates;
  radiusMeters: number;
  onApplyToSurvey: (coords: GeoCoordinates) => void;
}

type SpectralCompareMetric = 'ndvi' | 'ndmi' | 'ndsi' | 'mineralExposureIndex';

function MiniSatellitePreview({
  coords,
  radiusMeters,
  accentHex,
  badgeText,
}: {
  coords: GeoCoordinates;
  radiusMeters: number;
  accentHex: string;
  badgeText: string;
}) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const el = mapElRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [coords.lat, coords.lng],
      zoom: 14,
      maxZoom: 21,
      zoomControl: false,
      attributionControl: false,
      dragging: true,
      scrollWheelZoom: false,
    });

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 21, maxNativeZoom: 17 }
    ).addTo(map);

    overlayRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const grp = overlayRef.current;
    if (!map || !grp) return;

    map.setView([coords.lat, coords.lng], radiusMeters >= 1000 ? 13 : 14, { animate: false });
    grp.clearLayers();

    L.circle([coords.lat, coords.lng], {
      radius: radiusMeters,
      color: accentHex,
      weight: 2,
      fillColor: accentHex,
      fillOpacity: 0.14,
    }).addTo(grp);

    L.circleMarker([coords.lat, coords.lng], {
      radius: 6,
      color: '#FFFFFF',
      weight: 2,
      fillColor: accentHex,
      fillOpacity: 1,
    }).addTo(grp);
  }, [coords.lat, coords.lng, radiusMeters, accentHex]);

  return (
    <div className="relative h-48 w-full rounded overflow-hidden border border-[#223044] bg-[#080C12]">
      <div ref={mapElRef} className="w-full h-full" />
      <div className="absolute top-2 right-2 z-[400] bg-[#080C12]/90 border border-[#223044] rounded px-2.5 py-1 text-[11px] font-semibold text-slate-100">
        {badgeText}
      </div>
      <div
        className="absolute bottom-2 left-2 z-[400] bg-[#080C12]/90 border border-[#223044] rounded px-2 py-0.5 text-[11px] font-mono text-slate-200 tabular-nums"
        dir="ltr"
      >
        {coords.lat.toFixed(4)}°, {coords.lng.toFixed(4)}°
      </div>
    </div>
  );
}

export function CompareSitesView({
  initialSiteA,
  radiusMeters,
  onApplyToSurvey,
}: CompareSitesViewProps) {
  // Default Site B to a nearby offset coordinate (~1.2 km northeast) for direct comparison
  const defaultSiteB = useMemo(() => {
    return {
      lat: Number((initialSiteA.lat + 0.008).toFixed(5)),
      lng: Number((initialSiteA.lng + 0.008).toFixed(5)),
    };
  }, [initialSiteA.lat, initialSiteA.lng]);

  const [siteALat, setSiteALat] = useState(String(initialSiteA.lat));
  const [siteALng, setSiteALng] = useState(String(initialSiteA.lng));
  const [siteBLat, setSiteBLat] = useState(String(defaultSiteB.lat));
  const [siteBLng, setSiteBLng] = useState(String(defaultSiteB.lng));

  const [activeMetric, setActiveMetric] = useState<SpectralCompareMetric>('ndvi');
  const [comparison, setComparison] = useState<DualSiteComparisonResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runComparison = async (aCoords?: GeoCoordinates, bCoords?: GeoCoordinates) => {
    const parsedALat = parseSingleCoordinate(siteALat, 'lat');
    const parsedALng = parseSingleCoordinate(siteALng, 'lng');
    const parsedBLat = parseSingleCoordinate(siteBLat, 'lat');
    const parsedBLng = parseSingleCoordinate(siteBLng, 'lng');

    const a = aCoords ?? {
      lat: parsedALat ?? Number.NaN,
      lng: parsedALng ?? Number.NaN,
    };
    const b = bCoords ?? {
      lat: parsedBLat ?? Number.NaN,
      lng: parsedBLng ?? Number.NaN,
    };

    if (
      !Number.isFinite(a.lat) ||
      !Number.isFinite(a.lng) ||
      !Number.isFinite(b.lat) ||
      !Number.isFinite(b.lng) ||
      a.lat < -85 ||
      a.lat > 85 ||
      b.lat < -85 ||
      b.lat > 85 ||
      a.lng < -180 ||
      a.lng > 180 ||
      b.lng < -180 ||
      b.lng > 180
    ) {
      setError('يرجى إدخال إحداثيات جغرافية صحيحة لكل من الموقع (أ) والموقع (ب).');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await ownerFetch('/api/compare-sites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteA: a,
          siteB: b,
          radiusMeters,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'تعذر مقارنة الموقعين حالياً.');
      setComparison(json as DualSiteComparisonResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء مقارنة الموقعين.');
    } finally {
      setLoading(false);
    }
  };

  // Auto-run initial comparison on mount
  useEffect(() => {
    runComparison(initialSiteA, defaultSiteB);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const spectralTimelineData = useMemo(() => {
    if (!comparison) return [];
    const mapB = new Map(comparison.siteB.monthlySpectral.map((p) => [p.ym, p]));
    return comparison.siteA.monthlySpectral.map((pa) => {
      const pb = mapB.get(pa.ym);
      return {
        label: pa.label,
        fullLabel: pa.fullLabel,
        siteA: pa[activeMetric],
        siteB: pb ? pb[activeMetric] : null,
      };
    });
  }, [comparison, activeMetric]);

  const soilDepthData = useMemo(() => {
    if (!comparison) return [];
    return comparison.siteA.moisture.layers.map((layerA, idx) => {
      const layerB = comparison.siteB.moisture.layers[idx];
      return {
        depthLabel: layerA.depthLabel,
        siteA: layerA.moisturePct,
        siteB: layerB ? layerB.moisturePct : 0,
      };
    });
  }, [comparison]);

  const radarData = useMemo(() => {
    if (!comparison) return [];
    const norm = (val: number, min: number, max: number) =>
      Math.round(Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)));
    const a = comparison.siteA;
    const b = comparison.siteB;
    return [
      {
        axis: 'NDVI النباتي',
        siteA: norm(a.avgNdvi, -0.1, 0.85),
        siteB: norm(b.avgNdvi, -0.1, 0.85),
      },
      {
        axis: 'NDMI الرطوبة',
        siteA: norm(a.avgNdmi, -0.58, 0.75),
        siteB: norm(b.avgNdmi, -0.58, 0.75),
      },
      {
        axis: 'NDSI المعادن/الملوحة',
        siteA: norm(a.avgNdsi, -0.45, 0.88),
        siteB: norm(b.avgNdsi, -0.45, 0.88),
      },
      {
        axis: 'رطوبة الأعماق',
        siteA: norm(a.moisture.deepMoisturePct, 0, 48),
        siteB: norm(b.moisture.deepMoisturePct, 0, 48),
      },
      {
        axis: 'المياه الجوفية',
        siteA: a.groundwaterScorePct,
        siteB: b.groundwaterScorePct,
      },
      {
        axis: 'الأرض البكر الطبيعية',
        siteA: a.virginScorePct,
        siteB: b.virginScorePct,
      },
    ];
  }, [comparison]);

  const metricMeta: Record<SpectralCompareMetric, { label: string; domain: [number, number] }> = {
    ndvi: { label: 'NDVI (الغطاء النباتي العضوي)', domain: [-0.1, 0.9] },
    ndmi: { label: 'NDMI (مؤشر الرطوبة الطيفي)', domain: [-0.6, 0.8] },
    ndsi: { label: 'NDSI (التربة والملوحة والمعادن)', domain: [-0.45, 0.9] },
    mineralExposureIndex: { label: 'انكشاف المعادن SWIR', domain: [0, 1] },
  };

  const handleSwapSites = () => {
    const nextALat = siteBLat;
    const nextALng = siteBLng;
    const nextBLat = siteALat;
    const nextBLng = siteALng;
    setSiteALat(nextALat);
    setSiteALng(nextALng);
    setSiteBLat(nextBLat);
    setSiteBLng(nextBLng);
    runComparison(
      { lat: Number(nextALat), lng: Number(nextALng) },
      { lat: Number(nextBLat), lng: Number(nextBLng) }
    );
  };

  return (
    <div className="max-w-7xl mx-auto w-full px-5 sm:px-8 py-7 space-y-6">
      {/* Header */}
      <header className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-100 flex items-center gap-2.5">
              <GitCompare className="w-5 h-5 text-amber-400" />
              <span>مقارنة موقعين جغرافيين جنباً إلى جنب (الأطياف · التربة · المياه الجوفية)</span>
            </h1>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              قارن فورياً بين أي موقعين على الخريطة الفضائية من حيث مؤشرات الطيف (NDVI و NDMI و
              NDSI)، وملف رطوبة التربة متعدد الأعماق (0–81 سم)، وإمكانية المياه الجوفية، وتقييم
              طبيعة الأرض (بكر مقابل مردومة) ببيانات رصد مفتوحة ومجانية بالكامل.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSwapSites}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#080C12] hover:bg-[#162032] text-slate-200 border border-[#223044] rounded-md transition-colors whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400" />
              <span>تبديل أ ↔ ب</span>
            </button>
            <button
              type="button"
              onClick={() => runComparison()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 rounded-md transition-colors whitespace-nowrap"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GitCompare className="w-4 h-4" />
              )}
              <span>{loading ? 'جارٍ مقارنة الموقعين...' : 'تنفيذ المقارنة الآن'}</span>
            </button>
          </div>
        </div>

        {/* Dual Coordinate Inputs + Preset Quick Picks */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#1D2A3D]">
          {/* Site A Control Card */}
          <div className="bg-[#080C12] border border-amber-500/40 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 shrink-0" />
                <span>الموقع (أ)</span>
                {comparison && (
                  <span className="text-slate-400 font-normal truncate">
                    — {comparison.siteA.locationName}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">خط العرض (Lat أ)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={siteALat}
                  onChange={(e) => setSiteALat(e.target.value)}
                  className="w-full bg-[#0F1622] border border-[#223044] focus:border-amber-500 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">خط الطول (Lng أ)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={siteALng}
                  onChange={(e) => setSiteALng(e.target.value)}
                  className="w-full bg-[#0F1622] border border-[#223044] focus:border-amber-500 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Site B Control Card */}
          <div className="bg-[#080C12] border border-sky-500/40 rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-400 shrink-0" />
                <span>الموقع (ب)</span>
                {comparison && (
                  <span className="text-slate-400 font-normal truncate">
                    — {comparison.siteB.locationName}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">خط العرض (Lat ب)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={siteBLat}
                  onChange={(e) => setSiteBLat(e.target.value)}
                  className="w-full bg-[#0F1622] border border-[#223044] focus:border-sky-500 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">خط الطول (Lng ب)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={siteBLng}
                  onChange={(e) => setSiteBLng(e.target.value)}
                  className="w-full bg-[#0F1622] border border-[#223044] focus:border-sky-500 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                />
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Error State */}
      {error && (
        <div className="bg-rose-950/40 border border-rose-500/40 rounded-md p-4 flex items-center gap-2.5 text-xs text-rose-200">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading State */}
      {loading && !comparison && (
        <div className="bg-[#0F1622] border border-[#223044] rounded-md h-80 flex flex-col items-center justify-center gap-3 text-slate-300">
          <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
          <p className="text-sm font-medium">
            جارٍ جلب بيانات الأقمار الصناعية والارتفاعات ورطوبة التربة والأطياف لكلا الموقعين...
          </p>
        </div>
      )}

      {comparison && (
        <>
          {/* Side-by-Side Satellite Previews + Distance Telemetry */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-amber-300">
                    الموقع (أ): {comparison.siteA.locationName}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {comparison.siteA.regionName} · {comparison.siteA.countryName} · ارتفاع{' '}
                    <span className="font-mono text-slate-200">
                      {comparison.siteA.dem.centerElevation} م
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onApplyToSurvey(comparison.siteA.coordinates)}
                  className="text-[11px] text-amber-400 hover:text-amber-300 underline whitespace-nowrap"
                >
                  فتح في المسح 3D
                </button>
              </div>
              <MiniSatellitePreview
                coords={comparison.siteA.coordinates}
                radiusMeters={comparison.radiusMeters}
                accentHex="#D99B26"
                badgeText={`الموقع أ · ${comparison.siteA.locationName}`}
              />
            </div>

            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-sky-300">
                    الموقع (ب): {comparison.siteB.locationName}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {comparison.siteB.regionName} · {comparison.siteB.countryName} · ارتفاع{' '}
                    <span className="font-mono text-slate-200">
                      {comparison.siteB.dem.centerElevation} م
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onApplyToSurvey(comparison.siteB.coordinates)}
                  className="text-[11px] text-sky-400 hover:text-sky-300 underline whitespace-nowrap"
                >
                  فتح في المسح 3D
                </button>
              </div>
              <MiniSatellitePreview
                coords={comparison.siteB.coordinates}
                radiusMeters={comparison.radiusMeters}
                accentHex="#0EA5E9"
                badgeText={`الموقع ب · ${comparison.siteB.locationName}`}
              />
            </div>
          </section>

          {/* Key Comparative Advantage Banner */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-1.5">
              <div className="text-slate-400 flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5 text-slate-300" />
                <span>المسافة الفاصلة بين الموقعين</span>
              </div>
              <div className="font-mono text-lg font-bold text-slate-100 tabular-nums">
                {comparison.distanceKm} كم
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                فارق الارتفاع:{' '}
                {Math.abs(
                  comparison.siteA.dem.centerElevation - comparison.siteB.dem.centerElevation
                ).toFixed(1)}{' '}
                متر
              </div>
            </div>

            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-1.5">
              <div className="text-slate-400 flex items-center gap-1.5">
                <Droplets className="w-3.5 h-3.5 text-sky-400" />
                <span>أفضلية المياه الجوفية</span>
              </div>
              <div className="text-sm font-bold text-sky-300 truncate">
                {comparison.siteA.groundwaterScorePct >= comparison.siteB.groundwaterScorePct
                  ? `الموقع أ (${comparison.siteA.groundwaterScorePct}%)`
                  : `الموقع ب (${comparison.siteB.groundwaterScorePct}%)`}
              </div>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                أ: {comparison.siteA.groundwaterScorePct}% (~
                {comparison.siteA.estimatedWaterTableDepthM}م) · ب:{' '}
                {comparison.siteB.groundwaterScorePct}% (~
                {comparison.siteB.estimatedWaterTableDepthM}م)
              </div>
            </div>

            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-1.5">
              <div className="text-slate-400 flex items-center gap-1.5">
                <Sprout className="w-3.5 h-3.5 text-emerald-400" />
                <span>أعلى كثافة طيف نباتي (NDVI)</span>
              </div>
              <div className="text-sm font-bold text-emerald-300 truncate">
                {comparison.siteA.avgNdvi >= comparison.siteB.avgNdvi
                  ? `الموقع أ (${comparison.siteA.avgNdvi})`
                  : `الموقع ب (${comparison.siteB.avgNdvi})`}
              </div>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                أ: {comparison.siteA.avgNdvi} · ب: {comparison.siteB.avgNdvi}
              </div>
            </div>

            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-1.5">
              <div className="text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                <span>أقرب للأرض الطبيعية البكر</span>
              </div>
              <div className="text-sm font-bold text-amber-300 truncate">
                {comparison.siteA.virginScorePct >= comparison.siteB.virginScorePct
                  ? `الموقع أ (${comparison.siteA.virginScorePct}% بكر)`
                  : `الموقع ب (${comparison.siteB.virginScorePct}% بكر)`}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                أ: {comparison.siteA.landOriginLabel} · ب: {comparison.siteB.landOriginLabel}
              </div>
            </div>
          </section>

          {/* Chart Row 1: Overlaid 12-Month Spectral Timeline Comparison */}
          <section className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D2A3D] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  المقارنة الزمنية لمؤشرات الطيف (الموقع أ مقابل الموقع ب)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  المعيار المعروض حالياً: {metricMeta[activeMetric].label}
                </p>
              </div>
              <div className="flex flex-wrap items-center bg-[#080C12] border border-[#223044] rounded p-0.5 gap-0.5">
                {(
                  [
                    { id: 'ndvi', label: 'NDVI النباتات' },
                    { id: 'ndmi', label: 'NDMI الرطوبة' },
                    { id: 'ndsi', label: 'NDSI الملوحة والمعادن' },
                    { id: 'mineralExposureIndex', label: 'انكشاف SWIR' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setActiveMetric(m.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      activeMetric === m.id
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-72 w-full bg-[#080C12] border border-[#1E2A3C] rounded p-3" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={spectralTimelineData} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                  <YAxis domain={metricMeta[activeMetric].domain} stroke="#94A3B8" fontSize={11} />
                  <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F1622',
                      borderColor: '#223044',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                    labelFormatter={(_l, payload) => {
                      const row = payload?.[0]?.payload as { fullLabel?: string } | undefined;
                      return row?.fullLabel ?? '';
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line
                    type="monotone"
                    dataKey="siteA"
                    name={`الموقع أ (${comparison.siteA.locationName})`}
                    stroke="#D99B26"
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: '#D99B26' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="siteB"
                    name={`الموقع ب (${comparison.siteB.locationName})`}
                    stroke="#0EA5E9"
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: '#0EA5E9' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Chart Row 2: Soil Moisture Depth Profile (0-81cm) + 6-Axis Radar Comparison */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
                  <Droplets className="w-4 h-4 text-sky-400" />
                  <span>مقارنة رطوبة التربة حسب العمق (0–81 سم)</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  النسبة الحجمية الفعلية لرطوبة التربة عبر 5 أعماق متتالية في كلا الموقعين
                </p>
              </div>
              <div className="h-72 w-full bg-[#080C12] border border-[#1E2A3C] rounded p-3" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={soilDepthData} margin={{ top: 10, right: 14, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                    <XAxis dataKey="depthLabel" stroke="#94A3B8" fontSize={11} />
                    <YAxis stroke="#94A3B8" fontSize={11} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0F1622',
                        borderColor: '#223044',
                        color: '#F1F5F9',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="siteA"
                      name={`الموقع أ (${comparison.siteA.locationName})`}
                      fill="#D99B26"
                      radius={[3, 3, 0, 0]}
                    />
                    <Bar
                      dataKey="siteB"
                      name={`الموقع ب (${comparison.siteB.locationName})`}
                      fill="#0EA5E9"
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-6 bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
                  <Mountain className="w-4 h-4 text-amber-400" />
                  <span>رادار المقارنة الجيولوجية والمائية الشاملة</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  مقارنة متعددة المحاور (0–100) تجمع الطيف والتربة والمياه الجوفية والأرض البكر
                </p>
              </div>
              <div className="h-72 w-full bg-[#080C12] border border-[#1E2A3C] rounded p-3" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart cx="50%" cy="50%" outerRadius="72%" data={radarData}>
                    <PolarGrid stroke="#1E293B" />
                    <PolarAngleAxis dataKey="axis" tick={{ fill: '#CBD5E1', fontSize: 11 }} />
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
                      name={`الموقع أ (${comparison.siteA.locationName})`}
                      dataKey="siteA"
                      stroke="#D99B26"
                      fill="#D99B26"
                      fillOpacity={0.28}
                    />
                    <Radar
                      name={`الموقع ب (${comparison.siteB.locationName})`}
                      dataKey="siteB"
                      stroke="#0EA5E9"
                      fill="#0EA5E9"
                      fillOpacity={0.26}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Complete Numerical Comparison Matrix Table */}
          <section className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-100">
              جدول المقارنة الرقمية التفصيلية بين الموقعين (أ مقابل ب)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="border-b border-[#223044] text-slate-400">
                    <th className="py-2.5 px-3 font-medium">المؤشر الجيولوجي / الطيفي</th>
                    <th className="py-2.5 px-3 font-semibold text-amber-300">
                      الموقع أ ({comparison.siteA.locationName})
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-sky-300">
                      الموقع ب ({comparison.siteB.locationName})
                    </th>
                    <th className="py-2.5 px-3 font-medium">الفارق (أ − ب)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2434] font-mono tabular-nums">
                  {[
                    {
                      label: 'الارتفاع عن سطح البحر (DEM)',
                      a: `${comparison.siteA.dem.centerElevation} م`,
                      b: `${comparison.siteB.dem.centerElevation} م`,
                      delta: `${(
                        comparison.siteA.dem.centerElevation - comparison.siteB.dem.centerElevation
                      ).toFixed(1)} م`,
                    },
                    {
                      label: 'فارق التضاريس / متوسط الانحدار',
                      a: `${comparison.siteA.dem.reliefMeters} م (${comparison.siteA.dem.averageSlopeDeg}°)`,
                      b: `${comparison.siteB.dem.reliefMeters} م (${comparison.siteB.dem.averageSlopeDeg}°)`,
                      delta: `${(
                        comparison.siteA.dem.averageSlopeDeg - comparison.siteB.dem.averageSlopeDeg
                      ).toFixed(2)}°`,
                    },
                    {
                      label: 'متوسط مؤشر النباتات (NDVI)',
                      a: comparison.siteA.avgNdvi.toFixed(3),
                      b: comparison.siteB.avgNdvi.toFixed(3),
                      delta: (comparison.siteA.avgNdvi - comparison.siteB.avgNdvi).toFixed(3),
                    },
                    {
                      label: 'متوسط مؤشر الرطوبة الطيفي (NDMI)',
                      a: comparison.siteA.avgNdmi.toFixed(3),
                      b: comparison.siteB.avgNdmi.toFixed(3),
                      delta: (comparison.siteA.avgNdmi - comparison.siteB.avgNdmi).toFixed(3),
                    },
                    {
                      label: 'متوسط مؤشر التربة والملوحة والمعادن (NDSI)',
                      a: comparison.siteA.avgNdsi.toFixed(3),
                      b: comparison.siteB.avgNdsi.toFixed(3),
                      delta: (comparison.siteA.avgNdsi - comparison.siteB.avgNdsi).toFixed(3),
                    },
                    {
                      label: 'رطوبة التربة السطحية (0–3 سم)',
                      a: `${comparison.siteA.moisture.surfaceMoisturePct}%`,
                      b: `${comparison.siteB.moisture.surfaceMoisturePct}%`,
                      delta: `${(
                        comparison.siteA.moisture.surfaceMoisturePct -
                        comparison.siteB.moisture.surfaceMoisturePct
                      ).toFixed(1)}%`,
                    },
                    {
                      label: 'رطوبة التربة العميقة (9–81 سم)',
                      a: `${comparison.siteA.moisture.deepMoisturePct}%`,
                      b: `${comparison.siteB.moisture.deepMoisturePct}%`,
                      delta: `${(
                        comparison.siteA.moisture.deepMoisturePct -
                        comparison.siteB.moisture.deepMoisturePct
                      ).toFixed(1)}%`,
                    },
                    {
                      label: 'الأمطار السنوية / التبخر (ERA5)',
                      a: `${comparison.siteA.annualPrecipMm} / ${comparison.siteA.annualEt0Mm} ملم`,
                      b: `${comparison.siteB.annualPrecipMm} / ${comparison.siteB.annualEt0Mm} ملم`,
                      delta: `${(
                        comparison.siteA.annualPrecipMm - comparison.siteB.annualPrecipMm
                      ).toFixed(1)} ملم`,
                    },
                    {
                      label: 'احتمالية المياه الجوفية والعمق التقديري',
                      a: `${comparison.siteA.groundwaterScorePct}% (~${comparison.siteA.estimatedWaterTableDepthM} م)`,
                      b: `${comparison.siteB.groundwaterScorePct}% (~${comparison.siteB.estimatedWaterTableDepthM} م)`,
                      delta: `${comparison.siteA.groundwaterScorePct - comparison.siteB.groundwaterScorePct}%`,
                    },
                    {
                      label: 'تشخيص الأرض (طبيعية بكر مقابل مردومة)',
                      a: `${comparison.siteA.virginScorePct}% بكر · ${comparison.siteA.landOriginLabel}`,
                      b: `${comparison.siteB.virginScorePct}% بكر · ${comparison.siteB.landOriginLabel}`,
                      delta: `${comparison.siteA.virginScorePct - comparison.siteB.virginScorePct}%`,
                    },
                  ].map((row) => (
                    <tr key={row.label} className="hover:bg-[#141E2E]/60">
                      <td className="py-2.5 px-3 font-sans text-slate-300">{row.label}</td>
                      <td className="py-2.5 px-3 text-slate-100">{row.a}</td>
                      <td className="py-2.5 px-3 text-slate-100">{row.b}</td>
                      <td className="py-2.5 px-3 text-slate-400" dir="ltr">
                        {row.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
