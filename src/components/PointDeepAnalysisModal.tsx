import { ownerFetch } from '../firebase';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  Compass,
  Crosshair,
  FileText,
  Flame,
  Gem,
  Image as ImageIcon,
  Layers,
  Loader2,
  Magnet,
  MapPin,
  Maximize2,
  Minimize2,
  Printer,
  Radar,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  buildPointDeepAnalysis,
  DEFAULT_FIELD_INSTRUMENT_INPUTS,
  drawPointMicroSectionCanvas,
  exportPointDeepAnalysisPng,
  FIELD_SIGNAL_PRESETS,
  type ServerMicroTelemetryPayload,
} from '../utils/pointDeepAnalysis';
import {
  computeBodyVsHaloAnalysis,
  formatVolDisplay,
  resolveTargetMorphology,
} from '../utils/targetShapes';
import type { CalibrationConfig } from '../utils/precisionSuite';
import type {
  FieldInstrumentInputs,
  MagneticAnomalyData,
  PointAnalysisSubject,
  ProjectedMapPoint,
  SiteAnalysisReport,
  SubsurfaceTarget,
  ThermalInfraredAnomalyData,
} from '../types/geo';

type ReportViewTab = 'full' | 'cavity_halo' | 'materials_ceramic' | 'field_matcher';

interface PointDeepAnalysisModalProps {
  subject: PointAnalysisSubject;
  report: SiteAnalysisReport | null;
  thermalData: ThermalInfraredAnomalyData | null;
  magneticData: MagneticAnomalyData | null;
  calibration?: CalibrationConfig;
  onClose: () => void;
  onInspectIn3D?: (target: SubsurfaceTarget) => void;
  onProjectPointToMap?: (pt: ProjectedMapPoint) => void;
}

export function PointDeepAnalysisModal({
  subject,
  report,
  thermalData,
  magneticData,
  calibration,
  onClose,
  onInspectIn3D,
  onProjectPointToMap,
}: PointDeepAnalysisModalProps) {
  const [activeTab, setActiveTab] = useState<ReportViewTab>('full');
  const [isFullscreen, setIsFullscreen] = useState(true);
  const [fieldInputs, setFieldInputs] = useState<FieldInstrumentInputs>(
    DEFAULT_FIELD_INSTRUMENT_INPUTS
  );
  const [serverMicro, setServerMicro] = useState<ServerMicroTelemetryPayload | null>(null);
  const [loadingMicro, setLoadingMicro] = useState(true);
  const [exportingPng, setExportingPng] = useState(false);
  const [projectedNotice, setProjectedNotice] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Fetch tight 15m micro-window telemetry from backend
  useEffect(() => {
    let cancelled = false;
    setLoadingMicro(true);
    setServerMicro(null);
    const load = async () => {
      try {
        const res = await ownerFetch('/api/point-deep-analysis', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: subject.coordinates.lat,
            lng: subject.coordinates.lng,
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as ServerMicroTelemetryPayload;
        if (!cancelled) setServerMicro(json);
      } catch {
        // Fallback smoothly to report DEM & moisture
      } finally {
        if (!cancelled) setLoadingMicro(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [subject.coordinates.lat, subject.coordinates.lng]);

  // Close on Escape
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const analysis = useMemo(
    () =>
      buildPointDeepAnalysis({
        subject,
        report,
        thermalData,
        magneticData,
        calibration,
        fieldInputs,
        serverMicro,
      }),
    [subject, report, thermalData, magneticData, calibration, fieldInputs, serverMicro]
  );

  const showCavityAndHalo = activeTab === 'full' || activeTab === 'cavity_halo';
  const showMaterialsAndCeramic = activeTab === 'full' || activeTab === 'materials_ceramic';
  const showFieldMatcher = activeTab === 'full' || activeTab === 'field_matcher';

  useEffect(() => {
    if (!showCavityAndHalo || !canvasRef.current) return;
    drawPointMicroSectionCanvas(canvasRef.current, analysis);
  }, [showCavityAndHalo, analysis]);

  const topMaterial = analysis.materialSpectrum[0];
  const cb = analysis.ceramicBoneDiagnostic;

  const { pointMorph, bodyVsHalo } = useMemo(() => {
    const baseTarget: SubsurfaceTarget = subject.rawTarget ?? {
      id: subject.id,
      label: subject.label,
      type: subject.targetType ?? 'void',
      offsetX: 0,
      offsetZ: 0,
      lat: subject.coordinates.lat,
      lng: subject.coordinates.lng,
      depthMeters: analysis.subject.depthMeters,
      heightMeters:
        subject.heightMeters ?? Math.max(0.8, Math.min(2.6, analysis.subject.depthMeters * 0.35)),
      radiusMeters: subject.radiusMeters ?? 1.8,
      confidencePct: subject.confidencePct ?? 72,
      materialOrSignature: subject.materialOrSignature ?? topMaterial?.nameAr ?? '',
      description: subject.description ?? '',
      shapeKind: subject.shapeKind,
    };
    const morph = resolveTargetMorphology(baseTarget);
    const bvh = computeBodyVsHaloAnalysis(
      baseTarget,
      {
        shapeKind: morph.shapeKind,
        lengthM: morph.lengthM,
        widthM: morph.widthM,
        heightM: morph.heightM,
        estimatedVolumeM3: morph.estimatedVolumeM3,
      },
      report?.moisture?.deepMoisturePct
    );
    return { pointMorph: morph, bodyVsHalo: bvh };
  }, [
    subject,
    analysis.subject.depthMeters,
    topMaterial?.nameAr,
    report?.moisture?.deepMoisturePct,
  ]);

  const handleExportPng = async () => {
    setExportingPng(true);
    try {
      await exportPointDeepAnalysisPng(analysis, fieldInputs);
    } finally {
      setExportingPng(false);
    }
  };

  const handleProjectThisPoint = () => {
    if (!onProjectPointToMap) return;
    onProjectPointToMap({
      id: `deep-pt-${subject.id}-${Date.now()}`,
      label: `${subject.label} (${topMaterial?.shortNameAr ?? 'فحص معمّق'})`,
      lat: subject.coordinates.lat,
      lng: subject.coordinates.lng,
      elevationM: analysis.telemetry.microElevationM,
      depthMeters: analysis.subject.depthMeters,
      stratumName: analysis.telemetry.hostLithologyAr,
      kind: 'probe',
      shapeKind: subject.shapeKind,
    });
    setProjectedNotice(true);
    window.setTimeout(() => setProjectedNotice(false), 2600);
  };

  const jumpToSection = (sectionId: string) => {
    if (activeTab !== 'full') {
      setActiveTab('full');
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      dir="rtl"
      className={
        isFullscreen
          ? 'fixed inset-0 z-[2000] bg-[#060A11] flex flex-col overflow-hidden'
          : 'fixed inset-0 z-[2000] bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 md:p-5'
      }
      onClick={isFullscreen ? undefined : onClose}
    >
      <div
        className={
          isFullscreen
            ? 'w-full h-full bg-[#060A11] flex flex-col overflow-hidden'
            : 'w-full max-w-[1440px] h-[94vh] bg-[#060A11] border border-[#24344B] rounded-lg flex flex-col overflow-hidden shadow-2xl'
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slim Sticky Single-Row Top Command Bar (Leaves >92% viewport unobstructed!) */}
        <header className="px-4 md:px-6 py-2.5 bg-[#0C121D] border-b border-[#1E2A3C] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#141E2E] hover:bg-[#1E2E47] border border-[#26364F] text-slate-200 text-xs font-semibold transition-colors shrink-0 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة للخريطة</span>
            </button>

            <div className="min-w-0 hidden sm:block">
              <div className="text-sm font-bold text-slate-100 truncate max-w-[260px] md:max-w-[360px]">
                {subject.label}
              </div>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums" dir="ltr">
                {subject.coordinates.lat.toFixed(6)}°N, {subject.coordinates.lng.toFixed(6)}°E
              </div>
            </div>
          </div>

          {/* Clean View Switcher */}
          <nav className="flex items-center gap-1 bg-[#070B12] border border-[#1E2A3C] rounded p-0.5 overflow-x-auto max-w-full">
            {(
              [
                { id: 'full', label: 'التقرير الكامل' },
                { id: 'cavity_halo', label: 'الفراغ والهالة' },
                { id: 'materials_ceramic', label: 'المعادن والفخار والعظام' },
                { id: 'field_matcher', label: 'مطابقة الجهاز الميداني' },
              ] as { id: ReportViewTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-[#141E2E]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {/* Compact Action Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={exportingPng}
              onClick={() => void handleExportPng()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
              title="تصدير بطاقة النقطة عالية الدقة PNG"
            >
              {exportingPng ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">تصدير PNG</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded bg-[#141E2E] hover:bg-[#1E2E47] text-slate-200 border border-[#26364F] transition-colors cursor-pointer"
              title="طباعة أو حفظ التقرير بصيغة PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">طباعة PDF</span>
            </button>

            {onProjectPointToMap && (
              <button
                type="button"
                onClick={handleProjectThisPoint}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded bg-[#141E2E] hover:bg-[#1E2E47] text-sky-300 border border-[#26364F] transition-colors cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">
                  {projectedNotice ? 'تم التثبيت' : 'تثبيت على الخريطة'}
                </span>
              </button>
            )}

            {subject.rawTarget && onInspectIn3D && (
              <button
                type="button"
                onClick={() => {
                  onInspectIn3D(subject.rawTarget!);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded bg-[#141E2E] hover:bg-[#1E2E47] text-amber-300 border border-[#26364F] transition-colors cursor-pointer"
              >
                <Box className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">عرض 3D</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? 'تصغير إلى نافذة' : 'ملء الشاشة بالكامل'}
              className="p-1.5 rounded bg-[#141E2E] hover:bg-[#1E2E47] text-slate-300 border border-[#26364F] transition-colors cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="p-1.5 rounded bg-[#141E2E] hover:bg-rose-950/60 hover:border-rose-500/50 text-slate-300 border border-[#26364F] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* ONE Unified Spacious Full-Page Scrollable Dossier */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto scroll-smooth"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8">
            {/* ============================================================== */}
            {/* EXECUTIVE SCIENTIFIC DOSSIER HEADER + KPI SUMMARY STRIP        */}
            {/* ============================================================== */}
            <section className="bg-[#0C121D] border border-[#1E2A3C] rounded-lg p-5 md:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="text-amber-400 font-bold">
                      ملف التحليل الجيوفيزيائي والأثري المعمّق للنقطة
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-200">{analysis.cavityAssessment.chamberStructureAr}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-300">الصخر المضيف: {analysis.telemetry.hostLithologyAr}</span>
                    {loadingMicro && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-sky-400">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          تحديث قياس 15م...
                        </span>
                      </>
                    )}
                  </div>
                  <h1 className="text-xl md:text-2xl font-bold text-slate-50 leading-snug">
                    {subject.label}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-400 font-mono tabular-nums">
                    <span dir="ltr">
                      WGS-84: {subject.coordinates.lat.toFixed(6)}°N, {subject.coordinates.lng.toFixed(6)}°E
                    </span>
                    <span>الارتفاع: {analysis.telemetry.microElevationM} م</span>
                    <span>رطوبة التربة: {analysis.telemetry.deepMoisturePct}%</span>
                    <span>عزل التربة: εr = {analysis.telemetry.dielectricEpsilonR}</span>
                  </div>
                </div>

                {/* Quick Jump Navigation for Full Report Mode */}
                {activeTab === 'full' && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {[
                      { id: 'sec-cavity', label: '01 الفراغ والمقطع' },
                      { id: 'sec-halo', label: '02 الجسم والهالة' },
                      { id: 'sec-pottery-bones', label: '03 الفخار والعظام' },
                      { id: 'sec-materials', label: '04 طيف 9 مواد' },
                      { id: 'sec-field-matcher', label: '05 مطابقة الجهاز' },
                    ].map((link) => (
                      <button
                        key={link.id}
                        type="button"
                        onClick={() => jumpToSection(link.id)}
                        className="px-2.5 py-1 rounded bg-[#080C12] hover:bg-[#162133] border border-[#1E2A3C] hover:border-amber-500/45 text-slate-300 hover:text-amber-200 transition-colors cursor-pointer"
                      >
                        {link.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Spacious 6-Metric Executive KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3">
                  <div className="text-xs text-slate-400">العمق المعايَر</div>
                  <div className="text-lg font-mono font-bold text-amber-400 tabular-nums mt-1">
                    -{analysis.subject.depthMeters} م
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                    الأبعاد: {pointMorph.lengthM}×{pointMorph.widthM} م
                  </div>
                </div>

                <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3">
                  <div className="text-xs text-slate-400">الجسم مقابل الهالة</div>
                  <div className="text-lg font-mono font-bold text-sky-300 tabular-nums mt-1">
                    {bodyVsHalo.coreSharePct}% / {bodyVsHalo.haloSharePct}%
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                    تضخيم ×{bodyVsHalo.haloExpansionRatio} (+{bodyVsHalo.haloThicknessM}م)
                  </div>
                </div>

                <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3">
                  <div className="text-xs text-slate-400">احتمال معادن داخل النقطة</div>
                  <div className="text-lg font-mono font-bold text-yellow-300 tabular-nums mt-1">
                    {analysis.cavityAssessment.interiorMetalLikelihoodPct}%
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {fieldInputs.enabled ? 'مدموج ميدانياً' : 'سياق مداري/موضعي'}
                  </div>
                </div>

                <div className="bg-[#080C12] border border-[#E07A5F]/35 rounded-md p-3">
                  <div className="text-xs text-slate-400">احتمال فخار محروق</div>
                  <div className="text-lg font-mono font-bold text-[#F29C7E] tabular-nums mt-1">
                    {cb.potteryLikelihoodPct}%
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                    مغنطة حرارية TRM
                  </div>
                </div>

                <div className="bg-[#080C12] border border-stone-500/35 rounded-md p-3">
                  <div className="text-xs text-slate-400">احتمال عظام ورفات</div>
                  <div className="text-lg font-mono font-bold text-stone-200 tabular-nums mt-1">
                    {cb.boneLikelihoodPct}%
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                    جودة الحفظ {cb.bonePreservationPct}%
                  </div>
                </div>

                <div className="bg-[#080C12] border border-amber-500/35 rounded-md p-3">
                  <div className="text-xs text-slate-400">المرشح الأعلى تصنيفاً</div>
                  <div
                    className="text-base font-bold truncate mt-1"
                    style={{ color: topMaterial?.colorHex ?? '#FACC15' }}
                  >
                    {topMaterial?.shortNameAr ?? '—'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-300 tabular-nums mt-0.5">
                    تطابق {topMaterial?.combinedScorePct ?? 0}%
                  </div>
                </div>
              </div>
            </section>

            {/* ============================================================== */}
            {/* CHAPTER 01 & 02: CAVITY MICRO-SCAN + BODY VS HALO SEPARATION   */}
            {/* ============================================================== */}
            {showCavityAndHalo && (
              <div className="space-y-8">
                {/* Chapter 01: Cavity Interior Screening & Vertical Micro-Section */}
                <section id="sec-cavity" className="space-y-5 scroll-mt-6">
                  <div className="flex items-center gap-3 border-b border-[#1E2A3C] pb-3">
                    <span className="font-mono text-xs font-bold text-amber-400">01</span>
                    <h2 className="text-lg font-bold text-slate-100">
                      التشخيص المجهري والمقطع العمودي للنقطة (±6 م)
                    </h2>
                  </div>

                  {/* Direct Diagnostic Explanation */}
                  <div className="bg-[#0C121D] border border-amber-500/35 rounded-lg p-5 space-y-3">
                    <div className="flex items-center gap-2 text-sm md:text-base font-bold text-amber-300">
                      <Crosshair className="w-4 h-4 shrink-0" />
                      <span>
                        {analysis.cavityAssessment.isCavityOrTomb
                          ? 'تشخيص محتوى المدفن/الفراغ: لماذا لم تظهر إشارة معدنية واضحة في المسح العام؟'
                          : 'التشخيص المجهري المركز للنقطة المختارة'}
                      </span>
                    </div>
                    <p className="text-sm text-slate-200 leading-7">
                      {analysis.cavityAssessment.whyWideScanMissedMetalAr}
                    </p>
                    <div className="pt-3 border-t border-[#1E2A3C] grid grid-cols-1 md:grid-cols-2 gap-3 text-xs md:text-sm text-slate-300">
                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                        <span className="text-slate-400 block text-xs mb-0.5">الخلاصة الموضعية:</span>
                        <strong className="text-amber-200">
                          {analysis.cavityAssessment.cavityVerdictAr}
                        </strong>
                      </div>
                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                        <span className="text-slate-400 block text-xs mb-0.5">حالة السلامة والنبش:</span>
                        <strong className="text-sky-300">
                          {analysis.cavityAssessment.disturbanceRiskAr}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* 2-Column Split: Vertical Cross-Section Canvas + Interior Micro-Zones */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
                    <div className="xl:col-span-7 bg-[#0C121D] border border-[#1E2A3C] rounded-lg p-5 flex flex-col justify-between gap-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm md:text-base font-bold text-slate-100">
                          المقطع العمودي المجهري لطبقات النقطة (±6 م)
                        </h3>
                        <span className="text-xs font-mono text-slate-400 tabular-nums">
                          اختراق VLF ~{analysis.telemetry.emSkinDepthM} م · GPR ~{analysis.telemetry.gprMaxDepthM} م
                        </span>
                      </div>
                      <div className="w-full overflow-hidden rounded border border-[#1E2A3C] bg-[#070B11]">
                        <canvas
                          ref={canvasRef}
                          width={760}
                          height={390}
                          className="w-full h-auto block"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-3 text-xs">
                        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                          <div className="text-slate-400">توهين الغطاء الصخري</div>
                          <div className="font-mono font-bold text-sky-300 text-base tabular-nums mt-1">
                            {analysis.cavityAssessment.overburdenAttenuationDb} dB
                          </div>
                        </div>
                        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                          <div className="text-slate-400">نسبة حجب فجوة الهواء</div>
                          <div className="font-mono font-bold text-orange-300 text-base tabular-nums mt-1">
                            {analysis.cavityAssessment.airGapShieldingPct}%
                          </div>
                        </div>
                        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                          <div className="text-slate-400">أدنى كتلة يرصدها القمر</div>
                          <div className="font-mono font-bold text-rose-300 text-base tabular-nums mt-1">
                            &gt; {analysis.cavityAssessment.satelliteMinDetectableMassKg} كغ
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right: Interior Micro-Zones to Probe */}
                    <div className="xl:col-span-5 bg-[#0C121D] border border-[#1E2A3C] rounded-lg p-5 flex flex-col gap-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm md:text-base font-bold text-slate-100">
                          {analysis.cavityAssessment.isCavityOrTomb
                            ? 'النطاقات الدقيقة المرشّحة داخل المدفن'
                            : 'النطاقات الميكروية المركّزة في النقطة'}
                        </h3>
                        <span className="text-xs font-mono text-amber-300 tabular-nums">
                          {analysis.cavityAssessment.microZones.length} نطاقات فحص
                        </span>
                      </div>

                      <div className="space-y-3 flex-1">
                        {analysis.cavityAssessment.microZones.map((zone) => (
                          <div
                            key={zone.id}
                            className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3.5 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold text-slate-100">
                                {zone.zoneNameAr}
                              </span>
                              <span className="text-sm font-mono font-bold text-yellow-300 tabular-nums">
                                {zone.residualMetalLikelihoodPct}%
                              </span>
                            </div>
                            <div className="text-xs font-mono text-slate-400 tabular-nums">
                              العمق: -{zone.relativeDepthM} م · الموقع: {zone.horizontalOffsetLabelAr}
                            </div>
                            <div className="h-2 bg-[#152033] rounded-sm overflow-hidden">
                              <div
                                className="h-full bg-amber-400"
                                style={{ width: `${zone.residualMetalLikelihoodPct}%` }}
                              />
                            </div>
                            <p className="text-xs text-slate-300 leading-relaxed">
                              {zone.dominantSignalNoteAr}
                            </p>
                            <p className="text-xs text-amber-200/90 leading-relaxed">
                              المحتوى المحتمل: {zone.probableContentsAr}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>

                {/* Chapter 02: Core Body Volume vs. Surrounding Halo Volume Separation */}
                <section id="sec-halo" className="space-y-4 scroll-mt-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2A3C] pb-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-bold text-sky-400">02</span>
                      <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                        <Layers className="w-5 h-5 text-sky-400 shrink-0" />
                        <span>فصل حجم الجسم الفعلي عن حجم الهالة المحيطة به (Body vs. Halo)</span>
                      </h2>
                    </div>
                    <span className="text-sm font-mono font-bold text-amber-300 tabular-nums">
                      معامل التضخيم الظاهري للهالة: ×{bodyVsHalo.haloExpansionRatio}
                    </span>
                  </div>

                  <div className="bg-[#0C121D] border border-sky-500/35 rounded-lg p-5">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                      {/* Concentric Visual Schematic */}
                      <div className="lg:col-span-4 bg-[#080C12] border border-[#1E2A3C] rounded-md p-4 flex flex-col items-center justify-center">
                        <svg viewBox="0 0 240 138" className="w-full max-w-[280px] h-auto">
                          <rect
                            x="16"
                            y="20"
                            width="208"
                            height="92"
                            rx="14"
                            fill="rgba(56,189,248,0.12)"
                            stroke="#38BDF8"
                            strokeWidth="1.8"
                            strokeDasharray="6 3"
                          />
                          <rect
                            x="64"
                            y="42"
                            width="112"
                            height="48"
                            rx="6"
                            fill="rgba(245,158,11,0.28)"
                            stroke="#F59E0B"
                            strokeWidth="2.2"
                          />
                          <text x="120" y="63" textAnchor="middle" fill="#FDE68A" fontSize="11" fontWeight="700">
                            الجسم الفعلي ({bodyVsHalo.coreSharePct}%)
                          </text>
                          <text x="120" y="79" textAnchor="middle" fill="#E2E8F0" fontSize="10" fontFamily="monospace">
                            {bodyVsHalo.coreLengthM}×{bodyVsHalo.coreWidthM}×{bodyVsHalo.coreHeightM} م
                          </text>
                          <text x="120" y="13" textAnchor="middle" fill="#7DD3FC" fontSize="9.5" fontFamily="monospace">
                            البصمة الكلية مع الهالة: {bodyVsHalo.haloTotalLengthM}×{bodyVsHalo.haloTotalWidthM}×{bodyVsHalo.haloTotalHeightM} م
                          </text>
                          <text x="120" y="128" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">
                            سماكة قشرة الهالة حول كل جهة: +{bodyVsHalo.haloThicknessM} م
                          </text>
                        </svg>
                      </div>

                      {/* 4 Exact Calculator-Verifiable KPIs & Formula */}
                      <div className="lg:col-span-8 space-y-3.5">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="bg-[#080C12] border border-amber-500/35 rounded-md p-3">
                            <div className="text-xs text-slate-400">حجم الجسم الفعلي</div>
                            <div className="font-mono font-bold text-amber-300 text-base tabular-nums mt-1">
                              {formatVolDisplay(bodyVsHalo.coreVolumeM3)}
                            </div>
                          </div>
                          <div className="bg-[#080C12] border border-sky-500/35 rounded-md p-3">
                            <div className="text-xs text-slate-400">حجم الهالة الصافية</div>
                            <div className="font-mono font-bold text-sky-300 text-base tabular-nums mt-1">
                              {formatVolDisplay(bodyVsHalo.pureHaloVolumeM3)}
                            </div>
                          </div>
                          <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3">
                            <div className="text-xs text-slate-400">الحجم الظاهري الكلي</div>
                            <div className="font-mono font-bold text-slate-100 text-base tabular-nums mt-1">
                              {formatVolDisplay(bodyVsHalo.totalEncompassingVolumeM3)}
                            </div>
                          </div>
                          <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3">
                            <div className="text-xs text-slate-400">سماكة قشرة الهالة</div>
                            <div className="font-mono font-bold text-emerald-300 text-base tabular-nums mt-1">
                              +{bodyVsHalo.haloThicknessM} م
                            </div>
                          </div>
                        </div>

                        <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3.5 space-y-2">
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                            <span className="text-amber-300 font-bold">
                              حصة الجسم الحقيقي: {bodyVsHalo.coreSharePct}%
                            </span>
                            <span className="text-sky-300 font-bold">
                              حصة الهالة المحيطة: {bodyVsHalo.haloSharePct}%
                            </span>
                          </div>
                          <div className="h-3 bg-[#152033] rounded-sm overflow-hidden flex">
                            <div
                              className="h-full bg-amber-400"
                              style={{ width: `${bodyVsHalo.coreSharePct}%` }}
                            />
                            <div
                              className="h-full bg-sky-400"
                              style={{ width: `${bodyVsHalo.haloSharePct}%` }}
                            />
                          </div>
                          <div className="text-xs font-mono text-sky-200 leading-relaxed">
                            {bodyVsHalo.subtractionFormulaAr}
                          </div>
                          <div className="text-xs text-slate-400 leading-relaxed">
                            <span className="text-slate-200 font-semibold">معادلة حساب حجم الجسم:</span>{' '}
                            {pointMorph.volumeFormulaAr}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3 text-slate-300 leading-relaxed">
                            <span className="text-sky-300 font-bold block mb-1">
                              طبيعة الهالة الفيزيائية:
                            </span>
                            {bodyVsHalo.haloKindAr}
                          </div>
                          <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3 text-slate-300 leading-relaxed">
                            <span className="text-amber-300 font-bold block mb-1">
                              توجيه التحقق الميداني:
                            </span>
                            {bodyVsHalo.fieldPinpointAdviceAr}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* ============================================================== */}
            {/* CHAPTER 03 & 04: POTTERY & BONES + 9-CLASS MATERIAL SPECTRUM   */}
            {/* ============================================================== */}
            {showMaterialsAndCeramic && (
              <div className="space-y-8">
                {/* Chapter 03: Dedicated Fired Pottery (TRM) & Skeletal Bones (Osteology/Phosphate) Study */}
                <section id="sec-pottery-bones" className="space-y-5 scroll-mt-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2A3C] pb-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-bold text-[#F29C7E]">03</span>
                      <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                        <Flame className="w-5 h-5 text-[#E07A5F] shrink-0" />
                        <span>دراسة وجود الفخار المحروق (TRM) والعظام والرفات الأثرية</span>
                      </h2>
                    </div>
                    <span className="text-xs font-mono text-slate-400">
                      مغنطة حرارية TRM · حفظ عظمي حسب pH التربة · فوسفات P₂O₅
                    </span>
                  </div>

                  {/* Two Spacious Side-by-Side Diagnostic Cards: Pottery & Bones */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                    {/* Fired Pottery Card */}
                    <div className="bg-[#0C121D] border border-[#E07A5F]/40 rounded-lg p-5 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-[#F29C7E]">
                              الفخار الأثري المحروق (Ceramics / Terracotta)
                            </h3>
                            <div className="text-xs font-mono text-slate-400 mt-0.5">
                              Al₂Si₂O₅ + Fe₂O₃ · المغنطة الحرارية المتبقية (TRM)
                            </div>
                          </div>
                          <div className="text-left shrink-0">
                            <div className="text-2xl font-mono font-bold text-[#F29C7E] tabular-nums">
                              {cb.potteryLikelihoodPct}%
                            </div>
                            <div className="text-[11px] text-slate-400">احتمال التواجد</div>
                          </div>
                        </div>

                        <div className="h-2.5 bg-[#152033] rounded-sm overflow-hidden">
                          <div
                            className="h-full bg-[#E07A5F]"
                            style={{ width: `${cb.potteryLikelihoodPct}%` }}
                          />
                        </div>

                        <p className="text-sm text-slate-200 leading-relaxed">
                          {cb.potteryContextVerdictAr}
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                            <span className="text-slate-400 block mb-0.5">
                              البصمة المغناطيسية (TRM):
                            </span>
                            <span className="text-[#F29C7E] font-medium leading-relaxed">
                              {cb.potteryTrmRangeNt}
                            </span>
                          </div>
                          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                            <span className="text-slate-400 block mb-0.5">
                              ثابت العزل الكهربائي (GPR):
                            </span>
                            <span className="font-mono text-sky-300 font-semibold">
                              εr = {cb.potteryDielectricEr}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 text-xs">
                        <span className="text-slate-400 font-semibold block mb-1">
                          الأنماط الفخارية المرجّحة في هذا السياق:
                        </span>
                        <div className="text-slate-200 leading-relaxed">
                          {cb.probablePotteryTypesAr.join(' · ')}
                        </div>
                      </div>
                    </div>

                    {/* Ancient Skeletal Bones Card */}
                    <div className="bg-[#0C121D] border border-stone-400/35 rounded-lg p-5 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-stone-100">
                              العظام والرفات الأثرية (Osteology & Phosphate)
                            </h3>
                            <div className="text-xs font-mono text-slate-400 mt-0.5">
                              Ca₁₀(PO₄)₆(OH)₂ · هيدروكسي أباتيت الكالسيوم
                            </div>
                          </div>
                          <div className="text-left shrink-0">
                            <div className="text-2xl font-mono font-bold text-stone-100 tabular-nums">
                              {cb.boneLikelihoodPct}%
                            </div>
                            <div className="text-[11px] text-slate-400">احتمال الرفات</div>
                          </div>
                        </div>

                        <div className="h-2.5 bg-[#152033] rounded-sm overflow-hidden">
                          <div
                            className="h-full bg-stone-300"
                            style={{ width: `${cb.boneLikelihoodPct}%` }}
                          />
                        </div>

                        <p className="text-sm text-slate-200 leading-relaxed">
                          {cb.boneContextVerdictAr}
                        </p>

                        {/* Soil Preservation Chemistry Gauge */}
                        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">مؤشر حفظ العظام في تربة هذا الموقع:</span>
                            <span className="font-mono font-bold text-emerald-300 tabular-nums">
                              {cb.bonePreservationPct}%
                            </span>
                          </div>
                          <div className="h-2 bg-[#152033] rounded-sm overflow-hidden">
                            <div
                              className="h-full bg-emerald-400"
                              style={{ width: `${cb.bonePreservationPct}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-0.5">
                            <span className="text-slate-200 font-medium">
                              {cb.bonePreservationClassAr}
                            </span>
                            <span className="font-mono text-sky-300">
                              {cb.estimatedSoilPhLabel}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 text-xs text-slate-300 leading-relaxed">
                        <span className="text-amber-300 font-semibold block mb-1">
                          مؤشر فوسفات التربة (Soil Phosphate P₂O₅):
                        </span>
                        {cb.phosphateEnrichmentVerdictAr}
                      </div>
                    </div>
                  </div>

                  {/* Clean Scientific Comparison Matrix: Pottery vs Bones */}
                  <div className="bg-[#0C121D] border border-[#1E2A3C] rounded-lg p-5 space-y-3">
                    <h3 className="text-sm md:text-base font-bold text-slate-100">
                      الجدول الفيزيائي المقارن: كيف تميّز الفخار المحروق عن العظام ميدانياً؟
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-xs md:text-sm">
                        <thead>
                          <tr className="border-b border-[#223044] text-slate-400">
                            <th className="py-2.5 pl-3 font-semibold w-44">معيار القياس</th>
                            <th className="py-2.5 px-3 font-semibold text-[#F29C7E]">
                              الفخار الأثري المحروق (Pottery)
                            </th>
                            <th className="py-2.5 pr-3 font-semibold text-stone-200">
                              العظام والرفات الأثرية (Bones)
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1A2434] text-slate-200">
                          {cb.comparisonMatrixAr.map((row) => (
                            <tr key={row.criterionAr}>
                              <td className="py-3 pl-3 font-bold text-slate-100 align-top">
                                {row.criterionAr}
                              </td>
                              <td className="py-3 px-3 leading-relaxed align-top">
                                {row.potteryAr}
                              </td>
                              <td className="py-3 pr-3 leading-relaxed text-slate-300 align-top">
                                {row.bonesAr}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed pt-2 border-t border-[#1E2A3C]">
                      {cb.scientificRealityNoteAr}
                    </p>
                  </div>
                </section>

                {/* Chapter 04: Complete 9-Class Material Discrimination Spectrum */}
                <section id="sec-materials" className="space-y-5 scroll-mt-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2A3C] pb-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-bold text-amber-400">04</span>
                      <div>
                        <h2 className="text-lg font-bold text-slate-100">
                          مصفوفة التمييز الفيزيائي الشاملة (9 فئات: المعادن · الأحجار · الفخار · العظام)
                        </h2>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {fieldInputs.enabled
                            ? 'الترتيب مدموج مع قراءات جهازك الميداني (VLF / PI / الماغنتوميتر / GPR) — دقة تمييز عالية'
                            : 'الترتيب حالياً يعتمد على المعطيات المدارية والبيئة الصخرية والسياق الأثري؛ يمكنك إدخال قراءة جهازك الميداني أدناه للفرز القاطع.'}
                        </p>
                      </div>
                    </div>
                    {activeTab !== 'full' && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('field_matcher')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[#162032] hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/40 transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>مطابقة الجهاز الميداني</span>
                      </button>
                    )}
                  </div>

                  {/* Spacious 2-Column Material Cards on wide screens (or 1-col on small screens) */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    {analysis.materialSpectrum.map((mat, idx) => (
                      <div
                        key={mat.id}
                        className={`rounded-lg border p-4 transition-colors ${
                          idx === 0
                            ? 'bg-[#111A29] border-amber-500/55 xl:col-span-2'
                            : 'bg-[#0C121D] border-[#1E2A3C]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              0{idx + 1}.
                            </span>
                            <span
                              className="text-sm md:text-base font-bold"
                              style={{ color: mat.colorHex }}
                            >
                              {mat.nameAr}
                            </span>
                            <span className="text-xs font-mono text-slate-400" dir="ltr">
                              {mat.symbolOrFormula}
                            </span>
                            <span className="text-xs text-slate-500">· {mat.categoryAr}</span>
                          </div>

                          <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                            <span className="text-slate-400">
                              مداري {mat.satellitePriorPct}%
                            </span>
                            {mat.fieldMatchPct !== null && (
                              <span className="text-sky-300">
                                ميداني {mat.fieldMatchPct}%
                              </span>
                            )}
                            <span
                              className="text-lg font-bold"
                              style={{ color: mat.colorHex }}
                            >
                              {mat.combinedScorePct}%
                            </span>
                          </div>
                        </div>

                        <div className="h-2 bg-[#152033] rounded-sm overflow-hidden mb-3">
                          <div
                            className="h-full transition-all duration-300"
                            style={{
                              width: `${mat.combinedScorePct}%`,
                              backgroundColor: mat.colorHex,
                            }}
                          />
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-300 pb-2.5 border-b border-[#1A2436]">
                          <div>
                            <span className="text-slate-500 block text-[11px]">التوصيل الكهربائي</span>
                            <span className="font-mono">{mat.electricalConductivityMsM}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[11px]">نطاق VLF ID</span>
                            <span className="font-mono text-amber-200">{mat.vlfIdRangeLabel}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[11px]">تلاشي النبضة PI</span>
                            <span className="font-mono text-sky-300">{mat.piDecayRangeLabel}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[11px]">الكثافة</span>
                            <span className="font-mono">{mat.densityGcm3}</span>
                          </div>
                        </div>

                        <div className="pt-2.5 space-y-1.5 text-xs md:text-[13px] leading-relaxed">
                          <div className="text-slate-200">
                            <span className="text-slate-400 font-semibold">الاستجابة المغناطيسية: </span>
                            {mat.magneticResponseAr}
                          </div>
                          <div className="text-slate-200">
                            <span className="text-slate-400 font-semibold">قاعدة التمييز الحقلية: </span>
                            {mat.fieldDiscriminationRuleAr}
                          </div>
                          <div className="text-xs text-slate-400">
                            <span className="text-slate-500 font-semibold">النماذج الشائعة: </span>
                            {mat.probableVarietiesAr.join(' · ')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Dedicated 2-Column Split: Ancient vs Modern Iron + Gemstones */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                    {/* Ancient Iron vs Modern Iron */}
                    <div className="bg-[#0C121D] border border-[#1E2A3C] rounded-lg p-5 space-y-4">
                      <h3 className="text-sm md:text-base font-bold text-slate-100 flex items-center gap-2">
                        <Magnet className="w-4 h-4 text-orange-400" />
                        <span>التمييز الفيزيائي: الحديد القديم (الأثري) مقابل الحديد الحديث</span>
                      </h3>

                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                          <span className="text-orange-400 font-bold">
                            حديد قديم متأكسد: {analysis.ironAgeDiagnostic.ancientIronProbabilityPct}%
                          </span>
                          <span className="text-slate-300 font-bold">
                            حديد حديث/خردة: {analysis.ironAgeDiagnostic.modernIronProbabilityPct}%
                          </span>
                        </div>
                        <div className="h-2.5 bg-[#152033] rounded-sm overflow-hidden flex">
                          <div
                            className="bg-orange-500 h-full"
                            style={{ width: `${analysis.ironAgeDiagnostic.ancientIronProbabilityPct}%` }}
                          />
                          <div
                            className="bg-slate-400 h-full"
                            style={{ width: `${analysis.ironAgeDiagnostic.modernIronProbabilityPct}%` }}
                          />
                        </div>
                        <div className="text-xs text-slate-400">
                          سماكة هالة الصدأ المتوقعة:{' '}
                          <span className="text-slate-200">
                            {analysis.ironAgeDiagnostic.rustHaloThicknessMmEst}
                          </span>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                          <thead>
                            <tr className="border-b border-[#223044] text-slate-400">
                              <th className="py-2 pl-2 font-semibold">المعيار</th>
                              <th className="py-2 px-2 font-semibold text-orange-300">حديد قديم متأكسد</th>
                              <th className="py-2 pr-2 font-semibold text-slate-300">حديد حديث / صلب</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1A2434] text-slate-200">
                            {analysis.ironAgeDiagnostic.keyDifferentiatorsAr.map((row) => (
                              <tr key={row.factorAr}>
                                <td className="py-2.5 pl-2 font-semibold text-slate-100">{row.factorAr}</td>
                                <td className="py-2.5 px-2 leading-relaxed">{row.ancientIronAr}</td>
                                <td className="py-2.5 pr-2 leading-relaxed text-slate-400">
                                  {row.modernIronAr}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Gemstones & Crystal Pockets */}
                    <div className="bg-[#0C121D] border border-[#1E2A3C] rounded-lg p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm md:text-base font-bold text-slate-100 flex items-center gap-2">
                          <Gem className="w-4 h-4 text-cyan-400" />
                          <span>تقييم الأحجار الكريمة والجيوب البلورية غير الفلزية</span>
                        </h3>
                        <span className="font-mono text-xs font-bold text-cyan-300 tabular-nums">
                          ملاءمة البيئة {analysis.gemstoneDiagnostic.hostSuitabilityPct}%
                        </span>
                      </div>

                      <div className="text-xs md:text-sm text-slate-300">
                        البيئة الحاضنة للنقطة:{' '}
                        <strong className="text-cyan-300">
                          {analysis.gemstoneDiagnostic.hostEnvironmentAr}
                        </strong>
                      </div>

                      <div className="space-y-2.5">
                        {analysis.gemstoneDiagnostic.probableGemstonesAr.map((gem) => (
                          <div
                            key={gem.nameAr}
                            className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs md:text-sm">
                              <span className="font-bold text-cyan-200">{gem.nameAr}</span>
                              <span className="font-mono text-slate-300 tabular-nums" dir="ltr">
                                εr {gem.dielectricEr} · {gem.matchPct}%
                              </span>
                            </div>
                            <div className="text-xs font-mono text-slate-500">{gem.formula}</div>
                            <p className="text-xs text-slate-300 leading-relaxed">
                              {gem.hostIndicatorAr}
                            </p>
                          </div>
                        ))}
                      </div>

                      <p className="text-xs text-slate-400 leading-relaxed border-t border-[#1E2A3C] pt-3">
                        {analysis.gemstoneDiagnostic.detectionRealityNoteAr}
                      </p>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* ============================================================== */}
            {/* CHAPTER 05: INTERACTIVE FIELD INSTRUMENT SIGNAL MATCHER        */}
            {/* ============================================================== */}
            {showFieldMatcher && (
              <section id="sec-field-matcher" className="space-y-5 scroll-mt-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2A3C] pb-3">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs font-bold text-emerald-400">05</span>
                    <div>
                      <h2 className="text-lg font-bold text-slate-100">
                        مطابقة قراءات الجهاز الميداني (VLF / PI / Gradiometer / GPR)
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        أدخل قراءة جهازك الميداني أو اختر نموذجاً مرجعياً (بما في ذلك الفخار المحروق والعظام) لتحديث التمييز الفوري.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setFieldInputs((prev) => ({ ...prev, enabled: !prev.enabled }))
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                        fieldInputs.enabled
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-[#162032] text-slate-200 border border-[#2A3B55] hover:bg-[#1E2E47]'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {fieldInputs.enabled
                          ? 'المطابقة الميدانية مفعّلة'
                          : 'تفعيل المطابقة الميدانية'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFieldInputs(DEFAULT_FIELD_INSTRUMENT_INPUTS)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141E2E] hover:bg-[#1E2B40] text-slate-300 border border-[#223044] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة ضبط</span>
                    </button>
                  </div>
                </div>

                <div className="bg-[#0C121D] border border-[#1E2A3C] rounded-lg p-5 space-y-5">
                  {/* Quick Signal Presets (including Pottery & Bones!) */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-300">
                      نماذج إشارات ميدانية مرجعية جاهزة للاختبار والمقارنة (9 نماذج):
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                      {FIELD_SIGNAL_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setFieldInputs(preset.inputs)}
                          className="px-3 py-2 text-right rounded-md bg-[#080C12] hover:bg-[#162032] border border-[#223044] hover:border-amber-500/50 transition-colors cursor-pointer"
                        >
                          <div className="text-xs font-bold text-slate-100">
                            {preset.labelAr}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                            {preset.subtitleAr}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sliders + Live Ranked Result Split */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
                    <div className="lg:col-span-7 space-y-4 bg-[#080C12] border border-[#1E2A3C] rounded-md p-4">
                      {/* VLF Target ID */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <label htmlFor="vlf-id" className="text-slate-200 font-medium">
                            رقم الهوية VLF Target ID (0 عازل/فخار/عظام/حجر ← 99 فضة)
                          </label>
                          <span className="font-mono font-bold text-amber-300 tabular-nums">
                            {fieldInputs.vlfTargetId}
                          </span>
                        </div>
                        <input
                          id="vlf-id"
                          type="range"
                          min={0}
                          max={99}
                          value={fieldInputs.vlfTargetId}
                          onChange={(e) =>
                            setFieldInputs((prev) => ({
                              ...prev,
                              enabled: true,
                              vlfTargetId: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-amber-400 cursor-pointer"
                        />
                        <div className="flex justify-between text-[10px] font-mono text-slate-500">
                          <span>0 فخار/عظام/حجر</span>
                          <span>15 حديد حديث</span>
                          <span>32 حديد قديم</span>
                          <span>54 ذهب</span>
                          <span>68 برونز</span>
                          <span>82 نحاس</span>
                          <span>94 فضة</span>
                        </div>
                      </div>

                      {/* Phase Angle */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <label htmlFor="phase-angle" className="text-slate-200 font-medium">
                            زاوية الطور الكهرومغناطيسي Phase Angle (-90° حديدي ← +90° نفيس)
                          </label>
                          <span className="font-mono font-bold text-sky-300 tabular-nums" dir="ltr">
                            {fieldInputs.phaseAngleDeg >= 0 ? '+' : ''}
                            {fieldInputs.phaseAngleDeg}°
                          </span>
                        </div>
                        <input
                          id="phase-angle"
                          type="range"
                          min={-90}
                          max={90}
                          value={fieldInputs.phaseAngleDeg}
                          onChange={(e) =>
                            setFieldInputs((prev) => ({
                              ...prev,
                              enabled: true,
                              phaseAngleDeg: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-sky-400 cursor-pointer"
                        />
                      </div>

                      {/* PI Decay Time */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <label htmlFor="pi-decay" className="text-slate-200 font-medium">
                            زمن تلاشي الحث النبضي PI Decay Constant (τ µs)
                          </label>
                          <span className="font-mono font-bold text-emerald-300 tabular-nums" dir="ltr">
                            {fieldInputs.piDecayUs} µs
                          </span>
                        </div>
                        <input
                          id="pi-decay"
                          type="range"
                          min={8}
                          max={220}
                          value={fieldInputs.piDecayUs}
                          onChange={(e) =>
                            setFieldInputs((prev) => ({
                              ...prev,
                              enabled: true,
                              piDecayUs: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-emerald-400 cursor-pointer"
                        />
                      </div>

                      {/* Magnetometer ΔB */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <label htmlFor="mag-delta" className="text-slate-200 font-medium">
                            شذوذ الماغنتوميتر / الغراديوميتر (ΔB nT — الفخار +2..+18 · العظام 0)
                          </label>
                          <span className="font-mono font-bold text-fuchsia-300 tabular-nums" dir="ltr">
                            {fieldInputs.magDeltaNt >= 0 ? '+' : ''}
                            {fieldInputs.magDeltaNt} nT
                          </span>
                        </div>
                        <input
                          id="mag-delta"
                          type="range"
                          min={-20}
                          max={350}
                          value={fieldInputs.magDeltaNt}
                          onChange={(e) =>
                            setFieldInputs((prev) => ({
                              ...prev,
                              enabled: true,
                              magDeltaNt: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-fuchsia-400 cursor-pointer"
                        />
                      </div>

                      {/* Multi-Frequency Rust Halo & GPR Selectors */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#1A2434]">
                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-slate-300">
                            سلوك هالة الصدأ عبر الترددات
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            {[
                              { id: 'none', label: 'بلا هالة' },
                              { id: 'wide_oxidized_halo', label: 'صدأ واسع' },
                              { id: 'narrow_sharp', label: 'حاد ضيق' },
                            ].map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setFieldInputs((prev) => ({
                                    ...prev,
                                    enabled: true,
                                    multiFreqHaloShift:
                                      opt.id as FieldInstrumentInputs['multiFreqHaloShift'],
                                  }))
                                }
                                className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                                  fieldInputs.multiFreqHaloShift === opt.id
                                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                                    : 'bg-[#0F1622] border-[#223044] text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-slate-300">
                            تباين رادار GPR (فراغ/فخار/بلورات)
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            {[
                              { id: 'none', label: 'عادي' },
                              { id: 'moderate_cavity', label: 'فراغ/جرة' },
                              { id: 'high_crystal_pocket', label: 'جيب بلوري' },
                            ].map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setFieldInputs((prev) => ({
                                    ...prev,
                                    enabled: true,
                                    gprDielectricContrast:
                                      opt.id as FieldInstrumentInputs['gprDielectricContrast'],
                                  }))
                                }
                                className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                                  fieldInputs.gprDielectricContrast === opt.id
                                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                    : 'bg-[#0F1622] border-[#223044] text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Live Ranked Outcome */}
                    <div className="lg:col-span-5 bg-[#080C12] border border-[#1E2A3C] rounded-md p-4 flex flex-col justify-between gap-4">
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
                            <Compass className="w-4 h-4 text-amber-400" />
                            <span>نتيجة التطابق الفوري (9 فئات)</span>
                          </h4>
                          <span className="text-xs text-slate-400">
                            {fieldInputs.enabled ? 'مدموج ميدانياً' : 'تقدير مداري'}
                          </span>
                        </div>

                        {analysis.materialSpectrum.map((m, idx) => (
                          <div key={m.id} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span
                                className={idx === 0 ? 'font-bold' : 'font-medium text-slate-300'}
                                style={idx === 0 ? { color: m.colorHex } : undefined}
                              >
                                {idx + 1}. {m.shortNameAr}{' '}
                                <span className="text-[10px] font-mono text-slate-500">
                                  ({m.symbolOrFormula})
                                </span>
                              </span>
                              <span className="font-mono font-bold tabular-nums text-slate-100">
                                {m.combinedScorePct}%
                              </span>
                            </div>
                            <div className="h-2 bg-[#152033] rounded-sm overflow-hidden">
                              <div
                                className="h-full transition-all duration-200"
                                style={{
                                  width: `${m.combinedScorePct}%`,
                                  backgroundColor: m.colorHex,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>

                      {topMaterial && (
                        <div className="p-3.5 rounded-md bg-[#0F1622] border border-amber-500/40 text-xs space-y-1.5">
                          <div className="font-bold text-sm" style={{ color: topMaterial.colorHex }}>
                            التصنيف الأقرب: {topMaterial.nameAr} ({topMaterial.combinedScorePct}%)
                          </div>
                          <p className="text-slate-300 leading-relaxed">
                            {topMaterial.fieldDiscriminationRuleAr}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* ============================================================== */}
            {/* CHAPTER 06: STEP-BY-STEP FIELD PROTOCOL + SCIENTIFIC LIMITS    */}
            {/* ============================================================== */}
            <section className="space-y-4">
              <div className="flex items-center gap-3 border-b border-[#1E2A3C] pb-3">
                <span className="font-mono text-xs font-bold text-sky-400">06</span>
                <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                  <Radar className="w-5 h-5 text-sky-400" />
                  <span>بروتوكول التحقق الميداني الموصى به (خطوة بخطوة)</span>
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {analysis.cavityAssessment.recommendedFieldSequence.map((s) => (
                  <div
                    key={s.step}
                    className="bg-[#0C121D] border border-[#1E2A3C] rounded-lg p-4 space-y-2"
                  >
                    <div className="text-sm font-bold text-amber-400">
                      0{s.step}. {s.instrumentAr}
                    </div>
                    <div className="text-xs text-sky-300 font-medium">{s.settingAr}</div>
                    <p className="text-xs text-slate-300 leading-relaxed">{s.goalAr}</p>
                  </div>
                ))}
              </div>

              {/* Scientific Honesty Footer */}
              <div className="bg-[#0C121D] border border-[#223044] rounded-lg p-4 flex items-start gap-3 text-xs md:text-sm text-slate-300">
                <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-slate-100 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-amber-400" />
                    <span>حدود القياس المداري والمنهجية العلمية</span>
                  </div>
                  <p className="leading-relaxed text-slate-400">
                    {analysis.scientificLimitsNoteAr}
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
