import {
  Activity,
  Box,
  ChevronLeft,
  Clock,
  Download,
  Film,
  Gem,
  GitCompare,
  Home,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mountain,
  Radar,
  RefreshCw,
  Ruler,
  Satellite,
  ScrollText,
  ShieldCheck,
} from 'lucide-react';
import { computeLandslideRisk } from '../utils/geoPhysics';
import type { GeoCoordinates, SiteAnalysisReport } from '../types/geo';

export type ResultPackageId =
  | 'corona_arch'
  | 'view3d'
  | 'precision_suite'
  | 'geology'
  | 'gold_prospect'
  | 'archives'
  | 'profile'
  | 'sensors'
  | 'spectral'
  | 'timelapse'
  | 'tectonic'
  | 'insar'
  | 'compare';

interface SearchResultsHubProps {
  report: SiteAnalysisReport;
  coordinates: GeoCoordinates;
  radiusMeters: number;
  projectedPointsCount: number;
  analyzing: boolean;
  exportingPng?: boolean;
  onOpenPackage: (pkg: ResultPackageId) => void;
  onReturnHome: () => void;
  onRescan: () => void;
  onExportReport: (report: SiteAnalysisReport) => void;
  onExportPngImage?: () => void;
}

export function SearchResultsHub({
  report,
  coordinates,
  radiusMeters,
  projectedPointsCount,
  analyzing,
  exportingPng = false,
  onOpenPackage,
  onReturnHome,
  onRescan,
  onExportReport,
  onExportPngImage,
}: SearchResultsHubProps) {
  const landslideRisk = computeLandslideRisk({
    dem: report.dem,
    moisture: report.moisture,
    landOrigin: report.terrainChanges.landOrigin,
    unnaturalPercentage: report.terrainChanges.unnaturalPercentage,
    strata: report.subsurface.strata,
  });

  const studyAreaLabel = report.polygonAoi
    ? `مضلع مخصص · ${report.polygonAoi.areaDonums} دونم`
    : `${report.radiusMeters * 2}×${report.radiusMeters * 2} م (${(
        ((report.radiusMeters * 2) ** 2) /
        1000
      ).toFixed(1)} دونم)`;

  const packages: Array<{
    id: ResultPackageId;
    title: string;
    subtitle: string;
    metricLabel: string;
    metricValue: string;
    metricAccent: string;
    secondaryMeta: string;
    icon: typeof Box;
    iconColor: string;
  }> = [
    {
      id: 'view3d',
      title: 'المجسم ثلاثي الأبعاد والأعماق',
      subtitle:
        'استعراض التضاريس بالصورة الفضائية الحقيقية، الطبقات الصخرية، مقاسات الأهداف، وإسقاط النقاط على الخريطة.',
      metricLabel: 'الأهداف المرصودة تحت السطح',
      metricValue: `${report.subsurface.targets.length} أهداف`,
      metricAccent: 'text-amber-300',
      secondaryMeta:
        projectedPointsCount > 0
          ? `نطاق ${report.radiusMeters * 2}×${report.radiusMeters * 2}م · ${projectedPointsCount} نقاط مُسقطة`
          : `نطاق ${report.radiusMeters * 2}×${report.radiusMeters * 2}م · أقصى عمق ${Math.max(
              30,
              ...report.subsurface.targets.map((t) => Math.round(t.depthMeters + t.heightMeters))
            )}م`,
      icon: Box,
      iconColor: 'text-amber-400',
    },
    {
      id: 'precision_suite',
      title: 'ضبط الدقة، تقاطع الطبقات والتخطيط الميداني',
      subtitle:
        'دمج الطبقات لترتيب الأولوية، معايرة التربة ونقطة مرجعية، عزل التشويش البشري، التظليل الطبوغرافي والوديان القديمة، شبكة GPX، وتصدير PNG/PDF.',
      metricLabel: 'أدوات المعايرة والتصدير',
      metricValue: 'PNG · PDF · GPX · D8',
      metricAccent: 'text-emerald-300',
      secondaryMeta: 'تقاطع حراري + مغناطيسي + DEM + قناع OSM + تظليل متعدد الزوايا',
      icon: ShieldCheck,
      iconColor: 'text-emerald-400',
    },
    {
      id: 'geology',
      title: 'التحليل الجيولوجي والمعادن والانهيارات',
      subtitle:
        'التمييز بين التمعدن الطبيعي والجسم المعدني الحقيقي، نسب الصخور، الرطوبة، ومؤشر خطورة الانهيارات الأرضية.',
      metricLabel: 'خطورة الانهيار والتربة الهشة',
      metricValue: `${landslideRisk.riskLevel} (${landslideRisk.riskScore}/100)`,
      metricAccent:
        landslideRisk.riskScore >= 75
          ? 'text-rose-400'
          : landslideRisk.riskScore >= 52
            ? 'text-orange-400'
            : landslideRisk.riskScore >= 30
              ? 'text-amber-300'
              : 'text-emerald-400',
      secondaryMeta: `${report.minerals.components.length} معادن محللة · فراغات ${report.subsurface.voidProbabilityPct}%`,
      icon: Mountain,
      iconColor: 'text-emerald-400',
    },
    {
      id: 'gold_prospect',
      title: 'رصد عروق الذهب الحرة والغريني (Placer)',
      subtitle:
        'خوارزمية مخصصة تدمج مؤشرات الطين الهيدروكسيلي (B11/B12) وأكاسيد الحديد (Fe³⁺/Fe²⁺) والتصريف الهيدروليكي D8.',
      metricLabel: 'نطاقات الكشف والفصل',
      metricValue: 'عروق مرو + مصائد أودية',
      metricAccent: 'text-yellow-300',
      secondaryMeta: 'كبح تداخل البازلت + إسقاط إحداثيات نقاط التمعدن على الخريطة 2D',
      icon: Gem,
      iconColor: 'text-amber-400',
    },
    {
      id: 'archives',
      title: 'الأرشيف التاريخي العثماني والروماني',
      subtitle:
        'المطابقة التاريخية للموقع، السجلات العثمانية والرومانية والقديمة، والأنفاق والمنشآت الأثرية المحتملة.',
      metricLabel: 'الحقب والسجلات المرتبطة',
      metricValue: `${2 + report.historical.otherArchives.length} سجلات أرشيفية`,
      metricAccent: 'text-amber-300',
      secondaryMeta: `عثماني: ${report.historical.ottomanArchive.historicalName} · روماني: ${report.historical.romanArchive.historicalName}`,
      icon: ScrollText,
      iconColor: 'text-amber-400',
    },
    {
      id: 'profile',
      title: 'المقطع العرضي والطولي للأعماق',
      subtitle:
        'رسم خط قطاع مباشر بين نقطتين على الخريطة لقراءة تدرج الارتفاع والانحدار والطبقات الصخرية أسفل المسار.',
      metricLabel: 'فارق التضاريس والانحدار',
      metricValue: `${report.dem.reliefMeters} م`,
      metricAccent: 'text-sky-300',
      secondaryMeta: `متوسط الانحدار ${report.dem.averageSlopeDeg}° · ${report.subsurface.strata.length} طبقات صخرية`,
      icon: Ruler,
      iconColor: 'text-sky-400',
    },
    {
      id: 'sensors',
      title: 'طبقات الأقمار الصناعية والأعماق',
      subtitle:
        'تحليل رادار SAR، الاستشعار الحراري، الأشعة تحت الحمراء القريبة (NIR)، وتوزيع الرطوبة السطحية والعميقة.',
      metricLabel: 'الرطوبة العميقة والمياه الجوفية',
      metricValue: `${report.moisture.deepMoisturePct}%`,
      metricAccent: 'text-sky-300',
      secondaryMeta: `رطوبة سطحية ${report.moisture.surfaceMoisturePct}% · منسوب جوفي ~${report.subsurface.estimatedWaterTableDepthM}م`,
      icon: Layers,
      iconColor: 'text-sky-400',
    },
    {
      id: 'spectral',
      title: 'مقارنة الأطياف (NDVI · NDMI · NDSI)',
      subtitle:
        'قراءة المؤشرات الطيفية والغطاء النباتي ورطوبة التربة والملوحة عبر السلاسل الزمنية مع التصدير بصيغة CSV.',
      metricLabel: 'مؤشر الغطاء النباتي (NDVI)',
      metricValue: report.moisture.ndviEstimate.toFixed(2),
      metricAccent: 'text-emerald-300',
      secondaryMeta: `رطوبة طيفية NDMI ${report.moisture.ndmiEstimate.toFixed(2)} · حرارة ${report.moisture.airTemperatureC}°C`,
      icon: Activity,
      iconColor: 'text-emerald-400',
    },
    {
      id: 'timelapse',
      title: 'المقارنة الزمنية للصور الفضائية',
      subtitle:
        'تتبع التغيرات العمرانية والحفريات والغطاء الأرضي للموقع عبر أرشيف الأقمار الصناعية (2014–2026).',
      metricLabel: 'الأرشيف الفضائي المتاح',
      metricValue: '2014 – 2026',
      metricAccent: 'text-slate-100',
      secondaryMeta: 'مقارنة شطرية وتشغيل زمني متسلسل للصور الفضائية',
      icon: Film,
      iconColor: 'text-amber-400',
    },
    {
      id: 'tectonic',
      title: 'التطور التكتوني والطبقات الرسوبية',
      subtitle:
        'استعراض التاريخ الجيولوجي للترسيب والفوالق والانضغاط التكتوني المؤثر في بنية المنطقة.',
      metricLabel: 'الإقليم الجيولوجي',
      metricValue: report.geologicalProvince,
      metricAccent: 'text-slate-100',
      secondaryMeta: `الصخر السائد: ${report.minerals.dominantLithology}`,
      icon: Clock,
      iconColor: 'text-amber-400',
    },
    {
      id: 'insar',
      title: 'قياس تداخل الرادار الفضائي InSAR',
      subtitle:
        'رصد التشوهات الأرضية الدقيقة والتحركات التكتونية والهبوط السطحي بالمليمتر (Sentinel-1 C-Band) مقروناً بسجل الهزات USGS.',
      metricLabel: 'دقة القياس وأهداب الطور',
      metricValue: 'λ/2 = 27.7 ملم',
      metricAccent: 'text-sky-300',
      secondaryMeta: 'فكّ ارتباط المسارين الصاعد والهابط (dU + dE) + رصد USGS المباشر',
      icon: Radar,
      iconColor: 'text-sky-400',
    },
    {
      id: 'compare',
      title: 'مقارنة موقعين جنباً إلى جنب',
      subtitle:
        'مقارنة فنية مباشرة بين هذا الموقع وأي إحداثيات أخرى من حيث الارتفاعات والرطوبة والأطياف والخصائص.',
      metricLabel: 'نقطة الأساس (أ)',
      metricValue: `${coordinates.lat.toFixed(4)}°, ${coordinates.lng.toFixed(4)}°`,
      metricAccent: 'text-sky-300',
      secondaryMeta: `نطاق المقارنة ${radiusMeters * 2}×${radiusMeters * 2}م`,
      icon: GitCompare,
      iconColor: 'text-sky-400',
    },
  ];

  return (
    <div className="max-w-7xl mx-auto w-full px-5 py-6 space-y-6">
      {/* Top Site Summary & Return-to-Home Bar */}
      <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <h1 className="text-xl font-bold text-slate-100 leading-snug">
              نتائج البحث والتحليل: {report.locationName}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-mono text-slate-200 tabular-nums" dir="ltr">
                {report.coordinates.lat.toFixed(5)}°, {report.coordinates.lng.toFixed(5)}°
              </span>
              <span aria-hidden="true">·</span>
              <span>{report.geologicalProvince}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-amber-300 tabular-nums">{studyAreaLabel}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onReturnHome}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md transition-colors whitespace-nowrap"
            >
              <Home className="w-3.5 h-3.5" />
              <span>العودة للرئيسية (الخريطة)</span>
            </button>
            <button
              type="button"
              disabled={analyzing}
              onClick={onRescan}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#141E2E] hover:bg-[#1B2940] disabled:opacity-50 text-slate-200 border border-[#26364F] rounded-md transition-colors whitespace-nowrap"
            >
              {analyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>إعادة المسح</span>
            </button>
            {onExportPngImage && (
              <button
                type="button"
                disabled={exportingPng}
                onClick={onExportPngImage}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-500/18 hover:bg-emerald-500/28 disabled:opacity-50 text-emerald-200 border border-emerald-500/60 rounded-md transition-colors whitespace-nowrap"
              >
                {exportingPng ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-300" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-300" />
                )}
                <span>تصدير كصورة PNG</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onExportReport(report)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#080C12] hover:bg-[#141E2E] text-slate-200 border border-[#223044] rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              <span>تصدير التقرير JSON</span>
            </button>
          </div>
        </div>

        {/* 4-Column Flat Telemetry Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#1A2434]">
          <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
            <div className="text-[11px] text-slate-400">الارتفاع والانحدار</div>
            <div className="text-lg font-mono font-semibold text-slate-100 mt-0.5 tabular-nums">
              {report.dem.centerElevation}{' '}
              <span className="text-xs font-normal text-slate-400">م</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
              متوسط الانحدار {report.dem.averageSlopeDeg}° · فارق {report.dem.reliefMeters}م
            </div>
          </div>

          <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
            <div className="text-[11px] text-slate-400">الرطوبة والمياه الجوفية</div>
            <div className="text-lg font-mono font-semibold text-sky-300 mt-0.5 tabular-nums">
              {report.moisture.deepMoisturePct}
              <span className="text-xs font-normal text-slate-400">%</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
              احتمال جوفي {report.subsurface.groundwaterProbabilityPct}% · عمق ~
              {report.subsurface.estimatedWaterTableDepthM}م
            </div>
          </div>

          <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
            <div className="text-[11px] text-slate-400">خطورة الانهيار والتربة الهشة</div>
            <div
              className={`text-lg font-bold mt-0.5 tabular-nums ${
                landslideRisk.riskScore >= 75
                  ? 'text-rose-400'
                  : landslideRisk.riskScore >= 52
                    ? 'text-orange-400'
                    : landslideRisk.riskScore >= 30
                      ? 'text-amber-300'
                      : 'text-emerald-400'
              }`}
            >
              {landslideRisk.riskLevel}{' '}
              <span className="font-mono text-xs font-normal">({landslideRisk.riskScore}/100)</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
              معامل الأمان FoS {landslideRisk.factorOfSafety.toFixed(2)} · هشاشة{' '}
              {landslideRisk.soilFragilityPct}%
            </div>
          </div>

          <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
            <div className="text-[11px] text-slate-400">الأهداف والفراغات المرصودة</div>
            <div className="text-lg font-mono font-semibold text-amber-300 mt-0.5 tabular-nums">
              {report.subsurface.targets.length}{' '}
              <span className="text-xs font-normal text-slate-400">أهداف</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
              احتمال فراغات {report.subsurface.voidProbabilityPct}% ·{' '}
              {report.minerals.components.length} معادن
            </div>
          </div>
        </div>
      </section>

      {/* Section Title */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-100">باقات نتائج التحليل</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            اختر أي بطاقة لفتح التفاصيل والأدوات الخاصة بها، مع إمكانية العودة إلى هنا أو إلى الرئيسية في أي وقت.
          </p>
        </div>
      </div>

      {/* Featured Full-Width Card: CORONA 1960-1972 + Archaeology + Tombs + Mineralization & Looting */}
      <button
        type="button"
        onClick={() => onOpenPackage('corona_arch')}
        className="group w-full text-right bg-[#0C121C] hover:bg-[#111A28] border border-amber-500/50 hover:border-amber-400 rounded-md p-5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded bg-[#080C12] border border-amber-500/40 flex items-center justify-center shrink-0">
              <Satellite className="w-5 h-5 text-amber-400" />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 className="text-base font-bold text-amber-200 group-hover:text-amber-100 transition-colors">
                أطلس كورونا (1960–1972)، التحليل الطبقي الأثري، المقابر والتمعدن والأهداف المسروقة
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                مقارنة مباشرة لصور أقمار كورونا التاريخية وسنتينل-2 السنوية (2017–2024) والحديثة، تحليل طبقي أثري مفصّل، رصد المقابر القديمة والفراغات، نسبة التمعدن الطبيعي مقابل القطع الصغيرة وتقييم النبش مع تصدير شبكة مسح ميداني 2م×2م.
              </p>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 pt-1">
                <span>CORONA KH-4A/4B</span>
                <span aria-hidden="true">·</span>
                <span>Sentinel-2 (2017–2024)</span>
                <span aria-hidden="true">·</span>
                <span>التحليل الطبقي الأثري</span>
                <span aria-hidden="true">·</span>
                <span>المقابر والتمعدن والأهداف المسروقة</span>
              </div>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 group-hover:text-amber-300 whitespace-nowrap shrink-0">
            <span>فتح الباقة المتقدمة</span>
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
          </div>
        </div>
      </button>

      {/* 3x3 Symmetric Grid of Package Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {packages.map((pkg) => {
          const Icon = pkg.icon;
          return (
            <button
              key={pkg.id}
              type="button"
              onClick={() => onOpenPackage(pkg.id)}
              className="group text-right bg-[#0C121C] hover:bg-[#111A28] border border-[#1E2A3C] hover:border-amber-500/60 rounded-md p-5 flex flex-col justify-between gap-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <div className="space-y-3 w-full">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-9 h-9 rounded bg-[#080C12] border border-[#1E2A3C] group-hover:border-amber-500/40 flex items-center justify-center shrink-0 transition-colors">
                    <Icon className={`w-4 h-4 ${pkg.iconColor}`} />
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 group-hover:text-amber-300 transition-colors whitespace-nowrap">
                    <span>فتح الباقة</span>
                    <ChevronLeft className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5" />
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-sm font-bold text-slate-100 group-hover:text-amber-200 transition-colors">
                    {pkg.title}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                    {pkg.subtitle}
                  </p>
                </div>
              </div>

              <div className="w-full pt-3 border-t border-[#1A2434] space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] text-slate-400 truncate">{pkg.metricLabel}</span>
                  <span
                    className={`text-sm font-mono font-semibold tabular-nums truncate max-w-[60%] ${pkg.metricAccent}`}
                    dir="auto"
                  >
                    {pkg.metricValue}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 truncate">{pkg.secondaryMeta}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
