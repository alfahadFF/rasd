import { ownerFetch } from '../firebase';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Compass,
  Crosshair,
  Download,
  FileText,
  Grid,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Printer,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Waves,
} from 'lucide-react';
import { DepthRangeFilterBar } from './DepthRangeFilterBar';
import { filterTargetsByDepth, type DepthRangeFilter } from '../utils/depthFilter';
import {
  buildFieldSurveyGrid,
  buildSurveyGridGpxXml,
  buildSurveyGridKmlXml,
  computeDepthCalibrationFactor,
  computePaleoDrainageFromDem,
  evaluateTargetsWithFusion,
  resolveEffectiveSoilProfile,
  SOIL_PROFILES,
  triggerTextFileDownload,
  type CalibrationConfig,
  type MoistureRegime,
  type SoilTypeId,
} from '../utils/precisionSuite';
import {
  downloadResultAsPng,
  printPdfFieldBrief,
  renderResultSheetCanvas,
  renderTacticalMapCanvas,
  type ExportTheme,
} from '../utils/reportExporter';
import type {
  GeoCoordinates,
  MagneticAnomalyData,
  ProjectedMapPoint,
  SiteAnalysisReport,
  SubsurfaceTarget,
  SurfaceFeaturesResponse,
  ThermalInfraredAnomalyData,
} from '../types/geo';

type SuiteTabId = 'fusion' | 'terrain' | 'grid' | 'export';

interface PrecisionFieldSuiteViewProps {
  report: SiteAnalysisReport;
  coordinates: GeoCoordinates;
  radiusMeters: number;
  polygonVertices?: GeoCoordinates[];
  thermalData?: ThermalInfraredAnomalyData | null;
  magneticData?: MagneticAnomalyData | null;
  depthFilter: DepthRangeFilter;
  onChangeDepthFilter: (filter: DepthRangeFilter) => void;
  calibration: CalibrationConfig;
  onChangeCalibration: (next: CalibrationConfig) => void;
  showHillshadeOnMap: boolean;
  onToggleHillshadeOnMap: () => void;
  showPaleoDrainageOnMap: boolean;
  onTogglePaleoDrainageOnMap: () => void;
  showFieldGridOnMap: boolean;
  onToggleFieldGridOnMap: () => void;
  onInspectTargetIn3D: (target: SubsurfaceTarget) => void;
  onDeepAnalyzeTarget?: (target: SubsurfaceTarget) => void;
  onProjectPointToMap: (pt: ProjectedMapPoint) => void;
  onOpenMap2D: () => void;
  initialTab?: SuiteTabId;
}

export function PrecisionFieldSuiteView({
  report,
  coordinates,
  radiusMeters,
  polygonVertices = [],
  thermalData = null,
  magneticData = null,
  depthFilter,
  onChangeDepthFilter,
  calibration,
  onChangeCalibration,
  showHillshadeOnMap,
  onToggleHillshadeOnMap,
  showPaleoDrainageOnMap,
  onTogglePaleoDrainageOnMap,
  showFieldGridOnMap,
  onToggleFieldGridOnMap,
  onInspectTargetIn3D,
  onDeepAnalyzeTarget,
  onProjectPointToMap,
  onOpenMap2D,
  initialTab = 'fusion',
}: PrecisionFieldSuiteViewProps) {
  const [activeTab, setActiveTab] = useState<SuiteTabId>(initialTab);
  const [surfaceFeatures, setSurfaceFeatures] = useState<SurfaceFeaturesResponse | null>(null);
  const [loadingOsm, setLoadingOsm] = useState(false);
  const [exportTheme, setExportTheme] = useState<ExportTheme>('obsidian');
  const [exportingPng, setExportingPng] = useState(false);
  const [printingPdf, setPrintingPdf] = useState(false);
  const [previewSheetUrl, setPreviewSheetUrl] = useState<string | null>(null);
  const [terrainPreviewUrl, setTerrainPreviewUrl] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Fetch real OpenStreetMap buildings & roads for the Modern Interference Mask
  useEffect(() => {
    let cancelled = false;
    const fetchOsm = async () => {
      setLoadingOsm(true);
      try {
        const res = await ownerFetch('/api/surface-features', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: report.coordinates.lat,
            lng: report.coordinates.lng,
            radiusMeters: Math.max(80, Math.min(350, radiusMeters + 40)),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as SurfaceFeaturesResponse;
        if (!cancelled) setSurfaceFeatures(data);
      } catch {
        // Non-blocking: interference mask falls back cleanly when OSM is unreachable
      } finally {
        if (!cancelled) setLoadingOsm(false);
      }
    };
    void fetchOsm();
    return () => {
      cancelled = true;
    };
  }, [report.coordinates.lat, report.coordinates.lng, radiusMeters]);

  const effectiveSoil = useMemo(
    () => resolveEffectiveSoilProfile(calibration, report),
    [calibration, report]
  );

  const depthCorrectionFactor = useMemo(
    () => computeDepthCalibrationFactor(calibration, report),
    [calibration, report]
  );

  const depthFilteredTargets = useMemo(
    () => filterTargetsByDepth(report.subsurface.targets, depthFilter),
    [report.subsurface.targets, depthFilter]
  );

  const allFusedTargets = useMemo(
    () =>
      evaluateTargetsWithFusion({
        targets: depthFilteredTargets,
        center: report.coordinates,
        radiusMeters: report.radiusMeters,
        report,
        thermalData,
        magneticData,
        surfaceFeatures,
        config: calibration,
      }),
    [
      depthFilteredTargets,
      report,
      thermalData,
      magneticData,
      surfaceFeatures,
      calibration,
    ]
  );

  const visibleFusedTargets = useMemo(
    () =>
      calibration.hideHighInterference
        ? allFusedTargets.filter((e) => e.interference.level !== 'high')
        : allFusedTargets,
    [allFusedTargets, calibration.hideHighInterference]
  );

  const paleoDrainage = useMemo(
    () => computePaleoDrainageFromDem(report.dem, report.coordinates),
    [report.dem, report.coordinates]
  );

  const surveyGrid = useMemo(
    () =>
      buildFieldSurveyGrid({
        center: report.coordinates,
        radiusMeters: report.radiusMeters,
        spacingM: calibration.gridSpacingM,
        orientation: calibration.gridOrientation,
        polygonVertices: polygonVertices.length >= 3 ? polygonVertices : report.polygonAoi?.vertices,
        priorityTargets: visibleFusedTargets,
      }),
    [
      report.coordinates,
      report.radiusMeters,
      report.polygonAoi,
      polygonVertices,
      calibration.gridSpacingM,
      calibration.gridOrientation,
      visibleFusedTargets,
    ]
  );

  const exportParams = useMemo(
    () => ({
      report,
      coordinates,
      radiusMeters,
      fusedTargets: visibleFusedTargets,
      calibration,
      depthFilter,
      thermalData,
      magneticData,
      paleoDrainage,
      surveyGrid: showFieldGridOnMap ? surveyGrid : null,
      polygonVertices: polygonVertices.length >= 3 ? polygonVertices : report.polygonAoi?.vertices,
      theme: exportTheme,
    }),
    [
      report,
      coordinates,
      radiusMeters,
      visibleFusedTargets,
      calibration,
      depthFilter,
      thermalData,
      magneticData,
      paleoDrainage,
      showFieldGridOnMap,
      surveyGrid,
      polygonVertices,
      exportTheme,
    ]
  );

  // Render live tactical terrain canvas preview when viewing Terrain or Grid tab
  useEffect(() => {
    if (activeTab !== 'terrain' && activeTab !== 'grid') return;
    let cancelled = false;
    void renderTacticalMapCanvas(
      {
        ...exportParams,
        surveyGrid: activeTab === 'grid' || showFieldGridOnMap ? surveyGrid : null,
        theme: 'obsidian',
      },
      920,
      500
    ).then((c) => {
      if (!cancelled) setTerrainPreviewUrl(c.toDataURL('image/png'));
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, exportParams, surveyGrid, showFieldGridOnMap]);

  // Render live PNG result sheet preview when viewing Export tab
  useEffect(() => {
    if (activeTab !== 'export') return;
    let cancelled = false;
    void renderResultSheetCanvas(exportParams).then((c) => {
      if (!cancelled) setPreviewSheetUrl(c.toDataURL('image/png'));
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, exportParams]);

  const handleDownloadPng = async () => {
    setExportingPng(true);
    setExportNotice(null);
    try {
      const url = await downloadResultAsPng(exportParams);
      setPreviewSheetUrl(url);
      setExportNotice('تم تصدير وحفظ بطاقة النتائج كصورة PNG عالية الدقة بنجاح.');
    } finally {
      setExportingPng(false);
    }
  };

  const handlePrintPdf = async () => {
    setPrintingPdf(true);
    setExportNotice(null);
    try {
      await printPdfFieldBrief(exportParams);
      setExportNotice('تم تجهيز ملف التقرير الميداني للطباعة أو الحفظ بصيغة PDF.');
    } finally {
      setPrintingPdf(false);
    }
  };

  const handleDownloadGpx = () => {
    const xml = buildSurveyGridGpxXml(surveyGrid, report.locationName);
    triggerTextFileDownload(
      `field-grid-${coordinates.lat.toFixed(5)}-${coordinates.lng.toFixed(5)}.gpx`,
      xml,
      'application/gpx+xml;charset=utf-8'
    );
    setExportNotice('تم تصدير شبكة المسح ونقاط الأهداف بصيغة GPX جاهزة لأجهزة GPS.');
  };

  const handleDownloadKml = () => {
    const xml = buildSurveyGridKmlXml(surveyGrid, report.locationName);
    triggerTextFileDownload(
      `field-grid-${coordinates.lat.toFixed(5)}-${coordinates.lng.toFixed(5)}.kml`,
      xml,
      'application/vnd.google-earth.kml+xml;charset=utf-8'
    );
    setExportNotice('تم تصدير شبكة المسح الميداني بصيغة KML (Google Earth).');
  };

  const tierACount = visibleFusedTargets.filter((e) => e.priorityTier === 'A').length;
  const highInterferenceCount = allFusedTargets.filter(
    (e) => e.interference.level === 'high'
  ).length;

  return (
    <div dir="rtl" className="max-w-7xl mx-auto w-full px-5 py-5 space-y-5 text-slate-100">
      {/* Header + Quick Action Export Strip */}
      <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <h1 className="text-lg font-bold text-slate-100 truncate">
              ضبط الدقة، تقاطع الطبقات، والتخطيط الميداني — {report.locationName}
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            معايرة التربة ونقطة العمق المرجعية، عزل التشويش البشري (OSM)، تظليل التضاريس والوديان
            القديمة، شبكة المسح GPX، وتصدير النتيجة كصورة PNG وتقرير PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exportingPng}
            onClick={() => void handleDownloadPng()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 rounded transition-colors whitespace-nowrap"
          >
            {exportingPng ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImageIcon className="w-3.5 h-3.5" />
            )}
            <span>تصدير النتيجة كصورة PNG</span>
          </button>

          <button
            type="button"
            disabled={printingPdf}
            onClick={() => void handlePrintPdf()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#141E2E] hover:bg-[#1C2A40] text-sky-200 border border-sky-500/50 rounded transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-sky-400" />
            <span>تقرير PDF للطباعة</span>
          </button>

          <button
            type="button"
            onClick={onOpenMap2D}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5 text-emerald-400" />
            <span>معاينة الطبقات على الخريطة</span>
          </button>
        </div>
      </section>

      {exportNotice && (
        <div className="bg-emerald-950/50 border border-emerald-500/45 rounded-md px-3.5 py-2 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{exportNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-emerald-300 hover:text-white text-[11px]"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* KPI Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-[#0F1622] border border-[#223044] rounded-md p-3">
          <div className="text-[11px] text-slate-400">أهداف أولوية أولى (Tier A)</div>
          <div className="text-xl font-bold font-mono text-emerald-400 tabular-nums mt-0.5">
            {tierACount}{' '}
            <span className="text-xs text-slate-400 font-normal">
              من {visibleFusedTargets.length}
            </span>
          </div>
        </div>
        <div className="bg-[#0F1622] border border-[#223044] rounded-md p-3">
          <div className="text-[11px] text-slate-400">معامل معايرة العمق النشط</div>
          <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-0.5">
            ×{depthCorrectionFactor.toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-500 truncate">{effectiveSoil.shortAr}</div>
        </div>
        <div className="bg-[#0F1622] border border-[#223044] rounded-md p-3">
          <div className="text-[11px] text-slate-400">قناع التشويش الحديث (OSM)</div>
          <div className="text-xl font-bold font-mono text-rose-300 tabular-nums mt-0.5">
            {loadingOsm ? '...' : highInterferenceCount}{' '}
            <span className="text-xs text-slate-400 font-normal">هدف متداخل</span>
          </div>
          <div className="text-[10px] text-slate-500 font-mono tabular-nums">
            {surfaceFeatures
              ? `${surfaceFeatures.buildings.length} مباني · ${surfaceFeatures.roads.length} طرق`
              : 'جاري فحص المنشآت الحديثة...'}
          </div>
        </div>
        <div className="bg-[#0F1622] border border-[#223044] rounded-md p-3">
          <div className="text-[11px] text-slate-400">مجاري الوديان القديمة (D8)</div>
          <div className="text-xl font-bold font-mono text-sky-300 tabular-nums mt-0.5">
            {paleoDrainage.channels.length}{' '}
            <span className="text-xs text-slate-400 font-normal">مسارات</span>
          </div>
          <div className="text-[10px] text-slate-500 truncate">
            {paleoDrainage.dominantFlowDirectionAr}
          </div>
        </div>
        <div className="bg-[#0F1622] border border-[#223044] rounded-md p-3 col-span-2 lg:col-span-1">
          <div className="text-[11px] text-slate-400">شبكة المسح الميداني</div>
          <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-0.5">
            {surveyGrid.lines.length}{' '}
            <span className="text-xs text-slate-400 font-normal">
              خط ({surveyGrid.spacingM}م)
            </span>
          </div>
          <div className="text-[10px] text-slate-500 font-mono tabular-nums">
            {surveyGrid.totalTrackLengthM}م · ~{surveyGrid.estimatedWalkMinutes} دقيقة
          </div>
        </div>
      </div>

      {/* 4 Clean Scientific Section Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-[#080C12] border border-[#1E2A3C] rounded-md p-1.5">
        {(
          [
            {
              id: 'fusion',
              label: 'تقاطع الطبقات والمعايرة',
              icon: SlidersHorizontal,
            },
            {
              id: 'terrain',
              label: 'تظليل التضاريس والوديان القديمة',
              icon: Waves,
            },
            {
              id: 'grid',
              label: 'شبكة المسح الميداني (GPX / KML)',
              icon: Grid,
            },
            {
              id: 'export',
              label: 'تصدير صورة PNG وتقرير PDF',
              icon: ImageIcon,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                active
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-[#141E2E]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Multi-Sensor Fusion, Soil & Ground-Truth Calibration, Modern Interference Mask */}
      {activeTab === 'fusion' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Soil & Moisture Calibration Card */}
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold text-amber-300">1. معايرة نوع التربة والرطوبة</h2>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  معامل سرعة ×{effectiveSoil.velocityFactor}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {SOIL_PROFILES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() =>
                      onChangeCalibration({ ...calibration, soilType: s.id as SoilTypeId })
                    }
                    className={`px-2 py-1.5 text-[11px] font-semibold rounded border text-right transition-colors ${
                      calibration.soilType === s.id
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {s.shortAr}
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                <span className="text-[11px] text-slate-400">حالة الرطوبة الموسمية:</span>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'auto', label: 'تلقائي' },
                      { id: 'dry', label: 'جاف' },
                      { id: 'moderate', label: 'متوسط' },
                      { id: 'wet', label: 'رطب' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onChangeCalibration({
                          ...calibration,
                          moistureRegime: m.id as MoistureRegime,
                        })
                      }
                      className={`py-1 text-[11px] font-semibold rounded border transition-colors ${
                        calibration.moistureRegime === m.id
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed bg-[#080C12] border border-[#1E2A3C] rounded p-2">
                {effectiveSoil.notesAr}
              </p>
            </div>

            {/* Ground-Truth Empirical Depth Anchor */}
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-emerald-300">
                  2. المعايرة بنقطة ميدانية حقيقية (Ground-Truth)
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    onChangeCalibration({
                      ...calibration,
                      groundTruth: {
                        ...calibration.groundTruth,
                        enabled: !calibration.groundTruth.enabled,
                      },
                    })
                  }
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded border transition-colors ${
                    calibration.groundTruth.enabled
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-[#080C12] border-[#26364F] text-slate-400'
                  }`}
                >
                  {calibration.groundTruth.enabled ? 'مُفعّلة' : 'تفعيل'}
                </button>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                أدخل عمق بئر معروف أو هدف فُحص ميدانياً لمقارنته بقراءة المنصة وإعادة ضبط أعماق كافة
                الأهداف تلقائياً.
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-300">العمق الحقيقي المقاس (م)</span>
                  <input
                    type="number"
                    min={0.5}
                    max={150}
                    step={0.5}
                    dir="ltr"
                    value={calibration.groundTruth.knownDepthM}
                    onChange={(e) =>
                      onChangeCalibration({
                        ...calibration,
                        groundTruth: {
                          ...calibration.groundTruth,
                          enabled: true,
                          knownDepthM: Math.max(0.5, Number(e.target.value) || 0.5),
                        },
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-[#26364F] bg-[#080C12] text-slate-100 font-mono text-xs tabular-nums focus:outline-none focus:border-emerald-400"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-300">العمق المرجعي بالموديل (م)</span>
                  <input
                    type="number"
                    min={0.5}
                    max={150}
                    step={0.5}
                    dir="ltr"
                    value={calibration.groundTruth.referenceDepthM}
                    onChange={(e) =>
                      onChangeCalibration({
                        ...calibration,
                        groundTruth: {
                          ...calibration.groundTruth,
                          enabled: true,
                          referenceDepthM: Math.max(0.5, Number(e.target.value) || 0.5),
                        },
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-[#26364F] bg-[#080C12] text-slate-100 font-mono text-xs tabular-nums focus:outline-none focus:border-emerald-400"
                  />
                </label>
              </div>

              <div className="bg-[#080C12] border border-[#1E2A3C] rounded px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">معامل التصحيح النهائي للأعماق:</span>
                <span className="font-mono font-bold text-emerald-300 tabular-nums">
                  ×{depthCorrectionFactor.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Modern Urban / Infrastructure Interference Mask */}
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-rose-300">
                  3. قناع عزل التشويش البشري الحديث
                </h2>
                {loadingOsm && <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />}
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    onChangeCalibration({
                      ...calibration,
                      enableInterferenceMask: !calibration.enableInterferenceMask,
                    })
                  }
                  className={`w-full flex items-center justify-between px-3 py-2 rounded border text-xs font-semibold transition-colors ${
                    calibration.enableInterferenceMask
                      ? 'bg-rose-500/15 border-rose-400/70 text-rose-200'
                      : 'bg-[#080C12] border-[#1E2A3C] text-slate-400'
                  }`}
                >
                  <span>تقييم القرب من المباني والطرق (OSM)</span>
                  <span>{calibration.enableInterferenceMask ? 'نشط' : 'متوقف'}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onChangeCalibration({
                      ...calibration,
                      hideHighInterference: !calibration.hideHighInterference,
                    })
                  }
                  className={`w-full flex items-center justify-between px-3 py-2 rounded border text-xs font-semibold transition-colors ${
                    calibration.hideHighInterference
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#080C12] border-[#1E2A3C] text-slate-300'
                  }`}
                >
                  <span>إخفاء الأهداف عالية التداخل البشري</span>
                  <span>{calibration.hideHighInterference ? 'مخفية' : 'معروضة مع تحذير'}</span>
                </button>
              </div>

              <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2 text-[11px] text-slate-400 space-y-1">
                <div className="flex justify-between">
                  <span>المنشآت والطرق المرصودة بالمحيط:</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {surfaceFeatures
                      ? `${surfaceFeatures.buildings.length} مبنى · ${surfaceFeatures.roads.length} طريق`
                      : 'قيد الفحص'}
                  </span>
                </div>
                <div className="text-[10.5px] text-slate-500">
                  يُخفض تلقائياً ثقة أي إشارة تقع ضمن 12م من مبنى حديث أو 10م من طريق معبّد لتقليل
                  الإنذارات الكاذبة.
                </div>
              </div>
            </div>
          </div>

          {/* Synchronized Depth Filter Strip */}
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-3">
            <DepthRangeFilterBar
              variant="compact"
              targets={report.subsurface.targets}
              filter={depthFilter}
              onChange={onChangeDepthFilter}
            />
          </div>

          {/* Ranked Cross-Validated Targets Table */}
          <div className="bg-[#0F1622] border border-[#223044] rounded-md overflow-hidden">
            <div className="px-4 py-3 bg-[#0C121C] border-b border-[#1E2A3C] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-100">
                مصفوفة تقاطع الطبقات وترتيب الأولوية الميدانية ({visibleFusedTargets.length} هدف)
              </div>
              <div className="text-[11px] text-slate-400">
                الطبقات النشطة في التقاطع: DEM + طيفي
                {thermalData ? ' + حراري TIR' : ''}
                {magneticData ? ' + مغناطيسي RTP' : ''}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-[#080C12] border-b border-[#1E2A3C] text-slate-400">
                    <th className="py-2.5 px-3 font-semibold">الأولوية</th>
                    <th className="py-2.5 px-3 font-semibold">الهدف والمؤشرات المتقاطعة</th>
                    <th className="py-2.5 px-3 font-semibold">العمق المعاير</th>
                    <th className="py-2.5 px-3 font-semibold">الثقة المدمجة</th>
                    <th className="py-2.5 px-3 font-semibold">التداخل البشري</th>
                    <th className="py-2.5 px-3 font-semibold">الجهاز المقترح</th>
                    <th className="py-2.5 px-3 font-semibold text-left">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2434]">
                  {visibleFusedTargets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        لا توجد أهداف مطابقة لنطاق العمق أو فلتر التداخل الحالي.
                      </td>
                    </tr>
                  ) : (
                    visibleFusedTargets.map((ev, idx) => (
                      <tr key={ev.target.id} className="hover:bg-[#141E2E]/70 transition-colors">
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center justify-center px-2 py-1 rounded border font-mono text-[11px] font-bold tabular-nums ${
                              ev.priorityTier === 'A'
                                ? 'bg-emerald-500/18 border-emerald-400/70 text-emerald-300'
                                : ev.priorityTier === 'B'
                                  ? 'bg-amber-500/15 border-amber-400/60 text-amber-300'
                                  : 'bg-slate-800 border-slate-600 text-slate-300'
                            }`}
                          >
                            #{idx + 1} · {ev.priorityTier}
                          </span>
                        </td>
                        <td className="py-3 px-3 min-w-[230px]">
                          <div className="font-semibold text-slate-100">{ev.target.label}</div>
                          <div className="flex flex-wrap items-center gap-1 mt-1 font-mono text-[10px]">
                            <span
                              className={`px-1.5 py-0.5 rounded border ${
                                ev.layerMatches.thermal
                                  ? 'bg-orange-500/15 border-orange-400/60 text-orange-300'
                                  : 'bg-[#080C12] border-[#1E2A3C] text-slate-600'
                              }`}
                            >
                              TIR
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border ${
                                ev.layerMatches.magnetic
                                  ? 'bg-fuchsia-500/15 border-fuchsia-400/60 text-fuchsia-300'
                                  : 'bg-[#080C12] border-[#1E2A3C] text-slate-600'
                              }`}
                            >
                              MAG
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border ${
                                ev.layerMatches.topography
                                  ? 'bg-sky-500/15 border-sky-400/60 text-sky-300'
                                  : 'bg-[#080C12] border-[#1E2A3C] text-slate-600'
                              }`}
                            >
                              DEM
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border ${
                                ev.layerMatches.spectral
                                  ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                                  : 'bg-[#080C12] border-[#1E2A3C] text-slate-600'
                              }`}
                            >
                              SPEC
                            </span>
                            <span className="text-slate-400 mr-1 tabular-nums">
                              ({ev.corroboratingCount}/4)
                            </span>
                          </div>
                          {ev.layerEvidenceAr[0] && (
                            <div className="text-[10.5px] text-slate-400 mt-1">
                              {ev.layerEvidenceAr[0]}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                          <div className="text-sky-300 font-bold">-{ev.calibratedDepthM} م</div>
                          {ev.calibratedDepthM !== ev.rawDepthM && (
                            <div className="text-[10px] text-slate-500">
                              قبل المعايرة: -{ev.rawDepthM}م
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                          <div
                            className={`text-sm font-bold ${
                              ev.fusedConfidencePct >= 72
                                ? 'text-emerald-300'
                                : ev.fusedConfidencePct >= 54
                                  ? 'text-amber-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            {ev.fusedConfidencePct}%
                          </div>
                          <div className="text-[10px] text-slate-500">
                            خام {ev.rawConfidencePct}%
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-[11px]">
                          {ev.interference.level === 'high' ? (
                            <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>مرتفع ({ev.interference.distanceM}م)</span>
                            </span>
                          ) : ev.interference.level === 'moderate' ? (
                            <span className="text-amber-300">
                              متوسط ({ev.interference.distanceM}م)
                            </span>
                          ) : (
                            <span className="text-emerald-400">نظيف</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-slate-300 max-w-[210px]">
                          {ev.recommendedInstrumentAr}
                        </td>
                        <td className="py-3 px-3 text-left whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {onDeepAnalyzeTarget && (
                              <button
                                type="button"
                                onClick={() => onDeepAnalyzeTarget(ev.target)}
                                className="px-2 py-1 text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors"
                              >
                                تحليل موسّع
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onProjectPointToMap({
                                  id: `proj-fused-${ev.target.id}-${Date.now()}`,
                                  label: `${ev.target.label} (أولوية ${ev.priorityTier})`,
                                  lat: ev.lat,
                                  lng: ev.lng,
                                  elevationM: report.dem.centerElevation,
                                  depthMeters: ev.calibratedDepthM,
                                  kind: 'target',
                                  originCenter: report.coordinates,
                                });
                                onOpenMap2D();
                              }}
                              className="px-2 py-1 text-[11px] bg-[#141E2E] hover:bg-sky-500/20 text-sky-300 border border-sky-500/40 rounded transition-colors"
                            >
                              إسقاط 2D
                            </button>
                            <button
                              type="button"
                              onClick={() => onInspectTargetIn3D(ev.target)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#141E2E] hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/40 rounded transition-colors"
                            >
                              <Box className="w-3 h-3" />
                              <span>3D</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Multi-Direction Hillshade & D8 Paleo-Drainage Analysis */}
      {activeTab === 'terrain' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-4">
            {/* Multi-Direction Hillshade Controls */}
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <Sun className="w-4 h-4" />
                  <span>التظليل الطبوغرافي متعدد الزوايا (Hillshade)</span>
                </h2>
                <button
                  type="button"
                  onClick={onToggleHillshadeOnMap}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors ${
                    showHillshadeOnMap
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-[#080C12] border-[#26364F] text-slate-300 hover:border-amber-400'
                  }`}
                >
                  {showHillshadeOnMap ? 'مفعّل على الخريطة 2D' : 'إظهار على الخريطة 2D'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeCalibration({ ...calibration, hillshadeMode: 'directional' })}
                  className={`py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                    calibration.hillshadeMode === 'directional'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#080C12] border-[#1E2A3C] text-slate-400'
                  }`}
                >
                  زاوية موجهة
                </button>
                <button
                  type="button"
                  onClick={() => onChangeCalibration({ ...calibration, hillshadeMode: 'multi' })}
                  className={`py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                    calibration.hillshadeMode === 'multi'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#080C12] border-[#1E2A3C] text-slate-400'
                  }`}
                >
                  متعدد (4 زوايا)
                </button>
                <button
                  type="button"
                  onClick={() => onChangeCalibration({ ...calibration, hillshadeMode: 'rgb_oblique' })}
                  className={`py-1.5 text-[11px] font-semibold rounded border transition-colors ${
                    calibration.hillshadeMode === 'rgb_oblique'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#080C12] border-[#1E2A3C] text-slate-400'
                  }`}
                >
                  RGB مائل (3)
                </button>
              </div>

              {(calibration.hillshadeMode === 'directional' ||
                calibration.hillshadeMode === 'rgb_oblique') && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400">سمت الإضاءة:</span>
                    <input
                      type="range"
                      min={0}
                      max={355}
                      step={5}
                      value={calibration.hillshadeAzimuthDeg}
                      onChange={(e) =>
                        onChangeCalibration({
                          ...calibration,
                          hillshadeAzimuthDeg: Number(e.target.value),
                        })
                      }
                      className="flex-1 accent-amber-400"
                    />
                    <span className="font-mono text-amber-300 w-9 text-left tabular-nums">
                      {calibration.hillshadeAzimuthDeg}°
                    </span>
                  </label>
                  <label className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400">ارتفاع الشمس:</span>
                    <input
                      type="range"
                      min={8}
                      max={65}
                      step={1}
                      value={calibration.hillshadeAltitudeDeg}
                      onChange={(e) =>
                        onChangeCalibration({
                          ...calibration,
                          hillshadeAltitudeDeg: Number(e.target.value),
                        })
                      }
                      className="flex-1 accent-sky-400"
                    />
                    <span className="font-mono text-sky-300 w-9 text-left tabular-nums">
                      {calibration.hillshadeAltitudeDeg}°
                    </span>
                  </label>
                </div>
              )}

              <label className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-400">تضخيم التضاريس العمودي (Z):</span>
                <input
                  type="range"
                  min={1}
                  max={6}
                  step={0.2}
                  value={calibration.hillshadeZFactor ?? 2.8}
                  onChange={(e) =>
                    onChangeCalibration({
                      ...calibration,
                      hillshadeZFactor: Number(e.target.value),
                    })
                  }
                  className="flex-1 accent-emerald-400"
                />
                <span className="font-mono text-emerald-300 w-9 text-left tabular-nums">
                  {(calibration.hillshadeZFactor ?? 2.8).toFixed(1)}×
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-400">شفافية الطبقة على الخريطة:</span>
                <input
                  type="range"
                  min={0.2}
                  max={0.95}
                  step={0.05}
                  value={calibration.hillshadeOpacity}
                  onChange={(e) =>
                    onChangeCalibration({
                      ...calibration,
                      hillshadeOpacity: Number(e.target.value),
                    })
                  }
                  className="flex-1 accent-amber-400"
                />
                <span className="font-mono text-slate-200 w-9 text-left tabular-nums">
                  {Math.round(calibration.hillshadeOpacity * 100)}%
                </span>
              </label>
            </div>

            {/* Paleo-Drainage & Watershed Nodes */}
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                  <Waves className="w-4 h-4" />
                  <span>مجاري السيول القديمة ونقاط التجمع (D8)</span>
                </h2>
                <button
                  type="button"
                  onClick={onTogglePaleoDrainageOnMap}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors ${
                    showPaleoDrainageOnMap
                      ? 'bg-sky-500 text-slate-950 border-sky-400'
                      : 'bg-[#080C12] border-[#26364F] text-slate-300 hover:border-sky-400'
                  }`}
                >
                  {showPaleoDrainageOnMap ? 'مفعّل على الخريطة 2D' : 'إظهار على الخريطة 2D'}
                </button>
              </div>

              <div className="text-[11px] text-slate-400">
                الاتجاه السائد للجريان:{' '}
                <strong className="text-sky-200">{paleoDrainage.dominantFlowDirectionAr}</strong> ·
                فارق الارتفاع:{' '}
                <strong className="font-mono text-slate-200">{paleoDrainage.watershedReliefM}م</strong>
              </div>

              <div className="space-y-2 max-h-[280px] overflow-y-auto">
                {paleoDrainage.convergenceNodes.length === 0 ? (
                  <div className="text-xs text-slate-500 py-4 text-center">
                    التضاريس منبسطة جداً داخل نطاق المسح الحالي.
                  </div>
                ) : (
                  paleoDrainage.convergenceNodes.map((node, i) => (
                    <div
                      key={node.id}
                      className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-sky-200">
                          #{i + 1} · {node.roleAr}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onProjectPointToMap({
                              id: `proj-paleo-${node.id}-${Date.now()}`,
                              label: `مصيدة وادي قديم #${i + 1} (غريني ${node.placerTrapScorePct}%)`,
                              lat: node.lat,
                              lng: node.lng,
                              elevationM: node.elevationM,
                              depthMeters: 3.5,
                              kind: 'probe',
                              originCenter: report.coordinates,
                            });
                            onOpenMap2D();
                          }}
                          className="text-[10.5px] px-2 py-0.5 rounded border border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
                        >
                          إسقاط
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[10.5px] text-slate-400 tabular-nums">
                        <span>مصيدة ذهب غريني: {node.placerTrapScorePct}%</span>
                        <span>تغذية مياه: {node.groundwaterRechargePct}%</span>
                        <span dir="ltr">
                          {node.lat.toFixed(5)}, {node.lng.toFixed(5)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Live High-Contrast Terrain + Drainage Preview */}
          <div className="lg:col-span-7 bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-100">
                معاينة طبقة التظليل الطبوغرافي ومسارات السيول القديمة (D8)
              </span>
              <span className="text-[11px] text-slate-400">
                تُظهر الانخفاضات والأسوار المطمورة ومصائد الرواسب
              </span>
            </div>
            {terrainPreviewUrl ? (
              <img
                src={terrainPreviewUrl}
                alt="معاينة التظليل الطبوغرافي والوديان القديمة"
                className="w-full rounded border border-[#1E2A3C] bg-[#080C12]"
              />
            ) : (
              <div className="h-[360px] flex items-center justify-center text-xs text-slate-500">
                جاري توليد طبقة التظليل الطبوغرافي...
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Field Survey Grid & GPX/KML Planner */}
      {activeTab === 'grid' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <Grid className="w-4 h-4" />
                  <span>إعدادات شبكة المسح الميداني المتوازية</span>
                </h2>
                <button
                  type="button"
                  onClick={onToggleFieldGridOnMap}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors ${
                    showFieldGridOnMap
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                      : 'bg-[#080C12] border-[#26364F] text-slate-300 hover:border-cyan-400'
                  }`}
                >
                  {showFieldGridOnMap ? 'مفعّلة على الخريطة 2D' : 'عرض الشبكة على 2D'}
                </button>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] text-slate-400">المسافة بين خطوط المسح:</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {([2, 5, 10, 20] as const).map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => onChangeCalibration({ ...calibration, gridSpacingM: sp })}
                      className={`py-1.5 text-xs font-mono font-bold rounded border transition-colors ${
                        calibration.gridSpacingM === sp
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-[#080C12] border-[#1E2A3C] text-slate-300'
                      }`}
                    >
                      {sp} م
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] text-slate-400">اتجاه مسارات المسح (ذهاب وإياب):</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeCalibration({ ...calibration, gridOrientation: 'ns' })}
                    className={`py-1.5 text-xs font-semibold rounded border transition-colors ${
                      calibration.gridOrientation === 'ns'
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-[#080C12] border-[#1E2A3C] text-slate-300'
                    }`}
                  >
                    شمال ← جنوب (N–S)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeCalibration({ ...calibration, gridOrientation: 'ew' })}
                    className={`py-1.5 text-xs font-semibold rounded border transition-colors ${
                      calibration.gridOrientation === 'ew'
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-[#080C12] border-[#1E2A3C] text-slate-300'
                    }`}
                  >
                    شرق ← غرب (E–W)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                  <div className="text-[10.5px] text-slate-400">إجمالي طول المسارات</div>
                  <div className="font-mono font-bold text-cyan-300 tabular-nums mt-0.5">
                    {surveyGrid.totalTrackLengthM} م
                  </div>
                </div>
                <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                  <div className="text-[10.5px] text-slate-400">الزمن المقدر (GPR/Mag)</div>
                  <div className="font-mono font-bold text-amber-300 tabular-nums mt-0.5">
                    ~{surveyGrid.estimatedWalkMinutes} دقيقة
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadGpx}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير GPX (لأجهزة GPS)</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadKml}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#141E2E] hover:bg-[#1C2A40] text-amber-300 border border-amber-500/40 rounded transition-colors whitespace-nowrap"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>تصدير KML</span>
                </button>
              </div>
            </div>

            {/* Priority GPS Waypoints */}
            <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-400" />
                <span>نقاط التتبع الميدانية ذات الأولوية (Waypoints)</span>
              </div>
              <div className="space-y-1.5 max-h-[250px] overflow-y-auto">
                {surveyGrid.waypoints
                  .filter((w) => w.kind === 'priority_target')
                  .map((wp) => (
                    <div
                      key={wp.id}
                      className="bg-[#080C12] border border-[#1E2A3C] rounded px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-amber-300 ml-1.5">{wp.code}</span>
                        <span className="text-slate-200 truncate">{wp.label}</span>
                      </div>
                      <span className="font-mono text-[10.5px] text-cyan-300 shrink-0 tabular-nums" dir="ltr">
                        {wp.lat.toFixed(5)}, {wp.lng.toFixed(5)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-[#0F1622] border border-[#223044] rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-100">
                مخطط مسارات المسح الميداني ({surveyGrid.lines.length} خط متوازي · فاصل{' '}
                {surveyGrid.spacingM}م)
              </span>
              <span className="text-[11px] font-mono text-cyan-300 tabular-nums">
                {surveyGrid.waypoints.length} نقطة GPS
              </span>
            </div>
            {terrainPreviewUrl ? (
              <img
                src={terrainPreviewUrl}
                alt="مخطط شبكة المسح الميداني"
                className="w-full rounded border border-[#1E2A3C] bg-[#080C12]"
              />
            ) : (
              <div className="h-[360px] flex items-center justify-center text-xs text-slate-500">
                جاري رسم شبكة المسح الميداني...
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: High-Resolution PNG Result Image & Printable PDF Field Brief */}
      {activeTab === 'export' && (
        <div className="space-y-4">
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-slate-200">مظهر صورة النتيجة PNG:</span>
              <div className="inline-flex items-center bg-[#080C12] border border-[#223044] rounded p-0.5">
                <button
                  type="button"
                  onClick={() => setExportTheme('obsidian')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                    exportTheme === 'obsidian'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  داكن علمي (Obsidian)
                </button>
                <button
                  type="button"
                  onClick={() => setExportTheme('light')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                    exportTheme === 'light'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  فاتح للطباعة (Light)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={exportingPng}
                onClick={() => void handleDownloadPng()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 rounded transition-colors"
              >
                {exportingPng ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>تحميل الصورة PNG (دقة عالية)</span>
              </button>

              <button
                type="button"
                disabled={printingPdf}
                onClick={() => void handlePrintPdf()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 rounded transition-colors"
              >
                <FileText className="w-4 h-4" />
                <span>طباعة / حفظ كملف PDF</span>
              </button>
            </div>
          </div>

          <div className="bg-[#0B1018] border border-[#223044] rounded-md p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                <span>معاينة مباشرة لبطاقة النتائج الجاهزة للتنزيل كصورة PNG</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums">1600 px · PNG</span>
            </div>
            {previewSheetUrl ? (
              <div className="max-h-[760px] overflow-y-auto rounded border border-[#1E2A3C] bg-[#06090F] p-2">
                <img
                  src={previewSheetUrl}
                  alt="معاينة بطاقة النتائج الجيولوجية كصورة PNG"
                  className="w-full h-auto rounded"
                />
              </div>
            ) : (
              <div className="h-[420px] flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                <span>جاري توليد بطاقة النتائج عالية الدقة...</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
