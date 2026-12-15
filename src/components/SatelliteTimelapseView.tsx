import { ownerFetch } from '../firebase';
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  BookOpen,
  Building2,
  Calendar,
  Columns2,
  Droplets,
  ExternalLink,
  Film,
  Loader2,
  MoveHorizontal,
  Pause,
  Play,
  Radar,
  SkipBack,
  SkipForward,
  Sun,
  Thermometer,
  Trees,
} from 'lucide-react';
import type {
  GeoCoordinates,
  TimelapseAnalysisReport,
  WaybackSnapshot,
} from '../types/geo';

interface SatelliteTimelapseViewProps {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  locationLabel?: string;
  cachedReport: TimelapseAnalysisReport | null;
  onReportLoaded: (report: TimelapseAnalysisReport) => void;
}

type CompareMode = 'timelapse' | 'split';

export function SatelliteTimelapseView({
  coordinates,
  radiusMeters,
  locationLabel,
  cachedReport,
  onReportLoaded,
}: SatelliteTimelapseViewProps) {
  const [snapshots, setSnapshots] = useState<WaybackSnapshot[]>(cachedReport?.snapshots ?? []);
  const [loadingWayback, setLoadingWayback] = useState(false);

  const [mode, setMode] = useState<CompareMode>('split');
  const [activeIdx, setActiveIdx] = useState(0);
  const [beforeIdx, setBeforeIdx] = useState(0);
  const [afterIdx, setAfterIdx] = useState(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(1400);
  const [splitPct, setSplitPct] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Refs for Leaflet maps
  const stageRef = useRef<HTMLDivElement | null>(null);
  const primaryMapElRef = useRef<HTMLDivElement | null>(null);
  const secondaryMapElRef = useRef<HTMLDivElement | null>(null);

  const primaryMapRef = useRef<L.Map | null>(null);
  const secondaryMapRef = useRef<L.Map | null>(null);
  const primaryTileRef = useRef<L.TileLayer | null>(null);
  const secondaryTileRef = useRef<L.TileLayer | null>(null);
  const primaryOverlayRef = useRef<L.LayerGroup | null>(null);
  const secondaryOverlayRef = useRef<L.LayerGroup | null>(null);
  const syncingRef = useRef(false);

  // Fetch real Esri Wayback catalog on mount if not already loaded
  useEffect(() => {
    if (snapshots.length > 1) return;
    let cancelled = false;
    setLoadingWayback(true);
    ownerFetch('/api/wayback-releases')
      .then((res) => res.json())
      .then((data: { snapshots?: WaybackSnapshot[] }) => {
        if (cancelled || !Array.isArray(data.snapshots) || data.snapshots.length === 0) return;
        setSnapshots(data.snapshots);
        setBeforeIdx(0);
        setAfterIdx(data.snapshots.length - 1);
        setActiveIdx(data.snapshots.length - 1);
      })
      .catch(() => {
        if (!cancelled) setErrorMsg('تعذر تحميل فهرس أرشيف الأقمار الصناعية التاريخي.');
      })
      .finally(() => {
        if (!cancelled) setLoadingWayback(false);
      });
    return () => {
      cancelled = true;
    };
  }, [snapshots.length]);

  // Keep indices synchronized if cachedReport provides snapshots
  useEffect(() => {
    if (cachedReport?.snapshots?.length && snapshots.length <= 1) {
      setSnapshots(cachedReport.snapshots);
      setBeforeIdx(0);
      setAfterIdx(cachedReport.snapshots.length - 1);
      setActiveIdx(cachedReport.snapshots.length - 1);
    }
  }, [cachedReport, snapshots.length]);

  // Initialize synchronized primary + secondary Leaflet maps
  useEffect(() => {
    const el1 = primaryMapElRef.current;
    const el2 = secondaryMapElRef.current;
    if (!el1 || !el2) return;

    const zoom = radiusMeters >= 1200 ? 14 : radiusMeters >= 600 ? 15 : 16;

    const map1 = L.map(el1, {
      center: [coordinates.lat, coordinates.lng],
      zoom,
      maxZoom: 21,
      zoomControl: false,
      attributionControl: true,
    });
    L.control.zoom({ position: 'bottomleft' }).addTo(map1);

    const map2 = L.map(el2, {
      center: [coordinates.lat, coordinates.lng],
      zoom,
      maxZoom: 21,
      zoomControl: false,
      attributionControl: false,
    });

    primaryOverlayRef.current = L.layerGroup().addTo(map1);
    secondaryOverlayRef.current = L.layerGroup().addTo(map2);
    primaryMapRef.current = map1;
    secondaryMapRef.current = map2;

    const syncMaps = (source: L.Map, target: L.Map) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      target.setView(source.getCenter(), source.getZoom(), { animate: false });
      syncingRef.current = false;
    };

    map1.on('move zoom', () => syncMaps(map1, map2));
    map2.on('move zoom', () => syncMaps(map2, map1));

    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        map1.invalidateSize({ animate: false });
        map2.invalidateSize({ animate: false });
      });
    });
    ro.observe(el1);

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      map1.remove();
      map2.remove();
      primaryMapRef.current = null;
      secondaryMapRef.current = null;
      primaryTileRef.current = null;
      secondaryTileRef.current = null;
      primaryOverlayRef.current = null;
      secondaryOverlayRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recenter both maps when coordinates or radius change
  useEffect(() => {
    const map1 = primaryMapRef.current;
    const map2 = secondaryMapRef.current;
    if (!map1 || !map2) return;

    const zoom = radiusMeters >= 1200 ? 14 : radiusMeters >= 600 ? 15 : 16;
    syncingRef.current = true;
    map1.setView([coordinates.lat, coordinates.lng], zoom, { animate: false });
    map2.setView([coordinates.lat, coordinates.lng], zoom, { animate: false });
    syncingRef.current = false;

    const drawReticle = (group: L.LayerGroup | null) => {
      if (!group) return;
      group.clearLayers();
      L.circle([coordinates.lat, coordinates.lng], {
        radius: radiusMeters,
        color: '#D99B26',
        weight: 1.5,
        dashArray: '6 5',
        fillOpacity: 0.03,
        interactive: false,
      }).addTo(group);

      L.circleMarker([coordinates.lat, coordinates.lng], {
        radius: 4.5,
        color: '#D99B26',
        weight: 2,
        fillColor: '#080C12',
        fillOpacity: 0.9,
        interactive: false,
      }).addTo(group);
    };

    drawReticle(primaryOverlayRef.current);
    drawReticle(secondaryOverlayRef.current);
  }, [coordinates.lat, coordinates.lng, radiusMeters]);

  // Update tile layers whenever snapshot indices or comparison mode change
  useEffect(() => {
    const map1 = primaryMapRef.current;
    const map2 = secondaryMapRef.current;
    if (!map1 || !map2 || snapshots.length === 0) return;

    const snap1 =
      mode === 'timelapse'
        ? snapshots[Math.min(activeIdx, snapshots.length - 1)]
        : snapshots[Math.min(beforeIdx, snapshots.length - 1)];

    const snap2 = snapshots[Math.min(afterIdx, snapshots.length - 1)];

    if (snap1) {
      const nextLayer1 = L.tileLayer(snap1.tileUrl, {
        maxZoom: 21,
        maxNativeZoom: 17,
        attribution: `Esri World Imagery Wayback (${snap1.releaseDate})`,
      });
      nextLayer1.addTo(map1);
      const prevLayer1 = primaryTileRef.current;
      primaryTileRef.current = nextLayer1;
      if (prevLayer1) {
        // Delay removal briefly so tile transitions stay crisp without flashing dark background
        window.setTimeout(() => {
          if (map1.hasLayer(prevLayer1)) map1.removeLayer(prevLayer1);
        }, 420);
      }
    }

    if (mode === 'split' && snap2) {
      const nextLayer2 = L.tileLayer(snap2.tileUrl, {
        maxZoom: 21,
        maxNativeZoom: 17,
      });
      nextLayer2.addTo(map2);
      const prevLayer2 = secondaryTileRef.current;
      secondaryTileRef.current = nextLayer2;
      if (prevLayer2) {
        window.setTimeout(() => {
          if (map2.hasLayer(prevLayer2)) map2.removeLayer(prevLayer2);
        }, 420);
      }
    }
  }, [mode, activeIdx, beforeIdx, afterIdx, snapshots]);

  // Playback loop for Time-Lapse mode
  useEffect(() => {
    if (!isPlaying || mode !== 'timelapse' || snapshots.length < 2) return;
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % snapshots.length);
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, mode, snapshots.length, speedMs]);

  // Split curtain drag listeners
  useEffect(() => {
    if (!draggingSplit) return;

    const handleMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPct(Math.max(6, Math.min(94, pct)));
    };

    const handleUp = () => setDraggingSplit(false);

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingSplit]);

  const handleRunEnvironmentalAnalysis = async () => {
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const res = await ownerFetch('/api/timelapse-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: coordinates.lat,
          lng: coordinates.lng,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذر إتمام التحليل الزمني البيئي.');
      }
      const nextReport = data as TimelapseAnalysisReport;
      if (nextReport.snapshots?.length) {
        setSnapshots(nextReport.snapshots);
        setBeforeIdx(0);
        setAfterIdx(nextReport.snapshots.length - 1);
      }
      onReportLoaded(nextReport);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء تحليل التغيرات الزمنية.');
    } finally {
      setAnalyzing(false);
    }
  };

  const activeSnap = snapshots[Math.min(activeIdx, Math.max(0, snapshots.length - 1))];
  const beforeSnap = snapshots[Math.min(beforeIdx, Math.max(0, snapshots.length - 1))];
  const afterSnap = snapshots[Math.min(afterIdx, Math.max(0, snapshots.length - 1))];

  const isReportMatchingCoords =
    cachedReport &&
    Math.abs(cachedReport.coordinates.lat - coordinates.lat) < 0.002 &&
    Math.abs(cachedReport.coordinates.lng - coordinates.lng) < 0.002;
  const activeAnalysis = isReportMatchingCoords ? cachedReport : null;

  return (
    <div className="max-w-7xl mx-auto px-5 py-6 space-y-8">
      {/* Header & Mode Controls */}
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-[#223044] pb-5">
        <div className="space-y-1.5">
          <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
            <span>أرشيف الأقمار الصناعية التاريخي (Esri Wayback 2014–2026)</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-300 tabular-nums" dir="ltr">
              {coordinates.lat.toFixed(5)}°N, {coordinates.lng.toFixed(5)}°E
            </span>
          </div>
          <h1 className="text-2xl font-bold text-slate-100">
            المقارنة الزمنية للصور الفضائية — {activeAnalysis?.locationName || locationLabel || 'الموقع المحدد'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Mode Switcher */}
          <div className="flex items-center bg-[#0F1622] border border-[#223044] rounded-md p-0.5">
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setMode('split');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                mode === 'split'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>مقارنة بالستار (قبل / بعد)</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('timelapse')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                mode === 'timelapse'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>عرض متسلسل Time-lapse</span>
            </button>
          </div>

          <button
            type="button"
            disabled={analyzing}
            onClick={handleRunEnvironmentalAnalysis}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#162032] hover:bg-amber-500 hover:text-slate-950 disabled:opacity-60 text-amber-300 border border-amber-500/50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {analyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Radar className="w-3.5 h-3.5" />
            )}
            <span>
              {analyzing
                ? 'جارٍ تحليل زحف الصحراء والعمران...'
                : activeAnalysis
                  ? 'تحديث التحليل البيئي الزمني'
                  : 'تحليل زحف الصحراء والتغير العمراني'}
            </span>
          </button>
        </div>
      </section>

      {errorMsg && (
        <div className="bg-rose-950/60 border border-rose-500/40 rounded-md px-4 py-2.5 flex items-center justify-between text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="underline text-rose-300 hover:text-white"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Interactive Satellite Comparison Viewport */}
      <section className="bg-[#0F1622] border border-[#223044] rounded-md overflow-hidden">
        {/* Map Stage Container */}
        <div
          ref={stageRef}
          className="relative w-full h-[500px] bg-[#080C12] overflow-hidden select-none"
        >
          {/* Base Map (Used for Time-Lapse AND Right/Older side of Split Mode) */}
          <div ref={primaryMapElRef} className="absolute inset-0 z-0" />

          {/* Secondary Synced Map (Left/Newer side of Split Mode, clipped smoothly) */}
          <div
            ref={secondaryMapElRef}
            className="absolute inset-0 z-10"
            style={{
              display: mode === 'split' ? 'block' : 'none',
              clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
              pointerEvents: draggingSplit ? 'none' : 'auto',
            }}
          />

          {/* Loading Archive Notice */}
          {loadingWayback && (
            <div className="absolute inset-0 z-30 bg-[#080C12]/70 flex items-center justify-center gap-2 text-xs text-amber-300">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جارٍ تحميل أرشيف الصور الفضائية السنوية...</span>
            </div>
          )}

          {/* Split-Swipe Draggable Handle */}
          {mode === 'split' && snapshots.length > 0 && (
            <>
              <div
                className="absolute top-0 bottom-0 z-20 w-0.5 bg-amber-400 shadow-[0_0_12px_rgba(217,155,38,0.8)] pointer-events-none"
                style={{ left: `${splitPct}%` }}
              />
              <button
                type="button"
                aria-label="اسحب للمقارنة بين الصورتين الفضائيتين"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setDraggingSplit(true);
                }}
                style={{ left: `${splitPct}%` }}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-[#0F1622] border-2 border-amber-400 text-amber-300 hover:bg-amber-500 hover:text-slate-950 flex items-center justify-center cursor-ew-resize shadow-lg transition-colors"
              >
                <MoveHorizontal className="w-4 h-4" />
              </button>

              {/* Corner Year Labels for Split Mode (Left = Newer/After, Right = Older/Before) */}
              <div className="absolute top-3 left-3 z-20 bg-[#0F1622]/95 border border-sky-500/50 rounded px-3 py-1.5 text-xs pointer-events-none">
                <span className="text-slate-400 ml-1.5">الأحدث:</span>
                <strong className="font-mono text-sky-300 tabular-nums">
                  {afterSnap?.year}
                </strong>
                <span className="font-mono text-[11px] text-slate-500 mr-1.5" dir="ltr">
                  ({afterSnap?.releaseDate})
                </span>
              </div>

              <div className="absolute top-3 right-3 z-20 bg-[#0F1622]/95 border border-amber-500/50 rounded px-3 py-1.5 text-xs pointer-events-none">
                <span className="text-slate-400 ml-1.5">الأقدم:</span>
                <strong className="font-mono text-amber-300 tabular-nums">
                  {beforeSnap?.year}
                </strong>
                <span className="font-mono text-[11px] text-slate-500 mr-1.5" dir="ltr">
                  ({beforeSnap?.releaseDate})
                </span>
              </div>
            </>
          )}

          {/* Time-Lapse Active Year Badge */}
          {mode === 'timelapse' && activeSnap && (
            <div className="absolute top-3 right-3 z-20 bg-[#0F1622]/95 border border-amber-500/60 rounded px-4 py-2 flex items-center gap-3 pointer-events-none">
              <Calendar className="w-4 h-4 text-amber-400" />
              <div>
                <div className="font-mono text-lg font-bold text-amber-300 leading-none tabular-nums">
                  {activeSnap.year}
                </div>
                <div className="font-mono text-[11px] text-slate-400 mt-0.5 tabular-nums" dir="ltr">
                  تاريخ الالتقاط: {activeSnap.releaseDate}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Interactive Controls Strip Below Map */}
        <div className="px-5 py-4 bg-[#0B1018] border-t border-[#223044]">
          {mode === 'split' ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2 text-xs">
                  <label htmlFor="before-year-select" className="text-amber-300 font-medium">
                    الصورة الأقدم (يمين):
                  </label>
                  <select
                    id="before-year-select"
                    value={beforeIdx}
                    onChange={(e) => setBeforeIdx(Number(e.target.value))}
                    className="bg-[#080C12] border border-[#223044] text-slate-100 font-mono text-xs rounded px-2.5 py-1.5 focus:outline-none focus:border-amber-500"
                  >
                    {snapshots.map((s, idx) => (
                      <option key={s.releaseId} value={idx}>
                        {s.year} ({s.releaseDate})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <label htmlFor="after-year-select" className="text-sky-300 font-medium">
                    الصورة الأحدث (يسار):
                  </label>
                  <select
                    id="after-year-select"
                    value={afterIdx}
                    onChange={(e) => setAfterIdx(Number(e.target.value))}
                    className="bg-[#080C12] border border-[#223044] text-slate-100 font-mono text-xs rounded px-2.5 py-1.5 focus:outline-none focus:border-sky-500"
                  >
                    {snapshots.map((s, idx) => (
                      <option key={s.releaseId} value={idx}>
                        {s.year} ({s.releaseDate})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="text-xs text-slate-400">
                اسحب الفاصل الرأسي لمراقبة التوسع العمراني وزحف الرمال بين عامي{' '}
                <strong className="font-mono text-slate-200">{beforeSnap?.year}</strong> و{' '}
                <strong className="font-mono text-slate-200">{afterSnap?.year}</strong>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Time-Lapse Playback Controls */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((v) => !v)}
                    disabled={snapshots.length < 2}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors whitespace-nowrap"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? 'إيقاف مؤقت' : 'تشغيل التسلسل الزمني'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setActiveIdx((i) => Math.max(0, i - 1));
                    }}
                    title="السنة السابقة"
                    className="p-1.5 bg-[#162032] hover:bg-[#1E2C44] text-slate-200 border border-[#26364F] rounded"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setActiveIdx((i) => Math.min(snapshots.length - 1, i + 1));
                    }}
                    title="السنة التالية"
                    className="p-1.5 bg-[#162032] hover:bg-[#1E2C44] text-slate-200 border border-[#26364F] rounded"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Speed Control */}
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-slate-400">السرعة:</span>
                  {[
                    { label: '0.7×', ms: 2000 },
                    { label: '1×', ms: 1400 },
                    { label: '2×', ms: 750 },
                  ].map((sp) => (
                    <button
                      key={sp.label}
                      type="button"
                      onClick={() => setSpeedMs(sp.ms)}
                      className={`px-2 py-1 font-mono rounded border text-[11px] transition-colors ${
                        speedMs === sp.ms
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                          : 'bg-[#080C12] border-[#223044] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Year Scrubber Strip */}
              {snapshots.length > 0 && (
                <div className="space-y-2">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, snapshots.length - 1)}
                    value={activeIdx}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setActiveIdx(Number(e.target.value));
                    }}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                  <div className="flex items-center justify-between gap-1 overflow-x-auto pb-1">
                    {snapshots.map((snap, idx) => (
                      <button
                        key={snap.releaseId}
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setActiveIdx(idx);
                        }}
                        className={`px-2 py-1 font-mono text-[11px] rounded transition-colors shrink-0 tabular-nums ${
                          idx === activeIdx
                            ? 'bg-amber-500 text-slate-950 font-semibold'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-[#162032]'
                        }`}
                      >
                        {snap.year}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Environmental, Desertification & Urban Change Analytics Section */}
      {!activeAnalysis ? (
        <section className="bg-[#0F1622] border border-[#223044] rounded-md p-8 text-center space-y-4">
          <div className="space-y-1.5 max-w-2xl mx-auto">
            <h2 className="text-base font-semibold text-slate-100">
              التحليل الكمي لزحف الصحراء والتغيرات العمرانية والمناخية (1995–2026)
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              اضغط الزر أدناه لاستخراج سجل الأمطار والحرارة الحقيقي من أرشيف المناخ العالمي ERA5
              لمدة 30 عاماً مع تحليل تفصيلي لزحف الصحراء والتوسع العمراني وتغير الغطاء النباتي في
              هذه الإحداثيات.
            </p>
          </div>
          <button
            type="button"
            disabled={analyzing}
            onClick={handleRunEnvironmentalAnalysis}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 rounded-md transition-colors"
          >
            {analyzing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Radar className="w-4 h-4" />
            )}
            <span>
              {analyzing
                ? 'جارٍ استخلاص بيانات ERA5 وتحليل التغيرات البيئية...'
                : 'تشغيل التحليل البيئي والزمني للموقع'}
            </span>
          </button>
        </section>
      ) : (
        <div className="space-y-8">
          {/* Executive Environmental Summary + 4 KPI Cards */}
          <section className="space-y-5">
            <p className="text-sm text-slate-300 leading-relaxed max-w-4xl">
              {activeAnalysis.summary}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span>مؤشر زحف الصحراء</span>
                  </span>
                  <span
                    className={`font-semibold ${
                      activeAnalysis.desertificationRisk === 'مرتفع'
                        ? 'text-rose-400'
                        : activeAnalysis.desertificationRisk === 'متوسط'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                    }`}
                  >
                    خطر {activeAnalysis.desertificationRisk}
                  </span>
                </div>
                <div className="text-2xl font-mono font-semibold text-amber-300 tabular-nums" dir="ltr">
                  {activeAnalysis.desertEncroachmentDeltaPct >= 0 ? '+' : ''}
                  {activeAnalysis.desertEncroachmentDeltaPct}%
                </div>
                <div className="text-[11px] text-slate-500">تغير الأراضي الجرداء والرمال (2014–2026)</div>
              </div>

              <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Building2 className="w-3.5 h-3.5 text-orange-400" />
                  <span>التوسع العمراني والبنية التحتية</span>
                </div>
                <div className="text-2xl font-mono font-semibold text-orange-300 tabular-nums" dir="ltr">
                  {activeAnalysis.urbanExpansionDeltaPct >= 0 ? '+' : ''}
                  {activeAnalysis.urbanExpansionDeltaPct}%
                </div>
                <div className="text-[11px] text-slate-500">نمو المساحات المبنية والطرق المرصودة</div>
              </div>

              <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Trees className="w-3.5 h-3.5 text-emerald-400" />
                  <span>تغير الغطاء النباتي والزراعي</span>
                </div>
                <div
                  className={`text-2xl font-mono font-semibold tabular-nums ${
                    activeAnalysis.vegetationDeltaPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                  dir="ltr"
                >
                  {activeAnalysis.vegetationDeltaPct >= 0 ? '+' : ''}
                  {activeAnalysis.vegetationDeltaPct}%
                </div>
                <div className="text-[11px] text-slate-500">تطور المساحات الخضراء عبر العقد</div>
              </div>

              <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Thermometer className="w-3.5 h-3.5 text-sky-400" />
                  <span>التحول المناخي الحقيقي (ERA5)</span>
                </div>
                <div className="text-2xl font-mono font-semibold text-slate-100 tabular-nums" dir="ltr">
                  {activeAnalysis.tempChangeC >= 0 ? '+' : ''}
                  {activeAnalysis.tempChangeC}°C
                </div>
                <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                  الأمطار السنوية:{' '}
                  <span dir="ltr">
                    {activeAnalysis.precipChangePct >= 0 ? '+' : ''}
                    {activeAnalysis.precipChangePct}%
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Dual Charts: Land Cover Evolution + Real ERA5 Historical Climate */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Land Cover Evolution Chart */}
            <div className="lg:col-span-6 bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  تطور الغطاء الأرضي (التصحر، العمران، الغطاء النباتي)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  النسب المئوية لتوزع استخدامات الأرض في محيط الإحداثيات بين 2014 و 2025
                </p>
              </div>

              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={activeAnalysis.landCoverSeries}
                    margin={{ top: 8, right: 12, left: -14, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                    <XAxis dataKey="year" stroke="#94A3B8" fontSize={11} />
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
                    <Area
                      type="monotone"
                      dataKey="desertBarePct"
                      name="صحراء وأراضٍ جرداء %"
                      stackId="1"
                      stroke="#D99B26"
                      fill="#D99B26"
                      fillOpacity={0.35}
                    />
                    <Area
                      type="monotone"
                      dataKey="urbanBuiltPct"
                      name="توسع عمراني %"
                      stackId="1"
                      stroke="#F97316"
                      fill="#F97316"
                      fillOpacity={0.45}
                    />
                    <Area
                      type="monotone"
                      dataKey="vegetationPct"
                      name="غطاء نباتي %"
                      stackId="1"
                      stroke="#10B981"
                      fill="#10B981"
                      fillOpacity={0.4}
                    />
                    <Area
                      type="monotone"
                      dataKey="waterOrMoistPct"
                      name="مسطحات/رطوبة %"
                      stackId="1"
                      stroke="#0EA5E9"
                      fill="#0EA5E9"
                      fillOpacity={0.45}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Real ERA5 Climate History Chart */}
            <div className="lg:col-span-6 bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  السجل المناخي الحقيقي للموقع (الأمطار والحرارة — ERA5 1995–2025)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  قياسات تاريخية مباشرة لتتبع موجات الجفاف والتصحر طويل المدى في الإحداثيات
                </p>
              </div>

              {activeAnalysis.climateHistory.length > 0 ? (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={activeAnalysis.climateHistory}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                      <XAxis dataKey="year" stroke="#94A3B8" fontSize={11} />
                      <YAxis
                        yAxisId="precip"
                        stroke="#38BDF8"
                        fontSize={11}
                        unit="mm"
                      />
                      <YAxis
                        yAxisId="temp"
                        orientation="right"
                        stroke="#F59E0B"
                        fontSize={11}
                        unit="°C"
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
                      <Bar
                        yAxisId="precip"
                        dataKey="annualPrecipMm"
                        name="الهطول السنوي (ملم)"
                        fill="#0EA5E9"
                        fillOpacity={0.55}
                        radius={[2, 2, 0, 0]}
                      />
                      <Line
                        yAxisId="temp"
                        type="monotone"
                        dataKey="meanTempC"
                        name="متوسط الحرارة (°م)"
                        stroke="#F59E0B"
                        strokeWidth={2}
                        dot={{ r: 3, fill: '#F59E0B' }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-64 flex items-center justify-center text-xs text-slate-500">
                  تعذر تحميل السلسلة المناخية التاريخية ERA5 لهذا الموقع حالياً.
                </div>
              )}
            </div>
          </section>

          {/* Environmental & Urban Change Highlights */}
          {activeAnalysis.highlights.length > 0 && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {activeAnalysis.highlights.map((item, idx) => (
                <article
                  key={idx}
                  className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-amber-400 flex items-center gap-1.5">
                      {item.category === 'الموارد المائية' ? (
                        <Droplets className="w-3.5 h-3.5 text-sky-400" />
                      ) : item.category === 'التوسع العمراني' ? (
                        <Building2 className="w-3.5 h-3.5 text-orange-400" />
                      ) : item.category === 'الغطاء النباتي' ? (
                        <Trees className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Sun className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      <span>{item.category}</span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-400">شدة {item.severity}</span>
                    </span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {item.deltaLabel}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.description}</p>
                </article>
              ))}
            </section>
          )}

          {/* Chronological Satellite Observations Table */}
          {activeAnalysis.landCoverSeries.length > 0 && (
            <section className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-100">
                سجل الرصد السنوي لتغيرات الغطاء الأرضي
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#223044] text-slate-400">
                      <th className="py-2 pl-3 font-medium">السنة</th>
                      <th className="py-2 px-3 font-medium">صحراء / جرداء</th>
                      <th className="py-2 px-3 font-medium">عمران وبناء</th>
                      <th className="py-2 px-3 font-medium">غطاء نباتي</th>
                      <th className="py-2 px-3 font-medium">مياه / رطوبة</th>
                      <th className="py-2 pr-3 font-medium">الملاحظة الفضائية</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2434]">
                    {activeAnalysis.landCoverSeries.map((row) => (
                      <tr key={row.year} className="hover:bg-[#141E2E]/60 transition-colors">
                        <td className="py-2.5 pl-3 font-mono font-semibold text-amber-300 tabular-nums">
                          {row.year}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-200 tabular-nums">
                          {row.desertBarePct}%
                        </td>
                        <td className="py-2.5 px-3 font-mono text-orange-300 tabular-nums">
                          {row.urbanBuiltPct}%
                        </td>
                        <td className="py-2.5 px-3 font-mono text-emerald-400 tabular-nums">
                          {row.vegetationPct}%
                        </td>
                        <td className="py-2.5 px-3 font-mono text-sky-400 tabular-nums">
                          {row.waterOrMoistPct}%
                        </td>
                        <td className="py-2.5 pr-3 text-slate-300 leading-relaxed">
                          {row.observation}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Grounded Citations */}
          {activeAnalysis.citations.length > 0 && (
            <section className="bg-[#0C121C] border border-[#223044] rounded-md p-5 space-y-3">
              <h2 className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                <span>المصادر البيئية والفضائية الموثقة</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {activeAnalysis.citations.map((c, idx) => (
                  <a
                    key={idx}
                    href={c.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0F1622] border border-[#1E2C42] hover:border-amber-500/60 rounded text-xs text-slate-300 hover:text-amber-300 transition-colors"
                  >
                    <span className="truncate">{c.title}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
