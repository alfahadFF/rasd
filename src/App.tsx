import { ownerFetch } from './firebase';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Box,
  Download,
  Flame,
  FolderOpen,
  Gem,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Magnet,
  MapPin,
  Mountain,
  Navigation,
  PenTool,
  Radar,
  Ruler,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import { parseCoordinatePair, parseSingleCoordinate } from './utils/coords';
import {
  buildPolygonKml,
  buildSquarePolygonAround,
  computePolygonMetrics,
} from './utils/polygon';
import { computeLandslideRisk, resolveTargetMetalNature } from './utils/geoPhysics';
import {
  DEFAULT_DEPTH_FILTER,
  describeDepthFilterAr,
  filterTargetsByDepth,
  isDepthFilterActive,
  type DepthRangeFilter,
} from './utils/depthFilter';
import {
  DEFAULT_CALIBRATION_CONFIG,
  evaluateTargetsWithFusion,
  type CalibrationConfig,
} from './utils/precisionSuite';
import { downloadResultAsPng } from './utils/reportExporter';
import {
  bilinearSampleDemAtLatLng,
  buildSurroundingPoints,
  latLngToOffsetMeters,
} from './utils/geodesy';
import { SatelliteMap2D } from './components/SatelliteMap2D';
import { Geological3DMap } from './components/Geological3DMap';
import { GeologicalAnalysisView } from './components/GeologicalAnalysisView';
import { HistoricalArchiveView } from './components/HistoricalArchiveView';
import { SatelliteTimelapseView } from './components/SatelliteTimelapseView';
import { CrossSectionProfileTool } from './components/CrossSectionProfileTool';
import { SpectralComparisonTab } from './components/SpectralComparisonTab';
import { CompareSitesView } from './components/CompareSitesView';
import { MultiSensorSatelliteView } from './components/MultiSensorSatelliteView';
import { TectonicEvolutionTool } from './components/TectonicEvolutionTool';
import { SavedReportsDrawer } from './components/SavedReportsDrawer';
import { SearchResultsHub, type ResultPackageId } from './components/SearchResultsHub';
import { CoronaArchaeologyView } from './components/CoronaArchaeologyView';
import { InsarInterferometryTool } from './components/InsarInterferometryTool';
import { GoldProspectivityTool } from './components/GoldProspectivityTool';
import { PrecisionFieldSuiteView } from './components/PrecisionFieldSuiteView';
import { PointDeepAnalysisModal } from './components/PointDeepAnalysisModal';
import { GravityCavityPipelineView } from './components/GravityCavityPipelineView';
import { EarthDesktopStudioView } from './components/EarthDesktopStudioView';
import { OwnerSignOutButton } from './components/OwnerAuthGate';
import { buildSubjectFromTarget } from './utils/pointDeepAnalysis';
import type {
  GeoCoordinates,
  MagneticAnomalyData,
  MagneticAnomalyMode,
  PlaceSearchResult,
  PointAnalysisSubject,
  PolygonQuickScanResult,
  ProjectedMapPoint,
  SiteAnalysisReport,
  SubsurfaceTarget,
  ThermalAnomalyPhase,
  ThermalInfraredAnomalyData,
  TimelapseAnalysisReport,
} from './types/geo';

type ActiveSection = 'earth_studio' | 'survey' | 'results' | 'gravity_pipeline' | ResultPackageId;
type StageViewMode = 'map2d' | 'model3d' | 'profile';

const PACKAGE_TITLES: Record<ResultPackageId, string> = {
  corona_arch: 'أطلس كورونا (1960–1972) والتحليل الطبقي الأثري والمقابر',
  view3d: 'المجسم ثلاثي الأبعاد والأعماق',
  precision_suite: 'ضبط الدقة، تقاطع الطبقات، والتخطيط الميداني (PNG / PDF / GPX)',
  geology: 'التحليل الجيولوجي والمعادن والانهيارات',
  gold_prospect: 'خوارزمية رصد عروق الذهب الحرة والرواسب الغرينية (Placer)',
  archives: 'الأرشيف التاريخي العثماني والروماني',
  profile: 'المقطع العرضي والطولي للأعماق',
  sensors: 'طبقات الأقمار الصناعية والأعماق',
  spectral: 'مقارنة الأطياف (NDVI · NDMI · NDSI)',
  timelapse: 'المقارنة الزمنية للصور الفضائية',
  tectonic: 'التطور التكتوني والطبقات الرسوبية',
  insar: 'قياس تداخل الرادار الفضائي InSAR والتشوهات الدقيقة',
  compare: 'مقارنة موقعين جنباً إلى جنب',
};

const STORAGE_KEY = 'rasid_alard_saved_reports_v1';
const CALIBRATION_STORAGE_KEY = 'rasid_alard_calibration_v1';

const SCAN_STAGES = [
  'جلب نموذج الارتفاعات الفضائي (DEM 9×9) وحساب التضاريس والانحدار...',
  'استخلاص ملف رطوبة التربة المتعدد الأعماق ومؤشرات الطيف الفضائي...',
  'تحليل المعادن والمياه الجوفية والفراغات ومؤشرات الأجسام تحت السطح...',
  'مطابقة الإحداثيات مع الأرشيف العثماني والروماني والحقب التاريخية...',
  'تجهيز النموذج ثلاثي الأبعاد للأعماق والارتفاعات...',
];

function loadSavedReports(): SiteAnalysisReport[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('earth_studio');
  const [stageMode, setStageMode] = useState<StageViewMode>('map2d');

  // Default starting coordinates: Jerash (Gerasa), Jordan
  const [coordinates, setCoordinates] = useState<GeoCoordinates>({
    lat: 32.2808,
    lng: 35.8914,
  });
  const [latInput, setLatInput] = useState('32.2808');
  const [lngInput, setLngInput] = useState('35.8914');
  const [mapFocusNonce, setMapFocusNonce] = useState(0);
  const [projectionFocusNonce, setProjectionFocusNonce] = useState(0);
  const [radiusMeters, setRadiusMeters] = useState(50); // Default 50m radius = tight 100x100m (10 donums) block

  // Custom Drawn Polygon AOI state
  const [polygonVertices, setPolygonVertices] = useState<GeoCoordinates[]>([]);
  const [polygonClosed, setPolygonClosed] = useState(false);
  const [isDrawingPolygon, setIsDrawingPolygon] = useState(false);
  const [polygonScanLoading, setPolygonScanLoading] = useState(false);
  const [polygonQuickScan, setPolygonQuickScan] = useState<PolygonQuickScanResult | null>(null);

  const activePolygonAoi = useMemo(
    () => (polygonClosed && polygonVertices.length >= 3 ? computePolygonMetrics(polygonVertices) : null),
    [polygonClosed, polygonVertices]
  );

  // Place search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  // Active analysis state
  const [report, setReport] = useState<SiteAnalysisReport | null>(null);
  const [timelapseReport, setTimelapseReport] = useState<TimelapseAnalysisReport | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [depthFilter, setDepthFilter] = useState<DepthRangeFilter>(DEFAULT_DEPTH_FILTER);
  const [calibration, setCalibration] = useState<CalibrationConfig>(() => {
    try {
      const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY);
      if (!raw) return DEFAULT_CALIBRATION_CONFIG;
      return {
        ...DEFAULT_CALIBRATION_CONFIG,
        ...(JSON.parse(raw) as Partial<CalibrationConfig>),
      };
    } catch {
      return DEFAULT_CALIBRATION_CONFIG;
    }
  });
  const [showHillshadeLayer, setShowHillshadeLayer] = useState(false);
  const [showCropMarkLayer, setShowCropMarkLayer] = useState(false);
  const [showPaleoDrainageLayer, setShowPaleoDrainageLayer] = useState(false);
  const [showFieldGridLayer, setShowFieldGridLayer] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [deepAnalysisSubject, setDeepAnalysisSubject] = useState<PointAnalysisSubject | null>(null);
  const [projectedPoints, setProjectedPoints] = useState<ProjectedMapPoint[]>([]);
  const [showThermalLayer, setShowThermalLayer] = useState<boolean>(false);
  const [thermalPhase, setThermalPhase] = useState<ThermalAnomalyPhase>('diurnal_inversion');
  const [sharedThermalData, setSharedThermalData] = useState<ThermalInfraredAnomalyData | null>(null);
  const [showMagneticLayer, setShowMagneticLayer] = useState<boolean>(true);
  const [magneticMode, setMagneticMode] = useState<MagneticAnomalyMode>('rtp');
  const [sharedMagneticData, setSharedMagneticData] = useState<MagneticAnomalyData | null>(null);
  const [isMeasuringDistance, setIsMeasuringDistance] = useState<boolean>(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [scanStageIdx, setScanStageIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Saved reports archive (localStorage)
  const [savedReports, setSavedReports] = useState<SiteAnalysisReport[]>(() => loadSavedReports());
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedReports.slice(0, 20)));
    } catch {
      // Ignore storage quota issues
    }
  }, [savedReports]);

  // Cycle progress stage labels while scanning
  useEffect(() => {
    if (!analyzing) return;
    setScanStageIdx(0);
    const timer = window.setInterval(() => {
      setScanStageIdx((i) => (i + 1) % SCAN_STAGES.length);
    }, 2800);
    return () => window.clearInterval(timer);
  }, [analyzing]);

  const applyCoordinates = (
    coords: GeoCoordinates,
    options?: { jumpMap?: boolean; switchToMap?: boolean; keepPolygon?: boolean }
  ) => {
    const cleanLat = Number(coords.lat.toFixed(6));
    const cleanLng = Number(coords.lng.toFixed(6));
    const movedFar =
      Math.abs(cleanLat - coordinates.lat) > 0.002 ||
      Math.abs(cleanLng - coordinates.lng) > 0.002;

    setCoordinates({ lat: cleanLat, lng: cleanLng });
    setLatInput(String(cleanLat));
    setLngInput(String(cleanLng));
    setErrorMsg(null);

    if (!options?.keepPolygon) {
      setPolygonVertices([]);
      setPolygonClosed(false);
      setIsDrawingPolygon(false);
      setPolygonQuickScan(null);
      if (movedFar) {
        setProjectedPoints([]);
      }
    }

    if (options?.jumpMap !== false) {
      setMapFocusNonce((n) => n + 1);
    }
    if (options?.switchToMap) {
      setStageMode('map2d');
    }
  };

  // Live-sync typed coordinates to the map after a brief pause so users see the map jump immediately
  useEffect(() => {
    const parsedLat = parseSingleCoordinate(latInput, 'lat');
    const parsedLng = parseSingleCoordinate(lngInput, 'lng');
    if (parsedLat === null || parsedLng === null) return;
    if (
      Math.abs(parsedLat - coordinates.lat) < 1e-6 &&
      Math.abs(parsedLng - coordinates.lng) < 1e-6
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      const movedFar =
        Math.abs(parsedLat - coordinates.lat) > 0.002 ||
        Math.abs(parsedLng - coordinates.lng) > 0.002;
      setCoordinates({ lat: parsedLat, lng: parsedLng });
      // Release any previous polygon immediately when the user enters new coordinates
      setPolygonVertices([]);
      setPolygonClosed(false);
      setIsDrawingPolygon(false);
      setPolygonQuickScan(null);
      if (movedFar) {
        setProjectedPoints([]);
      }
      setMapFocusNonce((n) => n + 1);
      setErrorMsg(null);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [latInput, lngInput, coordinates.lat, coordinates.lng]);

  const handleLatInputChange = (val: string) => {
    const pair = parseCoordinatePair(val);
    if (pair) {
      applyCoordinates(pair, { jumpMap: true, switchToMap: true });
      return;
    }
    setLatInput(val);
  };

  const handleLngInputChange = (val: string) => {
    const pair = parseCoordinatePair(val);
    if (pair) {
      applyCoordinates(pair, { jumpMap: true, switchToMap: true });
      return;
    }
    setLngInput(val);
  };

  const handleManualCoordinatesSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    // Check if either field contains a pasted full coordinate pair or Google Maps URL
    const combinedPair = parseCoordinatePair(latInput) ?? parseCoordinatePair(lngInput);
    if (combinedPair) {
      applyCoordinates(combinedPair, { jumpMap: true, switchToMap: true });
      return;
    }

    const parsedLat = parseSingleCoordinate(latInput, 'lat');
    const parsedLng = parseSingleCoordinate(lngInput, 'lng');
    if (parsedLat === null || parsedLng === null) {
      setErrorMsg(
        'تعذر قراءة الإحداثيات المدخلة. يرجى إدخال خط العرض (بين -85 و 85) وخط الطول (بين -180 و 180) مثل: 32.2808 و 35.8914.'
      );
      return;
    }

    applyCoordinates({ lat: parsedLat, lng: parsedLng }, { jumpMap: true, switchToMap: true });
  };

  const handleSearchPlaces = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    // Support direct paste of coordinates (decimal, Arabic numerals, DMS, cardinal N/E, or Google Maps links)
    const parsedPair = parseCoordinatePair(trimmed);
    if (parsedPair) {
      applyCoordinates(parsedPair, { jumpMap: true, switchToMap: true });
      setSearchResults([]);
      return;
    }

    setSearching(true);
    setErrorMsg(null);
    try {
      const res = await ownerFetch(`/api/search-place?q=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر البحث عن الموقع');
      const results = (data.results || []) as PlaceSearchResult[];
      setSearchResults(results);
      if (results.length === 0) {
        setErrorMsg('لم يتم العثور على نتائج لهذا البحث. جرّب اسم مدينة أقرب أو الصق الإحداثيات مباشرة.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر البحث عن الموقع حالياً.');
    } finally {
      setSearching(false);
    }
  };

  const handleToggleDrawingPolygon = () => {
    setStageMode('map2d');
    if (isDrawingPolygon) {
      setIsDrawingPolygon(false);
      return;
    }
    setIsMeasuringDistance(false);
    // Always start a clean new polygon if a previous polygon is already closed
    if (polygonClosed || polygonVertices.length > 0) {
      setPolygonVertices([]);
      setPolygonClosed(false);
      setPolygonQuickScan(null);
    }
    setIsDrawingPolygon(true);
  };

  const handleToggleMeasuringDistance = () => {
    setStageMode('map2d');
    setIsMeasuringDistance((prev) => {
      const next = !prev;
      if (next) setIsDrawingPolygon(false);
      return next;
    });
  };

  const handleAddPolygonVertex = (pt: GeoCoordinates) => {
    setPolygonVertices((prev) => [...prev.slice(0, 29), pt]);
    setPolygonClosed(false);
    setPolygonQuickScan(null);
  };

  const handleMovePolygonVertex = (index: number, pt: GeoCoordinates) => {
    setPolygonVertices((prev) => prev.map((v, i) => (i === index ? pt : v)));
    setPolygonQuickScan(null);
  };

  const handleUndoPolygonVertex = () => {
    setPolygonVertices((prev) => prev.slice(0, -1));
    setPolygonClosed(false);
    setPolygonQuickScan(null);
  };

  const handleClosePolygon = () => {
    if (polygonVertices.length < 3) {
      setErrorMsg('يرجى وضع 3 نقاط على الأقل على الخريطة لإغلاق المضلع.');
      return;
    }
    setPolygonClosed(true);
    setIsDrawingPolygon(false);
    const metrics = computePolygonMetrics(polygonVertices);
    if (metrics) {
      applyCoordinates(metrics.centroid, { jumpMap: false, keepPolygon: true });
    }
  };

  const handleClearPolygon = () => {
    setPolygonVertices([]);
    setPolygonClosed(false);
    setIsDrawingPolygon(false);
    setPolygonQuickScan(null);
  };

  const handleCreateSquarePolygon = () => {
    const sq = buildSquarePolygonAround(coordinates, 20); // Tight 40m x 40m = 1,600 m2 (1.6 donums)
    setPolygonVertices(sq);
    setPolygonClosed(true);
    setIsDrawingPolygon(false);
    setPolygonQuickScan(null);
    setStageMode('map2d');
    setMapFocusNonce((n) => n + 1);
  };

  const handleExportPolygonKml = () => {
    if (!activePolygonAoi) return;
    const kml = buildPolygonKml(activePolygonAoi, report?.locationName || 'Rasid-Alpha-Polygon-AOI');
    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `polygon-aoi-${activePolygonAoi.centroid.lat.toFixed(4)}-${activePolygonAoi.centroid.lng.toFixed(4)}.kml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runFreePolygonQuickScan = async () => {
    if (!activePolygonAoi) {
      setErrorMsg('يرجى رسم مضلع وإغلاقه أولاً (3 نقاط على الأقل) قبل تشغيل فحص المضلع.');
      return;
    }
    setPolygonScanLoading(true);
    setErrorMsg(null);
    try {
      const res = await ownerFetch('/api/polygon-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vertices: activePolygonAoi.vertices }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إجراء الفحص الفوري للمضلع.');
      setPolygonQuickScan(data as PolygonQuickScanResult);
      setStageMode('map2d');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إجراء فحص المضلع حالياً.');
    } finally {
      setPolygonScanLoading(false);
    }
  };

  const runSatelliteAnalysis = async (
    overrideCoords?: GeoCoordinates,
    overrideRadius?: number,
    ignorePolygon = false,
    stayInCurrentSection = false
  ) => {
    const usePolygon = !ignorePolygon ? activePolygonAoi : null;
    let targetCoords = overrideCoords;
    if (!targetCoords && usePolygon) {
      targetCoords = usePolygon.centroid;
    }
    if (!targetCoords) {
      const pasted = parseCoordinatePair(latInput) ?? parseCoordinatePair(lngInput);
      if (pasted) {
        targetCoords = pasted;
      } else {
        const parsedLat = parseSingleCoordinate(latInput, 'lat');
        const parsedLng = parseSingleCoordinate(lngInput, 'lng');
        if (parsedLat === null || parsedLng === null) {
          setErrorMsg(
            'يرجى إدخال إحداثيات جغرافية صحيحة (خط العرض بين -85 و 85، وخط الطول بين -180 و 180).'
          );
          return;
        }
        targetCoords = { lat: parsedLat, lng: parsedLng };
      }
    }

    const effectiveRadius =
      typeof overrideRadius === 'number' && Number.isFinite(overrideRadius)
        ? Math.max(10, Math.min(1500, Math.round(overrideRadius)))
        : radiusMeters;

    applyCoordinates(targetCoords, { jumpMap: true, keepPolygon: Boolean(usePolygon) });
    setAnalyzing(true);
    setErrorMsg(null);
    setSelectedTargetId(null);

    try {
      const res = await ownerFetch('/api/analyze-site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: targetCoords.lat,
          lng: targetCoords.lng,
          radiusMeters: usePolygon ? usePolygon.boundingRadiusMeters : effectiveRadius,
          ...(usePolygon ? { polygon: usePolygon.vertices } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'فشل إتمام المسح الفضائي للموقع.');
      }
      const nextReport = data as SiteAnalysisReport;
      setReport(nextReport);
      setSavedReports((prev) => [nextReport, ...prev.filter((r) => r.id !== nextReport.id)]);
      if (!stayInCurrentSection) {
        setActiveSection('earth_studio');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء الاتصال بخدمة التحليل.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleChangeStudyRadiusFrom3D = (newRadius: number) => {
    const clean = Math.max(10, Math.min(1500, Math.round(newRadius)));
    setRadiusMeters(clean);
    setPolygonVertices([]);
    setPolygonClosed(false);
    setPolygonQuickScan(null);
    const center = report?.coordinates ?? coordinates;
    void runSatelliteAnalysis(center, clean, true, true);
  };

  const handleExportReport = (targetReport: SiteAnalysisReport) => {
    const blob = new Blob([JSON.stringify(targetReport, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rasid-alard-${targetReport.coordinates.lat.toFixed(4)}-${targetReport.coordinates.lng.toFixed(4)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleInspectTargetIn3D = (target: SubsurfaceTarget) => {
    setSelectedTargetId(target.id);
    setActiveSection('view3d');
  };

  const enrichProjectedPoint = (point: ProjectedMapPoint): ProjectedMapPoint => {
    const origin = point.originCenter ?? report?.coordinates ?? coordinates;
    const cleanOrigin: GeoCoordinates = {
      lat: Number(origin.lat.toFixed(6)),
      lng: Number(origin.lng.toFixed(6)),
    };
    const cleanLat = Number(point.lat.toFixed(6));
    const cleanLng = Number(point.lng.toFixed(6));
    const geo = latLngToOffsetMeters(cleanOrigin, { lat: cleanLat, lng: cleanLng });
    const sampledElev =
      typeof point.elevationM === 'number' && Number.isFinite(point.elevationM) && point.elevationM !== 0
        ? Number(point.elevationM.toFixed(1))
        : bilinearSampleDemAtLatLng(report?.dem, cleanLat, cleanLng, cleanOrigin);
    const microRingRadiusM = Math.max(4, Math.min(15, Math.round((report?.radiusMeters ?? radiusMeters) * 0.2)));
    const surroundingPoints =
      point.surroundingPoints && point.surroundingPoints.length > 0
        ? point.surroundingPoints
        : buildSurroundingPoints({ lat: cleanLat, lng: cleanLng }, microRingRadiusM, report?.dem, 4);

    return {
      ...point,
      lat: cleanLat,
      lng: cleanLng,
      elevationM: sampledElev,
      originCenter: cleanOrigin,
      distanceFromCenterM: geo.distanceM,
      bearingFromCenterDeg: geo.bearingDeg,
      bearingAr: geo.bearingAr,
      surroundingPoints,
    };
  };

  const handleProjectPointToMap = (point: ProjectedMapPoint) => {
    const enriched = enrichProjectedPoint(point);
    setProjectedPoints((prev) => {
      const filtered = prev.filter((p) => p.id !== enriched.id);
      return [enriched, ...filtered].slice(0, 20);
    });
    // Keep the user's exact requested study center intact (never overwrite latInput/lngInput/coordinates!)
    setActiveSection('survey');
    setStageMode('map2d');
    setProjectionFocusNonce((n) => n + 1);
  };

  const handleProjectPointsBatchToMap = (points: ProjectedMapPoint[]) => {
    if (points.length === 0) return;
    const enrichedBatch = points.map(enrichProjectedPoint);
    setProjectedPoints((prev) => {
      const incomingIds = new Set(enrichedBatch.map((p) => p.id));
      const kept = prev.filter((p) => !incomingIds.has(p.id));
      return [...enrichedBatch, ...kept].slice(0, 25);
    });
    // Keep the user's exact requested study center intact and frame requested center + projected + surrounding points
    setActiveSection('survey');
    setStageMode('map2d');
    setProjectionFocusNonce((n) => n + 1);
  };

  const renderEmptyReportPrompt = (sectionTitle: string) => (
    <div className="max-w-2xl mx-auto my-20 px-6 text-center space-y-5">
      <div className="w-12 h-12 rounded-md bg-[#0F1622] border border-[#223044] mx-auto flex items-center justify-center">
        <Radar className="w-6 h-6 text-amber-400" />
      </div>
      <div className="space-y-2">
        <h2 className="text-xl font-bold text-slate-100">{sectionTitle}</h2>
        <p className="text-sm text-slate-400 leading-relaxed">
          لم يتم تنفيذ مسح فضائي بعد. يمكنك تشغيل التحليل الشامل الآن للإحداثيات المحددة (
          <span className="font-mono text-slate-200" dir="ltr">
            {coordinates.lat.toFixed(4)}°, {coordinates.lng.toFixed(4)}°
          </span>
          ) لبناء النموذج ثلاثي الأبعاد والتقرير الجيولوجي والأرشيفي.
        </p>
      </div>
      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          disabled={analyzing}
          onClick={() => runSatelliteAnalysis()}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 rounded-md transition-colors whitespace-nowrap"
        >
          {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radar className="w-4 h-4" />}
          <span>{analyzing ? 'جارٍ المسح الفضائي...' : 'بدء المسح الفضائي للموقع'}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('survey')}
          className="px-4 py-2.5 text-sm font-medium bg-[#0F1622] hover:bg-[#162032] text-slate-200 border border-[#223044] rounded-md transition-colors whitespace-nowrap"
        >
          تحديد موقع على الخريطة
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#080C12] text-slate-100">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="h-14 px-5 border-b border-[#1E2A3C] bg-[#0A0F17] flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            setActiveSection('survey');
            setStageMode('map2d');
          }}
          className="text-lg font-bold tracking-tight text-slate-100 hover:text-amber-400 transition-colors whitespace-nowrap shrink-0"
        >
          راصد ألفا
        </button>

        {/* Zone 2: Clean Single-Line Text Nav Links */}
        <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
          {(
            [
              { id: 'earth_studio', label: 'استوديو التحليل' },
              { id: 'gravity_pipeline', label: 'الجاذبية الدقيقة' },
              { id: 'survey', label: 'الخريطة' },
              { id: 'results', label: 'نتائج البحث' },
              { id: 'corona_arch', label: 'أطلس كورونا' },
              { id: 'view3d', label: 'المجسم 3D' },
              { id: 'insar', label: 'رادار InSAR' },
              { id: 'compare', label: 'مقارنة' },
            ] as const
          ).map((item) => {
            const isActive =
              activeSection === item.id ||
              (item.id === 'results' &&
                activeSection !== 'earth_studio' &&
                activeSection !== 'gravity_pipeline' &&
                activeSection !== 'survey' &&
                activeSection !== 'corona_arch' &&
                activeSection !== 'view3d' &&
                activeSection !== 'insar' &&
                activeSection !== 'compare');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'survey') {
                    setStageMode('map2d');
                  }
                  setActiveSection(item.id);
                }}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'border-amber-400 text-amber-300'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#162032] hover:bg-[#1E2C44] text-slate-100 border border-[#26364F] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span>سجل المواقع ({savedReports.length})</span>
          </button>
          <OwnerSignOutButton />
        </div>
      </header>

      {/* Active Analysis Progress Banner */}
      {analyzing && (
        <div className="bg-[#111A28] border-b border-amber-500/40 px-5 py-2.5 flex items-center justify-center gap-3 text-xs text-amber-200">
          <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
          <span>{SCAN_STAGES[scanStageIdx]}</span>
        </div>
      )}

      {/* Error Notice */}
      {errorMsg && (
        <div className="bg-rose-950/70 border-b border-rose-500/40 px-5 py-2.5 flex items-center justify-between gap-4 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-300 hover:text-white underline shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-h-0">
        {activeSection === 'earth_studio' && (
          <div className="flex-1 overflow-y-auto">
            <EarthDesktopStudioView
              initialCoordinates={coordinates}
              initialRadiusMeters={radiusMeters}
              autoTriggerKey={report?.timestamp ?? ''}
              onCoordinatesChange={(c) => setCoordinates(c)}
            />
          </div>
        )}

        {activeSection === 'gravity_pipeline' && (
          <div className="flex-1 overflow-y-auto">
            <GravityCavityPipelineView activeReport={report} />
          </div>
        )}

        {activeSection === 'survey' && (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-[calc(100vh-3.5rem)]">
            {/* Parameter & Coordinate Control Column (RTL Right Side) */}
            <aside className="lg:col-span-4 xl:col-span-3 bg-[#0C121C] border-l border-[#1E2A3C] p-5 flex flex-col justify-between gap-6 overflow-y-auto">
              <div className="space-y-6">
                {/* Intro Headline */}
                <div className="space-y-1.5">
                  <h1 className="text-base font-bold text-slate-100">
                    إدخال الإحداثيات والمسح عبر الأقمار الصناعية
                  </h1>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    أدخل الإحداثيات أو انقر على الخريطة الفضائية لتحليل الرطوبة، المعادن، المياه
                    الجوفية والفراغات، والأرشيف العثماني والروماني وتحويلها إلى خريطة 3D.
                  </p>
                </div>

                {/* Place or Coordinates Search */}
                <form onSubmit={handleSearchPlaces} className="space-y-2">
                  <label className="block text-xs font-medium text-slate-300">
                    البحث باسم الموقع أو لصق الإحداثيات
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="مثال: البتراء، تدمر، أو 32.28, 35.89"
                        className="w-full bg-[#080C12] border border-[#223044] focus:border-amber-500 rounded-md px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searching}
                      className="px-3 py-2 bg-[#162032] hover:bg-[#1E2C44] border border-[#26364F] text-slate-200 rounded-md transition-colors shrink-0"
                      title="بحث"
                    >
                      {searching ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Search className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  {searchResults.length > 0 && (
                    <div className="bg-[#080C12] border border-[#223044] rounded-md divide-y divide-[#1A2434] max-h-44 overflow-y-auto">
                      {searchResults.map((res, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            applyCoordinates(
                              { lat: res.lat, lng: res.lng },
                              { jumpMap: true, switchToMap: true }
                            );
                            setSearchResults([]);
                            setSearchQuery(res.displayName.split(',')[0] || '');
                          }}
                          className="w-full text-right px-3 py-2 text-xs text-slate-300 hover:bg-[#141E2E] hover:text-amber-300 transition-colors flex items-start gap-2"
                        >
                          <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span className="line-clamp-2">{res.displayName}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </form>

                {/* Manual Lat / Lng Inputs with Explicit Go-To-Map Action */}
                <form onSubmit={handleManualCoordinatesSubmit} className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="lat-input"
                        className="block text-xs font-medium text-slate-400"
                      >
                        خط العرض (Lat)
                      </label>
                      <input
                        id="lat-input"
                        type="text"
                        dir="ltr"
                        value={latInput}
                        onChange={(e) => handleLatInputChange(e.target.value)}
                        placeholder="32.2808"
                        className="w-full bg-[#080C12] border border-[#223044] focus:border-amber-500 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="lng-input"
                        className="block text-xs font-medium text-slate-400"
                      >
                        خط الطول (Lng)
                      </label>
                      <input
                        id="lng-input"
                        type="text"
                        dir="ltr"
                        value={lngInput}
                        onChange={(e) => handleLngInputChange(e.target.value)}
                        placeholder="35.8914"
                        className="w-full bg-[#080C12] border border-[#223044] focus:border-amber-500 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 px-3 text-xs font-semibold bg-[#162032] hover:bg-[#1E2E47] text-amber-300 border border-amber-500/40 rounded-md transition-colors flex items-center justify-center gap-2"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>الانتقال إلى الإحداثيات على الخريطة</span>
                  </button>
                </form>

                {/* Custom Polygon AOI Constraining Card */}
                <div className="bg-[#080C12] border border-[#223044] rounded-md p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <PenTool className="w-3.5 h-3.5 text-amber-400" />
                      <span>تضييق التحليل بمضلع مخصص</span>
                    </span>
                    {activePolygonAoi && (
                      <button
                        type="button"
                        onClick={handleClearPolygon}
                        className="text-[11px] text-rose-400 hover:text-rose-300 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>مسح</span>
                      </button>
                    )}
                  </div>

                  {activePolygonAoi ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums">
                        <div className="bg-[#0F1622] border border-[#1E2A3C] rounded p-2">
                          <div className="text-slate-400 font-sans">المساحة الدقيقة</div>
                          <div className="text-amber-300 font-bold mt-0.5">
                            {activePolygonAoi.areaSqMeters.toLocaleString('en-US')} م² ({activePolygonAoi.areaDonums} دونم)
                          </div>
                        </div>
                        <div className="bg-[#0F1622] border border-[#1E2A3C] rounded p-2">
                          <div className="text-slate-400 font-sans">المحيط / الرؤوس</div>
                          <div className="text-slate-200 font-bold mt-0.5">
                            {activePolygonAoi.perimeterMeters} م ({activePolygonAoi.vertices.length} نقاط)
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={handleToggleDrawingPolygon}
                          className="py-1.5 px-2 text-[11px] font-semibold bg-[#141E2E] hover:bg-[#1B2940] text-amber-300 border border-amber-500/40 rounded transition-colors flex items-center justify-center gap-1"
                        >
                          <PenTool className="w-3 h-3" />
                          <span>رسم مضلع جديد</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCreateSquarePolygon}
                          className="py-1.5 px-2 text-[11px] font-medium bg-[#141E2E] hover:bg-[#1B2940] text-sky-300 border border-[#26364F] rounded transition-colors flex items-center justify-center gap-1"
                        >
                          <Square className="w-3 h-3" />
                          <span>مربع 40×40م جديد</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={polygonScanLoading}
                          onClick={runFreePolygonQuickScan}
                          className="py-1.5 px-2 text-[11px] font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 rounded transition-colors flex items-center justify-center gap-1"
                        >
                          {polygonScanLoading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Radar className="w-3 h-3" />
                          )}
                          <span>فحص المضلع (مجاني)</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleExportPolygonKml}
                          className="py-1.5 px-2 text-[11px] font-medium bg-[#141E2E] hover:bg-[#1B2940] text-slate-200 border border-[#26364F] rounded transition-colors flex items-center justify-center gap-1"
                        >
                          <Download className="w-3 h-3 text-amber-400" />
                          <span>تصدير KML للحقل</span>
                        </button>
                      </div>

                      {polygonQuickScan && (
                        <div className="bg-[#0F1622] border border-[#223044] rounded p-2.5 space-y-2 text-[11px]">
                          <div className="font-semibold text-sky-300">
                            نتائج الفحص الفعلي داخل المضلع ({polygonQuickScan.interiorPointCount} نقطة DEM)
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 font-mono tabular-nums text-slate-300">
                            <div>الارتفاع: {polygonQuickScan.dem.minElevation}–{polygonQuickScan.dem.maxElevation} م</div>
                            <div>فارق التضاريس: {polygonQuickScan.dem.reliefMeters} م</div>
                            <div>انحدار: {polygonQuickScan.dem.averageSlopeDeg}°</div>
                            <div>رطوبة عميقة: {polygonQuickScan.moisture.deepMoisturePct}%</div>
                          </div>
                          {polygonQuickScan.anomalies.length > 0 ? (
                            <div className="space-y-1 border-t border-[#1E2A3C] pt-1.5">
                              <div className="text-amber-300 font-medium">
                                شذوذات تضاريسية مرصودة داخل المضلع ({polygonQuickScan.anomalies.length}):
                              </div>
                              {polygonQuickScan.anomalies.slice(0, 3).map((a) => (
                                <div key={a.id} className="text-slate-400 leading-snug">
                                  • <strong className="text-slate-200">{a.kind}</strong> ({a.deltaFromMeanM >= 0 ? '+' : ''}{a.deltaFromMeanM}م)
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-slate-400 border-t border-[#1E2A3C] pt-1.5">
                              سطح المضلع متجانس طبوغرافياً دون انخفاضات أو بروزات حادة على مقياس DEM.
                            </div>
                          )}
                          {(() => {
                            const polyRisk = computeLandslideRisk({
                              dem: polygonQuickScan.dem,
                              moisture: polygonQuickScan.moisture,
                            });
                            return (
                              <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-slate-300 font-semibold">
                                    خطورة الانهيار والتربة الهشة:
                                  </span>
                                  <span
                                    className={`font-bold ${
                                      polyRisk.riskScore >= 75
                                        ? 'text-rose-400'
                                        : polyRisk.riskScore >= 52
                                          ? 'text-orange-400'
                                          : polyRisk.riskScore >= 30
                                            ? 'text-amber-300'
                                            : 'text-emerald-400'
                                    }`}
                                  >
                                    {polyRisk.riskLevel} ({polyRisk.riskScore}/100)
                                  </span>
                                </div>
                                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                                  معامل الأمان FoS: {polyRisk.factorOfSafety.toFixed(2)} · هشاشة التربة:{' '}
                                  {polyRisk.soilFragilityPct}% · أقصى انحدار: {polyRisk.maxLocalSlopeDeg}°
                                </div>
                              </div>
                            );
                          })()}
                          {polygonQuickScan.indicativeTargets?.length > 0 && (() => {
                            const visiblePolyTargets = filterTargetsByDepth(
                              polygonQuickScan.indicativeTargets,
                              depthFilter
                            );
                            const polyFilterActive = isDepthFilterActive(depthFilter);
                            return (
                            <div className="space-y-1.5 border-t border-[#1E2A3C] pt-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-amber-300 font-semibold">
                                  مؤشرات الأشكال والأعماق (
                                  {polyFilterActive
                                    ? `${visiblePolyTargets.length}/${polygonQuickScan.indicativeTargets.length}`
                                    : polygonQuickScan.indicativeTargets.length}
                                  ):
                                </span>
                                {polyFilterActive && (
                                  <button
                                    type="button"
                                    onClick={() => setDepthFilter(DEFAULT_DEPTH_FILTER)}
                                    className="text-[10px] text-emerald-300 hover:underline shrink-0"
                                  >
                                    إلغاء فلتر العمق
                                  </button>
                                )}
                              </div>
                              <div className="space-y-1.5">
                                {visiblePolyTargets.length === 0 ? (
                                  <div className="bg-[#080C12] border border-[#1E2A3C] rounded px-2 py-2 text-[10.5px] text-slate-400">
                                    لا توجد أهداف ضمن نطاق {describeDepthFilterAr(depthFilter)}.
                                  </div>
                                ) : (
                                  visiblePolyTargets.map((t) => {
                                    const metalInfo = resolveTargetMetalNature(t);
                                    return (
                                      <div
                                        key={t.id}
                                        className="bg-[#080C12] border border-[#1E2A3C] rounded px-2 py-1.5 space-y-0.5"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="text-slate-200 font-semibold truncate">
                                            {t.label}
                                          </span>
                                          <span className="font-mono text-[10px] text-amber-300 shrink-0 tabular-nums">
                                            عمق ~{t.depthMeters}م · ~{t.estimatedVolumeM3}م³
                                          </span>
                                        </div>
                                        {metalInfo.nature && (
                                          <div
                                            className={`text-[10px] font-semibold ${
                                              metalInfo.nature === 'natural_mineralization'
                                                ? 'text-emerald-400'
                                                : 'text-yellow-300'
                                            }`}
                                          >
                                            التمييز: {metalInfo.badgeAr}
                                          </div>
                                        )}
                                        <div className="text-[10px] text-slate-400 leading-snug">
                                          الشكل التقريبي: {t.estimatedShapeAr} ({t.dimensionsLabel})
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                            );
                          })()}
                          <div className="border-t border-[#1E2A3C] pt-2 text-[10px] text-amber-200/90 leading-relaxed flex items-start gap-1.5">
                            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                            <span>
                              الأشكال والأعماق والأحجام المعروضة تقديرات احتمالية استرشادية؛ للتحقق الفعلي صدّر ملف KML واستخدم جهاز GPR أو Magnetometer ميدانياً.
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        ارسم مضلعاً حول الإحداثيات لحصر الارتفاعات والرطوبة والمسح داخل حدودك بالضبط.
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={handleToggleDrawingPolygon}
                          className={`py-1.5 px-2 text-[11px] font-semibold rounded border transition-colors flex items-center justify-center gap-1 ${
                            isDrawingPolygon
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-[#141E2E] hover:bg-[#1B2940] text-amber-300 border-amber-500/40'
                          }`}
                        >
                          <PenTool className="w-3 h-3" />
                          <span>{isDrawingPolygon ? 'جارٍ الرسم...' : 'رسم مضلع يدوي'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCreateSquarePolygon}
                          className="py-1.5 px-2 text-[11px] font-medium bg-[#141E2E] hover:bg-[#1B2940] text-sky-300 border border-[#26364F] rounded transition-colors flex items-center justify-center gap-1"
                        >
                          <Square className="w-3 h-3" />
                          <span>مربع 40×40م</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Focused Study Area Selector (supports tight micro-plots from 20x20m up to 3000x3000m) */}
                {!activePolygonAoi && (
                  <div className="bg-[#080C12] border border-[#223044] rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="text-slate-300 font-medium">مساحة المقطع المدروس (2D / 3D)</span>
                      <span className="font-mono text-amber-400 tabular-nums text-[11px]">
                        {radiusMeters * 2}×{radiusMeters * 2} م (
                        {(((radiusMeters * 2) ** 2) / 1000).toFixed(1)} دونم)
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {(
                        [
                          { r: 20, label: '40×40م' },
                          { r: 50, label: '100×100م' },
                          { r: 100, label: '200×200م' },
                          { r: 250, label: '500×500م' },
                          { r: 500, label: '1×1كم' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.r}
                          type="button"
                          onClick={() => setRadiusMeters(opt.r)}
                          className={`py-1.5 text-[10px] font-mono rounded border transition-colors tabular-nums ${
                            radiusMeters === opt.r
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-bold'
                              : 'bg-[#0F1622] border-[#223044] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <label htmlFor="custom-radius-input" className="text-[11px] text-slate-400 whitespace-nowrap">
                        نصف قطر مخصص (م):
                      </label>
                      <input
                        id="custom-radius-input"
                        type="number"
                        min={10}
                        max={1500}
                        step={5}
                        dir="ltr"
                        value={radiusMeters}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) {
                            setRadiusMeters(Math.max(10, Math.min(1500, Math.round(v))));
                          }
                        }}
                        className="w-24 bg-[#0F1622] border border-[#26364F] focus:border-amber-500 rounded px-2 py-1 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
                      />
                      <span className="text-[10px] text-slate-500">(10م إلى 1500م)</span>
                    </div>
                  </div>
                )}

                {/* Primary Scan Action CTA */}
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => runSatelliteAnalysis()}
                    className="w-full py-2.5 px-4 text-sm font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 rounded-md transition-colors flex items-center justify-center gap-2"
                  >
                    {analyzing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جارٍ المسح والتحليل الفضائي...</span>
                      </>
                    ) : (
                      <>
                        <Radar className="w-4 h-4" />
                        <span>
                          {activePolygonAoi
                            ? `بدء المسح الشامل داخل المضلع (${activePolygonAoi.areaDonums} دونم)`
                            : 'بدء المسح الفضائي الشامل'}
                        </span>
                      </>
                    )}
                  </button>
                  {report && (
                    <button
                      type="button"
                      onClick={() => setActiveSection('results')}
                      className="w-full py-2.5 px-4 text-xs font-semibold bg-[#141E2E] hover:bg-[#1B2940] text-amber-300 border border-amber-500/50 rounded-md transition-colors flex items-center justify-center gap-2"
                    >
                      <LayoutGrid className="w-4 h-4 text-amber-400" />
                      <span>عرض بطاقات نتائج البحث ({report.locationName})</span>
                    </button>
                  )}
                </div>

                {/* Active Report Quick Snapshot inside Sidebar */}
                {report && (
                  <div className="pt-4 border-t border-[#1E2A3C] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200 truncate">
                        ملخص: {report.locationName}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleExportReport(report)}
                        className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 shrink-0"
                      >
                        <Download className="w-3 h-3" />
                        <span>تصدير</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                        <div className="text-[11px] text-slate-400">الارتفاع</div>
                        <div className="font-mono font-semibold text-slate-100 mt-0.5 tabular-nums">
                          {report.dem.centerElevation} م
                        </div>
                      </div>
                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                        <div className="text-[11px] text-slate-400">الرطوبة العميقة</div>
                        <div className="font-mono font-semibold text-sky-400 mt-0.5 tabular-nums">
                          {report.moisture.deepMoisturePct}%
                        </div>
                      </div>
                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                        <div className="text-[11px] text-slate-400">مياه جوفية</div>
                        <div className="font-mono font-semibold text-sky-300 mt-0.5 tabular-nums">
                          {report.subsurface.groundwaterProbabilityPct}% (~
                          {report.subsurface.estimatedWaterTableDepthM}م)
                        </div>
                      </div>
                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
                        <div className="text-[11px] text-slate-400">فراغات محتملة</div>
                        <div className="font-mono font-semibold text-amber-300 mt-0.5 tabular-nums">
                          {report.subsurface.voidProbabilityPct}%
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </aside>

            {/* Primary Interactive Viewport Stage (2D Satellite / 3D Terrain & Subsurface Toggle) */}
            <section className="lg:col-span-8 xl:col-span-9 flex flex-col min-h-[540px] bg-[#080C12]">
              {/* Workspace Sub-Bar */}
              <div className="px-4 py-2.5 bg-[#0B1018] border-b border-[#1E2A3C] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 bg-[#080C12] p-0.5 rounded border border-[#223044]">
                  <button
                    type="button"
                    onClick={() => setStageMode('map2d')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      stageMode === 'map2d'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Mountain className="w-3.5 h-3.5" />
                    <span>الخريطة الفضائية 2D</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageMode('model3d')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      stageMode === 'model3d'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>النموذج ثلاثي الأبعاد 3D</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageMode('profile')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      stageMode === 'profile'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Ruler className="w-3.5 h-3.5" />
                    <span>المقطع العرضي والطولي</span>
                  </button>
                </div>

                {/* Quick Global Toggle for Ground Thermal Infrared Anomaly (TIR) across 2D & 3D */}
                <button
                  type="button"
                  onClick={() => setShowThermalLayer((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showThermalLayer
                      ? 'bg-orange-500/20 border-orange-400 text-orange-200'
                      : 'bg-[#080C12] border-[#223044] text-slate-300 hover:border-orange-500/60 hover:text-orange-200'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5 text-orange-400" />
                  <span>
                    {showThermalLayer && sharedThermalData
                      ? `الشذوذ الحراري TIR (${sharedThermalData.voidCandidates.length} بؤر فراغ)`
                      : 'طبقة الشذوذ الحراري TIR'}
                  </span>
                </button>

                {/* Quick Global Toggle for Ground Magnetic Anomaly Mapping (nT / RTP / |AS|) across 2D & 3D */}
                <button
                  type="button"
                  onClick={() => setShowMagneticLayer((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showMagneticLayer
                      ? 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200'
                      : 'bg-[#080C12] border-[#223044] text-slate-300 hover:border-fuchsia-500/60 hover:text-fuchsia-200'
                  }`}
                >
                  <Magnet className="w-3.5 h-3.5 text-fuchsia-400" />
                  <span>
                    {showMagneticLayer && sharedMagneticData
                      ? `الشذوذ المغناطيسي (${sharedMagneticData.oreCandidates.length} بؤر خام)`
                      : 'طبقة الشذوذ المغناطيسي'}
                  </span>
                </button>

                {/* Quick Toggle for Point-to-Point Geodesic Distance Measurement Tool */}
                <button
                  type="button"
                  onClick={handleToggleMeasuringDistance}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 ${
                    isMeasuringDistance
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#080C12] border-[#223044] text-slate-300 hover:border-cyan-500/60 hover:text-cyan-200'
                  }`}
                >
                  <Ruler className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{isMeasuringDistance ? 'قياس المسافة (نشط)' : 'أداة قياس المسافة'}</span>
                </button>

                {/* Quick Launch for Free-Gold Vein & Placer Gold Spectral Algorithm */}
                <button
                  type="button"
                  onClick={() => setActiveSection('gold_prospect')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border bg-[#080C12] border-[#223044] text-amber-300 hover:border-amber-400 hover:bg-amber-500/10 transition-colors whitespace-nowrap shrink-0"
                >
                  <Gem className="w-3.5 h-3.5 text-amber-400" />
                  <span>رصد الذهب (عروق وغريني)</span>
                </button>

                {report && (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveSection('precision_suite')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border bg-[#080C12] border-emerald-500/45 text-emerald-300 hover:border-emerald-400 hover:bg-emerald-500/12 transition-colors whitespace-nowrap shrink-0"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      <span>ضبط الدقة والميدان</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingPng}
                      onClick={() => {
                        setExportingPng(true);
                        const filtered = filterTargetsByDepth(
                          report.subsurface.targets,
                          depthFilter
                        );
                        const fused = evaluateTargetsWithFusion({
                          targets: filtered,
                          center: report.coordinates,
                          radiusMeters: report.radiusMeters,
                          report,
                          thermalData: sharedThermalData,
                          magneticData: sharedMagneticData,
                          config: calibration,
                        });
                        void downloadResultAsPng({
                          report,
                          coordinates,
                          radiusMeters,
                          fusedTargets: calibration.hideHighInterference
                            ? fused.filter((e) => e.interference.level !== 'high')
                            : fused,
                          calibration,
                          depthFilter,
                          thermalData: sharedThermalData,
                          magneticData: sharedMagneticData,
                          polygonVertices:
                            polygonClosed && polygonVertices.length >= 3
                              ? polygonVertices
                              : report.polygonAoi?.vertices,
                        }).finally(() => setExportingPng(false));
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border bg-amber-500/15 border-amber-400/70 text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      {exportingPng ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5 text-amber-300" />
                      )}
                      <span>تصدير صورة PNG</span>
                    </button>
                  </>
                )}

                {report ? (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span className="text-slate-200 font-medium">{report.locationName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{report.geologicalProvince}</span>
                    <span aria-hidden="true">·</span>
                    {isDepthFilterActive(depthFilter) ? (
                      <span className="inline-flex items-center gap-1.5 font-mono text-emerald-300 tabular-nums">
                        <span>
                          {filterTargetsByDepth(report.subsurface.targets, depthFilter).length}/
                          {report.subsurface.targets.length} أهداف ({describeDepthFilterAr(depthFilter)})
                        </span>
                        <button
                          type="button"
                          onClick={() => setDepthFilter(DEFAULT_DEPTH_FILTER)}
                          className="text-[10.5px] font-sans text-amber-300 hover:text-amber-200 underline"
                        >
                          الكل
                        </button>
                      </span>
                    ) : (
                      <span className="font-mono text-amber-400 tabular-nums">
                        {report.subsurface.targets.length} أهداف مرصودة
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">
                    اختر موقعاً ثم اضغط «بدء المسح الفضائي الشامل» لبناء نموذج الأعماق 3D
                  </div>
                )}
              </div>

              {/* Active Stage Viewport */}
              <div className="flex-1 relative min-h-[500px]">
                {stageMode === 'map2d' ? (
                  <SatelliteMap2D
                    coordinates={coordinates}
                    radiusMeters={radiusMeters}
                    report={report}
                    indicativeTargets={
                      report?.polygonAoi ? [] : (polygonQuickScan?.indicativeTargets ?? [])
                    }
                    selectedTargetId={selectedTargetId}
                    focusNonce={mapFocusNonce}
                    projectionFocusNonce={projectionFocusNonce}
                    polygonVertices={polygonVertices}
                    polygonClosed={polygonClosed}
                    isDrawingPolygon={isDrawingPolygon}
                    polygonAnomalies={polygonQuickScan?.anomalies ?? []}
                    projectedPoints={projectedPoints}
                    showThermalLayer={showThermalLayer}
                    onToggleThermalLayer={() => setShowThermalLayer((v) => !v)}
                    thermalPhase={thermalPhase}
                    onChangeThermalPhase={setThermalPhase}
                    onThermalDataChange={setSharedThermalData}
                    showMagneticLayer={showMagneticLayer}
                    onToggleMagneticLayer={() => setShowMagneticLayer((v) => !v)}
                    magneticMode={magneticMode}
                    onChangeMagneticMode={setMagneticMode}
                    onMagneticDataChange={setSharedMagneticData}
                    isMeasuringDistance={isMeasuringDistance}
                    onToggleMeasuringDistance={handleToggleMeasuringDistance}
                    depthFilter={depthFilter}
                    onChangeDepthFilter={setDepthFilter}
                    calibration={calibration}
                    onChangeCalibration={setCalibration}
                    showHillshadeLayer={showHillshadeLayer}
                    onToggleHillshadeLayer={() => setShowHillshadeLayer((v) => !v)}
                    showCropMarkLayer={showCropMarkLayer}
                    onToggleCropMarkLayer={() => setShowCropMarkLayer((v) => !v)}
                    showPaleoDrainageLayer={showPaleoDrainageLayer}
                    onTogglePaleoDrainageLayer={() => setShowPaleoDrainageLayer((v) => !v)}
                    showFieldGridLayer={showFieldGridLayer}
                    onToggleFieldGridLayer={() => setShowFieldGridLayer((v) => !v)}
                    onOpenPrecisionSuite={
                      report ? () => setActiveSection('precision_suite') : undefined
                    }
                    onDeepAnalyzePoint={(subject) => setDeepAnalysisSubject(subject)}
                    onExportPngImage={
                      report
                        ? () => {
                            setExportingPng(true);
                            const filtered = filterTargetsByDepth(
                              report.subsurface.targets,
                              depthFilter
                            );
                            const fused = evaluateTargetsWithFusion({
                              targets: filtered,
                              center: report.coordinates,
                              radiusMeters: report.radiusMeters,
                              report,
                              thermalData: sharedThermalData,
                              magneticData: sharedMagneticData,
                              config: calibration,
                            });
                            void downloadResultAsPng({
                              report,
                              coordinates,
                              radiusMeters,
                              fusedTargets: calibration.hideHighInterference
                                ? fused.filter((e) => e.interference.level !== 'high')
                                : fused,
                              calibration,
                              depthFilter,
                              thermalData: sharedThermalData,
                              magneticData: sharedMagneticData,
                              polygonVertices:
                                polygonClosed && polygonVertices.length >= 3
                                  ? polygonVertices
                                  : report.polygonAoi?.vertices,
                            }).finally(() => setExportingPng(false));
                          }
                        : undefined
                    }
                    onClearProjectedPoints={() => setProjectedPoints([])}
                    onProjectPointToMap={handleProjectPointToMap}
                    onToggleDrawingPolygon={handleToggleDrawingPolygon}
                    onAddPolygonVertex={handleAddPolygonVertex}
                    onMovePolygonVertex={handleMovePolygonVertex}
                    onUndoPolygonVertex={handleUndoPolygonVertex}
                    onClosePolygon={handleClosePolygon}
                    onClearPolygon={handleClearPolygon}
                    onCreateSquarePolygon={handleCreateSquarePolygon}
                    onSelectCoordinates={(c) => applyCoordinates(c, { jumpMap: false })}
                    onSelectTarget={(t) => {
                      setSelectedTargetId(t.id);
                      setStageMode('model3d');
                    }}
                    onOpen3DView={() => setStageMode('model3d')}
                  />
                ) : stageMode === 'profile' ? (
                  <CrossSectionProfileTool
                    coordinates={coordinates}
                    radiusMeters={radiusMeters}
                    report={report}
                    depthFilter={depthFilter}
                    onChangeDepthFilter={setDepthFilter}
                    onInspectTargetIn3D={handleInspectTargetIn3D}
                  />
                ) : report ? (
                  <Geological3DMap
                    report={report}
                    selectedTargetId={selectedTargetId}
                    projectedPoints={projectedPoints}
                    analyzing={analyzing}
                    showThermalLayer={showThermalLayer}
                    thermalPhase={thermalPhase}
                    thermalData={sharedThermalData}
                    onToggleThermalLayer={() => setShowThermalLayer((v) => !v)}
                    onChangeThermalPhase={setThermalPhase}
                    onThermalDataChange={setSharedThermalData}
                    showMagneticLayer={showMagneticLayer}
                    magneticMode={magneticMode}
                    magneticData={sharedMagneticData}
                    onToggleMagneticLayer={() => setShowMagneticLayer((v) => !v)}
                    onChangeMagneticMode={setMagneticMode}
                    onMagneticDataChange={setSharedMagneticData}
                    depthFilter={depthFilter}
                    onChangeDepthFilter={setDepthFilter}
                    onSelectTarget={(t) => setSelectedTargetId(t?.id ?? null)}
                    onProjectPointToMap={handleProjectPointToMap}
                    onProjectPointsBatch={handleProjectPointsBatchToMap}
                    onChangeStudyRadius={handleChangeStudyRadiusFrom3D}
                    onDeepAnalyzeTarget={(target) =>
                      setDeepAnalysisSubject(
                        buildSubjectFromTarget(target, report.coordinates, report.radiusMeters)
                      )
                    }
                  />
                ) : (
                  renderEmptyReportPrompt('النموذج ثلاثي الأبعاد للأعماق والارتفاعات')
                )}
              </div>
            </section>
          </div>
        )}

        {/* Card-Based Results Hub */}
        {activeSection === 'results' && (
          <div className="flex-1 overflow-y-auto">
            {report ? (
              <SearchResultsHub
                report={report}
                coordinates={coordinates}
                radiusMeters={radiusMeters}
                projectedPointsCount={projectedPoints.length}
                analyzing={analyzing}
                exportingPng={exportingPng}
                onOpenPackage={(pkg) => setActiveSection(pkg)}
                onReturnHome={() => {
                  setStageMode('map2d');
                  setActiveSection('survey');
                }}
                onRescan={() => void runSatelliteAnalysis()}
                onExportReport={handleExportReport}
                onExportPngImage={() => {
                  setExportingPng(true);
                  const filtered = filterTargetsByDepth(report.subsurface.targets, depthFilter);
                  const fused = evaluateTargetsWithFusion({
                    targets: filtered,
                    center: report.coordinates,
                    radiusMeters: report.radiusMeters,
                    report,
                    thermalData: sharedThermalData,
                    magneticData: sharedMagneticData,
                    config: calibration,
                  });
                  void downloadResultAsPng({
                    report,
                    coordinates,
                    radiusMeters,
                    fusedTargets: calibration.hideHighInterference
                      ? fused.filter((e) => e.interference.level !== 'high')
                      : fused,
                    calibration,
                    depthFilter,
                    thermalData: sharedThermalData,
                    magneticData: sharedMagneticData,
                    polygonVertices:
                      polygonClosed && polygonVertices.length >= 3
                        ? polygonVertices
                        : report.polygonAoi?.vertices,
                  }).finally(() => setExportingPng(false));
                }}
              />
            ) : (
              renderEmptyReportPrompt('نتائج البحث وبطاقات التحليل')
            )}
          </div>
        )}

        {/* Persistent Return-to-Results / Home Bar for Any Opened Detail Package */}
        {activeSection !== 'earth_studio' &&
          activeSection !== 'survey' &&
          activeSection !== 'results' &&
          activeSection !== 'gravity_pipeline' && (
          <div className="px-5 py-2.5 bg-[#0C121C] border-b border-[#1E2A3C] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              {report && (
                <button
                  type="button"
                  onClick={() => setActiveSection('results')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors whitespace-nowrap"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>العودة لنتائج البحث</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setStageMode('map2d');
                  setActiveSection('survey');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141E2E] hover:bg-[#1B2940] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap"
              >
                <Home className="w-3.5 h-3.5 text-amber-400" />
                <span>الرئيسية</span>
              </button>
              <span className="text-slate-600 text-xs" aria-hidden="true">
                /
              </span>
              <span className="text-xs font-semibold text-slate-100">
                {PACKAGE_TITLES[activeSection]}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-400">
              {report && <span className="text-slate-200 font-medium">{report.locationName}</span>}
              {report && <span aria-hidden="true">·</span>}
              <span className="font-mono tabular-nums" dir="ltr">
                {coordinates.lat.toFixed(5)}°, {coordinates.lng.toFixed(5)}°
              </span>
            </div>
          </div>
        )}

        {activeSection === 'precision_suite' && (
          <div className="flex-1 overflow-y-auto">
            {report ? (
              <PrecisionFieldSuiteView
                report={report}
                coordinates={coordinates}
                radiusMeters={radiusMeters}
                polygonVertices={polygonClosed ? polygonVertices : undefined}
                thermalData={sharedThermalData}
                magneticData={sharedMagneticData}
                depthFilter={depthFilter}
                onChangeDepthFilter={setDepthFilter}
                calibration={calibration}
                onChangeCalibration={(next) => {
                  setCalibration(next);
                  try {
                    localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(next));
                  } catch {
                    // ignore storage quota
                  }
                }}
                showHillshadeOnMap={showHillshadeLayer}
                onToggleHillshadeOnMap={() => setShowHillshadeLayer((v) => !v)}
                showPaleoDrainageOnMap={showPaleoDrainageLayer}
                onTogglePaleoDrainageOnMap={() => setShowPaleoDrainageLayer((v) => !v)}
                showFieldGridOnMap={showFieldGridLayer}
                onToggleFieldGridOnMap={() => setShowFieldGridLayer((v) => !v)}
                onInspectTargetIn3D={handleInspectTargetIn3D}
                onDeepAnalyzeTarget={(target) =>
                  setDeepAnalysisSubject(
                    buildSubjectFromTarget(target, report.coordinates, report.radiusMeters)
                  )
                }
                onProjectPointToMap={handleProjectPointToMap}
                onOpenMap2D={() => {
                  setStageMode('map2d');
                  setActiveSection('survey');
                }}
              />
            ) : (
              renderEmptyReportPrompt('ضبط الدقة، تقاطع الطبقات، والتخطيط الميداني')
            )}
          </div>
        )}

        {activeSection === 'corona_arch' && (
          <div className="flex-1 overflow-y-auto">
            <CoronaArchaeologyView
              coordinates={coordinates}
              radiusMeters={radiusMeters}
              polygonVertices={polygonClosed ? polygonVertices : undefined}
              report={report}
              onProjectPointToMap={handleProjectPointToMap}
            />
          </div>
        )}

        {activeSection === 'profile' && (
          <div className="flex-1 overflow-y-auto">
            <CrossSectionProfileTool
              coordinates={coordinates}
              radiusMeters={radiusMeters}
              report={report}
              depthFilter={depthFilter}
              onChangeDepthFilter={setDepthFilter}
              onInspectTargetIn3D={handleInspectTargetIn3D}
            />
          </div>
        )}

        {activeSection === 'sensors' && (
          <div className="flex-1 overflow-y-auto">
            <MultiSensorSatelliteView
              coordinates={coordinates}
              radiusMeters={radiusMeters}
              report={report}
              onSelectCoordinates={(coords) => applyCoordinates(coords, { jumpMap: true })}
            />
          </div>
        )}

        {activeSection === 'tectonic' && (
          <div className="flex-1 overflow-y-auto">
            <TectonicEvolutionTool
              coordinates={coordinates}
              radiusMeters={radiusMeters}
              onSelectCoordinates={(coords) => applyCoordinates(coords, { jumpMap: true })}
              onOpenInsar={() => setActiveSection('insar')}
            />
          </div>
        )}

        {activeSection === 'insar' && (
          <div className="flex-1 overflow-y-auto">
            <InsarInterferometryTool
              coordinates={coordinates}
              radiusMeters={radiusMeters}
              report={report}
              onSelectCoordinates={(coords) => applyCoordinates(coords, { jumpMap: true })}
              onProjectPointToMap={handleProjectPointToMap}
            />
          </div>
        )}

        {activeSection === 'view3d' && (
          <div className="flex-1 flex flex-col min-h-[calc(100vh-6.5rem)]">
            {report ? (
              <Geological3DMap
                report={report}
                selectedTargetId={selectedTargetId}
                projectedPoints={projectedPoints}
                analyzing={analyzing}
                showThermalLayer={showThermalLayer}
                thermalPhase={thermalPhase}
                thermalData={sharedThermalData}
                onToggleThermalLayer={() => setShowThermalLayer((v) => !v)}
                onChangeThermalPhase={setThermalPhase}
                onThermalDataChange={setSharedThermalData}
                showMagneticLayer={showMagneticLayer}
                magneticMode={magneticMode}
                magneticData={sharedMagneticData}
                onToggleMagneticLayer={() => setShowMagneticLayer((v) => !v)}
                onChangeMagneticMode={setMagneticMode}
                onMagneticDataChange={setSharedMagneticData}
                depthFilter={depthFilter}
                onChangeDepthFilter={setDepthFilter}
                onSelectTarget={(t) => setSelectedTargetId(t?.id ?? null)}
                onProjectPointToMap={handleProjectPointToMap}
                onProjectPointsBatch={handleProjectPointsBatchToMap}
                onChangeStudyRadius={handleChangeStudyRadiusFrom3D}
                onDeepAnalyzeTarget={(target) =>
                  setDeepAnalysisSubject(
                    buildSubjectFromTarget(target, report.coordinates, report.radiusMeters)
                  )
                }
              />
            ) : (
              renderEmptyReportPrompt('الخريطة ثلاثية الأبعاد لتحديد الأعماق والارتفاعات')
            )}
          </div>
        )}

        {activeSection === 'timelapse' && (
          <div className="flex-1 overflow-y-auto">
            <SatelliteTimelapseView
              coordinates={coordinates}
              radiusMeters={radiusMeters}
              locationLabel={report?.locationName}
              cachedReport={timelapseReport}
              onReportLoaded={setTimelapseReport}
            />
          </div>
        )}

        {activeSection === 'spectral' && (
          <div className="flex-1 overflow-y-auto">
            <SpectralComparisonTab
              coordinates={coordinates}
              report={report}
              onSelectCoordinates={applyCoordinates}
              onGoToSurvey={() => setActiveSection('survey')}
              onOpenGoldProspectivity={() => setActiveSection('gold_prospect')}
            />
          </div>
        )}

        {activeSection === 'gold_prospect' && (
          <div className="flex-1 overflow-y-auto">
            <GoldProspectivityTool
              coordinates={coordinates}
              radiusMeters={radiusMeters}
              report={report}
              onSelectCoordinates={(coords) => applyCoordinates(coords, { jumpMap: true })}
              onProjectPointToMap={handleProjectPointToMap}
            />
          </div>
        )}

        {activeSection === 'compare' && (
          <div className="flex-1 overflow-y-auto">
            <CompareSitesView
              initialSiteA={coordinates}
              radiusMeters={radiusMeters}
              onApplyToSurvey={(coords) => {
                applyCoordinates(coords, { jumpMap: true, switchToMap: true });
                setActiveSection('survey');
              }}
            />
          </div>
        )}

        {activeSection === 'geology' && (
          <div className="flex-1 overflow-y-auto">
            {report ? (
              <GeologicalAnalysisView
                report={report}
                depthFilter={depthFilter}
                onChangeDepthFilter={setDepthFilter}
                onInspectTargetIn3D={handleInspectTargetIn3D}
                onDeepAnalyzeTarget={(target) =>
                  setDeepAnalysisSubject(
                    buildSubjectFromTarget(target, report.coordinates, report.radiusMeters)
                  )
                }
                onOpenGoldProspectivity={() => setActiveSection('gold_prospect')}
              />
            ) : (
              renderEmptyReportPrompt('التقرير الجيولوجي وتحليل الرطوبة والمعادن والفراغات')
            )}
          </div>
        )}

        {activeSection === 'archives' && (
          <div className="flex-1 overflow-y-auto">
            {report ? (
              <HistoricalArchiveView report={report} />
            ) : (
              renderEmptyReportPrompt('الأرشيف التاريخي العثماني والروماني للموقع')
            )}
          </div>
        )}
      </main>

      {/* Saved Reports Slide-Over Drawer */}
      <SavedReportsDrawer
        open={drawerOpen}
        reports={savedReports}
        activeReportId={report?.id ?? null}
        onClose={() => setDrawerOpen(false)}
        onLoadReport={(rep) => {
          setReport(rep);
          applyCoordinates(rep.coordinates, { keepPolygon: Boolean(rep.polygonAoi?.vertices?.length) });
          if (rep.polygonAoi?.vertices?.length) {
            setPolygonVertices(rep.polygonAoi.vertices);
            setPolygonClosed(true);
            setIsDrawingPolygon(false);
          }
          setRadiusMeters(rep.radiusMeters);
          setSelectedTargetId(null);
          setActiveSection('results');
        }}
        onDeleteReport={(id) => {
          setSavedReports((prev) => prev.filter((r) => r.id !== id));
          if (report?.id === id) setReport(null);
        }}
        onExportReport={handleExportReport}
      />

      {/* Isolated Single-Point Deep Analysis & 7-Material / Gemstone Discrimination Lab */}
      {deepAnalysisSubject && (
        <PointDeepAnalysisModal
          subject={deepAnalysisSubject}
          report={report}
          thermalData={sharedThermalData}
          magneticData={sharedMagneticData}
          calibration={calibration}
          onClose={() => setDeepAnalysisSubject(null)}
          onInspectIn3D={report ? handleInspectTargetIn3D : undefined}
          onProjectPointToMap={handleProjectPointToMap}
        />
      )}
    </div>
  );
}
