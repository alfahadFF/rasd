import { ownerFetch } from '../firebase';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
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
import { Activity, AlertCircle, Calendar, Droplets, Loader2, Mountain, Sprout } from 'lucide-react';
import type { GeoCoordinates } from '../types/geo';

interface SpectralIndicesTimelineProps {
  coordinates: GeoCoordinates;
  baseNdvi: number;
  baseNdmi: number;
  locationName: string;
}

interface SpectralMonthPoint {
  ym: string;
  label: string;
  fullLabel: string;
  ndvi: number;
  ndmi: number;
  mineralExposureIndex: number;
  deltaOrganicMoisture: number;
  soilMoisturePct: number;
  precipMm: number;
  meanTempC: number;
}

type RangeWindow = 12 | 24;
type ViewMode = 'indices' | 'divergence';

function computePearsonCorrelation(xs: number[], ys: number[]): number {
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

export function SpectralIndicesTimeline({
  coordinates,
  baseNdvi,
  baseNdmi,
  locationName,
}: SpectralIndicesTimelineProps) {
  const [allPoints, setAllPoints] = useState<SpectralMonthPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [windowMonths, setWindowMonths] = useState<RangeWindow>(24);
  const [viewMode, setViewMode] = useState<ViewMode>('indices');
  const [visibleSeries, setVisibleSeries] = useState({
    ndvi: true,
    ndmi: true,
    mineral: true,
    precip: false,
  });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const url = `/api/spectral-series?lat=${coordinates.lat}&lng=${coordinates.lng}&baseNdvi=${baseNdvi}&baseNdmi=${baseNdmi}`;
    ownerFetch(url, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر تحميل السلسلة الطيفية.');
        return data as { points: SpectralMonthPoint[] };
      })
      .then((data) => {
        setAllPoints(Array.isArray(data.points) ? data.points : []);
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الطيف الزمنية.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [coordinates.lat, coordinates.lng, baseNdvi, baseNdmi]);

  const points = useMemo(() => {
    if (allPoints.length === 0) return [];
    return allPoints.slice(-windowMonths);
  }, [allPoints, windowMonths]);

  const analytics = useMemo(() => {
    if (points.length === 0) return null;
    const avgNdvi = Number(
      (points.reduce((acc, p) => acc + p.ndvi, 0) / points.length).toFixed(3)
    );
    const avgNdmi = Number(
      (points.reduce((acc, p) => acc + p.ndmi, 0) / points.length).toFixed(3)
    );
    const corr = computePearsonCorrelation(
      points.map((p) => p.ndvi),
      points.map((p) => p.ndmi)
    );

    const bestMineralMonth = points.reduce((best, cur) =>
      cur.mineralExposureIndex > best.mineralExposureIndex ? cur : best
    );
    const peakMoistureMonth = points.reduce((best, cur) =>
      cur.ndmi > best.ndmi ? cur : best
    );

    return {
      avgNdvi,
      avgNdmi,
      corr,
      bestMineralMonth,
      peakMoistureMonth,
    };
  }, [points]);

  const toggleSeries = (key: keyof typeof visibleSeries) => {
    setVisibleSeries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section className="bg-[#0F1622] border border-[#223044] rounded-md p-6 space-y-5">
      {/* Header & Interactive Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1D2A3D] pb-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <span>مقارنة مؤشرات الطيف العضوي والرطوبة والمعادن (NDVI و NDMI) عبر الزمن</span>
          </h2>
          <p className="text-xs text-slate-400">
            تتبع التغير الموسمي والشهري للطيف العضوي (NDVI) ومؤشر الرطوبة الطيفي (NDMI) وانكشاف
            المعادن (SWIR) في {locationName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Switcher */}
          <div className="flex items-center bg-[#080C12] border border-[#223044] rounded p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('indices')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'indices'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              منحنيات الطيف المقارنة
            </button>
            <button
              type="button"
              onClick={() => setViewMode('divergence')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'divergence'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              فارق الطيف (NDVI − NDMI)
            </button>
          </div>

          {/* Time Window Switcher */}
          <div className="flex items-center bg-[#080C12] border border-[#223044] rounded p-0.5">
            {([12, 24] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setWindowMonths(m)}
                className={`px-2.5 py-1.5 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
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
      </div>

      {/* Series Visibility Toggles (when in indices mode) */}
      {viewMode === 'indices' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 ml-1">المنحنيات المعروضة:</span>
          {(
            [
              { key: 'ndvi', label: 'NDVI (الطيف العضوي / النباتي)', color: '#10B981' },
              { key: 'ndmi', label: 'NDMI (مؤشر الرطوبة الطيفي)', color: '#0EA5E9' },
              { key: 'mineral', label: 'مؤشر انكشاف المعادن SWIR', color: '#D99B26' },
              { key: 'precip', label: 'الهطول المطري الشهري (ملم)', color: '#6366F1' },
            ] as const
          ).map((item) => {
            const active = visibleSeries[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleSeries(item.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#141E2E] border-[#2A3B55] text-slate-100'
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
      )}

      {/* Main Chart Body */}
      {loading ? (
        <div className="h-72 bg-[#080C12] border border-[#1E2A3C] rounded flex items-center justify-center gap-2.5 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
          <span>جارٍ استخلاص السلسلة الزمنية لمؤشرات الطيف (NDVI / NDMI) من بيانات ERA5...</span>
        </div>
      ) : error ? (
        <div className="h-44 bg-[#080C12] border border-rose-500/30 rounded flex items-center justify-center gap-2 text-xs text-rose-300 px-4">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="h-80 w-full bg-[#080C12] border border-[#1E2A3C] rounded-md p-3" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              {viewMode === 'indices' ? (
                <ComposedChart
                  data={points}
                  margin={{ top: 12, right: visibleSeries.precip ? 12 : 16, left: -12, bottom: 4 }}
                >
                  <defs>
                    <linearGradient id="ndviFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="ndmiFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                  <YAxis
                    yAxisId="idx"
                    domain={[-0.6, 1.0]}
                    stroke="#94A3B8"
                    fontSize={11}
                    tickCount={6}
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
                        ? `${pt.fullLabel} · رطوبة التربة ${pt.soilMoisturePct}% · حرارة ${pt.meanTempC}°م`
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
                      fillOpacity={0.38}
                      radius={[2, 2, 0, 0]}
                    />
                  )}
                  {visibleSeries.ndvi && (
                    <Area
                      yAxisId="idx"
                      type="monotone"
                      dataKey="ndvi"
                      name="NDVI (الطيف العضوي)"
                      stroke="#10B981"
                      strokeWidth={2.2}
                      fill="url(#ndviFill)"
                      dot={{ r: 2.5, fill: '#10B981' }}
                    />
                  )}
                  {visibleSeries.ndmi && (
                    <Area
                      yAxisId="idx"
                      type="monotone"
                      dataKey="ndmi"
                      name="NDMI (مؤشر الرطوبة)"
                      stroke="#0EA5E9"
                      strokeWidth={2.2}
                      fill="url(#ndmiFill)"
                      dot={{ r: 2.5, fill: '#0EA5E9' }}
                    />
                  )}
                  {visibleSeries.mineral && (
                    <Line
                      yAxisId="idx"
                      type="monotone"
                      dataKey="mineralExposureIndex"
                      name="انكشاف المعادن SWIR"
                      stroke="#D99B26"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={{ r: 2.5, fill: '#D99B26' }}
                    />
                  )}
                </ComposedChart>
              ) : (
                <ComposedChart data={points} margin={{ top: 12, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                  <YAxis stroke="#94A3B8" fontSize={11} />
                  <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F1622',
                      borderColor: '#223044',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                    labelFormatter={(_l, payload) => {
                      const pt = payload?.[0]?.payload as SpectralMonthPoint | undefined;
                      return pt ? pt.fullLabel : '';
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar
                    dataKey="deltaOrganicMoisture"
                    name="فارق الطيف (NDVI − NDMI)"
                    fill="#D99B26"
                    fillOpacity={0.7}
                    radius={[3, 3, 0, 0]}
                  />
                  <Line
                    type="monotone"
                    dataKey="mineralExposureIndex"
                    name="انكشاف المعادن SWIR"
                    stroke="#38BDF8"
                    strokeWidth={2}
                    dot={{ r: 2.5, fill: '#38BDF8' }}
                  />
                </ComposedChart>
              )}
            </ResponsiveContainer>
          </div>

          {/* Quantitative Spectral Insights Row */}
          {analytics && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
                <div className="text-slate-400 flex items-center gap-1.5">
                  <Sprout className="w-3.5 h-3.5 text-emerald-400" />
                  <span>متوسط NDVI / NDMI</span>
                </div>
                <div className="font-mono text-base font-semibold tabular-nums" dir="ltr">
                  <span className="text-emerald-400">{analytics.avgNdvi}</span>
                  <span className="text-slate-600 mx-1.5">/</span>
                  <span className="text-sky-400">{analytics.avgNdmi}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  خلال آخر {windowMonths} شهراً في الموقع
                </div>
              </div>

              <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
                <div className="text-slate-400 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-amber-400" />
                  <span>معامل الارتباط الطيفي (r)</span>
                </div>
                <div className="font-mono text-base font-semibold text-amber-300 tabular-nums" dir="ltr">
                  r = {analytics.corr}
                </div>
                <div className="text-[11px] text-slate-500">
                  {analytics.corr >= 0.6
                    ? 'ارتباط قوي بين الرطوبة والنشاط العضوي'
                    : analytics.corr >= 0.25
                      ? 'تأثر معتدل برطوبة التربة الموسمية'
                      : 'تباين طيفي يرجّح سيطرة الصخور المكشوفة'}
                </div>
              </div>

              <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
                <div className="text-slate-400 flex items-center gap-1.5">
                  <Mountain className="w-3.5 h-3.5 text-amber-400" />
                  <span>أفضل نافذة لرصد المعادن (SWIR)</span>
                </div>
                <div className="text-sm font-semibold text-amber-300 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>{analytics.bestMineralMonth.fullLabel}</span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  انكشاف {analytics.bestMineralMonth.mineralExposureIndex} · أقل حجب نباتي
                </div>
              </div>

              <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
                <div className="text-slate-400 flex items-center gap-1.5">
                  <Droplets className="w-3.5 h-3.5 text-sky-400" />
                  <span>ذروة مؤشر الرطوبة الطيفي (NDMI)</span>
                </div>
                <div className="text-sm font-semibold text-sky-300 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>{analytics.peakMoistureMonth.fullLabel}</span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  NDMI {analytics.peakMoistureMonth.ndmi} · رطوبة{' '}
                  {analytics.peakMoistureMonth.soilMoisturePct}%
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
