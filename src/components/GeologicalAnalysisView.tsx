import { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Box,
  Droplets,
  Gauge,
  Gem,
  Layers,
  Magnet,
  Mountain,
  Radar,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { MineralChartsPanel } from './MineralChartsPanel';
import { SpectralIndicesTimeline } from './SpectralIndicesTimeline';
import { LandslideRiskPanel } from './LandslideRiskPanel';
import { MetalDiscriminationPanel } from './MetalDiscriminationPanel';
import { DepthRangeFilterBar } from './DepthRangeFilterBar';
import { computeLandslideRisk, resolveTargetMetalNature } from '../utils/geoPhysics';
import {
  DEFAULT_DEPTH_FILTER,
  describeDepthFilterAr,
  filterTargetsByDepth,
  type DepthRangeFilter,
} from '../utils/depthFilter';
import type {
  DetailedGeologicalMetrics,
  LandOriginAnalysis,
  SiteAnalysisReport,
  SubsurfaceTarget,
  SubsurfaceTargetType,
} from '../types/geo';

interface GeologicalAnalysisViewProps {
  report: SiteAnalysisReport;
  onInspectTargetIn3D: (target: SubsurfaceTarget) => void;
  onDeepAnalyzeTarget?: (target: SubsurfaceTarget) => void;
  onOpenGoldProspectivity?: () => void;
  depthFilter?: DepthRangeFilter;
  onChangeDepthFilter?: (filter: DepthRangeFilter) => void;
}

const TARGET_TYPE_LABEL: Record<SubsurfaceTargetType, string> = {
  groundwater: 'مياه جوفية',
  void: 'فراغ / تجويف',
  metallic: 'مؤشر معدني',
  non_metallic: 'جسم غير معدني',
  mineral_vein: 'عرق معدني',
  archaeological: 'شاهد أثري',
};

const TARGET_TYPE_TEXT_COLOR: Record<SubsurfaceTargetType, string> = {
  groundwater: 'text-sky-400',
  void: 'text-amber-400',
  metallic: 'text-yellow-300',
  non_metallic: 'text-slate-300',
  mineral_vein: 'text-emerald-400',
  archaeological: 'text-orange-400',
};

export function GeologicalAnalysisView({
  report,
  onInspectTargetIn3D,
  onDeepAnalyzeTarget,
  onOpenGoldProspectivity,
  depthFilter: controlledDepthFilter,
  onChangeDepthFilter,
}: GeologicalAnalysisViewProps) {
  const { dem, moisture, terrainChanges, minerals, subsurface } = report;
  const [internalDepthFilter, setInternalDepthFilter] =
    useState<DepthRangeFilter>(DEFAULT_DEPTH_FILTER);
  const depthFilter = controlledDepthFilter ?? internalDepthFilter;
  const handleChangeDepthFilter = (next: DepthRangeFilter) => {
    if (onChangeDepthFilter) onChangeDepthFilter(next);
    else setInternalDepthFilter(next);
  };
  const filteredSubsurfaceTargets = filterTargetsByDepth(subsurface.targets, depthFilter);

  // Resolve Virgin vs Backfilled forensic analysis with graceful fallback for previously saved reports
  const landOrigin: LandOriginAnalysis = terrainChanges.landOrigin ?? {
    disturbanceVerdict:
      terrainChanges.naturalPercentage >= 70
        ? 'أرض طبيعية بكر (غير مردومة)'
        : terrainChanges.unnaturalPercentage >= 55
          ? 'أرض مردومة / مُعاد تسويتها'
          : 'مختلطة (ردم سطحي فوق طبيعي بكر)',
    virginProbabilityPct: terrainChanges.naturalPercentage,
    backfillProbabilityPct: terrainChanges.unnaturalPercentage,
    estimatedBackfillDepthM:
      terrainChanges.naturalPercentage >= 75
        ? 0.3
        : Number(((terrainChanges.unnaturalPercentage / 100) * 6.0).toFixed(1)),
    stratigraphicContinuity:
      terrainChanges.naturalPercentage >= 70
        ? 'متصلة ومتجانسة طبيعياً'
        : terrainChanges.unnaturalPercentage >= 55
          ? 'مقلوبة / غير متجانسة'
          : 'مقطّعة جزئياً',
    compactionIndex:
      terrainChanges.naturalPercentage >= 70
        ? 'تماسك جيولوجي طبيعي متزايد بانتظام مع العمق'
        : 'تباين في تماسك الطبقة السطحية يميل إلى التربة المنقولة أو المردومة',
    summary: terrainChanges.summary,
    forensicEvidence: terrainChanges.indicators.map((ind) => ({
      title: ind.title,
      verdict:
        ind.origin === 'طبيعي'
          ? 'طبيعي بكر'
          : ind.origin === 'غير طبيعي'
            ? 'أثر ردم/حفر'
            : 'مختلط',
      detail: ind.description,
    })),
  };

  const detailedMetrics: DetailedGeologicalMetrics = report.detailedMetrics ?? {
    estimatedRockDensityGcm3: 2.46,
    averagePorosityPct: subsurface.strata.length
      ? Math.round(
          subsurface.strata.reduce((s, st) => s + st.porosityPct, 0) / subsurface.strata.length
        )
      : 16,
    permeabilityClass: 'متوسطة إلى عالية عبر الفواصل والشقوق الصخرية',
    salinityRiskLevel: moisture.deepMoisturePct < 14 ? 'مرتفع' : 'متوسط',
    tectonicFractureDensity: 'كثافة تشققات وتصدعات ثانوية معتدلة',
    thermalInertiaNote:
      'قصور حراري متوازن يعكس تماسك الصخر الأساس أسفل الغطاء الترابي السطحي.',
    groundwaterRechargeClass:
      subsurface.groundwaterProbabilityPct >= 65
        ? 'تغذية جوفية نشطة عبر الأودية والشقوق'
        : 'تغذية موسمية محدودة إلى متوسطة',
  };

  const landslidePreview = computeLandslideRisk({
    dem,
    moisture,
    landOrigin,
    unnaturalPercentage: terrainChanges.unnaturalPercentage,
    strata: subsurface.strata,
  });

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-10">
      {/* Executive Summary Banner */}
      <section className="border-b border-[#223044] pb-6 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <p className="text-xs text-slate-400 flex flex-wrap items-center gap-2 mb-1.5">
              <span>{report.countryName}</span>
              <span aria-hidden="true">·</span>
              <span>{report.regionName}</span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400">{report.geologicalProvince}</span>
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-100 tracking-tight">
              التقرير الجيولوجي والاستشعاري — {report.locationName}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {onOpenGoldProspectivity && (
              <button
                type="button"
                onClick={onOpenGoldProspectivity}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#162032] hover:bg-[#1E2E47] text-amber-300 border border-amber-500/45 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Gem className="w-3.5 h-3.5 text-amber-400" />
                <span>خوارزمية عروق الذهب الحرة والغريني (Placer)</span>
              </button>
            )}
            <div className="font-mono text-xs text-slate-400 tabular-nums" dir="ltr">
              {report.coordinates.lat.toFixed(6)}°N · {report.coordinates.lng.toFixed(6)}°E · R=
              {report.radiusMeters}m
            </div>
          </div>
        </div>

        <p className="text-sm md:text-base text-slate-300 leading-relaxed max-w-4xl">
          {report.executiveSummary}
        </p>

        {/* Key Quantitative Telemetry Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-3">
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-xs text-slate-400 mb-1">ارتفاع المركز</div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-semibold text-slate-100 tabular-nums">
                {dem.centerElevation}
              </span>
              <span className="text-xs font-mono text-slate-400">متر</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              فارق التضاريس {dem.reliefMeters} م
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-xs text-slate-400 mb-1">الرطوبة العميقة</div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-semibold text-sky-400 tabular-nums">
                {moisture.deepMoisturePct}%
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              السطح {moisture.surfaceMoisturePct}% · NDMI {moisture.ndmiEstimate}
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-xs text-slate-400 mb-1">التغير غير الطبيعي</div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-semibold text-amber-400 tabular-nums">
                {terrainChanges.unnaturalPercentage}%
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              طبيعي {terrainChanges.naturalPercentage}%
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-xs text-slate-400 mb-1">احتمالية المياه الجوفية</div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-semibold text-sky-300 tabular-nums">
                {subsurface.groundwaterProbabilityPct}%
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              عمق متوقع ~{subsurface.estimatedWaterTableDepthM} م
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-xs text-slate-400 mb-1">احتمالية الفراغات</div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-semibold text-amber-300 tabular-nums">
                {subsurface.voidProbabilityPct}%
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">تجاويف أو منشآت مدفونة</div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-xs text-slate-400 mb-1">الانحدار وخطر الانهيار</div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-mono font-semibold text-slate-100 tabular-nums">
                {dem.averageSlopeDeg}°
              </span>
              <span
                className={`text-xs font-semibold ${
                  landslidePreview.riskScore >= 75
                    ? 'text-rose-400'
                    : landslidePreview.riskScore >= 52
                      ? 'text-orange-400'
                      : landslidePreview.riskScore >= 30
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                }`}
              >
                {landslidePreview.riskLevel}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              FoS {landslidePreview.factorOfSafety.toFixed(2)} · هشاشة {landslidePreview.soilFragilityPct}%
            </div>
          </div>
        </div>
      </section>

      {/* Section 1 & 2: Moisture Profile + Natural vs Unnatural Terrain Changes */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Multi-Depth Soil Moisture Profile */}
        <div className="lg:col-span-6 bg-[#0F1622] border border-[#223044] rounded-md p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
                <Droplets className="w-4 h-4 text-sky-400" />
                <span>تحليل نسبة الرطوبة والطيف السطحي</span>
              </h2>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                رطوبة جوية {moisture.relativeHumidityPct}% · {moisture.airTemperatureC}°م
              </span>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">{moisture.moistureVerdict}</p>
          </div>

          <div className="h-56 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={moisture.layers}
                margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="moistureGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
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
                  formatter={(value) => [`${value}%`, 'الرطوبة الحجمية']}
                />
                <Area
                  type="monotone"
                  dataKey="moisturePct"
                  stroke="#38BDF8"
                  strokeWidth={2}
                  fill="url(#moistureGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#1D2A3D] text-xs">
            <div>
              <div className="text-slate-400">مؤشر NDMI الطيفي</div>
              <div className="font-mono text-sm font-semibold text-sky-300 mt-0.5 tabular-nums">
                {moisture.ndmiEstimate}
              </div>
            </div>
            <div>
              <div className="text-slate-400">مؤشر الغطاء NDVI</div>
              <div className="font-mono text-sm font-semibold text-emerald-300 mt-0.5 tabular-nums">
                {moisture.ndviEstimate}
              </div>
            </div>
            <div>
              <div className="text-slate-400">الضغط السطحي</div>
              <div className="font-mono text-sm font-semibold text-slate-200 mt-0.5 tabular-nums">
                {moisture.surfacePressureHpa} hPa
              </div>
            </div>
          </div>
        </div>

        {/* Natural vs Unnatural Land Changes */}
        <div className="lg:col-span-6 bg-[#0F1622] border border-[#223044] rounded-md p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
                <Mountain className="w-4 h-4 text-amber-400" />
                <span>التغيرات الأرضية (الطبيعي مقابل غير الطبيعي)</span>
              </h2>
            </div>

            <p className="text-xs font-medium text-amber-300">{terrainChanges.classification}</p>

            {/* Dual Ratio Bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono tabular-nums">
                <span className="text-emerald-400">
                  تشكيلات طبيعية {terrainChanges.naturalPercentage}%
                </span>
                <span className="text-amber-400">
                  تدخلات / تغيرات غير طبيعية {terrainChanges.unnaturalPercentage}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#080C12] rounded-xs overflow-hidden flex border border-[#223044]">
                <div
                  className="bg-emerald-600/80 h-full transition-all"
                  style={{ width: `${terrainChanges.naturalPercentage}%` }}
                />
                <div
                  className="bg-amber-500 h-full transition-all"
                  style={{ width: `${terrainChanges.unnaturalPercentage}%` }}
                />
              </div>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">{terrainChanges.summary}</p>
          </div>

          <div className="space-y-3 pt-2 border-t border-[#1D2A3D]">
            {terrainChanges.indicators.map((ind, idx) => (
              <div
                key={idx}
                className="flex items-start justify-between gap-4 pb-3 border-b border-[#1A2434] last:border-b-0 last:pb-0"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
                    <span>{ind.title}</span>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        ind.origin === 'غير طبيعي'
                          ? 'text-amber-400'
                          : ind.origin === 'طبيعي'
                            ? 'text-emerald-400'
                            : 'text-sky-400'
                      }`}
                    >
                      {ind.origin}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{ind.description}</p>
                </div>
                <span className="font-mono text-xs text-slate-300 shrink-0 tabular-nums">
                  {ind.confidence}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 2B: Virgin Natural Ground vs Backfilled / Disturbed Land Forensic Analysis */}
      <section className="bg-[#0F1622] border border-[#223044] rounded-md p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1D2A3D] pb-4">
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <span>تشخيص أصل الأرض: هل هي طبيعية بكر أم مردومة؟</span>
            </h2>
            <p className="text-xs text-slate-400">
              تقييم استشعاري وطبوغرافي لتمييز التربة والصخور البكر المتشكّلة طبيعياً منذ الخليقة عن
              الأراضي المردومة أو المقلوبة أو المُعاد تسويتها بشرياً
            </p>
          </div>
          <div
            className={`text-sm font-bold px-3.5 py-2 rounded border ${
              landOrigin.virginProbabilityPct >= 70
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                : landOrigin.backfillProbabilityPct >= 55
                  ? 'bg-amber-950/50 border-amber-500/40 text-amber-300'
                  : 'bg-sky-950/50 border-sky-500/40 text-sky-300'
            }`}
          >
            {landOrigin.disturbanceVerdict}
          </div>
        </div>

        {/* Dual Forensic Ratio Meter + Key Diagnostic Attributes */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="text-emerald-400 font-semibold">
                  أرض طبيعية بكر: {landOrigin.virginProbabilityPct}%
                </span>
                <span className="text-amber-400 font-semibold">
                  مؤشر ردم / اضطراب: {landOrigin.backfillProbabilityPct}%
                </span>
              </div>
              <div className="w-full h-3 bg-[#080C12] border border-[#223044] rounded-xs overflow-hidden flex">
                <div
                  className="bg-emerald-500 h-full transition-all"
                  style={{ width: `${landOrigin.virginProbabilityPct}%` }}
                />
                <div
                  className="bg-amber-500 h-full transition-all"
                  style={{ width: `${landOrigin.backfillProbabilityPct}%` }}
                />
              </div>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">{landOrigin.summary}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
              <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1">
                <div className="text-slate-400">عمق طبقة الردم التقديري</div>
                <div className="font-mono text-base font-bold text-amber-300 tabular-nums">
                  {landOrigin.estimatedBackfillDepthM <= 0.4
                    ? 'ضئيل (~0–0.4 م)'
                    : `~${landOrigin.estimatedBackfillDepthM} متر`}
                </div>
                <div className="text-[11px] text-slate-500">قبل الوصول للطبقة الصخرية البكر</div>
              </div>

              <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1">
                <div className="text-slate-400">استمرارية وتجانس الطبقات</div>
                <div className="text-sm font-semibold text-slate-100">
                  {landOrigin.stratigraphicContinuity}
                </div>
                <div className="text-[11px] text-slate-500">{landOrigin.compactionIndex}</div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-2.5">
            <div className="text-xs font-semibold text-slate-300 mb-1">
              الأدلة الفضائية والطبوغرافية الفاصلة بين البكر والمردوم:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {landOrigin.forensicEvidence.map((ev, idx) => (
                <div
                  key={idx}
                  className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{ev.title}</span>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        ev.verdict === 'طبيعي بكر'
                          ? 'text-emerald-400'
                          : ev.verdict === 'أثر ردم/حفر'
                            ? 'text-amber-400'
                            : 'text-sky-400'
                      }`}
                    >
                      {ev.verdict}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{ev.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2C: Comprehensive Deep Physical & Hydrogeological Parameters */}
      <section className="bg-[#0F1622] border border-[#223044] rounded-md p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-[#1D2A3D] pb-3">
          <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Gauge className="w-4 h-4 text-sky-400" />
            <span>التحليل الفيزيائي والجيولوجي الشامل (المعاملات التفصيلية)</span>
          </h2>
          <span className="text-xs text-slate-400">
            تقديرات استشعارية وهندسية مستخلصة لبنية الصخور والتربة
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
            <div className="text-slate-400">كثافة الصخر التقديرية</div>
            <div className="font-mono text-lg font-bold text-slate-100 tabular-nums" dir="ltr">
              {detailedMetrics.estimatedRockDensityGcm3.toFixed(2)} g/cm³
            </div>
            <div className="text-[11px] text-slate-500">مؤشر صلابة الكتلة الصخرية</div>
          </div>

          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
            <div className="text-slate-400">متوسط المسامية الفعالة</div>
            <div className="font-mono text-lg font-bold text-sky-400 tabular-nums">
              {detailedMetrics.averagePorosityPct}%
            </div>
            <div className="text-[11px] text-slate-500">{detailedMetrics.permeabilityClass}</div>
          </div>

          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
            <div className="text-slate-400">مستوى خطر الملوحة السطحية</div>
            <div
              className={`text-base font-bold ${
                detailedMetrics.salinityRiskLevel === 'مرتفع'
                  ? 'text-rose-400'
                  : detailedMetrics.salinityRiskLevel === 'متوسط'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            >
              {detailedMetrics.salinityRiskLevel}
            </div>
            <div className="text-[11px] text-slate-500">مرتبط بمؤشر NDSI والتبخر</div>
          </div>

          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
            <div className="text-slate-400">تغذية الخزان الجوفي</div>
            <div className="text-sm font-semibold text-sky-300 leading-snug">
              {detailedMetrics.groundwaterRechargeClass}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-1">
          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
            <div className="text-slate-400 font-medium">البنية التكتونية وكثافة الشقوق</div>
            <p className="text-slate-300 leading-relaxed">
              {detailedMetrics.tectonicFractureDensity}
            </p>
          </div>
          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
            <div className="text-slate-400 font-medium">مؤشر القصور الحراري (Thermal Inertia)</div>
            <p className="text-slate-300 leading-relaxed">{detailedMetrics.thermalInertiaNote}</p>
          </div>
        </div>
      </section>

      {/* Section 2D: Landslide Hazard & Fragile Soil Stability Risk Index */}
      <LandslideRiskPanel report={report} />

      {/* Section 3: Interactive Mineral Composition & Concentration Comparison */}
      <MineralChartsPanel
        dominantLithology={minerals.dominantLithology}
        summary={minerals.summary}
        components={minerals.components}
      />

      {/* Section 3B: Interactive Temporal Comparison of NDVI, NDMI & Mineral Exposure */}
      <SpectralIndicesTimeline
        coordinates={report.coordinates}
        baseNdvi={moisture.ndviEstimate}
        baseNdmi={moisture.ndmiEstimate}
        locationName={report.locationName}
      />

      {/* Section 3C: Mineralization (Natural Ores) vs Real Discrete Metallic Object Discrimination */}
      <MetalDiscriminationPanel report={report} onInspectTargetIn3D={onInspectTargetIn3D} />

      {/* Section 4: Groundwater, Voids, Metallic & Non-Metallic Subsurface Analysis */}
      <section className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Droplets className="w-4 h-4 text-sky-400" />
                <span>المياه الجوفية والخزان المائي</span>
              </h3>
              <span className="font-mono text-xs text-sky-400 tabular-nums">
                {subsurface.groundwaterProbabilityPct}%
              </span>
            </div>
            <p className="text-xs text-sky-300 font-medium">{subsurface.aquiferType}</p>
            <p className="text-xs text-slate-300 leading-relaxed">
              منسوب المياه الجوفية التقديري يبدأ قرابة عمق{' '}
              <strong className="font-mono text-slate-100">
                {subsurface.estimatedWaterTableDepthM} متر
              </strong>{' '}
              تحت السطح، استناداً لتتابع الطبقات المسامية والحوض الهيدروجيولوجي للمنطقة.
            </p>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Radar className="w-4 h-4 text-amber-400" />
                <span>الفراغات والتجاويف تحت الأرض</span>
              </h3>
              <span className="font-mono text-xs text-amber-400 tabular-nums">
                {subsurface.voidProbabilityPct}%
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{subsurface.voidSummary}</p>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Magnet className="w-4 h-4 text-yellow-300" />
              <span>الأجسام المعدنية وغير المعدنية</span>
            </h3>
            <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
              <p>
                <strong className="text-yellow-300">المعدنية: </strong>
                {subsurface.metallicSummary}
              </p>
              <p>
                <strong className="text-slate-200">غير المعدنية: </strong>
                {subsurface.nonMetallicSummary}
              </p>
            </div>
          </div>
        </div>

        {/* Stratigraphic Column + Interactive Subsurface Targets Table */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Stratigraphic Column with Exact Thickness & True Elevation */}
          <div className="lg:col-span-5 bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Layers className="w-4 h-4 text-amber-400" />
                <span>العمود الطبقي للأعماق وسماكة الطبقات</span>
              </h3>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                السطح +{dem.centerElevation} م
              </span>
            </div>
            <div className="space-y-2.5">
              {subsurface.strata.map((layer, idx) => {
                const thicknessM = Number(Math.max(0.1, layer.depthToM - layer.depthFromM).toFixed(1));
                const elevTop = Number((dem.centerElevation - layer.depthFromM).toFixed(1));
                const elevBot = Number((dem.centerElevation - layer.depthToM).toFixed(1));
                return (
                  <div
                    key={idx}
                    className="flex items-stretch gap-3 border-b border-[#1A2434] pb-2.5 last:border-b-0 last:pb-0"
                  >
                    <div
                      className="w-3 rounded-xs shrink-0"
                      style={{ backgroundColor: layer.colorHex || '#64748B' }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">{layer.name}</span>
                        <span className="font-mono text-[11px] font-bold text-amber-300 tabular-nums shrink-0">
                          سماكة {thicknessM} م
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-slate-300 tabular-nums">
                          العمق {layer.depthFromM}–{layer.depthToM} م
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-sky-300 tabular-nums" dir="ltr">
                          +{elevTop}m → +{elevBot}m
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                        <span>{layer.rockType}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">مسامية {layer.porosityPct}%</span>
                        {layer.waterBearing && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-sky-400 font-medium">حامل للمياه</span>
                          </>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">{layer.notes}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Detected Subsurface Targets Table */}
          <div className="lg:col-span-7 bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Box className="w-4 h-4 text-amber-400" />
                <span>الأهداف والشذوذات المرصودة تحت السطح</span>
              </h3>
              <span className="text-xs text-slate-400">انقر على أي هدف لتحديد عمقه في 3D</span>
            </div>

            <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-2.5">
              <DepthRangeFilterBar
                variant="compact"
                targets={subsurface.targets}
                filter={depthFilter}
                onChange={handleChangeDepthFilter}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#223044] text-slate-400">
                    <th className="py-2 pl-3 font-medium">الهدف</th>
                    <th className="py-2 px-2 font-medium">التصنيف</th>
                    <th className="py-2 px-2 font-medium">العمق</th>
                    <th className="py-2 px-2 font-medium">الامتداد</th>
                    <th className="py-2 px-2 font-medium">الثقة</th>
                    <th className="py-2 pr-2 font-medium text-left">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2434]">
                  {filteredSubsurfaceTargets.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        <div className="space-y-2">
                          <div>
                            لا توجد أهداف مرصودة ضمن نطاق العمق المحدد (
                            <strong className="text-amber-300">
                              {describeDepthFilterAr(depthFilter)}
                            </strong>
                            ).
                          </div>
                          <button
                            type="button"
                            onClick={() => handleChangeDepthFilter(DEFAULT_DEPTH_FILTER)}
                            className="px-3 py-1 text-xs font-semibold rounded border border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 transition-colors"
                          >
                            عرض جميع الأعماق ({subsurface.targets.length})
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredSubsurfaceTargets.map((target) => {
                    const metalNatureInfo = resolveTargetMetalNature(target);
                    return (
                    <tr key={target.id} className="hover:bg-[#141E2E]/70 transition-colors">
                      <td className="py-3 pl-3">
                        <div className="font-medium text-slate-100">{target.label}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {target.materialOrSignature}
                        </div>
                        {metalNatureInfo.nature && (
                          <div
                            className={`text-[10px] font-semibold mt-1 ${
                              metalNatureInfo.nature === 'natural_mineralization'
                                ? 'text-emerald-400'
                                : metalNatureInfo.nature === 'discrete_metal_object'
                                  ? 'text-yellow-300'
                                  : 'text-sky-400'
                            }`}
                          >
                            تمييز المعدن: {metalNatureInfo.badgeAr}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-3 px-2 font-medium whitespace-nowrap ${TARGET_TYPE_TEXT_COLOR[target.type]}`}
                      >
                        {TARGET_TYPE_LABEL[target.type]}
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-200 whitespace-nowrap tabular-nums">
                        -{target.depthMeters} م
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-400 whitespace-nowrap tabular-nums">
                        {target.radiusMeters} م
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-300 tabular-nums">
                        {target.confidencePct}%
                      </td>
                      <td className="py-3 pr-2 text-left">
                        <div className="inline-flex items-center gap-1.5">
                          {onDeepAnalyzeTarget && (
                            <button
                              type="button"
                              onClick={() => onDeepAnalyzeTarget(target)}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0"
                            >
                              تحليل موسّع
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onInspectTargetIn3D(target)}
                            className="px-2.5 py-1 text-[11px] font-medium bg-[#162032] hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-[#2A3B55] rounded transition-colors whitespace-nowrap shrink-0"
                          >
                            فحص في 3D
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                  })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Scientific Remote-Sensing Transparency Note */}
      <section className="bg-[#0C121C] border border-[#223044] rounded-md p-4 flex items-start gap-3 text-xs text-slate-400">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">{report.methodologyNote}</p>
      </section>
    </div>
  );
}
