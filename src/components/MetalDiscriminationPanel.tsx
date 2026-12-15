import { useMemo } from 'react';
import {
  CheckCircle2,
  Compass,
  FlaskConical,
  Magnet,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import { computeMetalDiscrimination } from '../utils/geoPhysics';
import { SpectralUnmixingStudio } from './SpectralUnmixingStudio';
import type { SiteAnalysisReport, SubsurfaceTarget } from '../types/geo';

interface MetalDiscriminationPanelProps {
  report: SiteAnalysisReport;
  onInspectTargetIn3D: (target: SubsurfaceTarget) => void;
}

export function MetalDiscriminationPanel({
  report,
  onInspectTargetIn3D,
}: MetalDiscriminationPanelProps) {
  const analysis = useMemo(() => computeMetalDiscrimination(report), [report]);

  const verdictTone =
    analysis.naturalMineralizationPct >= 66
      ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
      : analysis.realMetalObjectPct >= 52
        ? 'bg-amber-950/50 border-amber-500/50 text-amber-300'
        : 'bg-sky-950/50 border-sky-500/40 text-sky-300';

  return (
    <section className="bg-[#0F1622] border border-[#223044] rounded-md p-6 space-y-6">
      {/* Header & Overall Verdict */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1D2A3D] pb-4">
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Scale className="w-5 h-5 text-yellow-300" />
            <span>التمييز بين التمعدن الطبيعي (الفلزات) والجسم المعدني الحقيقي</span>
          </h2>
          <p className="text-xs text-slate-400 max-w-3xl">
            تحليل فيزيائي وطيفي للفصل بين أكاسيد الحديد والفلزات المنتشرة طبيعياً داخل الصخور والتربة،
            وبين المؤشرات الموضعية التي قد تمثل جسماً معدنياً حقيقياً مدمجاً تحت السطح.
          </p>
        </div>
        <div className={`text-xs sm:text-sm font-bold px-3.5 py-2 rounded border ${verdictTone}`}>
          {analysis.verdictLabelAr}
        </div>
      </div>

      {/* Dual Ratio Discrimination Meter + Side-by-Side Conceptual Contrast */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-emerald-400 font-semibold">
                تمعدن وفلزات طبيعية: {analysis.naturalMineralizationPct}%
              </span>
              <span className="text-yellow-300 font-semibold">
                احتمال جسم معدني حقيقي: {analysis.realMetalObjectPct}%
              </span>
            </div>
            <div className="w-full h-3.5 bg-[#080C12] border border-[#223044] rounded-xs overflow-hidden flex">
              <div
                className="bg-emerald-500 h-full transition-all"
                style={{ width: `${analysis.naturalMineralizationPct}%` }}
              />
              <div
                className="bg-yellow-400 h-full transition-all"
                style={{ width: `${analysis.realMetalObjectPct}%` }}
              />
            </div>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">{analysis.verdictSummaryAr}</p>

          {/* Direct Scientific Contrast Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
            <div className="bg-[#080C12] border border-emerald-500/30 rounded p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-400">
                <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                <span>التمعدن / الفلز الطبيعي</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                أكاسيد حديد (هيماتيت، ماغنتيت)، أملاح، أو عروق صخرية منتشرة على مساحات واسعة
                تطابق جيولوجية المكان (نسبة حاملة للفلزات هنا ~
                <span className="font-mono text-emerald-300 tabular-nums">
                  {analysis.oxideMineralSharePct}%
                </span>
                ).
              </p>
            </div>

            <div className="bg-[#080C12] border border-yellow-400/35 rounded p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-yellow-300">
                <Magnet className="w-3.5 h-3.5 shrink-0" />
                <span>الجسم المعدني الحقيقي</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                كتلة معدنية مصنّعة أو مدمجة محدودة الأبعاد بحواف واضحة، وتباين حاد في الموصلية
                والقصور الحراري مقارنة بالتربة المحيطة (غالبها في مواقع أثرية أو مردومة).
              </p>
            </div>
          </div>
        </div>

        {/* 6-Criterion Scientific Discrimination Matrix */}
        <div className="lg:col-span-7 space-y-2.5">
          <div className="text-xs font-semibold text-slate-300 flex items-center justify-between gap-2">
            <span>مصفوفة المعايير الستة للفصل بين الفلزات الخام والكتل المصنّعة (مع OSP/SAM):</span>
            <span className="font-mono text-[11px] text-slate-500">تقييم متعدد القنوات</span>
          </div>
          <div className="space-y-2">
            {analysis.criteria.map((c) => {
              const badgeColor =
                c.leaning === 'mineralization'
                  ? 'text-emerald-400'
                  : c.leaning === 'real_metal'
                    ? 'text-yellow-300'
                    : 'text-sky-400';
              const badgeText =
                c.leaning === 'mineralization'
                  ? 'يميل للتمعدن الطبيعي'
                  : c.leaning === 'real_metal'
                    ? 'يميل لجسم معدني موضعي'
                    : 'تداخل مختلط';
              return (
                <div
                  key={c.id}
                  className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100">{c.titleAr}</span>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className={`font-sans font-semibold ${badgeColor}`}>{badgeText}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400 tabular-nums">وزن {c.weightPct}%</span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-300">{c.siteReadingAr}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-[#152030] text-[10px] text-slate-400">
                    <div>
                      <span className="text-emerald-400/90 font-medium">نمط الفلز الطبيعي: </span>
                      {c.mineralizationPatternAr}
                    </div>
                    <div>
                      <span className="text-yellow-300/90 font-medium">نمط الجسم المعدني: </span>
                      {c.realMetalPatternAr}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Per-Target Discrimination Table (Mineralization vs Discrete Metal Object) */}
      {analysis.classifiedTargets.length > 0 && (
        <div className="space-y-3 pt-2 border-t border-[#1D2A3D]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Compass className="w-4 h-4 text-amber-400" />
              <span>تصنيف الأهداف المعدنية والعروق المرصودة في الموقع ({analysis.classifiedTargets.length})</span>
            </h3>
            <span className="text-[11px] text-slate-400">
              مقارنة احتمالية لكل هدف على حدة مع أداة التحقق الميداني المناسبة
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {analysis.classifiedTargets.map((item) => {
              const isReal = item.nature === 'discrete_metal_object';
              const isNatural = item.nature === 'natural_mineralization';
              return (
                <div
                  key={item.target.id}
                  className={`bg-[#080C12] border rounded-md p-4 space-y-3 ${
                    isReal
                      ? 'border-yellow-400/45'
                      : isNatural
                        ? 'border-emerald-500/35'
                        : 'border-sky-500/35'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div
                        className={`text-[11px] font-bold ${
                          isReal
                            ? 'text-yellow-300'
                            : isNatural
                              ? 'text-emerald-400'
                              : 'text-sky-400'
                        }`}
                      >
                        {item.natureLabelAr}
                      </div>
                      <div className="text-sm font-semibold text-slate-100">{item.target.label}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectTargetIn3D(item.target)}
                      className="px-2.5 py-1 text-[11px] font-medium bg-[#162032] hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-[#2A3B55] rounded transition-colors whitespace-nowrap shrink-0"
                    >
                      فحص في 3D
                    </button>
                  </div>

                  {/* Mini Dual Ratio Bar per Target */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-emerald-400">
                        تمعدن/فلز طبيعي {item.mineralizationScorePct}%
                      </span>
                      <span className="text-yellow-300">
                        جسم معدني مدمج {item.realMetalScorePct}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#0F1622] rounded-xs overflow-hidden flex border border-[#1E2A3C]">
                      <div
                        className="bg-emerald-500 h-full"
                        style={{ width: `${item.mineralizationScorePct}%` }}
                      />
                      <div
                        className="bg-yellow-400 h-full"
                        style={{ width: `${item.realMetalScorePct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-300 tabular-nums">
                    <span>العمق ~{item.target.depthMeters} م</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-amber-200">الحجم ~{item.estimatedVolumeM3} م³</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400">{item.dimensionsLabel}</span>
                  </div>

                  {/* Per-Target OSP / SAM / Drude Telemetry Strip */}
                  <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums bg-[#0C121C] border border-[#182334] rounded px-2 py-1.5">
                    <div>
                      <span className="text-slate-400 font-sans">SAM خام/مصنّع: </span>
                      <span className="text-amber-300 font-bold" dir="ltr">
                        {item.samRawOreDeg}°/{item.samManufacturedDeg}°
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-sans">Drude / Fe³⁺: </span>
                      <span className="text-sky-300 font-bold" dir="ltr">
                        {item.drudeContinuumPct}% / {item.ferricDipPct}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-sans">عزل بركاني: </span>
                      <span className="text-emerald-300 font-bold">{item.volcanicRejectionPct}%</span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">{item.physicalReasonAr}</p>

                  <div className="pt-2 border-t border-[#182334] flex items-start gap-1.5 text-[11px] text-slate-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-sky-300">الفحص الميداني الحاسم: </strong>
                      {item.recommendedFieldTestAr}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive 6-Band OSP + FCLS + SAM Volcanic Matrix Filtering Studio */}
      <SpectralUnmixingStudio
        bands={analysis.siteSpectralBands}
        locationLabel={report.locationName}
        metallicTargets={analysis.classifiedTargets.map((c) => c.target)}
        onInspectTargetIn3D={onInspectTargetIn3D}
      />

      {/* Honest Scientific Caveat */}
      <div className="bg-[#0B111A] border border-[#1E2A3C] rounded p-3 flex items-start gap-2.5 text-[11px] text-slate-400">
        <ShieldAlert className="w-4 h-4 text-yellow-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          ملاحظة فيزيائية دقيقة: الأقمار الصناعية تعطي مؤشراً احتمالياً للفصل بين التمعدن الصخري
          العريض والشذوذ الموضعي المحدود، لكن القطع النهائي بين الفلزات الطبيعية الموصلة (مثل
          الرمال السوداء وأكاسيد الحديد والتربة الطينية المشبعة) وبين جسم معدني حقيقي مصنّع يتطلب
          ميدانياً قياس انزياح الطور الكهرومغناطيسي (PI/VLF Discrimination) أو ثنائي القطب المغناطيسي.
        </p>
      </div>
    </section>
  );
}
