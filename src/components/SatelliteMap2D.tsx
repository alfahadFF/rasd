import { ownerFetch } from '../firebase';
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowDownToLine,
  Check,
  Compass,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Flame,
  Gem,
  Grid,
  Hand,
  Image as ImageIcon,
  Layers,
  LocateFixed,
  Magnet,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  RotateCcw,
  Ruler,
  ShieldCheck,
  SlidersHorizontal,
  Sprout,
  Square,
  Sun,
  Trash2,
  Undo2,
  Waves,
} from 'lucide-react';
import { computePolygonMetrics } from '../utils/polygon';
import {
  buildMiniShapeSvg,
  buildTargetMapFootprint,
  computeBodyVsHaloAnalysis,
  formatVolDisplay,
  resolveTargetMorphology,
} from '../utils/targetShapes';
import { resolveTargetMetalNature } from '../utils/geoPhysics';
import {
  auditPointProjection,
  buildSurroundingPoints,
  computeZoomGsdMeters,
  latLngToOffsetMeters,
  offsetMetersToLatLng,
  wgs84MetersPerDegLat,
  wgs84MetersPerDegLng,
} from '../utils/geodesy';
import {
  buildThermalAnomalyOverlayDataUrl,
  sampleThermalAtLatLng,
} from '../utils/thermalOverlay';
import {
  buildMagneticAnomalyOverlayDataUrl,
  sampleMagneticAtLatLng,
} from '../utils/magneticOverlay';
import { ThermalAnomalyPanel } from './ThermalAnomalyPanel';
import { MagneticAnomalyPanel } from './MagneticAnomalyPanel';
import { DistanceMeasurePanel } from './DistanceMeasurePanel';
import { DepthRangeFilterBar } from './DepthRangeFilterBar';
import { HillshadeAzimuthPanel } from './HillshadeAzimuthPanel';
import { CropMarkStressPanel } from './CropMarkStressPanel';
import {
  DEFAULT_DEPTH_FILTER,
  describeDepthFilterAr,
  filterTargetsByDepth,
  isDepthFilterActive,
  type DepthRangeFilter,
} from '../utils/depthFilter';
import {
  buildCropMarkOverlayDataUrl,
  buildFieldSurveyGrid,
  buildHillshadeOverlayDataUrl,
  computeCropMarkStressAnalysis,
  computePaleoDrainageFromDem,
  DEFAULT_CALIBRATION_CONFIG,
  type CalibrationConfig,
  type CropMarkCandidate,
  type CropMarkSeason,
} from '../utils/precisionSuite';
import {
  computeMeasurePathSummary,
  computePointToPointGeodesic,
  formatDistanceAr,
  getMeasurePointTag,
  type DistanceMeasureMode,
  type LiveElevationProfileData,
  type MeasurePoint,
} from '../utils/distanceMeasure';
import type {
  GeoCoordinates,
  MagneticAnomalyData,
  MagneticAnomalyGridCell,
  MagneticAnomalyMode,
  MagneticOreCandidate,
  PointAnalysisSubject,
  PolygonMicroAnomaly,
  ProjectedMapPoint,
  SiteAnalysisReport,
  SubsurfaceShapeKind,
  SubsurfaceTarget,
  SurroundingReferencePoint,
  ThermalAnomalyGridCell,
  ThermalAnomalyPhase,
  ThermalInfraredAnomalyData,
  ThermalVoidCavityCandidate,
} from '../types/geo';

interface SatelliteMap2DProps {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  report: SiteAnalysisReport | null;
  indicativeTargets?: SubsurfaceTarget[];
  selectedTargetId: string | null;
  focusNonce?: number;
  projectionFocusNonce?: number;
  polygonVertices?: GeoCoordinates[];
  polygonClosed?: boolean;
  isDrawingPolygon?: boolean;
  polygonAnomalies?: PolygonMicroAnomaly[];
  projectedPoints?: ProjectedMapPoint[];
  onClearProjectedPoints?: () => void;
  onToggleDrawingPolygon?: () => void;
  onAddPolygonVertex?: (pt: GeoCoordinates) => void;
  onMovePolygonVertex?: (index: number, pt: GeoCoordinates) => void;
  onUndoPolygonVertex?: () => void;
  onClosePolygon?: () => void;
  onClearPolygon?: () => void;
  onCreateSquarePolygon?: () => void;
  onSelectCoordinates: (coords: GeoCoordinates) => void;
  onSelectTarget: (target: SubsurfaceTarget) => void;
  onOpen3DView?: () => void;
  onProjectPointToMap?: (pt: ProjectedMapPoint) => void;
  showThermalLayer?: boolean;
  onToggleThermalLayer?: () => void;
  thermalPhase?: ThermalAnomalyPhase;
  onChangeThermalPhase?: (phase: ThermalAnomalyPhase) => void;
  onThermalDataChange?: (data: ThermalInfraredAnomalyData | null) => void;
  showMagneticLayer?: boolean;
  onToggleMagneticLayer?: () => void;
  magneticMode?: MagneticAnomalyMode;
  onChangeMagneticMode?: (mode: MagneticAnomalyMode) => void;
  onMagneticDataChange?: (data: MagneticAnomalyData | null) => void;
  isMeasuringDistance?: boolean;
  onToggleMeasuringDistance?: () => void;
  depthFilter?: DepthRangeFilter;
  onChangeDepthFilter?: (filter: DepthRangeFilter) => void;
  calibration?: CalibrationConfig;
  onChangeCalibration?: (next: CalibrationConfig) => void;
  showHillshadeLayer?: boolean;
  onToggleHillshadeLayer?: () => void;
  showCropMarkLayer?: boolean;
  onToggleCropMarkLayer?: () => void;
  showPaleoDrainageLayer?: boolean;
  onTogglePaleoDrainageLayer?: () => void;
  showFieldGridLayer?: boolean;
  onToggleFieldGridLayer?: () => void;
  onExportPngImage?: () => void;
  onOpenPrecisionSuite?: () => void;
  onDeepAnalyzePoint?: (subject: PointAnalysisSubject) => void;
}

type BaseLayerMode = 'satellite' | 'topo' | 'contour';

// Exact 1:1 color synchronization with the 3D Geological Model
const TARGET_COLOR_MAP: Record<SubsurfaceTarget['type'], string> = {
  groundwater: '#0EA5E9',
  void: '#F59E0B',
  metallic: '#FACC15',
  non_metallic: '#CBD5E1',
  mineral_vein: '#10B981',
  archaeological: '#F97316',
};

const TARGET_TYPE_AR: Record<SubsurfaceTarget['type'], string> = {
  groundwater: 'مياه جوفية',
  void: 'فراغ / تجويف',
  metallic: 'مؤشر معدني',
  non_metallic: 'كتلة صخرية / غير معدني',
  mineral_vein: 'عرق معدني',
  archaeological: 'بناء تاريخي / أثري',
};

const SHAPE_SHORT_AR: Record<SubsurfaceShapeKind, string> = {
  tunnel_corridor: 'نفق / ممر',
  vault_chamber: 'فراغ مقبب',
  shaft_grave: 'قبر بئر وحجرة',
  bunker_shelter: 'ملجأ / دشمة',
  building_foundation: 'بناء تاريخي',
  ore_vein_network: 'عروق فلزات طبيعية',
  disseminated_ore_lens: 'عدسة فلزات متناثرة',
  solid_metal_ingot_cache: 'كتلة/سبائك معدنية',
  metallic_vessel_jar: 'إناء/جرة معدنية',
  coin_jewelry_cluster: 'قطع بحجم اليد/عملات',
  metallic_cluster: 'كتلة معدنية',
  hand_metal_artifact: 'معدن بحجم اليد',
  mineral_vein_line: 'تمعدن طبيعي',
  stone_monolith: 'صخر صلب',
  aquifer_lens: 'مياه جوفية',
};

export function SatelliteMap2D({
  coordinates,
  radiusMeters,
  report,
  indicativeTargets = [],
  selectedTargetId,
  focusNonce = 0,
  projectionFocusNonce = 0,
  polygonVertices = [],
  polygonClosed = false,
  isDrawingPolygon = false,
  polygonAnomalies = [],
  projectedPoints = [],
  onClearProjectedPoints,
  onToggleDrawingPolygon,
  onAddPolygonVertex,
  onMovePolygonVertex,
  onUndoPolygonVertex,
  onClosePolygon,
  onClearPolygon,
  onCreateSquarePolygon,
  onSelectCoordinates,
  onSelectTarget,
  onOpen3DView,
  onProjectPointToMap,
  showThermalLayer: controlledShowThermal,
  onToggleThermalLayer,
  thermalPhase: controlledThermalPhase,
  onChangeThermalPhase,
  onThermalDataChange,
  showMagneticLayer: controlledShowMagnetic,
  onToggleMagneticLayer,
  magneticMode: controlledMagneticMode,
  onChangeMagneticMode,
  onMagneticDataChange,
  isMeasuringDistance: controlledMeasuringDistance,
  onToggleMeasuringDistance,
  depthFilter: controlledDepthFilter,
  onChangeDepthFilter,
  calibration: controlledCalibration,
  onChangeCalibration,
  showHillshadeLayer: controlledShowHillshade,
  onToggleHillshadeLayer,
  showCropMarkLayer: controlledShowCropMark,
  onToggleCropMarkLayer,
  showPaleoDrainageLayer: controlledShowPaleoDrainage,
  onTogglePaleoDrainageLayer,
  showFieldGridLayer: controlledShowFieldGrid,
  onToggleFieldGridLayer,
  onExportPngImage,
  onOpenPrecisionSuite,
  onDeepAnalyzePoint,
}: SatelliteMap2DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const labelLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const thermalGroupRef = useRef<L.LayerGroup | null>(null);
  const magneticGroupRef = useRef<L.LayerGroup | null>(null);
  const precisionGroupRef = useRef<L.LayerGroup | null>(null);
  const cropMarkGroupRef = useRef<L.LayerGroup | null>(null);
  const measureGroupRef = useRef<L.LayerGroup | null>(null);
  const modisThermalLayerRef = useRef<L.TileLayer | null>(null);

  const onSelectCoordsRef = useRef(onSelectCoordinates);
  const onSelectTargetRef = useRef(onSelectTarget);
  const onProjectPointRef = useRef(onProjectPointToMap);
  const onDeepAnalyzePointRef = useRef(onDeepAnalyzePoint);
  const onThermalDataChangeRef = useRef(onThermalDataChange);
  const onMagneticDataChangeRef = useRef(onMagneticDataChange);
  const onAddVertexRef = useRef(onAddPolygonVertex);
  const onMoveVertexRef = useRef(onMovePolygonVertex);
  const onClosePolygonRef = useRef(onClosePolygon);
  const isDrawingRef = useRef(isDrawingPolygon);
  const polygonVerticesRef = useRef(polygonVertices);
  const previewLineRef = useRef<L.Polyline | null>(null);
  const measurePreviewLineRef = useRef<L.Polyline | null>(null);
  const measurePreviewBadgeRef = useRef<L.Marker | null>(null);
  const measureHoverRafRef = useRef<number>(0);
  const lastClickedCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  const [baseMode, setBaseMode] = useState<BaseLayerMode>('satellite');
  const [showLabels, setShowLabels] = useState(true);
  const [showDemGrid, setShowDemGrid] = useState(false);
  const [showSubsurfaceShapes, setShowSubsurfaceShapes] = useState(true);
  const [showSurroundingRing, setShowSurroundingRing] = useState(false);
  const [resultsOpacity, setResultsOpacity] = useState<number>(0.95);
  const [resultsHidden, setResultsHidden] = useState<boolean>(false);
  const [isPanHandMode, setIsPanHandMode] = useState<boolean>(false);
  const isPanHandModeRef = useRef<boolean>(false);
  const [showProjectionVerifyGrid, setShowProjectionVerifyGrid] = useState<boolean>(false);
  const [datumShiftEastM, setDatumShiftEastM] = useState<number>(0);
  const [datumShiftNorthM, setDatumShiftNorthM] = useState<number>(0);
  const [currentZoom, setCurrentZoom] = useState<number>(15);
  const [internalShowThermal, setInternalShowThermal] = useState(false);
  const [internalThermalPhase, setInternalThermalPhase] =
    useState<ThermalAnomalyPhase>('diurnal_inversion');
  const [thermalOpacity, setThermalOpacity] = useState<number>(0.65);
  const [useModisBackdrop, setUseModisBackdrop] = useState<boolean>(false);
  const [thermalPanelCollapsed, setThermalPanelCollapsed] = useState<boolean>(false);
  const [thermalData, setThermalData] = useState<ThermalInfraredAnomalyData | null>(null);
  const [thermalHoverSample, setThermalHoverSample] = useState<ThermalAnomalyGridCell | null>(null);
  const [thermalLoading, setThermalLoading] = useState<boolean>(false);
  const [thermalError, setThermalError] = useState<string | null>(null);
  const [thermalRefreshNonce, setThermalRefreshNonce] = useState<number>(0);

  const [internalShowMagnetic, setInternalShowMagnetic] = useState(true);
  const [internalMagneticMode, setInternalMagneticMode] = useState<MagneticAnomalyMode>('rtp');
  const [magneticOpacity, setMagneticOpacity] = useState<number>(0.68);
  const [magneticPanelCollapsed, setMagneticPanelCollapsed] = useState<boolean>(false);
  const [magneticData, setMagneticData] = useState<MagneticAnomalyData | null>(null);
  const [magneticHoverSample, setMagneticHoverSample] = useState<MagneticAnomalyGridCell | null>(
    null
  );
  const [magneticLoading, setMagneticLoading] = useState<boolean>(false);
  const [magneticError, setMagneticError] = useState<string | null>(null);
  const [magneticRefreshNonce, setMagneticRefreshNonce] = useState<number>(0);

  const [internalMeasuringDistance, setInternalMeasuringDistance] = useState(false);
  const [measureMode, setMeasureMode] = useState<DistanceMeasureMode>('two_point');
  const [measurePoints, setMeasurePoints] = useState<MeasurePoint[]>([]);
  const [measureHoverCoord, setMeasureHoverCoord] = useState<GeoCoordinates | null>(null);
  const [measureElevationProfile, setMeasureElevationProfile] =
    useState<LiveElevationProfileData | null>(null);
  const [measureElevationLoading, setMeasureElevationLoading] = useState(false);
  const [measureElevationError, setMeasureElevationError] = useState<string | null>(null);

  const [toolsDrawerOpen, setToolsDrawerOpen] = useState(false);
  const [sideDrawerTab, setSideDrawerTab] = useState<'tools' | 'layers' | 'projection'>('tools');
  const [drawerTab, setDrawerTab] = useState<'projected' | 'surrounding'>('projected');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [internalDepthFilter, setInternalDepthFilter] =
    useState<DepthRangeFilter>(DEFAULT_DEPTH_FILTER);
  const [internalCalibration, setInternalCalibration] =
    useState<CalibrationConfig>(DEFAULT_CALIBRATION_CONFIG);
  const [internalShowHillshade, setInternalShowHillshade] = useState(false);
  const [internalShowCropMark, setInternalShowCropMark] = useState(false);
  const [cropMarkSeason, setCropMarkSeason] = useState<CropMarkSeason>('spring_dry');
  const [cropMarkOpacity, setCropMarkOpacity] = useState<number>(0.68);
  const [internalShowPaleoDrainage, setInternalShowPaleoDrainage] = useState(false);
  const [internalShowFieldGrid, setInternalShowFieldGrid] = useState(false);

  const calibration = controlledCalibration ?? internalCalibration;
  const handleChangeCalibration = (next: CalibrationConfig) => {
    if (onChangeCalibration) onChangeCalibration(next);
    else setInternalCalibration(next);
  };

  const showThermalLayer = controlledShowThermal ?? internalShowThermal;
  const thermalPhase = controlledThermalPhase ?? internalThermalPhase;
  const showMagneticLayer = controlledShowMagnetic ?? internalShowMagnetic;
  const magneticMode = controlledMagneticMode ?? internalMagneticMode;
  const isMeasuringDistance = controlledMeasuringDistance ?? internalMeasuringDistance;
  const depthFilter = controlledDepthFilter ?? internalDepthFilter;
  const showHillshadeLayer = controlledShowHillshade ?? internalShowHillshade;
  const showCropMarkLayer = controlledShowCropMark ?? internalShowCropMark;
  const showPaleoDrainageLayer = controlledShowPaleoDrainage ?? internalShowPaleoDrainage;
  const showFieldGridLayer = controlledShowFieldGrid ?? internalShowFieldGrid;

  const handleToggleHillshade = () => {
    if (onToggleHillshadeLayer) onToggleHillshadeLayer();
    else setInternalShowHillshade((v) => !v);
  };

  const handleToggleCropMark = () => {
    if (onToggleCropMarkLayer) onToggleCropMarkLayer();
    else setInternalShowCropMark((v) => !v);
  };

  const handleTogglePaleoDrainage = () => {
    if (onTogglePaleoDrainageLayer) onTogglePaleoDrainageLayer();
    else setInternalShowPaleoDrainage((v) => !v);
  };

  const handleToggleFieldGrid = () => {
    if (onToggleFieldGridLayer) onToggleFieldGridLayer();
    else setInternalShowFieldGrid((v) => !v);
  };

  const handleChangeDepthFilter = (next: DepthRangeFilter) => {
    if (onChangeDepthFilter) {
      onChangeDepthFilter(next);
    } else {
      setInternalDepthFilter(next);
    }
  };

  const showThermalRef = useRef(showThermalLayer);
  const thermalDataRef = useRef<ThermalInfraredAnomalyData | null>(thermalData);
  const showMagneticRef = useRef(showMagneticLayer);
  const magneticDataRef = useRef<MagneticAnomalyData | null>(magneticData);
  const isMeasuringRef = useRef(isMeasuringDistance);
  const measureModeRef = useRef<DistanceMeasureMode>(measureMode);
  const measurePointsRef = useRef<MeasurePoint[]>(measurePoints);
  const lastHoverCellKeyRef = useRef<string>('');
  const lastMagHoverCellKeyRef = useRef<string>('');

  const handleToggleMeasuring = () => {
    if (onToggleMeasuringDistance) {
      onToggleMeasuringDistance();
    } else {
      setInternalMeasuringDistance((v) => !v);
    }
  };

  const handleAddMeasurePoint = (pt: GeoCoordinates) => {
    const newPoint: MeasurePoint = {
      id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      lat: Number(pt.lat.toFixed(6)),
      lng: Number(pt.lng.toFixed(6)),
    };
    setMeasurePoints((prev) => {
      if (measureModeRef.current === 'two_point' && prev.length >= 2) {
        return [newPoint];
      }
      return [...prev, newPoint];
    });
  };

  const handleAddMeasurePointRef = useRef(handleAddMeasurePoint);
  handleAddMeasurePointRef.current = handleAddMeasurePoint;

  const handleToggleThermal = () => {
    if (onToggleThermalLayer) {
      if (!showThermalLayer) setThermalPanelCollapsed(false);
      onToggleThermalLayer();
    } else {
      setInternalShowThermal((v) => {
        const next = !v;
        if (next) setThermalPanelCollapsed(false);
        return next;
      });
    }
  };

  const handleChangeThermalPhase = (nextPhase: ThermalAnomalyPhase) => {
    if (onChangeThermalPhase) {
      onChangeThermalPhase(nextPhase);
    } else {
      setInternalThermalPhase(nextPhase);
    }
  };

  const handleToggleMagnetic = () => {
    if (onToggleMagneticLayer) {
      if (!showMagneticLayer) setMagneticPanelCollapsed(false);
      onToggleMagneticLayer();
    } else {
      setInternalShowMagnetic((v) => {
        const next = !v;
        if (next) setMagneticPanelCollapsed(false);
        return next;
      });
    }
  };

  const handleChangeMagneticMode = (nextMode: MagneticAnomalyMode) => {
    if (onChangeMagneticMode) {
      onChangeMagneticMode(nextMode);
    } else {
      setInternalMagneticMode(nextMode);
    }
  };

  onSelectCoordsRef.current = onSelectCoordinates;
  onSelectTargetRef.current = onSelectTarget;
  onDeepAnalyzePointRef.current = onDeepAnalyzePoint;
  onProjectPointRef.current = onProjectPointToMap;
  onThermalDataChangeRef.current = onThermalDataChange;
  onMagneticDataChangeRef.current = onMagneticDataChange;
  onAddVertexRef.current = onAddPolygonVertex;
  onMoveVertexRef.current = onMovePolygonVertex;
  onClosePolygonRef.current = onClosePolygon;
  isDrawingRef.current = isDrawingPolygon;
  polygonVerticesRef.current = polygonVertices;
  showThermalRef.current = showThermalLayer;
  thermalDataRef.current = thermalData;
  showMagneticRef.current = showMagneticLayer;
  magneticDataRef.current = magneticData;
  isMeasuringRef.current = isMeasuringDistance;
  isPanHandModeRef.current = isPanHandMode;
  measureModeRef.current = measureMode;
  measurePointsRef.current = measurePoints;

  useEffect(() => {
    if (isMeasuringDistance || isDrawingPolygon) {
      setIsPanHandMode(false);
    }
  }, [isMeasuringDistance, isDrawingPolygon]);

  const effectiveResultsOpacity = resultsHidden ? 0 : resultsOpacity;

  // Apply live results opacity smoothly to Leaflet overlay & marker panes so real ground imagery stays crystal-clear
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const overlayPane = map.getPane('overlayPane');
    const markerPane = map.getPane('markerPane');
    const opStr = String(effectiveResultsOpacity);
    const peStr = effectiveResultsOpacity <= 0.01 ? 'none' : '';
    if (overlayPane) {
      overlayPane.style.transition = 'opacity 120ms ease';
      overlayPane.style.opacity = opStr;
      overlayPane.style.pointerEvents = peStr;
    }
    if (markerPane) {
      markerPane.style.transition = 'opacity 120ms ease';
      markerPane.style.opacity = opStr;
      markerPane.style.pointerEvents = peStr;
    }
  }, [effectiveResultsOpacity]);

  const polygonMetrics = useMemo(
    () => (polygonVertices.length >= 3 ? computePolygonMetrics(polygonVertices) : null),
    [polygonVertices]
  );

  const activeTargets = useMemo(() => {
    if (indicativeTargets.length > 0) return indicativeTargets;
    return report?.subsurface?.targets ?? [];
  }, [indicativeTargets, report]);

  const filteredTargets = useMemo(
    () => filterTargetsByDepth(activeTargets, depthFilter),
    [activeTargets, depthFilter]
  );

  const depthFilterActive = isDepthFilterActive(depthFilter);

  const anchorCenter = useMemo<GeoCoordinates>(
    () => (polygonClosed && polygonMetrics ? polygonMetrics.centroid : coordinates),
    [polygonClosed, polygonMetrics, coordinates]
  );

  const surroundingRingRadiusM = useMemo(
    () => Math.max(10, Math.round(radiusMeters * 0.65)),
    [radiusMeters]
  );

  const centerSurroundingPoints = useMemo<SurroundingReferencePoint[]>(
    () => buildSurroundingPoints(anchorCenter, surroundingRingRadiusM, report?.dem, 8),
    [anchorCenter, surroundingRingRadiusM, report?.dem]
  );

  const measureSummary = useMemo(
    () =>
      computeMeasurePathSummary(
        measurePoints,
        report?.dem,
        anchorCenter,
        measureElevationProfile?.vertexElevationsM ?? null
      ),
    [measurePoints, report?.dem, anchorCenter, measureElevationProfile]
  );

  const projectionAuditSummary = useMemo(() => {
    const metersPerDegLat = Number(wgs84MetersPerDegLat(anchorCenter.lat).toFixed(2));
    const metersPerDegLng = Number(wgs84MetersPerDegLng(anchorCenter.lat).toFixed(2));
    const liveGsdM = computeZoomGsdMeters(anchorCenter.lat, currentZoom);

    const rows = [
      ...projectedPoints.map((pt, idx) =>
        auditPointProjection(pt.originCenter ?? anchorCenter, {
          id: `proj-${pt.id}`,
          label: `#${idx + 1} ${pt.label}`,
          lat: pt.lat,
          lng: pt.lng,
        })
      ),
      ...filteredTargets.map((t) => {
        const resolved =
          typeof t.lat === 'number' && typeof t.lng === 'number'
            ? { lat: t.lat, lng: t.lng }
            : offsetMetersToLatLng(anchorCenter, t.offsetX * radiusMeters, t.offsetZ * radiusMeters);
        return auditPointProjection(anchorCenter, {
          id: `tgt-${t.id}`,
          label: t.label,
          lat: resolved.lat,
          lng: resolved.lng,
          offsetX: t.offsetX,
          offsetZ: t.offsetZ,
          radiusMeters,
        });
      }),
    ];

    const maxClosureErrorCm =
      rows.length > 0 ? Math.max(...rows.map((r) => r.closureErrorCm)) : 0;
    const mismatchValues = rows
      .map((r) => r.offsetMismatchM)
      .filter((v): v is number => v !== null);
    const maxOffsetMismatchM =
      mismatchValues.length > 0 ? Math.max(...mismatchValues) : null;

    return {
      metersPerDegLat,
      metersPerDegLng,
      liveGsdM,
      rows,
      maxClosureErrorCm,
      maxOffsetMismatchM,
    };
  }, [anchorCenter, currentZoom, projectedPoints, filteredTargets, radiusMeters]);

  const handleTogglePanHand = () => {
    if (!isPanHandMode) {
      if (isMeasuringDistance && onToggleMeasuringDistance) {
        onToggleMeasuringDistance();
      }
      if (isDrawingPolygon && onToggleDrawingPolygon) {
        onToggleDrawingPolygon();
      }
      setIsPanHandMode(true);
    } else {
      setIsPanHandMode(false);
    }
  };

  // Track previous layer toggles so user clicks open the side drawer smoothly without cluttering initial load
  const prevThermalRef = useRef(showThermalLayer);
  const prevMagneticRef = useRef(showMagneticLayer);

  useEffect(() => {
    if (isMeasuringDistance || isDrawingPolygon) {
      setToolsDrawerOpen(true);
      setSideDrawerTab('tools');
    }
  }, [isMeasuringDistance, isDrawingPolygon]);

  useEffect(() => {
    if (showThermalLayer && !prevThermalRef.current) {
      setToolsDrawerOpen(true);
      setSideDrawerTab('layers');
      setThermalPanelCollapsed(false);
    }
    prevThermalRef.current = showThermalLayer;
  }, [showThermalLayer]);

  useEffect(() => {
    if (showMagneticLayer && !prevMagneticRef.current) {
      setToolsDrawerOpen(true);
      setSideDrawerTab('layers');
      setMagneticPanelCollapsed(false);
    }
    prevMagneticRef.current = showMagneticLayer;
  }, [showMagneticLayer]);

  useEffect(() => {
    if (projectionFocusNonce > 0) {
      setToolsDrawerOpen(true);
      setSideDrawerTab('projection');
      setDrawerTab('projected');
    }
  }, [projectionFocusNonce]);

  // Fetch real-time DEM elevation & topographic slope profile whenever 2+ measurement points exist
  useEffect(() => {
    if (measurePoints.length < 2) {
      setMeasureElevationProfile(null);
      setMeasureElevationLoading(false);
      setMeasureElevationError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setMeasureElevationLoading(true);
      setMeasureElevationError(null);
      try {
        const res = await ownerFetch('/api/elevation-profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            points: measurePoints.map((p) => ({ lat: p.lat, lng: p.lng })),
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as LiveElevationProfileData;
        if (!controller.signal.aborted) {
          setMeasureElevationProfile(json);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setMeasureElevationError(
            err instanceof Error ? err.message : 'تعذر جلب بيانات الارتفاع الطبوغرافي DEM.'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setMeasureElevationLoading(false);
        }
      }
    }, 120);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [measurePoints]);

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [coordinates.lat, coordinates.lng],
      zoom: 15,
      maxZoom: 21,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    const overlayGroup = L.layerGroup().addTo(map);
    overlayGroupRef.current = overlayGroup;
    const measureGroup = L.layerGroup().addTo(map);
    measureGroupRef.current = measureGroup;
    mapRef.current = map;

    map.on('zoomend', () => {
      setCurrentZoom(map.getZoom());
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      // Hand Pan mode: lock out accidental clicks so the user can pan & inspect freely
      if (isPanHandModeRef.current) {
        return;
      }
      const clickedPt = {
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      };
      if (isMeasuringRef.current) {
        handleAddMeasurePointRef.current(clickedPt);
        return;
      }
      if (isDrawingRef.current && onAddVertexRef.current) {
        onAddVertexRef.current(clickedPt);
        return;
      }
      lastClickedCoordsRef.current = clickedPt;
      onSelectCoordsRef.current(clickedPt);
    });

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      // Live Thermal Infrared Anomaly (TIR) cursor probe when hovering inside scan bounds
      const td = thermalDataRef.current;
      if (showThermalRef.current && td) {
        const { south, north, west, east } = td.bounds;
        const lat = e.latlng.lat;
        const lng = e.latlng.lng;
        if (lat >= south && lat <= north && lng >= west && lng <= east) {
          const sampled = sampleThermalAtLatLng(td, lat, lng);
          const key = sampled ? `${sampled.row}:${sampled.col}` : '';
          if (key !== lastHoverCellKeyRef.current) {
            lastHoverCellKeyRef.current = key;
            setThermalHoverSample(sampled);
          }
        } else if (lastHoverCellKeyRef.current !== '') {
          lastHoverCellKeyRef.current = '';
          setThermalHoverSample(null);
        }
      } else if (lastHoverCellKeyRef.current !== '') {
        lastHoverCellKeyRef.current = '';
        setThermalHoverSample(null);
      }

      // Live Magnetic Anomaly cursor probe when layer is active
      const md = magneticDataRef.current;
      if (showMagneticRef.current && md) {
        const { north, south, east, west } = md.bounds;
        const lat = e.latlng.lat;
        const lng = e.latlng.lng;
        if (lat >= south && lat <= north && lng >= west && lng <= east) {
          const sampled = sampleMagneticAtLatLng(md, lat, lng);
          const key = sampled ? `${sampled.row}:${sampled.col}` : '';
          if (key !== lastMagHoverCellKeyRef.current) {
            lastMagHoverCellKeyRef.current = key;
            setMagneticHoverSample(sampled);
          }
        } else if (lastMagHoverCellKeyRef.current !== '') {
          lastMagHoverCellKeyRef.current = '';
          setMagneticHoverSample(null);
        }
      } else if (lastMagHoverCellKeyRef.current !== '') {
        lastMagHoverCellKeyRef.current = '';
        setMagneticHoverSample(null);
      }

      // Live Distance Measurement rubber-band line + cursor distance badge
      const mPts = measurePointsRef.current;
      const shouldPreviewMeasure =
        isMeasuringRef.current &&
        mPts.length >= 1 &&
        (measureModeRef.current === 'multi_point' || mPts.length === 1);

      if (shouldPreviewMeasure) {
        const anchor = mPts[mPts.length - 1];
        const cursorPt: GeoCoordinates = {
          lat: Number(e.latlng.lat.toFixed(6)),
          lng: Number(e.latlng.lng.toFixed(6)),
        };
        const previewLatLngs: L.LatLngExpression[] = [
          [anchor.lat, anchor.lng],
          [cursorPt.lat, cursorPt.lng],
        ];
        if (!measurePreviewLineRef.current) {
          measurePreviewLineRef.current = L.polyline(previewLatLngs, {
            color: '#22D3EE',
            weight: 2,
            dashArray: '6 5',
            opacity: 0.9,
            interactive: false,
          }).addTo(map);
        } else {
          measurePreviewLineRef.current.setLatLngs(previewLatLngs);
        }

        const liveGeo = computePointToPointGeodesic(anchor, cursorPt);
        const liveFmt = formatDistanceAr(liveGeo.distanceM);
        const midLat = (anchor.lat + cursorPt.lat) / 2;
        const midLng = (anchor.lng + cursorPt.lng) / 2;
        const badgeIcon = L.divIcon({
          className: 'measure-live-badge',
          html: `<div dir="rtl" style="transform:translate(-50%,-50%);white-space:nowrap;background:rgba(8,12,18,0.92);border:1px solid #22D3EE;border-radius:4px;padding:2px 6px;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;color:#67E8F9;box-shadow:0 2px 10px rgba(0,0,0,0.65);pointer-events:none;">${liveFmt.compact} · ${liveGeo.bearingDeg}°</div>`,
          iconSize: [0, 0],
        });
        if (!measurePreviewBadgeRef.current) {
          measurePreviewBadgeRef.current = L.marker([midLat, midLng], {
            icon: badgeIcon,
            interactive: false,
            zIndexOffset: 980,
          }).addTo(map);
        } else {
          measurePreviewBadgeRef.current.setLatLng([midLat, midLng]);
          measurePreviewBadgeRef.current.setIcon(badgeIcon);
        }

        if (!measureHoverRafRef.current) {
          measureHoverRafRef.current = requestAnimationFrame(() => {
            measureHoverRafRef.current = 0;
            setMeasureHoverCoord(cursorPt);
          });
        }
      } else {
        if (measurePreviewLineRef.current) {
          map.removeLayer(measurePreviewLineRef.current);
          measurePreviewLineRef.current = null;
        }
        if (measurePreviewBadgeRef.current) {
          map.removeLayer(measurePreviewBadgeRef.current);
          measurePreviewBadgeRef.current = null;
        }
      }

      if (!isDrawingRef.current || polygonVerticesRef.current.length === 0) {
        if (previewLineRef.current) {
          map.removeLayer(previewLineRef.current);
          previewLineRef.current = null;
        }
        return;
      }
      const verts = polygonVerticesRef.current;
      const last = verts[verts.length - 1];
      const pts: L.LatLngExpression[] = [[last.lat, last.lng], [e.latlng.lat, e.latlng.lng]];
      if (verts.length >= 2) {
        pts.push([verts[0].lat, verts[0].lng]);
      }
      if (!previewLineRef.current) {
        previewLineRef.current = L.polyline(pts, {
          color: '#FDE68A',
          weight: 1.8,
          dashArray: '5 5',
          opacity: 0.85,
          interactive: false,
        }).addTo(map);
      } else {
        previewLineRef.current.setLatLngs(pts);
      }
    });

    map.on('mouseout', () => {
      if (lastHoverCellKeyRef.current !== '') {
        lastHoverCellKeyRef.current = '';
        setThermalHoverSample(null);
      }
      if (lastMagHoverCellKeyRef.current !== '') {
        lastMagHoverCellKeyRef.current = '';
        setMagneticHoverSample(null);
      }
      if (measurePreviewLineRef.current) {
        map.removeLayer(measurePreviewLineRef.current);
        measurePreviewLineRef.current = null;
      }
      if (measurePreviewBadgeRef.current) {
        map.removeLayer(measurePreviewBadgeRef.current);
        measurePreviewBadgeRef.current = null;
      }
      setMeasureHoverCoord(null);
    });

    let resizeRaf = 0;
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        map.invalidateSize({ animate: false });
      });
    });
    resizeObserver.observe(el);

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (measureHoverRafRef.current) cancelAnimationFrame(measureHoverRafRef.current);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      labelLayerRef.current = null;
      overlayGroupRef.current = null;
      thermalGroupRef.current = null;
      magneticGroupRef.current = null;
      precisionGroupRef.current = null;
      cropMarkGroupRef.current = null;
      measureGroupRef.current = null;
      modisThermalLayerRef.current = null;
      previewLineRef.current = null;
      measurePreviewLineRef.current = null;
      measurePreviewBadgeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch live Ground Thermal Infrared Anomaly (TIR) data when layer is active
  useEffect(() => {
    if (!showThermalLayer) return;
    let cancelled = false;
    const loadThermal = async () => {
      setThermalLoading(true);
      setThermalError(null);
      try {
        const voidHints = activeTargets
          .filter((t) => t.type === 'void' || t.type === 'archaeological')
          .slice(0, 6)
          .map((t) => {
            const c =
              typeof t.lat === 'number' && typeof t.lng === 'number'
                ? { lat: t.lat, lng: t.lng }
                : offsetMetersToLatLng(
                    anchorCenter,
                    t.offsetX * radiusMeters,
                    t.offsetZ * radiusMeters
                  );
            return {
              lat: c.lat,
              lng: c.lng,
              depthMeters: t.depthMeters,
              radiusMeters: t.radiusMeters,
              label: t.label,
              type: t.type,
            };
          });

        const res = await ownerFetch('/api/thermal-anomaly', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: anchorCenter.lat,
            lng: anchorCenter.lng,
            radiusMeters,
            voidHints,
          }),
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as ThermalInfraredAnomalyData;
        if (!cancelled) {
          setThermalData(json);
          onThermalDataChangeRef.current?.(json);
        }
      } catch (e) {
        if (!cancelled) {
          setThermalError(
            e instanceof Error ? e.message : 'تعذر تحميل طبقة الشذوذ الحراري الأرضي (TIR).'
          );
        }
      } finally {
        if (!cancelled) setThermalLoading(false);
      }
    };
    void loadThermal();
    return () => {
      cancelled = true;
    };
  }, [
    showThermalLayer,
    anchorCenter.lat,
    anchorCenter.lng,
    radiusMeters,
    thermalRefreshNonce,
    activeTargets,
  ]);

  // Render Thermal Infrared Anomaly heatmap + NASA GIBS MODIS LST backdrop + Void/Cavity markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (modisThermalLayerRef.current) {
      map.removeLayer(modisThermalLayerRef.current);
      modisThermalLayerRef.current = null;
    }
    if (thermalGroupRef.current) {
      thermalGroupRef.current.clearLayers();
    } else {
      thermalGroupRef.current = L.layerGroup().addTo(map);
    }

    if (!showThermalLayer || !thermalData) return;

    // Optional live NASA GIBS MODIS Terra Land Surface Temperature backdrop
    if (useModisBackdrop) {
      const gibsLayerName =
        thermalPhase === 'pre_dawn'
          ? 'MODIS_Terra_Land_Surface_Temp_Night'
          : 'MODIS_Terra_Land_Surface_Temp_Day';
      const modisUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${gibsLayerName}/default/${thermalData.modisGibsDate}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`;
      modisThermalLayerRef.current = L.tileLayer(modisUrl, {
        maxNativeZoom: 7,
        maxZoom: 21,
        opacity: Math.min(0.55, thermalOpacity * 0.72),
        attribution: 'NASA GIBS MODIS LST',
      }).addTo(map);
    }

    const group = thermalGroupRef.current;
    const dataUrl = buildThermalAnomalyOverlayDataUrl(thermalData, thermalPhase);
    if (dataUrl) {
      const imgBounds: L.LatLngBoundsExpression = [
        [thermalData.bounds.south, thermalData.bounds.west],
        [thermalData.bounds.north, thermalData.bounds.east],
      ];
      L.imageOverlay(dataUrl, imgBounds, {
        opacity: thermalOpacity,
        interactive: false,
      }).addTo(group);
    }

    // Plot localized Thermal Void / Cavity anomaly contour rings & clickable diagnostic popups
    thermalData.voidCandidates.forEach((cand, idx) => {
      const ringRadiusM = Math.max(3.5, Math.min(radiusMeters * 0.22, cand.approxDiameterM * 0.65));
      const ringColor = cand.cavityLikelihoodPct >= 62 ? '#FEF08A' : '#FB923C';

      const popupHtml = `<div dir="rtl" style="min-width:235px;max-width:275px;font-family:'IBM Plex Sans Arabic',sans-serif;">
        <div style="font-size:10.5px;color:#FB923C;font-weight:700;margin-bottom:2px;">شذوذ حراري أرضي TIR #${idx + 1}</div>
        <div style="font-size:13px;font-weight:700;color:#F8FAFC;margin-bottom:4px;">${cand.label}</div>
        <div style="font-size:10.5px;color:#FDE68A;font-weight:600;margin-bottom:6px;">${cand.thermalSignatureClassAr}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#080C12;border:1px solid #3B2314;border-radius:4px;padding:6px;margin-bottom:6px;font-size:11px;color:#E2E8F0;">
          <div>احتمال فراغ/تجويف: <strong style="color:#FDE047;font-family:monospace;">${cand.cavityLikelihoodPct}%</strong></div>
          <div>العمق التقديري: <strong style="color:#38BDF8;font-family:monospace;">~${cand.estimatedDepthM} م</strong></div>
          <div>شذوذ نهاري: <strong style="color:#FB923C;font-family:monospace;" dir="ltr">${cand.dayAnomalyC >= 0 ? '+' : ''}${cand.dayAnomalyC}°C</strong></div>
          <div>شذوذ فجري: <strong style="color:#38BDF8;font-family:monospace;" dir="ltr">${cand.nightAnomalyC}°C</strong></div>
          <div>الانقلاب الحراري ΔT: <strong style="color:#F97316;font-family:monospace;" dir="ltr">${cand.inversionContrastC}°C</strong></div>
          <div>هبوط القصور ATI: <strong style="color:#FB7185;font-family:monospace;">-${cand.atiDropPct}%</strong></div>
        </div>
        <div style="font-size:10.5px;color:#CBD5E1;line-height:1.45;margin-bottom:5px;">${cand.interpretationAr}</div>
        <div style="font-size:10px;color:#94A3B8;border-top:1px solid #1E2A3C;padding-top:4px;">
          <strong style="color:#FDBA74;">أفضل توقيت رصد:</strong> ${cand.recommendedScanTimeAr}
        </div>
        ${
          onDeepAnalyzePointRef.current
            ? `<button type="button" data-deep-thermal="${cand.id}" style="margin-top:6px;width:100%;padding:5px 8px;border-radius:4px;border:1px solid #F59E0B;background:#F59E0B;color:#080C12;font-size:11px;font-weight:700;cursor:pointer;font-family:'IBM Plex Sans Arabic',sans-serif;">تحليل هذا الفراغ/المدفن موسّعاً (معادن وأحجار)</button>`
            : ''
        }
      </div>`;

      const bindThermalDeepBtn = (layer: L.Layer) => {
        layer.on('popupopen', (ev) => {
          const container = (ev as L.PopupEvent).popup.getElement();
          const btn = container?.querySelector<HTMLButtonElement>(
            `[data-deep-thermal="${cand.id}"]`
          );
          if (btn) {
            btn.onclick = (clickEv) => {
              clickEv.stopPropagation();
              onDeepAnalyzePointRef.current?.({
                id: cand.id,
                label: cand.label,
                sourceKind: 'thermal_void',
                coordinates: { lat: cand.lat, lng: cand.lng },
                depthMeters: cand.estimatedDepthM,
                radiusMeters: Math.max(1.5, cand.approxDiameterM / 2),
                targetType: 'void',
                shapeKind: 'vault_chamber',
                confidencePct: cand.cavityLikelihoodPct,
                materialOrSignature: cand.thermalSignatureClassAr,
                description: cand.interpretationAr,
              });
            };
          }
        });
      };

      const halo = L.circle([cand.lat, cand.lng], {
        radius: ringRadiusM,
        color: ringColor,
        weight: 1.8,
        dashArray: '4 3',
        fillColor: '#EA580C',
        fillOpacity: 0.16,
      });
      halo.bindPopup(popupHtml);
      bindThermalDeepBtn(halo);
      halo.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
      });
      halo.addTo(group);

      const core = L.circleMarker([cand.lat, cand.lng], {
        radius: 5.5,
        color: '#080C12',
        weight: 2,
        fillColor: ringColor,
        fillOpacity: 1,
      });
      core.bindPopup(popupHtml);
      bindThermalDeepBtn(core);
      core.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
      });
      core.addTo(group);
    });
  }, [showThermalLayer, thermalData, thermalPhase, thermalOpacity, useModisBackdrop, radiusMeters]);

  // Fetch live Ground Magnetic Anomaly Mapping data when layer is active
  useEffect(() => {
    if (!showMagneticLayer) return;
    let cancelled = false;
    const loadMagnetic = async () => {
      setMagneticLoading(true);
      setMagneticError(null);
      try {
        const metalHints = activeTargets
          .filter((t) => t.type === 'metallic' || t.type === 'mineral_vein')
          .slice(0, 6)
          .map((t) => {
            const c =
              typeof t.lat === 'number' && typeof t.lng === 'number'
                ? { lat: t.lat, lng: t.lng }
                : offsetMetersToLatLng(
                    anchorCenter,
                    t.offsetX * radiusMeters,
                    t.offsetZ * radiusMeters
                  );
            return {
              lat: c.lat,
              lng: c.lng,
              depthMeters: t.depthMeters,
              radiusMeters: t.radiusMeters,
              label: t.label,
              type: t.type,
            };
          });

        const res = await ownerFetch('/api/magnetic-anomaly', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: anchorCenter.lat,
            lng: anchorCenter.lng,
            radiusMeters,
            metalHints,
          }),
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as MagneticAnomalyData;
        if (!cancelled) {
          setMagneticData(json);
          onMagneticDataChangeRef.current?.(json);
        }
      } catch (e) {
        if (!cancelled) {
          setMagneticError(
            e instanceof Error ? e.message : 'تعذر تحميل طبقة الشذوذ المغناطيسي الأرضي.'
          );
        }
      } finally {
        if (!cancelled) setMagneticLoading(false);
      }
    };
    void loadMagnetic();
    return () => {
      cancelled = true;
    };
  }, [
    showMagneticLayer,
    anchorCenter.lat,
    anchorCenter.lng,
    radiusMeters,
    magneticRefreshNonce,
    activeTargets,
  ]);

  // Render Ground Magnetic Anomaly bilinear overlay + Ferrous/Metallic dipole markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (magneticGroupRef.current) {
      magneticGroupRef.current.clearLayers();
    } else {
      magneticGroupRef.current = L.layerGroup().addTo(map);
    }

    if (!showMagneticLayer || !magneticData) return;

    const group = magneticGroupRef.current;
    const dataUrl = buildMagneticAnomalyOverlayDataUrl(magneticData, magneticMode);
    if (dataUrl) {
      const imgBounds: L.LatLngBoundsExpression = [
        [magneticData.bounds.south, magneticData.bounds.west],
        [magneticData.bounds.north, magneticData.bounds.east],
      ];
      L.imageOverlay(dataUrl, imgBounds, {
        opacity: magneticOpacity,
        interactive: false,
      }).addTo(group);
    }

    magneticData.oreCandidates.forEach((cand, idx) => {
      const ringRadiusM = Math.max(4, Math.min(radiusMeters * 0.24, cand.approxDiameterM * 0.65));
      const ringColor = cand.ferrousLikelihoodPct >= 70 ? '#F472B6' : '#C084FC';

      const popupHtml = `<div dir="rtl" style="min-width:240px;max-width:280px;font-family:'IBM Plex Sans Arabic',sans-serif;">
        <div style="font-size:10.5px;color:#E879F9;font-weight:700;margin-bottom:2px;">شذوذ مغناطيسي أرضي #${idx + 1}</div>
        <div style="font-size:13px;font-weight:700;color:#F8FAFC;margin-bottom:4px;">${cand.label}</div>
        <div style="font-size:10.5px;color:#F5D0FE;font-weight:600;margin-bottom:6px;">${cand.oreClassAr}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#080C12;border:1px solid #4A1D56;border-radius:4px;padding:6px;margin-bottom:6px;font-size:11px;color:#E2E8F0;">
          <div>احتمال خام حديدي: <strong style="color:#FDE047;font-family:monospace;">${cand.ferrousLikelihoodPct}%</strong></div>
          <div>عمق أويلر: <strong style="color:#38BDF8;font-family:monospace;">~${cand.eulerDepthM} م</strong></div>
          <div>ذروة RTP: <strong style="color:#F472B6;font-family:monospace;" dir="ltr">+${cand.rtpPeakNt} nT</strong></div>
          <div>الإشارة |AS|: <strong style="color:#FBBF24;font-family:monospace;" dir="ltr">${cand.analyticSignalNtM} nT/m</strong></div>
          <div>التدرج 1VD: <strong style="color:#C084FC;font-family:monospace;" dir="ltr">${cand.verticalGradientNtM} nT/m</strong></div>
          <div>القابلية κ: <strong style="color:#34D399;font-family:monospace;" dir="ltr">${cand.apparentSusceptibilitySi1e3}×10⁻³</strong></div>
        </div>
        <div style="font-size:10.5px;color:#CBD5E1;line-height:1.45;margin-bottom:5px;">${cand.interpretationAr}</div>
        <div style="font-size:10px;color:#94A3B8;border-top:1px solid #1E2A3C;padding-top:4px;">
          <strong style="color:#E879F9;">التحقق الميداني:</strong> ${cand.fieldVerificationAr}
        </div>
        ${
          onDeepAnalyzePointRef.current
            ? `<button type="button" data-deep-mag="${cand.id}" style="margin-top:6px;width:100%;padding:5px 8px;border-radius:4px;border:1px solid #F59E0B;background:#F59E0B;color:#080C12;font-size:11px;font-weight:700;cursor:pointer;font-family:'IBM Plex Sans Arabic',sans-serif;">تحليل وتمييز المعادن عند هذه النقطة</button>`
            : ''
        }
      </div>`;

      const bindMagDeepBtn = (layer: L.Layer) => {
        layer.on('popupopen', (ev) => {
          const container = (ev as L.PopupEvent).popup.getElement();
          const btn = container?.querySelector<HTMLButtonElement>(
            `[data-deep-mag="${cand.id}"]`
          );
          if (btn) {
            btn.onclick = (clickEv) => {
              clickEv.stopPropagation();
              onDeepAnalyzePointRef.current?.({
                id: cand.id,
                label: cand.label,
                sourceKind: 'magnetic_ore',
                coordinates: { lat: cand.lat, lng: cand.lng },
                depthMeters: cand.eulerDepthM,
                radiusMeters: Math.max(1.5, cand.approxDiameterM / 2),
                targetType: 'metallic',
                confidencePct: cand.ferrousLikelihoodPct,
                materialOrSignature: cand.oreClassAr,
                description: cand.interpretationAr,
              });
            };
          }
        });
      };

      const halo = L.circle([cand.lat, cand.lng], {
        radius: ringRadiusM,
        color: ringColor,
        weight: 1.8,
        dashArray: '5 3',
        fillColor: '#A855F7',
        fillOpacity: 0.16,
      });
      halo.bindPopup(popupHtml);
      bindMagDeepBtn(halo);
      halo.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
      });
      halo.addTo(group);

      const core = L.circleMarker([cand.lat, cand.lng], {
        radius: 5.5,
        color: '#080C12',
        weight: 2,
        fillColor: ringColor,
        fillOpacity: 1,
      });
      core.bindPopup(popupHtml);
      bindMagDeepBtn(core);
      core.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
      });
      core.addTo(group);
    });
  }, [showMagneticLayer, magneticData, magneticMode, magneticOpacity, radiusMeters]);

  // Render Multi-Direction Hillshade, D8 Paleo-Drainage Flow Channels, and Field Survey Grid Overlays
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (precisionGroupRef.current) {
      precisionGroupRef.current.clearLayers();
    } else {
      precisionGroupRef.current = L.layerGroup().addTo(map);
    }

    const group = precisionGroupRef.current;

    // 1. Multi-Direction / Directional Azimuth / 3-Azimuth RGB Oblique Hillshade Overlay
    if (showHillshadeLayer && report?.dem) {
      const hs = buildHillshadeOverlayDataUrl(report.dem, report.coordinates, {
        mode: calibration.hillshadeMode,
        azimuthDeg: calibration.hillshadeAzimuthDeg,
        altitudeDeg: calibration.hillshadeAltitudeDeg,
        zExaggeration: calibration.hillshadeZFactor,
      });
      if (hs) {
        L.imageOverlay(
          hs.dataUrl,
          [
            [hs.bounds.south, hs.bounds.west],
            [hs.bounds.north, hs.bounds.east],
          ],
          {
            opacity: calibration.hillshadeOpacity,
            interactive: false,
          }
        ).addTo(group);
      }
    }

    // 2. D8 Paleo-Drainage Channels & Natural Trap / Confluence Nodes
    if (showPaleoDrainageLayer && report?.dem) {
      const paleo = computePaleoDrainageFromDem(report.dem, report.coordinates);
      paleo.channels.forEach((ch) => {
        if (ch.points.length < 2) return;
        const pts: L.LatLngExpression[] = ch.points.map((p) => [p.lat, p.lng]);
        L.polyline(pts, {
          color: '#0284C7',
          weight: Math.min(4.2, 2 + ch.maxAccumulation / 18),
          opacity: 0.45,
          interactive: false,
        }).addTo(group);
        L.polyline(pts, {
          color: '#38BDF8',
          weight: Math.min(2.6, 1.3 + ch.maxAccumulation / 24),
          dashArray: '6 4',
          opacity: 0.92,
          interactive: false,
        }).addTo(group);
      });

      paleo.convergenceNodes.forEach((node, idx) => {
        const marker = L.circleMarker([node.lat, node.lng], {
          radius: 6,
          color: '#080C12',
          weight: 2,
          fillColor: '#38BDF8',
          fillOpacity: 0.95,
        });
        marker.bindPopup(
          `<div dir="rtl" style="min-width:210px;font-family:'IBM Plex Sans Arabic',sans-serif;">
            <div style="font-size:10.5px;color:#38BDF8;font-weight:700;margin-bottom:2px;">مجرى/مصيدة وادي قديم #${idx + 1}</div>
            <div style="font-size:12.5px;font-weight:700;color:#F8FAFC;margin-bottom:5px;">${node.roleAr}</div>
            <div style="font-size:11px;color:#CBD5E1;line-height:1.5;">
              <div>المنسوب: <strong style="font-family:monospace;color:#FDE68A;">${node.elevationM} م</strong></div>
              <div>احتمال مصيدة غرينية: <strong style="font-family:monospace;color:#FACC15;">${node.placerTrapScorePct}%</strong></div>
              <div>تغذية مياه جوفية: <strong style="font-family:monospace;color:#38BDF8;">${node.groundwaterRechargePct}%</strong></div>
            </div>
          </div>`
        );
        marker.on('click', (e) => L.DomEvent.stopPropagation(e));
        marker.addTo(group);
      });
    }

    // 3. Field Survey Parallel Grid Lines & Waypoint Anchors
    if (showFieldGridLayer) {
      const grid = buildFieldSurveyGrid({
        center: anchorCenter,
        radiusMeters,
        spacingM: calibration.gridSpacingM,
        orientation: calibration.gridOrientation,
        polygonVertices: polygonClosed && polygonVertices.length >= 3 ? polygonVertices : undefined,
      });

      grid.lines.forEach((line) => {
        L.polyline(
          [
            [line.start.lat, line.start.lng],
            [line.end.lat, line.end.lng],
          ],
          {
            color: '#22D3EE',
            weight: 1.6,
            dashArray: '5 4',
            opacity: 0.82,
            interactive: false,
          }
        ).addTo(group);

        const startTag = L.divIcon({
          className: 'field-grid-tag',
          html: `<div style="transform:translate(-50%,-50%);background:rgba(8,12,18,0.88);border:1px solid #22D3EE;border-radius:3px;padding:0px 4px;font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;color:#67E8F9;white-space:nowrap;">L${line.index}</div>`,
          iconSize: [0, 0],
        });
        L.marker([line.start.lat, line.start.lng], {
          icon: startTag,
          interactive: false,
          zIndexOffset: 760,
        }).addTo(group);
      });
    }
  }, [
    showHillshadeLayer,
    showPaleoDrainageLayer,
    showFieldGridLayer,
    report,
    anchorCenter,
    radiusMeters,
    calibration,
    polygonClosed,
    polygonVertices,
  ]);

  // Compute Seasonal Crop Mark / Vegetation Stress Index data when layer is active
  const cropMarkData = useMemo(() => {
    if (!showCropMarkLayer || !report?.dem) return null;
    const targetsForStress =
      indicativeTargets.length > 0 ? indicativeTargets : report.subsurface?.targets ?? [];
    return computeCropMarkStressAnalysis({
      dem: report.dem,
      center: report.coordinates,
      report,
      targets: targetsForStress,
      season: cropMarkSeason,
    });
  }, [showCropMarkLayer, report, indicativeTargets, cropMarkSeason]);

  // Render Seasonal Crop Mark / Vegetation Stress Overlay & Clickable Buried Wall/Ditch Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (cropMarkGroupRef.current) {
      cropMarkGroupRef.current.clearLayers();
    } else {
      cropMarkGroupRef.current = L.layerGroup().addTo(map);
    }

    if (!showCropMarkLayer || !cropMarkData) return;

    const group = cropMarkGroupRef.current;
    const rendered = buildCropMarkOverlayDataUrl(cropMarkData);
    if (rendered) {
      L.imageOverlay(
        rendered.dataUrl,
        [
          [rendered.bounds.south, rendered.bounds.west],
          [rendered.bounds.north, rendered.bounds.east],
        ],
        {
          opacity: cropMarkOpacity,
          interactive: false,
        }
      ).addTo(group);
    }

    cropMarkData.candidates.forEach((cand) => {
      const isNeg = cand.kind === 'negative_wall';
      const stroke = isNeg ? '#F59E0B' : '#10B981';
      const fill = isNeg ? '#EF4444' : '#34D399';

      const icon = L.divIcon({
        className: 'crop-mark-node',
        html: isNeg
          ? `<div style="transform:translate(-50%,-50%);width:15px;height:15px;border:2px solid ${stroke};background:rgba(239,68,68,0.35);border-radius:2px;box-shadow:0 0 8px rgba(245,158,11,0.55);display:flex;align-items:center;justify-content:center;"><div style="width:4px;height:4px;background:#FEF08A;"></div></div>`
          : `<div style="transform:translate(-50%,-50%);width:15px;height:15px;border:2px dashed ${stroke};background:rgba(16,185,129,0.32);border-radius:999px;box-shadow:0 0 8px rgba(16,185,129,0.55);display:flex;align-items:center;justify-content:center;"><div style="width:4px;height:4px;border-radius:999px;background:#BBF7D0;"></div></div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([cand.lat, cand.lng], {
        icon,
        zIndexOffset: 820,
      });

      const deepBtnHtml = onDeepAnalyzePointRef.current
        ? `<button type="button" data-deep-cropmark="${cand.id}" style="margin-top:6px;width:100%;padding:5px 8px;border-radius:4px;border:1px solid #38BDF8;background:rgba(14,165,233,0.18);color:#E0F2FE;font-size:11px;font-weight:700;cursor:pointer;font-family:'IBM Plex Sans Arabic',sans-serif;">تحليل النقطة موسّعاً (معادن وفراغ)</button>`
        : '';

      marker.bindPopup(
        `<div dir="rtl" style="min-width:225px;max-width:270px;font-family:'IBM Plex Sans Arabic',sans-serif;">
          <div style="font-size:10.5px;color:${stroke};font-weight:700;margin-bottom:2px;">${
            isNeg ? 'إجهاد نباتي سلبي (-ΔNDVI)' : 'نمو نباتي إيجابي (+ΔNDVI)'
          }</div>
          <div style="font-size:12.5px;font-weight:700;color:#F8FAFC;margin-bottom:5px;">${cand.labelAr}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#080C12;border:1px solid #1E2A3C;border-radius:4px;padding:6px;margin-bottom:5px;font-size:11px;color:#E2E8F0;">
            <div>التباين: <strong style="font-family:monospace;color:${fill};">${
              cand.stressDeltaNdvi > 0 ? '+' : ''
            }${cand.stressDeltaNdvi.toFixed(3)}</strong></div>
            <div>عمق تقديري: <strong style="font-family:monospace;color:#FDE68A;">~${cand.estimatedDepthM} م</strong></div>
            <div>امتداد: <strong style="font-family:monospace;">~${cand.approxSpanM} م</strong></div>
            <div>الثقة: <strong style="font-family:monospace;color:#38BDF8;">${cand.confidencePct}%</strong></div>
          </div>
          <div style="font-size:10.5px;color:#CBD5E1;line-height:1.45;">${cand.interpretationAr}</div>
          ${deepBtnHtml}
        </div>`
      );

      marker.on('popupopen', (ev) => {
        const container = (ev as L.PopupEvent).popup.getElement();
        const btn = container?.querySelector<HTMLButtonElement>(`[data-deep-cropmark="${cand.id}"]`);
        if (btn) {
          btn.onclick = (clickEv) => {
            clickEv.stopPropagation();
            onDeepAnalyzePointRef.current?.({
              id: `cropmark-${cand.id}`,
              label: cand.labelAr,
              sourceKind: 'custom_coord',
              coordinates: { lat: cand.lat, lng: cand.lng },
              depthMeters: cand.estimatedDepthM,
              radiusMeters: Math.max(1.5, cand.approxSpanM / 2),
              targetType: isNeg ? 'archaeological' : 'void',
              shapeKind: isNeg ? 'building_foundation' : 'tunnel_corridor',
              confidencePct: cand.confidencePct,
              description: cand.interpretationAr,
            });
          };
        }
      });

      marker.on('click', (e) => L.DomEvent.stopPropagation(e));
      marker.addTo(group);
    });
  }, [showCropMarkLayer, cropMarkData, cropMarkOpacity]);

  // Safely toggle map interaction modes for polygon drawing without touching Leaflet DOM classes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isDrawingPolygon) {
      map.doubleClickZoom.disable();
    } else {
      map.doubleClickZoom.enable();
      if (previewLineRef.current) {
        map.removeLayer(previewLineRef.current);
        previewLineRef.current = null;
      }
    }
  }, [isDrawingPolygon]);

  // Switch tile layers cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }
    if (labelLayerRef.current) {
      map.removeLayer(labelLayerRef.current);
      labelLayerRef.current = null;
    }

    let url =
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
    let attribution = 'صور فضائية: Esri World Imagery';

    if (baseMode === 'topo') {
      url =
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}';
      attribution = 'خريطة طبوغرافية: Esri World Topo';
    } else if (baseMode === 'contour') {
      url = 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
      attribution = 'خطوط كونتور: OpenTopoMap';
    }

    const base = L.tileLayer(url, {
      maxZoom: 21,
      maxNativeZoom: baseMode === 'contour' ? 15 : 17,
      attribution,
    }).addTo(map);
    baseLayerRef.current = base;

    if (showLabels && baseMode === 'satellite') {
      const labels = L.tileLayer(
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 21,
          maxNativeZoom: 17,
          opacity: 0.85,
        }
      ).addTo(map);
      labelLayerRef.current = labels;
    }
  }, [baseMode, showLabels]);

  // Move viewport reliably whenever coordinates are entered/selected externally or focusNonce bumps
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const clicked = lastClickedCoordsRef.current;
    if (
      clicked &&
      Math.abs(clicked.lat - coordinates.lat) < 1e-5 &&
      Math.abs(clicked.lng - coordinates.lng) < 1e-5
    ) {
      lastClickedCoordsRef.current = null;
      return;
    }

    const targetZoom =
      radiusMeters <= 40
        ? 18
        : radiusMeters <= 120
          ? 17
          : radiusMeters <= 300
            ? 16
            : radiusMeters <= 700
              ? 15
              : 14;
    const current = map.getCenter();
    const dist = current.distanceTo(L.latLng(coordinates.lat, coordinates.lng));

    map.stop();
    map.invalidateSize({ animate: false });

    if (dist > 25_000) {
      map.setView([coordinates.lat, coordinates.lng], targetZoom, { animate: false });
    } else {
      map.setView([coordinates.lat, coordinates.lng], targetZoom, {
        animate: true,
        duration: 0.45,
      });
    }
  }, [coordinates.lat, coordinates.lng, radiusMeters, focusNonce]);

  // Frame exact requested coordinates + all projected points + surrounding anchor ring when projection triggers
  useEffect(() => {
    if (projectionFocusNonce === 0) return;
    setShowSurroundingRing(true);
    setToolsDrawerOpen(true);
    setSideDrawerTab('projection');
    setDrawerTab(projectedPoints.length > 0 ? 'projected' : 'surrounding');

    const map = mapRef.current;
    if (!map) return;

    const coordsToFrame: [number, number][] = [[anchorCenter.lat, anchorCenter.lng]];
    for (const sp of centerSurroundingPoints) {
      coordsToFrame.push([sp.lat, sp.lng]);
    }
    for (const pt of projectedPoints) {
      coordsToFrame.push([pt.lat, pt.lng]);
      if (pt.originCenter) {
        coordsToFrame.push([pt.originCenter.lat, pt.originCenter.lng]);
      }
      if (pt.surroundingPoints) {
        for (const sub of pt.surroundingPoints) {
          coordsToFrame.push([sub.lat, sub.lng]);
        }
      }
    }

    map.stop();
    map.invalidateSize({ animate: false });
    if (coordsToFrame.length >= 2) {
      const bounds = L.latLngBounds(coordsToFrame);
      map.fitBounds(bounds.pad(0.24), { animate: true, maxZoom: 19 });
    } else {
      map.setView([anchorCenter.lat, anchorCenter.lng], 18, { animate: true });
    }
  }, [projectionFocusNonce, anchorCenter, centerSurroundingPoints, projectedPoints]);

  // Draw custom polygon AOI OR circular scan perimeter, reticle, DEM grid, polygon anomalies, and targets
  useEffect(() => {
    const group = overlayGroupRef.current;
    if (!group) return;
    group.clearLayers();

    const hasPolygon = polygonVertices.length > 0;

    if (!hasPolygon) {
      // Default circular scan radius perimeter
      L.circle([coordinates.lat, coordinates.lng], {
        radius: radiusMeters,
        color: '#D99B26',
        weight: 1.5,
        dashArray: '6 5',
        fillColor: '#D99B26',
        fillOpacity: 0.06,
        interactive: false,
      }).addTo(group);

      L.circle([coordinates.lat, coordinates.lng], {
        radius: radiusMeters * 0.45,
        color: '#94A3B8',
        weight: 1,
        dashArray: '2 4',
        fillOpacity: 0,
        interactive: false,
      }).addTo(group);
    } else {
      const latLngs: L.LatLngExpression[] = polygonVertices.map((v) => [v.lat, v.lng]);

      if (polygonClosed && polygonVertices.length >= 3) {
        L.polygon(latLngs, {
          color: '#F59E0B',
          weight: 2.5,
          fillColor: '#F59E0B',
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(group);
      } else if (polygonVertices.length >= 2) {
        L.polyline(latLngs, {
          color: '#F59E0B',
          weight: 2.2,
          dashArray: '6 4',
          interactive: false,
        }).addTo(group);
        if (polygonVertices.length >= 3) {
          L.polygon(latLngs, {
            color: '#F59E0B',
            weight: 1,
            dashArray: '3 5',
            fillColor: '#F59E0B',
            fillOpacity: 0.08,
            interactive: false,
          }).addTo(group);
        }
      }

      // Render numbered draggable vertex pins (clicking vertex #1 while drawing closes polygon)
      polygonVertices.forEach((v, idx) => {
        const canCloseOnFirst =
          idx === 0 && isDrawingPolygon && !polygonClosed && polygonVertices.length >= 3;
        const vertexIcon = L.divIcon({
          className: 'polygon-vertex-pin',
          html: `<div style="width:24px;height:24px;transform:translate(-12px,-12px);border-radius:9999px;background:${canCloseOnFirst ? '#F59E0B' : '#0F1622'};border:2px solid ${canCloseOnFirst ? '#FEF3C7' : '#F59E0B'};color:${canCloseOnFirst ? '#080C12' : '#FDE68A'};font-size:10px;font-weight:800;font-family:monospace;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 6px rgba(0,0,0,0.75);cursor:${canCloseOnFirst ? 'pointer' : 'grab'};">${idx + 1}</div>`,
          iconSize: [0, 0],
        });
        const marker = L.marker([v.lat, v.lng], {
          icon: vertexIcon,
          draggable: Boolean(onMoveVertexRef.current),
        });
        marker.on('click', (e) => {
          if (canCloseOnFirst && onClosePolygonRef.current) {
            L.DomEvent.stopPropagation(e);
            onClosePolygonRef.current();
          }
        });
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          onMoveVertexRef.current?.(idx, {
            lat: Number(pos.lat.toFixed(6)),
            lng: Number(pos.lng.toFixed(6)),
          });
        });
        marker.bindTooltip(
          canCloseOnFirst
            ? 'نقطة 1 — انقر هنا لإغلاق المضلع'
            : `نقطة ${idx + 1} (اسحب للتعديل)`,
          { direction: 'top', offset: [0, -10] }
        );
        marker.addTo(group);
      });
    }

    // Center survey reticle (clickable to inspect exact 6-decimal requested coordinate)
    const centerPt = anchorCenter;
    const applyDatumShift = (pt: GeoCoordinates): GeoCoordinates =>
      datumShiftEastM !== 0 || datumShiftNorthM !== 0
        ? offsetMetersToLatLng(pt, datumShiftEastM, datumShiftNorthM)
        : pt;

    // Professional WGS-84 Calibrated Projection Verification Reticle & Metric Concentric Rings
    if (showProjectionVerifyGrid) {
      const refOrigin = applyDatumShift(centerPt);
      const maxVerifyR = Math.max(10, radiusMeters);
      const ringFractions = [0.25, 0.5, 0.75, 1.0];
      for (const frac of ringFractions) {
        const rM = Number((maxVerifyR * frac).toFixed(1));
        L.circle([refOrigin.lat, refOrigin.lng], {
          radius: rM,
          color: '#22D3EE',
          weight: frac === 1 ? 1.4 : 0.9,
          dashArray: frac === 1 ? undefined : '4 4',
          fillOpacity: 0,
          opacity: 0.75,
          interactive: false,
        }).addTo(group);

        const northTick = offsetMetersToLatLng(refOrigin, 0, rM);
        L.marker([northTick.lat, northTick.lng], {
          interactive: false,
          icon: L.divIcon({
            className: 'proj-ring-tick',
            html: `<div style="transform:translate(-50%,-50%);background:rgba(8,12,18,0.88);border:1px solid rgba(34,211,238,0.65);color:#67E8F9;font-size:9px;font-weight:700;font-family:monospace;padding:0 4px;border-radius:3px;white-space:nowrap;">${rM}م</div>`,
            iconSize: [0, 0],
          }),
        }).addTo(group);
      }

      const axisLen = maxVerifyR * 1.08;
      const nEnd = offsetMetersToLatLng(refOrigin, 0, axisLen);
      const sEnd = offsetMetersToLatLng(refOrigin, 0, -axisLen);
      const eEnd = offsetMetersToLatLng(refOrigin, axisLen, 0);
      const wEnd = offsetMetersToLatLng(refOrigin, -axisLen, 0);

      L.polyline(
        [
          [sEnd.lat, sEnd.lng],
          [nEnd.lat, nEnd.lng],
        ],
        { color: '#22D3EE', weight: 1.1, dashArray: '5 4', opacity: 0.8, interactive: false }
      ).addTo(group);
      L.polyline(
        [
          [wEnd.lat, wEnd.lng],
          [eEnd.lat, eEnd.lng],
        ],
        { color: '#22D3EE', weight: 1.1, dashArray: '5 4', opacity: 0.8, interactive: false }
      ).addTo(group);

      const cardinalLabels: Array<{ pt: GeoCoordinates; txt: string; color: string }> = [
        { pt: nEnd, txt: 'N 0°', color: '#FB7185' },
        { pt: eEnd, txt: 'E 90°', color: '#38BDF8' },
        { pt: sEnd, txt: 'S 180°', color: '#94A3B8' },
        { pt: wEnd, txt: 'W 270°', color: '#38BDF8' },
      ];
      for (const lbl of cardinalLabels) {
        L.marker([lbl.pt.lat, lbl.pt.lng], {
          interactive: false,
          icon: L.divIcon({
            className: 'proj-cardinal-badge',
            html: `<div style="transform:translate(-50%,-50%);background:#080C12;border:1px solid ${lbl.color};color:${lbl.color};font-size:10px;font-weight:800;font-family:monospace;padding:1px 5px;border-radius:4px;white-space:nowrap;">${lbl.txt}</div>`,
            iconSize: [0, 0],
          }),
        }).addTo(group);
      }
    }

    const reticleIcon = L.divIcon({
      className: 'custom-reticle',
      html: `<div style="width:28px;height:28px;position:relative;transform:translate(-14px,-14px);cursor:pointer;">
        <div style="position:absolute;inset:2px;border:2px solid #D99B26;border-radius:9999px;background:rgba(217,155,38,0.15);"></div>
        <div style="position:absolute;left:13px;top:0;width:2px;height:28px;background:#D99B26;"></div>
        <div style="position:absolute;top:13px;left:0;height:2px;width:28px;background:#D99B26;"></div>
      </div>`,
      iconSize: [0, 0],
    });

    const reticlePos = applyDatumShift(centerPt);
    L.marker([reticlePos.lat, reticlePos.lng], {
      icon: reticleIcon,
      zIndexOffset: 850,
    })
      .bindPopup(
        `<div dir="rtl" style="min-width:210px;font-family:'IBM Plex Sans Arabic',sans-serif;">
          <div style="font-size:11px;color:#F59E0B;font-weight:700;margin-bottom:2px;">الإحداثي المطلوب (مركز الإسقاط المرجعي)</div>
          <div dir="ltr" style="font-family:monospace;font-size:12px;font-weight:700;color:#F8FAFC;margin-bottom:4px;">${reticlePos.lat.toFixed(6)}, ${reticlePos.lng.toFixed(6)}</div>
          <div style="font-size:10.5px;color:#94A3B8;">المرجع الجيوديسي: WGS-84 · دقة 6 منازل (~11 سم)${datumShiftEastM !== 0 || datumShiftNorthM !== 0 ? `<br/>معايرة الإزاحة: شرق ${datumShiftEastM >= 0 ? '+' : ''}${datumShiftEastM}م · شمال ${datumShiftNorthM >= 0 ? '+' : ''}${datumShiftNorthM}م` : ''}</div>
        </div>`
      )
      .addTo(group);

    // 8-point Surrounding Reference Coordinates Ring around the requested coordinate (click-only popups)
    if (showSurroundingRing && centerSurroundingPoints.length > 0) {
      const ringLatLngs: L.LatLngExpression[] = [
        ...centerSurroundingPoints.map((p) => [p.lat, p.lng] as [number, number]),
        [centerSurroundingPoints[0].lat, centerSurroundingPoints[0].lng],
      ];
      L.polyline(ringLatLngs, {
        color: '#38BDF8',
        weight: 1.3,
        dashArray: '4 4',
        opacity: 0.72,
        interactive: false,
      }).addTo(group);

      for (const sp of centerSurroundingPoints) {
        // Subtle radial spoke from exact center to each surrounding point
        L.polyline(
          [
            [centerPt.lat, centerPt.lng],
            [sp.lat, sp.lng],
          ],
          {
            color: '#38BDF8',
            weight: 0.9,
            dashArray: '2 5',
            opacity: 0.32,
            interactive: false,
          }
        ).addTo(group);

        const spMarker = L.circleMarker([sp.lat, sp.lng], {
          radius: 4.5,
          color: '#080C12',
          weight: 1.5,
          fillColor: '#38BDF8',
          fillOpacity: 0.95,
        });
        spMarker.bindPopup(
          `<div dir="rtl" style="min-width:210px;font-family:'IBM Plex Sans Arabic',sans-serif;">
            <div style="font-size:11px;color:#38BDF8;font-weight:700;margin-bottom:2px;">نقطة محيطة بالإحداثي المطلوب · ${sp.directionLabelAr}</div>
            <div dir="ltr" style="font-family:monospace;font-size:12px;font-weight:700;color:#F8FAFC;margin-bottom:5px;">${sp.lat.toFixed(6)}, ${sp.lng.toFixed(6)}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#080C12;border:1px solid #1E2A3C;border-radius:4px;padding:5px;font-size:10.5px;color:#CBD5E1;">
              <div>البُعد: <strong style="font-family:monospace;color:#38BDF8;">${sp.distanceM} م</strong></div>
              <div>السمت: <strong style="font-family:monospace;color:#FDE68A;">${sp.bearingDeg}°</strong></div>
              ${typeof sp.elevationM === 'number' ? `<div style="grid-column:span 2;">المنسوب (DEM): <strong style="font-family:monospace;color:#E2E8F0;">+${sp.elevationM} م</strong></div>` : ''}
            </div>
          </div>`
        );
        spMarker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
        });
        spMarker.addTo(group);
      }
    }

    // Optional DEM elevation sample grid (clipped to polygon when polygon points exist)
    if (showDemGrid && report?.dem?.points?.length) {
      const { minElevation, maxElevation } = report.dem;
      const range = Math.max(1, maxElevation - minElevation);
      for (const pt of report.dem.points) {
        if (pt.insidePolygon === false) continue;
        const t = (pt.elevation - minElevation) / range;
        const color = t > 0.66 ? '#F59E0B' : t > 0.33 ? '#38BDF8' : '#64748B';
        L.circleMarker([pt.lat, pt.lng], {
          radius: 3.5,
          color,
          weight: 1,
          fillColor: color,
          fillOpacity: 0.8,
        })
          .bindTooltip(`${pt.elevation} م`, { direction: 'top', offset: [0, -4] })
          .addTo(group);
      }
    }

    // Plot interior topographic micro-relief anomalies from free Polygon Quick Scan
    for (const anom of polygonAnomalies) {
      const color = anom.deltaFromMeanM < 0 ? '#38BDF8' : '#F97316';
      L.circleMarker([anom.lat, anom.lng], {
        radius: 6,
        color: '#080C12',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      })
        .bindPopup(
          `<div dir="rtl" style="min-width:190px;font-family:'IBM Plex Sans Arabic',sans-serif;">
            <div style="font-size:11px;color:${color};font-weight:700;margin-bottom:2px;">${anom.kind}</div>
            <div style="font-size:11px;color:#E2E8F0;margin-bottom:4px;">المنسوب: <strong>+${anom.elevationM} م</strong> (فارق ${anom.deltaFromMeanM >= 0 ? '+' : ''}${anom.deltaFromMeanM} م)</div>
            <div style="font-size:11px;color:#94A3B8;">${anom.note}</div>
          </div>`
        )
        .addTo(group);
    }

    // Plot subsurface targets (voids, tunnels, historical buildings, metals, rocks, veins, water)
    // using 3D-matched approximate shapes, wall/corridor geometry, floating depth/volume badges & schematic popups
    if (showSubsurfaceShapes && filteredTargets.length > 0) {
      const originCenter =
        indicativeTargets.length > 0 && polygonMetrics
          ? polygonMetrics.centroid
          : report?.coordinates ?? coordinates;
      const effectiveRadiusM =
        indicativeTargets.length > 0 && polygonMetrics
          ? Math.max(25, polygonMetrics.boundingRadiusMeters)
          : report?.radiusMeters ?? radiusMeters;

      const maxVisualShapeR = Math.max(7, Math.min(48, effectiveRadiusM * 0.2));

      for (const target of filteredTargets) {
        const fallbackCoord = offsetMetersToLatLng(
          originCenter,
          target.offsetX * effectiveRadiusM,
          target.offsetZ * effectiveRadiusM
        );
        const rawTLat =
          typeof target.lat === 'number' && Number.isFinite(target.lat)
            ? target.lat
            : fallbackCoord.lat;
        const rawTLng =
          typeof target.lng === 'number' && Number.isFinite(target.lng)
            ? target.lng
            : fallbackCoord.lng;
        const shiftedTarget = applyDatumShift({ lat: rawTLat, lng: rawTLng });
        const tLat = shiftedTarget.lat;
        const tLng = shiftedTarget.lng;

        const morph = resolveTargetMorphology(target);
        const color =
          morph.shapeKind === 'tunnel_corridor'
            ? '#FB923C'
            : TARGET_COLOR_MAP[target.type] ?? '#D99B26';
        const isSelected = target.id === selectedTargetId;
        const isDashedVoid =
          morph.shapeKind === 'vault_chamber' ||
          morph.shapeKind === 'tunnel_corridor' ||
          morph.shapeKind === 'aquifer_lens';

        const footprint = buildTargetMapFootprint(
          { lat: tLat, lng: tLng },
          target,
          maxVisualShapeR
        );
        const miniSvg = buildMiniShapeSvg(morph.shapeKind, color);
        const volFormatted =
          morph.estimatedVolumeM3 >= 1000
            ? `${Math.round(morph.estimatedVolumeM3).toLocaleString('en-US')} م³`
            : morph.estimatedVolumeM3 >= 100
              ? `${morph.estimatedVolumeM3.toFixed(1)} م³`
              : morph.estimatedVolumeM3 >= 1
                ? `${morph.estimatedVolumeM3.toFixed(2)} م³`
                : morph.estimatedVolumeM3 >= 0.01
                  ? `${morph.estimatedVolumeM3.toFixed(3)} م³ (${Math.round(morph.estimatedVolumeM3 * 1000)} لتر)`
                  : `${morph.estimatedVolumeM3.toFixed(4)} م³ (${Number((morph.estimatedVolumeM3 * 1000).toFixed(1))} لتر)`;
        const metalNatureInfo = resolveTargetMetalNature(target);
        const metalNatureHtml = metalNatureInfo.nature
          ? `<div style="background:${metalNatureInfo.metalCategory === 'natural_ore' ? 'rgba(16,185,129,0.12)' : 'rgba(250,204,21,0.12)'};border:1px solid ${metalNatureInfo.metalCategory === 'natural_ore' ? '#10B981' : '#FACC15'};border-radius:4px;padding:5px 6px;margin-bottom:6px;font-size:10.5px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-weight:700;color:${metalNatureInfo.metalCategory === 'natural_ore' ? '#34D399' : '#FDE047'};">
                <span>${metalNatureInfo.categoryLabelAr}</span>
                <span style="font-family:monospace;font-size:10px;">فلز ${metalNatureInfo.oreProbabilityPct}% · كتلة ${metalNatureInfo.metalMassProbabilityPct}%</span>
              </div>
              <div style="height:4px;background:#152033;border-radius:2px;overflow:hidden;display:flex;margin:4px 0;">
                <div style="width:${metalNatureInfo.oreProbabilityPct}%;background:#10B981;"></div>
                <div style="width:${metalNatureInfo.metalMassProbabilityPct}%;background:#FACC15;"></div>
              </div>
              <div style="color:#CBD5E1;line-height:1.35;">${metalNatureInfo.shortHintAr}</div>
            </div>`
          : '';

        const deepAnalyzeActionHtml = onDeepAnalyzePointRef.current
          ? `<button type="button" data-deep-analyze-target="${target.id}" style="margin-top:6px;width:100%;padding:7px 8px;border-radius:4px;border:1px solid #F59E0B;background:#F59E0B;color:#080C12;font-size:11.5px;font-weight:700;cursor:pointer;font-family:'IBM Plex Sans Arabic',sans-serif;">فتح التقرير الكامل (هالة · معادن · فخار وعظام)</button>`
          : '';

        const open3dActionHtml =
          report && indicativeTargets.length === 0
            ? `<button type="button" data-open-3d-target="${target.id}" style="margin-top:5px;width:100%;padding:5px 8px;border-radius:4px;border:1px solid ${color};background:rgba(15,22,34,0.95);color:#F8FAFC;font-size:11px;font-weight:700;cursor:pointer;font-family:'IBM Plex Sans Arabic',sans-serif;">معاينة الهدف في المجسم ثلاثي الأبعاد 3D</button>`
            : '';

        const bvh = computeBodyVsHaloAnalysis(
          target,
          {
            shapeKind: morph.shapeKind,
            lengthM: morph.lengthM,
            widthM: morph.widthM,
            heightM: morph.heightM,
            estimatedVolumeM3: morph.estimatedVolumeM3,
          },
          report?.moisture?.deepMoisturePct
        );

        const bodyVsHaloHtml = `<div style="background:#0B121D;border:1px solid #1E2A3C;border-radius:4px;padding:5px 6px;margin-bottom:5px;">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;margin-bottom:3px;">
            <span style="color:#E2E8F0;font-weight:700;">الجسم مقابل الهالة (+${bvh.haloThicknessM} م)</span>
            <span style="font-family:monospace;color:#FBBF24;font-weight:700;">تضخيم ×${bvh.haloExpansionRatio}</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:10px;font-family:monospace;margin-bottom:3px;">
            <span style="color:#FACC15;">الجسم: ${formatVolDisplay(bvh.coreVolumeM3)} (${bvh.coreSharePct}%)</span>
            <span style="color:#38BDF8;">الهالة: ${formatVolDisplay(bvh.pureHaloVolumeM3)} (${bvh.haloSharePct}%)</span>
          </div>
          <div style="height:4px;border-radius:2px;background:#1E293B;overflow:hidden;display:flex;">
            <div style="width:${bvh.coreSharePct}%;background:#F59E0B;"></div>
            <div style="width:${bvh.haloSharePct}%;background:#38BDF8;"></div>
          </div>
        </div>`;

        const popupHtml = `<div dir="rtl" style="min-width:248px;max-width:292px;font-family:'IBM Plex Sans Arabic',sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;">
            <div>
              <div style="font-size:10.5px;color:${color};font-weight:700;">${SHAPE_SHORT_AR[morph.shapeKind]} · ${TARGET_TYPE_AR[target.type]}</div>
              <div style="font-size:12.5px;font-weight:700;color:#F8FAFC;line-height:1.3;">${target.label}</div>
            </div>
            <div style="flex-shrink:0;background:#080C12;border:1px solid #223044;border-radius:4px;padding:3px;">${miniSvg}</div>
          </div>
          ${metalNatureHtml}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#080C12;border:1px solid #1E2A3C;border-radius:4px;padding:5px 6px;margin-bottom:5px;font-size:10.5px;color:#E2E8F0;">
            <div>العمق: <strong style="color:${color};font-family:monospace;">${target.depthMeters} م</strong></div>
            <div>الحجم: <strong style="color:#FDE68A;font-family:monospace;">${volFormatted}</strong></div>
            <div style="grid-column:span 2;color:#CBD5E1;">الأبعاد: <strong style="font-family:monospace;">${morph.dimensionsLabel}</strong></div>
            <div style="grid-column:span 2;font-size:9.5px;color:#38BDF8;font-family:monospace;border-top:1px solid #182334;padding-top:2px;line-height:1.35;">${morph.volumeFormulaAr}</div>
          </div>
          ${bodyVsHaloHtml}
          <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid #223044;padding-top:4px;font-size:10px;color:#94A3B8;">
            <span>تقدير احتمالي استرشادي</span>
            <span>الثقة: <strong style="color:#E2E8F0;font-family:monospace;">${target.confidencePct}%</strong></span>
          </div>
          ${deepAnalyzeActionHtml}
          ${open3dActionHtml}
        </div>`;

        const bindTargetPopupEvents = (layer: L.Layer) => {
          layer.on('popupopen', (ev) => {
            const container = (ev as L.PopupEvent).popup.getElement();
            const deepBtn = container?.querySelector<HTMLButtonElement>(
              `[data-deep-analyze-target="${target.id}"]`
            );
            if (deepBtn) {
              deepBtn.onclick = (clickEv) => {
                clickEv.stopPropagation();
                onDeepAnalyzePointRef.current?.({
                  id: target.id,
                  label: target.label,
                  sourceKind: 'subsurface_target',
                  coordinates: { lat: tLat, lng: tLng },
                  depthMeters: target.depthMeters,
                  radiusMeters: target.radiusMeters,
                  heightMeters: target.heightMeters,
                  targetType: target.type,
                  shapeKind: target.shapeKind,
                  confidencePct: target.confidencePct,
                  materialOrSignature: target.materialOrSignature,
                  description: target.description,
                  rawTarget: target,
                });
              };
            }
            const btn = container?.querySelector<HTMLButtonElement>(
              `[data-open-3d-target="${target.id}"]`
            );
            if (btn) {
              btn.onclick = (clickEv) => {
                clickEv.stopPropagation();
                onSelectTargetRef.current(target);
              };
            }
          });
        };

        // 1. Approximate geometric footprint polygon (clean translucent outline — details shown ONLY on click)
        const polyLayer = L.polygon(footprint.outerPolygon, {
          color,
          weight: isSelected ? 2.8 : 1.8,
          dashArray: isDashedVoid ? '6 4' : undefined,
          fillColor: color,
          fillOpacity: isSelected ? 0.32 : 0.16,
        });
        polyLayer.bindPopup(popupHtml);
        bindTargetPopupEvents(polyLayer);
        polyLayer.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
        });
        polyLayer.addTo(group);

        // 2. Internal structural/architectural detail lines
        for (const line of footprint.innerLines) {
          L.polyline(line, {
            color,
            weight: morph.shapeKind === 'building_foundation' ? 1.6 : 1.2,
            opacity: 0.85,
            dashArray: morph.shapeKind === 'tunnel_corridor' ? '4 3' : undefined,
            interactive: false,
          }).addTo(group);
        }

        // 3. Compact crisp anchor pin (NO permanent floating text label — click to inspect!)
        const pin = L.circleMarker([tLat, tLng], {
          radius: isSelected ? 7.5 : 5.5,
          color: '#080C12',
          weight: 2,
          fillColor: color,
          fillOpacity: 1,
        });
        pin.bindPopup(popupHtml);
        bindTargetPopupEvents(pin);
        pin.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
        });
        pin.addTo(group);
      }
    }

    // Plot user-projected points dropped directly from 3D / CORONA onto the live Satellite Map
    // Exact WGS-84 geodesic vector from requested coordinate + 4-direction surrounding micro-ring + click-only popup
    projectedPoints.forEach((pt, pIdx) => {
      const pinColor = '#F43F5E';
      const origin = applyDatumShift(pt.originCenter ?? centerPt);
      const shiftedPt = applyDatumShift({ lat: pt.lat, lng: pt.lng });
      const geo = latLngToOffsetMeters(origin, shiftedPt);
      const distM = pt.distanceFromCenterM ?? geo.distanceM;
      const bearingDeg = pt.bearingFromCenterDeg ?? geo.bearingDeg;
      const bearingAr = pt.bearingAr ?? geo.bearingAr;
      const coordText = `${shiftedPt.lat.toFixed(6)}, ${shiftedPt.lng.toFixed(6)}`;

      const extraMetaLines: string[] = [];
      if (pt.stratumName) {
        extraMetaLines.push(
          `<div style="grid-column:span 2;color:#CBD5E1;">الطبقة الجيولوجية: <strong>${pt.stratumName}</strong></div>`
        );
      }
      if (pt.dimensionsLabel) {
        extraMetaLines.push(
          `<div style="grid-column:span 2;color:#CBD5E1;">المقاسات: <strong style="font-family:monospace;">${pt.dimensionsLabel}</strong></div>`
        );
      }
      if (typeof pt.estimatedVolumeM3 === 'number') {
        extraMetaLines.push(
          `<div style="grid-column:span 2;color:#CBD5E1;">الحجم التقديري: <strong style="color:#FDE68A;font-family:monospace;">~${pt.estimatedVolumeM3} م³</strong></div>`
        );
      }
      if (pt.metalCategory) {
        const catTxt =
          pt.metalCategory === 'natural_ore'
            ? 'فلزات طبيعية (عروق/تمعدن صخري)'
            : pt.metalCategory === 'solid_metal_mass'
              ? 'كتلة معدنية مصنّعة / متجمّعة'
              : 'إشارة مختلطة (فلزات + كتلة موضعية)';
        extraMetaLines.push(
          `<div style="grid-column:span 2;color:${pt.metalCategory === 'natural_ore' ? '#34D399' : '#FDE047'};">تصنيف المعدن: <strong>${catTxt}</strong></div>`
        );
      }
      if (pt.shapeKind) {
        const shapeSvg = buildMiniShapeSvg(pt.shapeKind, pt.metalCategory === 'natural_ore' ? '#10B981' : '#FACC15');
        extraMetaLines.push(
          `<div style="grid-column:span 2;display:flex;align-items:center;justify-content:space-between;gap:6px;padding-top:3px;border-top:1px solid #2A1622;">
            <span style="color:#CBD5E1;">الشكل المتوقع: <strong>${SHAPE_SHORT_AR[pt.shapeKind]}</strong></span>
            <span>${shapeSvg}</span>
          </div>`
        );
      }

      const surroundingListHtml =
        pt.surroundingPoints && pt.surroundingPoints.length > 0
          ? `<div style="margin-top:6px;border-top:1px solid #2A1622;padding-top:5px;">
              <div style="font-size:10px;color:#FDA4AF;font-weight:700;margin-bottom:3px;">إحداثيات النقاط الأربع المحيطة بالهدف:</div>
              ${pt.surroundingPoints
                .map(
                  (sp) =>
                    `<div style="display:flex;justify-content:space-between;gap:6px;font-size:10px;color:#CBD5E1;line-height:1.45;">
                      <span>${sp.directionLabelAr} (${sp.distanceM}م):</span>
                      <span dir="ltr" style="font-family:monospace;color:#F8FAFC;">${sp.lat.toFixed(6)}, ${sp.lng.toFixed(6)}</span>
                    </div>`
                )
                .join('')}
            </div>`
          : '';

      const kindLabel =
        pt.kind === 'target' ? 'هدف تحت السطح مُسقط بدقة WGS-84' : 'نقطة قياس مُسقطة بدقة WGS-84';

      const projectedPopupHtml = `<div dir="rtl" style="min-width:245px;max-width:290px;font-family:'IBM Plex Sans Arabic',sans-serif;">
        <div style="font-size:10.5px;color:#FDA4AF;font-weight:700;margin-bottom:2px;">#${pIdx + 1} · ${kindLabel}</div>
        <div style="font-size:13px;font-weight:700;color:#F8FAFC;margin-bottom:6px;">${pt.label}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#080C12;border:1px solid #3B1825;border-radius:4px;padding:6px;margin-bottom:4px;font-size:11px;color:#E2E8F0;">
          <div>العمق: <strong style="color:#FDA4AF;font-family:monospace;">-${pt.depthMeters} م</strong></div>
          <div>المنسوب: <strong style="color:#FDE68A;font-family:monospace;">+${pt.elevationM} م</strong></div>
          <div>البُعد عن المركز: <strong style="color:#38BDF8;font-family:monospace;">${distM} م</strong></div>
          <div>الاتجاه والسمت: <strong style="color:#FDE68A;">${bearingAr} (${bearingDeg}°)</strong></div>
          <div style="grid-column:span 2;color:#CBD5E1;">الإحداثيات الدقيقة: <strong dir="ltr" style="font-family:monospace;color:#F8FAFC;">${coordText}</strong></div>
          ${extraMetaLines.join('')}
        </div>
        ${surroundingListHtml}
      </div>`;

      // Direct geodesic bearing & distance vector from requested coordinate to projected point
      if (distM >= 0.4) {
        const vectorLine = L.polyline(
          [
            [origin.lat, origin.lng],
            [shiftedPt.lat, shiftedPt.lng],
          ],
          {
            color: pinColor,
            weight: 1.8,
            dashArray: '5 4',
            opacity: 0.85,
          }
        );
        vectorLine.bindPopup(
          `<div dir="rtl" style="font-family:'IBM Plex Sans Arabic',sans-serif;font-size:11px;color:#E2E8F0;min-width:190px;">
            <div style="color:#FDA4AF;font-weight:700;margin-bottom:2px;">متجه الإسقاط المباشر — #${pIdx + 1}</div>
            <div>المسافة من الإحداثي المطلوب: <strong style="font-family:monospace;color:#38BDF8;">${distM} م</strong></div>
            <div>زاوية السمت: <strong style="font-family:monospace;color:#FDE68A;">${bearingDeg}° (${bearingAr})</strong></div>
          </div>`
        );
        vectorLine.addTo(group);
      }

      // 4 cardinal micro-ring surrounding coordinates around each projected point
      if (pt.surroundingPoints && pt.surroundingPoints.length > 0) {
        for (const sub of pt.surroundingPoints) {
          const subDot = L.circleMarker([sub.lat, sub.lng], {
            radius: 3.2,
            color: '#080C12',
            weight: 1.2,
            fillColor: '#FB7185',
            fillOpacity: 0.9,
          });
          subDot.bindPopup(
            `<div dir="rtl" style="font-family:'IBM Plex Sans Arabic',sans-serif;font-size:11px;color:#E2E8F0;min-width:195px;">
              <div style="color:#FDA4AF;font-weight:700;margin-bottom:2px;">محيط النقطة #${pIdx + 1} · ${sub.directionLabelAr} (${sub.distanceM}م)</div>
              <div dir="ltr" style="font-family:monospace;font-weight:700;color:#F8FAFC;">${sub.lat.toFixed(6)}, ${sub.lng.toFixed(6)}</div>
              ${typeof sub.elevationM === 'number' ? `<div style="margin-top:2px;color:#94A3B8;">المنسوب: +${sub.elevationM} م</div>` : ''}
            </div>`
          );
          subDot.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
          });
          subDot.addTo(group);
        }
      }

      // Precision outer target ring
      L.circleMarker([pt.lat, pt.lng], {
        radius: 10,
        color: pinColor,
        weight: 1.5,
        dashArray: '3 3',
        fillColor: pinColor,
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(group);

      // Compact diamond marker only (no permanent text banner blocking the map)
      const projectedIcon = L.divIcon({
        className: 'projected-3d-point-pin',
        html: `<div style="position:relative;width:16px;height:16px;transform:translate(-8px,-8px);display:flex;align-items:center;justify-content:center;pointer-events:auto;cursor:pointer;">
          <div style="position:absolute;inset:1px;transform:rotate(45deg);background:#F43F5E;border:2px solid #FFE4E6;box-shadow:0 0 6px rgba(244,63,94,0.75);"></div>
          <span style="position:relative;z-index:1;font-size:9px;font-weight:800;font-family:monospace;color:#FFFFFF;line-height:1;">${pIdx + 1}</span>
        </div>`,
        iconSize: [0, 0],
      });

      const projectedMarker = L.marker([shiftedPt.lat, shiftedPt.lng], {
        icon: projectedIcon,
        zIndexOffset: 900,
      });
      projectedMarker.bindPopup(projectedPopupHtml);
      projectedMarker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
      });
      projectedMarker.addTo(group);
    });
  }, [
    coordinates,
    anchorCenter,
    radiusMeters,
    report,
    indicativeTargets,
    filteredTargets,
    selectedTargetId,
    showDemGrid,
    showSubsurfaceShapes,
    showSurroundingRing,
    showProjectionVerifyGrid,
    datumShiftEastM,
    datumShiftNorthM,
    centerSurroundingPoints,
    polygonVertices,
    polygonClosed,
    isDrawingPolygon,
    polygonMetrics,
    polygonAnomalies,
    projectedPoints,
  ]);

  // Clear live rubber-band preview whenever measure mode deactivates or a 2-point pair completes
  useEffect(() => {
    const map = mapRef.current;
    const shouldKeepPreview =
      isMeasuringDistance &&
      measurePoints.length >= 1 &&
      (measureMode === 'multi_point' || measurePoints.length === 1);
    if (!shouldKeepPreview) {
      if (map && measurePreviewLineRef.current) {
        map.removeLayer(measurePreviewLineRef.current);
        measurePreviewLineRef.current = null;
      }
      if (map && measurePreviewBadgeRef.current) {
        map.removeLayer(measurePreviewBadgeRef.current);
        measurePreviewBadgeRef.current = null;
      }
      setMeasureHoverCoord(null);
    }
  }, [isMeasuringDistance, measureMode, measurePoints.length]);

  // Press Escape to exit active measuring mode without discarding placed measurements
  useEffect(() => {
    if (!isMeasuringDistance) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        handleToggleMeasuring();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMeasuringDistance]);

  // Render Point-to-Point & Multi-Point Geodesic Measurement Lines, Midpoint Labels, and Draggable Pins
  useEffect(() => {
    const group = measureGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (measurePoints.length === 0) return;

    // 1. Draw main cyan geodesic polyline connecting all placed points
    if (measurePoints.length >= 2) {
      const pathLatLngs: L.LatLngExpression[] = measurePoints.map((p) => [p.lat, p.lng]);

      // Dark casing underneath for crisp readability over bright limestone or satellite roofs
      L.polyline(pathLatLngs, {
        color: '#080C12',
        weight: 5,
        opacity: 0.78,
        interactive: false,
      }).addTo(group);

      L.polyline(pathLatLngs, {
        color: '#06B6D4',
        weight: 2.6,
        opacity: 0.96,
        interactive: false,
      }).addTo(group);

      // Subtle dashed direct closure line (First -> Last) when measuring a multi-point path
      if (measurePoints.length >= 3) {
        const first = measurePoints[0];
        const last = measurePoints[measurePoints.length - 1];
        L.polyline(
          [
            [first.lat, first.lng],
            [last.lat, last.lng],
          ],
          {
            color: '#38BDF8',
            weight: 1.5,
            dashArray: '5 5',
            opacity: 0.65,
            interactive: false,
          }
        ).addTo(group);
      }

      // Segment midpoint labels showing distance, azimuth, ΔZ, and topographic slope angle directly on the map
      measureSummary.segments.forEach((seg) => {
        const midLat = (seg.from.lat + seg.to.lat) / 2;
        const midLng = (seg.from.lng + seg.to.lng) / 2;
        const fmt = formatDistanceAr(seg.distanceM);
        const slopePart =
          seg.deltaElevM !== null && seg.slopeAngleDeg !== null
            ? ` · ΔZ ${seg.deltaElevM >= 0 ? '+' : ''}${seg.deltaElevM}م · ميل ${seg.slopeAngleDeg}°`
            : '';
        const midIcon = L.divIcon({
          className: 'measure-segment-badge',
          html: `<div dir="rtl" style="transform:translate(-50%,-50%);white-space:nowrap;background:rgba(8,12,18,0.94);border:1px solid #06B6D4;border-radius:4px;padding:2px 7px;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;color:#67E8F9;box-shadow:0 2px 10px rgba(0,0,0,0.75);pointer-events:none;">${fmt.compact} · ${seg.bearingDeg}°${slopePart}</div>`,
          iconSize: [0, 0],
        });
        L.marker([midLat, midLng], {
          icon: midIcon,
          interactive: false,
          zIndexOffset: 970,
        }).addTo(group);
      });
    }

    // 2. Render draggable numbered Arabic-letter endpoint markers (أ، ب، ج...)
    measurePoints.forEach((pt, idx) => {
      const tag = getMeasurePointTag(idx);
      const isEndpoint = idx === 0 || idx === measurePoints.length - 1;
      const pinIcon = L.divIcon({
        className: 'measure-endpoint-pin',
        html: `<div style="width:24px;height:24px;transform:translate(-12px,-12px);border-radius:9999px;background:${isEndpoint ? '#06B6D4' : '#0F1622'};border:2px solid ${isEndpoint ? '#ECFEFF' : '#06B6D4'};color:${isEndpoint ? '#080C12' : '#67E8F9'};font-size:11px;font-weight:800;font-family:'IBM Plex Sans Arabic',sans-serif;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.8);cursor:grab;">${tag}</div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([pt.lat, pt.lng], {
        icon: pinIcon,
        draggable: true,
        zIndexOffset: 1000 + idx,
      });

      const segToThis = idx > 0 ? measureSummary.segments[idx - 1] : null;
      const elevM =
        idx === 0
          ? measureSummary.startElevM
          : segToThis?.toElevM ?? measureElevationProfile?.vertexElevationsM?.[idx] ?? null;
      const elevRow =
        elevM !== null
          ? `<div style="margin-top:2px;font-size:10.5px;color:#94A3B8;">المنسوب (DEM): <strong style="font-family:monospace;color:#E2E8F0;">${elevM} م</strong></div>`
          : '';
      const segHtml = segToThis
        ? `<div style="margin-top:4px;padding-top:4px;border-top:1px solid #1E2A3C;font-size:10.5px;color:#CBD5E1;line-height:1.5;">
            <div>البُعد عن (${getMeasurePointTag(idx - 1)}): <strong style="font-family:monospace;color:#67E8F9;">${formatDistanceAr(segToThis.distanceM).compact}</strong> · السمت <strong style="font-family:monospace;color:#FDE68A;">${segToThis.bearingDeg}°</strong></div>
            ${
              segToThis.deltaElevM !== null && segToThis.slopeAngleDeg !== null
                ? `<div>فرق الارتفاع ΔZ: <strong style="font-family:monospace;color:#FDE68A;">${segToThis.deltaElevM >= 0 ? '+' : ''}${segToThis.deltaElevM} م</strong> · الميل: <strong style="font-family:monospace;color:#6EE7B7;">${segToThis.slopeAngleDeg}° (${segToThis.gradePct}%)</strong></div>`
                : ''
            }
          </div>`
        : `<div style="margin-top:3px;font-size:10px;color:#94A3B8;">نقطة البداية · اسحبها على الخريطة للتعديل الفوري</div>`;

      marker.bindPopup(
        `<div dir="rtl" style="min-width:215px;font-family:'IBM Plex Sans Arabic',sans-serif;">
          <div style="font-size:11px;color:#22D3EE;font-weight:700;margin-bottom:2px;">نقطة القياس (${tag})</div>
          <div dir="ltr" style="font-family:monospace;font-size:12px;font-weight:700;color:#F8FAFC;">${pt.lat.toFixed(6)}, ${pt.lng.toFixed(6)}</div>
          ${elevRow}
          ${segHtml}
        </div>`
      );

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
      });

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        const updatedLat = Number(pos.lat.toFixed(6));
        const updatedLng = Number(pos.lng.toFixed(6));
        setMeasurePoints((prev) =>
          prev.map((item, i) => (i === idx ? { ...item, lat: updatedLat, lng: updatedLng } : item))
        );
      });

      marker.addTo(group);
    });
  }, [measurePoints, measureSummary]);

  const handleFitMeasuredPoints = () => {
    const map = mapRef.current;
    if (!map || measurePoints.length === 0) return;
    map.stop();
    if (measurePoints.length === 1) {
      map.setView([measurePoints[0].lat, measurePoints[0].lng], Math.max(map.getZoom(), 18), {
        animate: true,
      });
      return;
    }
    const bounds = L.latLngBounds(
      measurePoints.map((p) => [p.lat, p.lng] as [number, number])
    );
    map.fitBounds(bounds.pad(0.32), { animate: true, maxZoom: 19 });
  };

  const handleUseCenterAsMeasureStart = () => {
    const centerPt: MeasurePoint = {
      id: `m-center-${Date.now()}`,
      lat: Number(anchorCenter.lat.toFixed(6)),
      lng: Number(anchorCenter.lng.toFixed(6)),
    };
    setMeasurePoints((prev) => {
      if (measureMode === 'two_point' && prev.length >= 2) {
        return [centerPt, prev[1]];
      }
      return [centerPt];
    });
    if (!isMeasuringDistance) {
      handleToggleMeasuring();
    }
  };

  const handleSwapMeasurePoints = () => {
    setMeasurePoints((prev) => [...prev].reverse());
  };

  const handleSetManualMeasurePair = (from: GeoCoordinates, to: GeoCoordinates) => {
    const p1: MeasurePoint = {
      id: `m-man-a-${Date.now()}`,
      lat: Number(from.lat.toFixed(6)),
      lng: Number(from.lng.toFixed(6)),
    };
    const p2: MeasurePoint = {
      id: `m-man-b-${Date.now() + 1}`,
      lat: Number(to.lat.toFixed(6)),
      lng: Number(to.lng.toFixed(6)),
    };
    setMeasureMode('two_point');
    setMeasurePoints([p1, p2]);
    const map = mapRef.current;
    if (map) {
      map.stop();
      const bounds = L.latLngBounds([
        [p1.lat, p1.lng],
        [p2.lat, p2.lng],
      ]);
      map.fitBounds(bounds.pad(0.32), { animate: true, maxZoom: 19 });
    }
  };

  const handleCloseMeasureTool = () => {
    setMeasurePoints([]);
    setMeasureHoverCoord(null);
    if (isMeasuringDistance) {
      handleToggleMeasuring();
    }
  };

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    map.stop();
    map.invalidateSize({ animate: false });
    if (polygonClosed && polygonVertices.length >= 3) {
      const bounds = L.latLngBounds(polygonVertices.map((v) => [v.lat, v.lng] as [number, number]));
      map.fitBounds(bounds.pad(0.35), { animate: true, maxZoom: 18 });
      return;
    }
    const targetZoom =
      radiusMeters <= 40
        ? 18
        : radiusMeters <= 120
          ? 17
          : radiusMeters <= 300
            ? 16
            : radiusMeters <= 700
              ? 15
              : 14;
    map.setView([coordinates.lat, coordinates.lng], targetZoom, { animate: true, duration: 0.4 });
  };

  const handleCopyCoord = (id: string, lat: number, lng: number) => {
    const text = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handlePanToCoord = (lat: number, lng: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([lat, lng], Math.max(map.getZoom(), 19), { animate: true, duration: 0.35 });
  };

  const handleExportProjectionKml = () => {
    const esc = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

    const centerPlacemark = `<Placemark><name>${esc('الإحداثي المطلوب (المركز المرجعي)')}</name><description>${esc(
      `WGS-84: ${anchorCenter.lat.toFixed(6)}, ${anchorCenter.lng.toFixed(6)}`
    )}</description><Point><coordinates>${anchorCenter.lng.toFixed(6)},${anchorCenter.lat.toFixed(6)},0</coordinates></Point></Placemark>`;

    const surroundingPlacemarks = centerSurroundingPoints
      .map(
        (sp) =>
          `<Placemark><name>${esc(`محيط المركز · ${sp.directionLabelAr} (${sp.distanceM}م)`)}</name><description>${esc(
            `السمت ${sp.bearingDeg}° | ${sp.lat.toFixed(6)}, ${sp.lng.toFixed(6)}`
          )}</description><Point><coordinates>${sp.lng.toFixed(6)},${sp.lat.toFixed(6)},0</coordinates></Point></Placemark>`
      )
      .join('\n');

    const projectedPlacemarks = projectedPoints
      .map((pt, idx) => {
        const origin = pt.originCenter ?? anchorCenter;
        const geo = latLngToOffsetMeters(origin, { lat: pt.lat, lng: pt.lng });
        const distM = pt.distanceFromCenterM ?? geo.distanceM;
        const azDeg = pt.bearingFromCenterDeg ?? geo.bearingDeg;
        const subPins = (pt.surroundingPoints ?? [])
          .map(
            (sub) =>
              `<Placemark><name>${esc(`#${idx + 1} محيط ${sub.directionLabelAr} (${sub.distanceM}م)`)}</name><Point><coordinates>${sub.lng.toFixed(6)},${sub.lat.toFixed(6)},0</coordinates></Point></Placemark>`
          )
          .join('\n');
        const vecLine =
          distM >= 0.4
            ? `<Placemark><name>${esc(`متجه #${idx + 1} (${distM}م · ${azDeg}°)`)}</name><LineString><tessellate>1</tessellate><coordinates>${origin.lng.toFixed(6)},${origin.lat.toFixed(6)},0 ${pt.lng.toFixed(6)},${pt.lat.toFixed(6)},0</coordinates></LineString></Placemark>`
            : '';
        return `<Placemark><name>${esc(`#${idx + 1} ${pt.label}`)}</name><description>${esc(
          `عمق -${pt.depthMeters}م | منسوب +${pt.elevationM}م | البُعد ${distM}م | السمت ${azDeg}° | ${pt.lat.toFixed(6)}, ${pt.lng.toFixed(6)}`
        )}</description><Point><coordinates>${pt.lng.toFixed(6)},${pt.lat.toFixed(6)},0</coordinates></Point></Placemark>\n${vecLine}\n${subPins}`;
      })
      .join('\n');

    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${esc(`الإسقاط الدقيق والمحيط WGS-84 — ${report?.locationName || 'Rasid-Alpha'}`)}</name>
    <Folder><name>الإحداثي المطلوب</name>${centerPlacemark}</Folder>
    <Folder><name>النقاط المحيطة بالإحداثي (${centerSurroundingPoints.length})</name>${surroundingPlacemarks}</Folder>
    <Folder><name>النقاط المُسقطة والمتجهات (${projectedPoints.length})</name>${projectedPlacemarks}</Folder>
  </Document>
</kml>`;

    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `exact-projection-${anchorCenter.lat.toFixed(5)}-${anchorCenter.lng.toFixed(5)}.kml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeOverlayCount =
    (showMagneticLayer ? 1 : 0) +
    (showThermalLayer ? 1 : 0) +
    (showHillshadeLayer && report ? 1 : 0) +
    (showCropMarkLayer && report ? 1 : 0) +
    (showPaleoDrainageLayer && report ? 1 : 0) +
    (showFieldGridLayer ? 1 : 0) +
    (showSurroundingRing ? 1 : 0) +
    (showDemGrid && report ? 1 : 0) +
    (showSubsurfaceShapes && activeTargets.length > 0 ? 1 : 0);

  return (
    <div className="w-full h-full min-h-[480px] bg-[#080C12] flex flex-col lg:flex-row overflow-hidden select-none">
      {/* Main Unobstructed Interactive Map Viewport */}
      <div
        className={`relative flex-1 min-w-0 min-h-[440px] bg-[#080C12] overflow-hidden ${
          isMeasuringDistance
            ? 'measure-mode-active'
            : isDrawingPolygon
              ? 'polygon-draw-active'
              : isPanHandMode
                ? 'pan-hand-active'
                : ''
        }`}
      >
        {/* Keep className static on Leaflet container so React never overwrites Leaflet's .leaflet-container classes */}
        <div ref={containerRef} className="w-full h-full z-0" />

        {/* Top-Right Base Map Switcher + Hand Pan Tool + Results Opacity Control */}
        <div className="absolute top-3 right-3 z-[400] flex flex-wrap items-center gap-2 max-w-[calc(100%-260px)]">
          <div className="flex items-center bg-[#0F1622]/95 border border-[#223044] rounded-md p-0.5">
            {(
              [
                { id: 'satellite', label: 'قمر صناعي' },
                { id: 'topo', label: 'طبوغرافي' },
                { id: 'contour', label: 'كونتور' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setBaseMode(mode.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  baseMode === mode.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {/* Dedicated Free-Pan Hand Tool */}
          <button
            type="button"
            onClick={handleTogglePanHand}
            title={
              isPanHandMode
                ? 'إيقاف أداة اليد والعودة لاختيار الإحداثيات بالنقر'
                : 'تفعيل أداة اليد لتحريك الخريطة بحرية دون تغيير الإحداثيات'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              isPanHandMode
                ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm'
                : 'bg-[#0F1622]/95 border-[#223044] text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            <span>أداة اليد</span>
          </button>

          {/* Compact Results Transparency Control (Fade or Hide Overlays to Inspect Ground) */}
          <div
            className="flex items-center gap-2 bg-[#0F1622]/95 border border-[#223044] rounded-md px-2.5 py-1 text-xs text-slate-200 shrink-0"
            title="شفافية نتائج البحث لرؤية الأرض الفعلية أسفل العلامات والطبقات"
          >
            <button
              type="button"
              onClick={() => setResultsHidden((v) => !v)}
              title={resultsHidden ? 'إظهار نتائج البحث' : 'إخفاء النتائج مؤقتاً لرؤية الموقع الفعلي'}
              className={`p-1 rounded transition-colors ${
                resultsHidden
                  ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              {resultsHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
            <span className="text-[11px] text-slate-300 whitespace-nowrap hidden md:inline">
              شفافية النتائج
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={effectiveResultsOpacity}
              onChange={(e) => {
                const next = Number(e.target.value);
                setResultsOpacity(next);
                if (resultsHidden && next > 0) setResultsHidden(false);
              }}
              aria-label="شفافية نتائج البحث"
              className="w-20 sm:w-24 accent-amber-500 cursor-pointer"
            />
            <span className="font-mono text-[11px] text-amber-300 tabular-nums w-8 text-left" dir="ltr">
              {Math.round(effectiveResultsOpacity * 100)}%
            </span>
          </div>

          {measurePoints.length >= 2 && !toolsDrawerOpen && (
            <button
              type="button"
              onClick={() => {
                setToolsDrawerOpen(true);
                setSideDrawerTab('tools');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono font-semibold bg-[#0A131C]/95 border border-cyan-500/70 text-cyan-200 hover:bg-cyan-500/15 rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
              title="فتح تفاصيل القياس والميل"
            >
              <Ruler className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {formatDistanceAr(measureSummary.totalDistanceM).compact}
                {measureSummary.netDeltaElevM !== null && measureSummary.directSlopeAngleDeg !== null
                  ? ` · ΔZ ${measureSummary.netDeltaElevM >= 0 ? '+' : ''}${measureSummary.netDeltaElevM}م · ${measureSummary.directSlopeAngleDeg}°`
                  : ''}
              </span>
            </button>
          )}

          {depthFilterActive && activeTargets.length > 0 && !toolsDrawerOpen && (
            <button
              type="button"
              onClick={() => {
                setToolsDrawerOpen(true);
                setSideDrawerTab('layers');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-[#0A131C]/95 border border-emerald-500/70 text-emerald-200 hover:bg-emerald-500/15 rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
              title="تعديل فلتر نطاق الأعماق"
            >
              <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {describeDepthFilterAr(depthFilter)} ({filteredTargets.length}/{activeTargets.length})
              </span>
            </button>
          )}
        </div>

        {/* Top-Left Action Controls (Recenter, Projection Audit, 3D View, Collapsible Side Tools Drawer Toggle) */}
        <div className="absolute top-3 left-3 z-[400] flex items-center gap-2">
          <button
            type="button"
            onClick={handleRecenter}
            title="إعادة التمركز على الإحداثيات أو المضلع"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#0F1622]/95 border border-[#223044] text-slate-200 hover:border-amber-500/60 hover:text-amber-300 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>توسيط</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowProjectionVerifyGrid((v) => !v);
              setToolsDrawerOpen(true);
              setSideDrawerTab('projection');
            }}
            title="التحقق الاحترافي من دقة الإسقاط وشبكة المحاور المترية (WGS-84)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showProjectionVerifyGrid
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-[#0F1622]/95 border-[#223044] text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-emerald-400" />
            <span>دقة الإسقاط</span>
          </button>

          {report && onOpen3DView && (
            <button
              type="button"
              onClick={onOpen3DView}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>عرض 3D</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setToolsDrawerOpen((v) => !v)}
            title={toolsDrawerOpen ? 'طي قائمة الأدوات والطبقات' : 'فتح قائمة الأدوات والطبقات بجانب الخريطة'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              toolsDrawerOpen
                ? 'bg-[#162032] border-cyan-500/70 text-cyan-200 hover:bg-[#1D2B42]'
                : 'bg-[#0F1622]/95 border-[#2A3B54] text-slate-100 hover:border-amber-500/70 hover:text-amber-300'
            }`}
          >
            {toolsDrawerOpen ? (
              <PanelLeftClose className="w-3.5 h-3.5 text-cyan-400" />
            ) : (
              <PanelLeftOpen className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span>
              {toolsDrawerOpen
                ? 'طي الأدوات'
                : `الأدوات والطبقات${activeOverlayCount > 0 ? ` (${activeOverlayCount})` : ''}`}
            </span>
          </button>
        </div>

        {/* Clean Single-Line Bottom-Right Coordinate & Active Mode Strip */}
        <div className="absolute bottom-3 right-3 z-[400] max-w-[calc(100%-64px)] bg-[#0F1622]/94 border border-[#223044] rounded-md px-3 py-1.5 flex items-center gap-2.5 text-xs text-slate-300">
          <Crosshair className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0" dir="ltr">
            {Math.abs(coordinates.lat).toFixed(6)}°{coordinates.lat >= 0 ? 'N' : 'S'},{' '}
            {Math.abs(coordinates.lng).toFixed(6)}°{coordinates.lng >= 0 ? 'E' : 'W'}
          </span>
          {(datumShiftEastM !== 0 || datumShiftNorthM !== 0) && (
            <span
              className="font-mono text-[10.5px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/40 rounded px-1.5 py-0.5 whitespace-nowrap shrink-0 tabular-nums"
              dir="ltr"
              title="معايرة الإزاحة الفضائية المطبّقة على الإسقاط"
            >
              ΔE {datumShiftEastM >= 0 ? '+' : ''}
              {datumShiftEastM.toFixed(2)}m · ΔN {datumShiftNorthM >= 0 ? '+' : ''}
              {datumShiftNorthM.toFixed(2)}m
            </span>
          )}
          <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-400 truncate hidden sm:inline">
            {isMeasuringDistance
              ? 'وضع القياس نشط: انقر لتحديد النقطة (أ) ثم (ب) لحساب المسافة والميل'
              : isDrawingPolygon
                ? `وضع رسم المضلع نشط (النقاط: ${polygonVertices.length})`
                : isPanHandMode
                  ? 'وضع اليد نشط: اسحب وحرّك الخريطة بحرية دون تغيير الإحداثي'
                  : polygonMetrics && polygonClosed
                    ? `مضلع: ${polygonMetrics.areaSqMeters.toLocaleString('en-US')} م² (${polygonMetrics.areaDonums} دونم)`
                    : 'انقر على الخريطة لاختيار موقع أو فعّل «أداة اليد» للتحريك الحر'}
          </span>
        </div>
      </div>

      {/* Collapsible Side Tools & Layers Drawer Docked Beside the Map (Zero Overlap!) */}
      {toolsDrawerOpen ? (
        <aside
          dir="rtl"
          className="w-full lg:w-[364px] shrink-0 bg-[#0B1018] border-t lg:border-t-0 lg:border-r border-[#1E2A3C] flex flex-col max-h-[55vh] lg:max-h-full overflow-hidden text-xs"
        >
          {/* Drawer Header */}
          <div className="px-3 py-2.5 bg-[#0F1622] border-b border-[#1E2A3C] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 font-bold text-slate-100">
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
              <span>قائمة الأدوات وطبقات الخريطة</span>
            </div>
            <button
              type="button"
              onClick={() => setToolsDrawerOpen(false)}
              title="طي القائمة لتوسيع الخريطة"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white bg-[#141E2E] hover:bg-[#1C2A40] border border-[#26364F] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
              <span>طي</span>
            </button>
          </div>

          {/* 3 Clean Category Tabs */}
          <div className="px-2.5 py-2 bg-[#080C12] border-b border-[#1E2A3C] grid grid-cols-3 gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSideDrawerTab('tools')}
              className={`py-1.5 px-2 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                sideDrawerTab === 'tools'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-[#121B2B]'
              }`}
            >
              الأدوات والقياس
            </button>
            <button
              type="button"
              onClick={() => setSideDrawerTab('layers')}
              className={`py-1.5 px-2 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                sideDrawerTab === 'layers'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-[#121B2B]'
              }`}
            >
              الطبقات ({activeOverlayCount})
            </button>
            <button
              type="button"
              onClick={() => setSideDrawerTab('projection')}
              className={`py-1.5 px-2 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                sideDrawerTab === 'projection'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-[#121B2B]'
              }`}
            >
              الإسقاط ({projectedPoints.length})
            </button>
          </div>

          {/* Scrollable Tab Content */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {sideDrawerTab === 'tools' && (
              <>
                {/* Point-to-Point & Multi-Point Distance + Elevation/Slope Measurement Panel */}
                <DistanceMeasurePanel
                  docked
                  isActive={isMeasuringDistance}
                  mode={measureMode}
                  points={measurePoints}
                  hoverCoord={measureHoverCoord}
                  summary={measureSummary}
                  anchorCenter={anchorCenter}
                  elevationProfile={measureElevationProfile}
                  elevationLoading={measureElevationLoading}
                  elevationError={measureElevationError}
                  onChangeMode={(nextMode) => {
                    setMeasureMode(nextMode);
                    if (nextMode === 'two_point' && measurePoints.length > 2) {
                      setMeasurePoints((prev) => [prev[0], prev[prev.length - 1]]);
                    }
                  }}
                  onUseCenterAsStart={handleUseCenterAsMeasureStart}
                  onSwapPoints={handleSwapMeasurePoints}
                  onUndoPoint={() => setMeasurePoints((prev) => prev.slice(0, -1))}
                  onClearPoints={() => {
                    setMeasurePoints([]);
                    setMeasureHoverCoord(null);
                    setMeasureElevationProfile(null);
                    setMeasureElevationError(null);
                  }}
                  onCloseTool={handleCloseMeasureTool}
                  onToggleActive={handleToggleMeasuring}
                  onFocusPoint={(pt) => handlePanToCoord(pt.lat, pt.lng)}
                  onFitMeasuredPoints={handleFitMeasuredPoints}
                  onSetManualPair={handleSetManualMeasurePair}
                />

                {/* Polygon Drawing Controls */}
                {onToggleDrawingPolygon && (
                  <div className="bg-[#0A0F17] border border-[#1E2A3C] rounded-md p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
                        <PenTool className="w-3.5 h-3.5 text-amber-400" />
                        <span>رسم مضلع المسح المحدد (AOI)</span>
                      </span>
                      {polygonVertices.length > 0 && (
                        <span className="font-mono text-[10.5px] text-amber-300 tabular-nums">
                          {polygonVertices.length} رؤوس
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onToggleDrawingPolygon}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors whitespace-nowrap ${
                          isDrawingPolygon
                            ? 'bg-amber-500 border-amber-400 text-slate-950'
                            : 'bg-[#141E2E] border-amber-500/50 text-amber-300 hover:bg-amber-500/15'
                        }`}
                      >
                        <PenTool className="w-3.5 h-3.5" />
                        <span>
                          {isDrawingPolygon
                            ? 'إيقاف الرسم'
                            : polygonClosed && polygonVertices.length >= 3
                              ? 'رسم مضلع جديد'
                              : 'بدء رسم مضلع'}
                        </span>
                      </button>

                      {onClosePolygon && isDrawingPolygon && polygonVertices.length >= 3 && (
                        <button
                          type="button"
                          onClick={onClosePolygon}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded transition-colors whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>إغلاق واعتماد</span>
                        </button>
                      )}

                      {onUndoPolygonVertex && polygonVertices.length > 0 && (
                        <button
                          type="button"
                          onClick={onUndoPolygonVertex}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          <span>تراجع</span>
                        </button>
                      )}

                      {onCreateSquarePolygon && (
                        <button
                          type="button"
                          onClick={onCreateSquarePolygon}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] bg-[#141E2E] hover:bg-[#1C2A40] text-sky-300 border border-sky-500/40 rounded transition-colors whitespace-nowrap"
                        >
                          <Square className="w-3.5 h-3.5" />
                          <span>مربع 40×40م</span>
                        </button>
                      )}

                      {onClearPolygon && polygonVertices.length > 0 && (
                        <button
                          type="button"
                          onClick={onClearPolygon}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-500/40 rounded transition-colors whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>مسح</span>
                        </button>
                      )}
                    </div>

                    {polygonMetrics && polygonClosed && (
                      <div className="bg-[#080C12] border border-[#1E2A3C] rounded px-2.5 py-1.5 text-[11px] font-mono text-amber-300 tabular-nums">
                        المساحة: {polygonMetrics.areaSqMeters.toLocaleString('en-US')} م² (
                        {polygonMetrics.areaDonums} دونم) · المحيط: {polygonMetrics.perimeterMeters} م
                      </div>
                    )}
                  </div>
                )}

                {/* Isolated Single-Point Deep Metal & Tomb Analysis */}
                {onDeepAnalyzePoint && (
                  <div className="bg-[#0A0F17] border border-amber-500/35 rounded-md p-2.5 space-y-2">
                    <div className="text-[11px] font-semibold text-amber-300">
                      التحليل المنفرد للنقطة وتمييز المعادن والأحجار
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onDeepAnalyzePoint({
                          id: `custom-${anchorCenter.lat.toFixed(5)}-${anchorCenter.lng.toFixed(5)}`,
                          label: `فحص مجهري للنقطة (${anchorCenter.lat.toFixed(5)}, ${anchorCenter.lng.toFixed(5)})`,
                          sourceKind: 'custom_coord',
                          coordinates: anchorCenter,
                          depthMeters: 3.2,
                          radiusMeters: 3.5,
                        })
                      }
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-[11px] font-semibold bg-[#162032] hover:bg-amber-500 hover:text-slate-950 text-amber-200 border border-amber-500/45 rounded transition-colors"
                    >
                      <Gem className="w-3.5 h-3.5 shrink-0" />
                      <span>تحليل النقطة الحالية موسّعاً (7 معادن + أحجار)</span>
                    </button>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      يمكنك أيضاً النقر على أي هدف أو مدفن على الخريطة ثم الضغط على «تحليل النقطة موسّعاً».
                    </p>
                  </div>
                )}

                {/* Quick Actions for Precision Calibration, Field Grid & PNG Result Export */}
                {(onExportPngImage || onOpenPrecisionSuite) && (
                  <div className="bg-[#0A0F17] border border-[#1E2A3C] rounded-md p-2.5 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-300">
                      ضبط الدقة والتصدير الميداني
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {onExportPngImage && report && (
                        <button
                          type="button"
                          onClick={onExportPngImage}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>تصدير النتيجة كصورة PNG عالية الدقة</span>
                        </button>
                      )}
                      {onOpenPrecisionSuite && report && (
                        <button
                          type="button"
                          onClick={onOpenPrecisionSuite}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-[11px] font-semibold bg-[#141E2E] hover:bg-[#1C2A40] text-emerald-300 border border-emerald-500/40 rounded transition-colors"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                          <span>معايرة التربة · تقاطع الطبقات · GPX / PDF</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            {sideDrawerTab === 'layers' && (
              <>
                {/* Clean Toggle Matrix for Map Overlays */}
                <div className="bg-[#0A0F17] border border-[#1E2A3C] rounded-md p-2.5 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-300">
                    التحكم بطبقات الخريطة
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleMagnetic}
                      className={`inline-flex items-center justify-center gap-1.5 px-2 py-2 text-[11px] font-semibold rounded border transition-colors ${
                        showMagneticLayer
                          ? 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200'
                          : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:border-fuchsia-500/50'
                      }`}
                    >
                      <Magnet className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
                      <span className="truncate">الشذوذ المغناطيسي</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleThermal}
                      className={`inline-flex items-center justify-center gap-1.5 px-2 py-2 text-[11px] font-semibold rounded border transition-colors ${
                        showThermalLayer
                          ? 'bg-orange-500/20 border-orange-400 text-orange-200'
                          : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:border-orange-500/50'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                      <span className="truncate">الشذوذ الحراري TIR</span>
                    </button>

                    {baseMode === 'satellite' && (
                      <button
                        type="button"
                        onClick={() => setShowLabels((v) => !v)}
                        className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                          showLabels
                            ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                            : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        المسميات الجغرافية
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setShowSurroundingRing((v) => {
                          const next = !v;
                          if (next && projectedPoints.length === 0) {
                            setDrawerTab('surrounding');
                          }
                          return next;
                        });
                      }}
                      className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                        showSurroundingRing
                          ? 'bg-sky-500/15 border-sky-500 text-sky-200'
                          : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Compass className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">النقاط المحيطة (8)</span>
                    </button>

                    {activeTargets.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSubsurfaceShapes((v) => !v)}
                        className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                          showSubsurfaceShapes
                            ? 'bg-amber-500/15 border-amber-500/70 text-amber-200'
                            : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:text-white'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate font-mono tabular-nums">
                          الأشكال (
                          {depthFilterActive
                            ? `${filteredTargets.length}/${activeTargets.length}`
                            : activeTargets.length}
                          )
                        </span>
                      </button>
                    )}

                    {report && (
                      <button
                        type="button"
                        onClick={() => setShowDemGrid((v) => !v)}
                        className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                          showDemGrid
                            ? 'bg-sky-500/15 border-sky-500/70 text-sky-200'
                            : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:text-white'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">نقاط الارتفاع DEM</span>
                      </button>
                    )}

                    {report && (
                      <button
                        type="button"
                        onClick={handleToggleHillshade}
                        className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                          showHillshadeLayer
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:border-amber-500/50'
                        }`}
                      >
                        <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">ظلال التلال Azimuth</span>
                      </button>
                    )}

                    {report && (
                      <button
                        type="button"
                        onClick={handleToggleCropMark}
                        className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                          showCropMarkLayer
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:border-emerald-500/50'
                        }`}
                      >
                        <Sprout className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="truncate">الإجهاد النباتي Crop</span>
                      </button>
                    )}

                    {report && (
                      <button
                        type="button"
                        onClick={handleTogglePaleoDrainage}
                        className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                          showPaleoDrainageLayer
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:border-sky-500/50'
                        }`}
                      >
                        <Waves className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="truncate">الوديان القديمة D8</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleToggleFieldGrid}
                      className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                        showFieldGridLayer
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-[#080C12] border-[#1E2A3C] text-slate-300 hover:border-cyan-500/50'
                      }`}
                    >
                      <Grid className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate">شبكة المسح ({calibration.gridSpacingM}م)</span>
                    </button>
                  </div>

                  {/* Docked Hillshade Illumination Azimuth Analyzer */}
                  {showHillshadeLayer && report?.dem && (
                    <HillshadeAzimuthPanel
                      dem={report.dem}
                      center={report.coordinates}
                      calibration={calibration}
                      onChangeCalibration={handleChangeCalibration}
                    />
                  )}

                  {/* Docked Seasonal Crop Mark / Vegetation Stress Index Analyzer */}
                  {showCropMarkLayer && report?.dem && (
                    <CropMarkStressPanel
                      data={cropMarkData}
                      season={cropMarkSeason}
                      onChangeSeason={setCropMarkSeason}
                      opacity={cropMarkOpacity}
                      onChangeOpacity={setCropMarkOpacity}
                      onFocusCandidate={(cand: CropMarkCandidate) =>
                        handlePanToCoord(cand.lat, cand.lng)
                      }
                      onDeepAnalyzeCandidate={
                        onDeepAnalyzePoint
                          ? (cand: CropMarkCandidate) => {
                              const isNeg = cand.kind === 'negative_wall';
                              onDeepAnalyzePoint({
                                id: `cropmark-${cand.id}`,
                                label: cand.labelAr,
                                sourceKind: 'custom_coord',
                                coordinates: { lat: cand.lat, lng: cand.lng },
                                depthMeters: cand.estimatedDepthM,
                                radiusMeters: Math.max(1.5, cand.approxSpanM / 2),
                                targetType: isNeg ? 'archaeological' : 'void',
                                shapeKind: isNeg ? 'building_foundation' : 'tunnel_corridor',
                                confidencePct: cand.confidencePct,
                                description: cand.interpretationAr,
                              });
                            }
                          : undefined
                      }
                    />
                  )}
                </div>

                {/* Advanced Depth-Range Target Filter (Docked beside the map) */}
                {activeTargets.length > 0 && (
                  <DepthRangeFilterBar
                    variant="docked"
                    targets={activeTargets}
                    filter={depthFilter}
                    onChange={handleChangeDepthFilter}
                  />
                )}

                {/* Docked Magnetic Anomaly Inspector (Never Covers the Map) */}
                {showMagneticLayer && (
                  <MagneticAnomalyPanel
                    docked
                    data={magneticData}
                    loading={magneticLoading}
                    error={magneticError}
                    mode={magneticMode}
                    opacity={magneticOpacity}
                    collapsed={magneticPanelCollapsed}
                    hoverSample={magneticHoverSample}
                    onChangeMode={handleChangeMagneticMode}
                    onChangeOpacity={setMagneticOpacity}
                    onToggleCollapsed={() => setMagneticPanelCollapsed((v) => !v)}
                    onRefresh={() => setMagneticRefreshNonce((n) => n + 1)}
                    onFocusCandidate={(cand: MagneticOreCandidate) =>
                      handlePanToCoord(cand.lat, cand.lng)
                    }
                    onProjectCandidate={
                      onProjectPointToMap
                        ? (cand: MagneticOreCandidate) => {
                            const geo = latLngToOffsetMeters(anchorCenter, {
                              lat: cand.lat,
                              lng: cand.lng,
                            });
                            const microR = Math.max(5, Math.min(18, Math.round(radiusMeters * 0.2)));
                            onProjectPointToMap({
                              id: `proj-mag-${cand.id}-${Date.now()}`,
                              label: `${cand.label} (RTP +${cand.rtpPeakNt} nT)`,
                              lat: cand.lat,
                              lng: cand.lng,
                              elevationM: report?.dem.centerElevation ?? 0,
                              depthMeters: cand.eulerDepthM,
                              stratumName: cand.oreClassAr,
                              kind: 'target',
                              shapeKind: cand.oreClassAr.includes('عرق')
                                ? 'ore_vein_network'
                                : 'disseminated_ore_lens',
                              metalCategory: 'natural_ore',
                              dimensionsLabel: `قطر شذوذ ~${cand.approxDiameterM} م · قابلية κ=${cand.apparentSusceptibilitySi1e3}×10⁻³ SI`,
                              originCenter: anchorCenter,
                              distanceFromCenterM: geo.distanceM,
                              bearingFromCenterDeg: geo.bearingDeg,
                              bearingAr: geo.bearingAr,
                              surroundingPoints: buildSurroundingPoints(
                                { lat: cand.lat, lng: cand.lng },
                                microR,
                                report?.dem,
                                4
                              ),
                            });
                          }
                        : undefined
                    }
                  />
                )}

                {/* Docked Thermal Infrared Inspector (Never Covers the Map) */}
                {showThermalLayer && (
                  <ThermalAnomalyPanel
                    docked
                    data={thermalData}
                    loading={thermalLoading}
                    error={thermalError}
                    phase={thermalPhase}
                    opacity={thermalOpacity}
                    useModisBackdrop={useModisBackdrop}
                    collapsed={thermalPanelCollapsed}
                    hoverSample={thermalHoverSample}
                    onChangePhase={handleChangeThermalPhase}
                    onChangeOpacity={setThermalOpacity}
                    onToggleModisBackdrop={() => setUseModisBackdrop((v) => !v)}
                    onToggleCollapsed={() => setThermalPanelCollapsed((v) => !v)}
                    onRefresh={() => setThermalRefreshNonce((n) => n + 1)}
                    onFocusCandidate={(cand: ThermalVoidCavityCandidate) =>
                      handlePanToCoord(cand.lat, cand.lng)
                    }
                    onProjectCandidate={
                      onProjectPointToMap
                        ? (cand: ThermalVoidCavityCandidate) => {
                            const geo = latLngToOffsetMeters(anchorCenter, {
                              lat: cand.lat,
                              lng: cand.lng,
                            });
                            const microR = Math.max(4, Math.min(15, Math.round(radiusMeters * 0.2)));
                            onProjectPointToMap({
                              id: `proj-${cand.id}-${Date.now()}`,
                              label: `${cand.label} (ΔT ${cand.inversionContrastC}°C)`,
                              lat: cand.lat,
                              lng: cand.lng,
                              elevationM: report?.dem.centerElevation ?? 0,
                              depthMeters: cand.estimatedDepthM,
                              kind: 'target',
                              shapeKind: 'vault_chamber',
                              dimensionsLabel: `قطر شذوذ حراري ~${cand.approxDiameterM} م · هبوط ATI -${cand.atiDropPct}%`,
                              originCenter: anchorCenter,
                              distanceFromCenterM: geo.distanceM,
                              bearingFromCenterDeg: geo.bearingDeg,
                              bearingAr: geo.bearingAr,
                              surroundingPoints: buildSurroundingPoints(
                                { lat: cand.lat, lng: cand.lng },
                                microR,
                                report?.dem,
                                4
                              ),
                            });
                          }
                        : undefined
                    }
                  />
                )}

                {/* Compact Docked Subsurface Indicators Legend */}
                {showSubsurfaceShapes && activeTargets.length > 0 && (
                  <div className="bg-[#0A0F17] border border-[#1E2A3C] rounded-md p-2.5 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-300">
                      دليل ألوان المؤشرات تحت السطحية
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px] text-slate-300">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#FACC15] shrink-0" />
                        <span>جسم معدني</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-1 rounded-sm bg-[#10B981] shrink-0" />
                        <span>فلز / تمعدن طبيعي</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full border border-dashed border-[#F59E0B] bg-[#F59E0B]/30 shrink-0" />
                        <span>فراغ / تجويف</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-1.5 rounded-sm bg-[#FB923C] shrink-0" />
                        <span>نفق / ممر</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 border border-[#F97316] bg-[#F97316]/30 shrink-0" />
                        <span>بناء تاريخي</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#CBD5E1] shrink-0" />
                        <span>صخر صلب</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#0EA5E9] shrink-0" />
                        <span>مياه جوفية</span>
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            {sideDrawerTab === 'projection' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">
                    جدول الإسقاط والمحيط (WGS-84)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {projectedPoints.length > 0 && onClearProjectedPoints && (
                      <button
                        type="button"
                        onClick={onClearProjectedPoints}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-500/40 rounded transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>مسح</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportProjectionKml}
                      title="تصدير الإحداثي المطلوب والنقاط المُسقطة والمحيطة كملف KML"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 rounded transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" />
                      <span>تصدير KML</span>
                    </button>
                  </div>
                </div>

                {/* Locked Requested Coordinate Row */}
                <div className="bg-[#080C12] border border-amber-500/35 rounded px-2.5 py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handlePanToCoord(anchorCenter.lat, anchorCenter.lng)}
                    className="text-right min-w-0 hover:text-amber-300 transition-colors"
                  >
                    <div className="text-[10px] text-amber-400 font-semibold">
                      الإحداثي المطلوب (المركز المثبّت)
                    </div>
                    <div className="font-mono text-[11px] text-slate-100 tabular-nums" dir="ltr">
                      {anchorCenter.lat.toFixed(6)}, {anchorCenter.lng.toFixed(6)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyCoord('center', anchorCenter.lat, anchorCenter.lng)}
                    className="p-1.5 rounded bg-[#141E2E] hover:bg-[#1E2E47] text-slate-300 hover:text-amber-300 shrink-0"
                    title="نسخ الإحداثي المطلوب بدقة 6 منازل"
                  >
                    {copiedId === 'center' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* Professional WGS-84 Projection Verification & Datum Calibration Card */}
                <div className="bg-[#080C12] border border-emerald-500/35 rounded-md p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="text-[11px] font-semibold text-emerald-300">
                        التحقق الجيوديسي من دقة الإسقاط
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowProjectionVerifyGrid((v) => !v)}
                      className={`px-2 py-0.5 rounded text-[10.5px] font-semibold border transition-colors ${
                        showProjectionVerifyGrid
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-[#0F1622] text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/15'
                      }`}
                    >
                      {showProjectionVerifyGrid ? 'إخفاء الشبكة المترية' : 'عرض الشبكة المترية'}
                    </button>
                  </div>

                  {/* Ellipsoidal WGS-84 & Vincenty Audit Metrics */}
                  <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                    <div className="bg-[#0F1622] border border-[#1E2A3C] rounded px-2 py-1.5">
                      <div className="text-slate-400">مقياس العرض (WGS-84)</div>
                      <div className="font-mono text-slate-100 tabular-nums" dir="ltr">
                        {projectionAuditSummary.metersPerDegLat.toLocaleString('en-US')} m/°
                      </div>
                    </div>
                    <div className="bg-[#0F1622] border border-[#1E2A3C] rounded px-2 py-1.5">
                      <div className="text-slate-400">مقياس الطول (WGS-84)</div>
                      <div className="font-mono text-slate-100 tabular-nums" dir="ltr">
                        {projectionAuditSummary.metersPerDegLng.toLocaleString('en-US')} m/°
                      </div>
                    </div>
                    <div className="bg-[#0F1622] border border-[#1E2A3C] rounded px-2 py-1.5">
                      <div className="text-slate-400">دقة البكسل (Z{currentZoom})</div>
                      <div className="font-mono text-cyan-300 tabular-nums" dir="ltr">
                        {projectionAuditSummary.liveGsdM} m/px
                      </div>
                    </div>
                    <div className="bg-[#0F1622] border border-[#1E2A3C] rounded px-2 py-1.5">
                      <div className="text-slate-400">خطأ إغلاق Vincenty</div>
                      <div className="font-mono text-emerald-300 tabular-nums" dir="ltr">
                        {projectionAuditSummary.maxClosureErrorCm.toFixed(2)} cm
                      </div>
                    </div>
                  </div>

                  {/* Satellite Orthorectification Datum Shift Calibration */}
                  <div className="bg-[#0C131F] border border-[#1E2A3C] rounded p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-semibold text-slate-200">
                        معايرة إزاحة الصورة الفضائية (ΔE / ΔN)
                      </span>
                      {(datumShiftEastM !== 0 || datumShiftNorthM !== 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDatumShiftEastM(0);
                            setDatumShiftNorthM(0);
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                          title="إعادة ضبط الإزاحة إلى الصفر"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          <span>تصفير</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10.5px] text-slate-300">
                        <span>إزاحة شرق / غرب (ΔE)</span>
                        <span className="font-mono text-amber-300 tabular-nums" dir="ltr">
                          {datumShiftEastM >= 0 ? '+' : ''}
                          {datumShiftEastM.toFixed(2)} m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-10}
                        max={10}
                        step={0.25}
                        value={datumShiftEastM}
                        onChange={(e) => setDatumShiftEastM(Number(e.target.value))}
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10.5px] text-slate-300">
                        <span>إزاحة شمال / جنوب (ΔN)</span>
                        <span className="font-mono text-amber-300 tabular-nums" dir="ltr">
                          {datumShiftNorthM >= 0 ? '+' : ''}
                          {datumShiftNorthM.toFixed(2)} m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-10}
                        max={10}
                        step={0.25}
                        value={datumShiftNorthM}
                        onChange={(e) => setDatumShiftNorthM(Number(e.target.value))}
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Independent Vincenty Audit Table for Projected & Detected Points */}
                  {projectionAuditSummary.rows.length > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10.5px] text-slate-300">
                        <span className="font-semibold">
                          تقرير مطابقة Vincenty ({projectionAuditSummary.rows.length} نقطة)
                        </span>
                        {projectionAuditSummary.maxOffsetMismatchM !== null && (
                          <span className="font-mono text-[10px] text-emerald-300 tabular-nums" dir="ltr">
                            2D↔3D ≤ {projectionAuditSummary.maxOffsetMismatchM.toFixed(2)}m
                          </span>
                        )}
                      </div>
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                        {projectionAuditSummary.rows.slice(0, 12).map((row) => (
                          <button
                            key={row.id}
                            type="button"
                            onClick={() => handlePanToCoord(row.lat, row.lng)}
                            className="w-full text-right bg-[#0F1622] hover:bg-[#152033] border border-[#1E2A3C] rounded px-2 py-1 transition-colors flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-[10.5px] text-slate-200 font-medium truncate">
                                {row.label}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono tabular-nums" dir="ltr">
                                {row.vincentyDistanceM}m · {row.azimuthDeg}° ({row.bearingAr})
                              </div>
                            </div>
                            <div className="text-left shrink-0 font-mono text-[10px] tabular-nums" dir="ltr">
                              <div className="text-emerald-300">±{row.closureErrorCm}cm</div>
                              {row.offsetMismatchM !== null && (
                                <div className="text-cyan-300">Δ{row.offsetMismatchM}m</div>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Sub-tabs: Projected Points vs Surrounding Points */}
                <div className="grid grid-cols-2 gap-1 bg-[#080C12] border border-[#1E2A3C] rounded p-0.5">
                  <button
                    type="button"
                    onClick={() => setDrawerTab('projected')}
                    className={`py-1 text-[11px] font-semibold rounded transition-colors ${
                      drawerTab === 'projected'
                        ? 'bg-rose-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    النقاط المُسقطة ({projectedPoints.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerTab('surrounding');
                      setShowSurroundingRing(true);
                    }}
                    className={`py-1 text-[11px] font-semibold rounded transition-colors ${
                      drawerTab === 'surrounding'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    المحيطة بالإحداثي ({centerSurroundingPoints.length})
                  </button>
                </div>

                {/* Coordinate Rows */}
                <div className="space-y-1.5">
                  {drawerTab === 'projected' ? (
                    projectedPoints.length > 0 ? (
                      projectedPoints.map((pt, idx) => {
                        const origin = pt.originCenter ?? anchorCenter;
                        const geo = latLngToOffsetMeters(origin, { lat: pt.lat, lng: pt.lng });
                        const distM = pt.distanceFromCenterM ?? geo.distanceM;
                        const bearingDeg = pt.bearingFromCenterDeg ?? geo.bearingDeg;
                        const bearingAr = pt.bearingAr ?? geo.bearingAr;
                        return (
                          <div
                            key={pt.id}
                            className="bg-[#080C12] border border-[#1E2A3C] hover:border-rose-500/50 rounded px-2 py-1.5 flex items-center justify-between gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => handlePanToCoord(pt.lat, pt.lng)}
                              className="text-right min-w-0 flex-1"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[10px] font-bold text-rose-400">
                                  #{idx + 1}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-100 truncate">
                                  {pt.label}
                                </span>
                              </div>
                              <div
                                className="font-mono text-[10.5px] text-sky-300 tabular-nums mt-0.5"
                                dir="ltr"
                              >
                                {pt.lat.toFixed(6)}, {pt.lng.toFixed(6)}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                                بُعد {distM}م · {bearingAr} ({bearingDeg}°) · عمق -{pt.depthMeters}م
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyCoord(pt.id, pt.lat, pt.lng)}
                              className="p-1.5 rounded bg-[#141E2E] hover:bg-[#1E2E47] text-slate-300 hover:text-rose-300 shrink-0"
                              title="نسخ إحداثيات النقطة بدقة 6 منازل"
                            >
                              {copiedId === pt.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        );
                      })
                    ) : (
                      <div className="text-[11px] text-slate-400 text-center py-4 bg-[#080C12] border border-[#1E2A3C] rounded">
                        لا توجد نقاط مُسقطة بعد. استخدم زر الإسقاط من المجسم 3D أو الطبقات التحليلية.
                      </div>
                    )
                  ) : (
                    centerSurroundingPoints.map((sp) => (
                      <div
                        key={sp.id}
                        className="bg-[#080C12] border border-[#1E2A3C] hover:border-sky-500/50 rounded px-2 py-1.5 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => handlePanToCoord(sp.lat, sp.lng)}
                          className="text-right min-w-0 flex-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-sky-300">
                              {sp.directionLabelAr}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {sp.distanceM}م · {sp.bearingDeg}°
                              {typeof sp.elevationM === 'number' ? ` · +${sp.elevationM}م` : ''}
                            </span>
                          </div>
                          <div
                            className="font-mono text-[10.5px] text-slate-100 tabular-nums mt-0.5"
                            dir="ltr"
                          >
                            {sp.lat.toFixed(6)}, {sp.lng.toFixed(6)}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyCoord(sp.id, sp.lat, sp.lng)}
                          className="p-1.5 rounded bg-[#141E2E] hover:bg-[#1E2E47] text-slate-300 hover:text-sky-300 shrink-0"
                          title="نسخ إحداثيات النقطة المحيطة"
                        >
                          {copiedId === sp.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      ) : (
        /* Slim Collapsible Quick-Access Vertical Rail beside the Map on Desktop */
        <aside
          dir="rtl"
          className="hidden lg:flex w-11 shrink-0 bg-[#0B1018] border-r border-[#1E2A3C] flex-col items-center py-2.5 gap-2"
        >
          <button
            type="button"
            onClick={() => setToolsDrawerOpen(true)}
            title="فتح قائمة الأدوات والطبقات"
            className="w-8 h-8 rounded border border-[#223044] bg-[#0F1622] hover:border-amber-500/70 text-amber-400 flex items-center justify-center transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>

          <div className="w-5 h-px bg-[#1E2A3C]" />

          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(true);
              setSideDrawerTab('tools');
              if (!isMeasuringDistance) handleToggleMeasuring();
            }}
            title="قياس المسافة وفرق الارتفاع وزاوية الميل"
            className={`w-8 h-8 rounded border flex items-center justify-center transition-colors ${
              isMeasuringDistance
                ? 'bg-cyan-500 border-cyan-400 text-slate-950'
                : 'bg-[#0F1622] border-[#223044] text-cyan-400 hover:border-cyan-500/70'
            }`}
          >
            <Ruler className="w-4 h-4" />
          </button>

          {onToggleDrawingPolygon && (
            <button
              type="button"
              onClick={() => {
                setToolsDrawerOpen(true);
                setSideDrawerTab('tools');
                if (!isDrawingPolygon) onToggleDrawingPolygon();
              }}
              title="رسم مضلع للتحليل"
              className={`w-8 h-8 rounded border flex items-center justify-center transition-colors ${
                isDrawingPolygon
                  ? 'bg-amber-500 border-amber-400 text-slate-950'
                  : 'bg-[#0F1622] border-[#223044] text-amber-400 hover:border-amber-500/70'
              }`}
            >
              <PenTool className="w-4 h-4" />
            </button>
          )}

          <div className="w-5 h-px bg-[#1E2A3C]" />

          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(true);
              setSideDrawerTab('layers');
            }}
            title="طبقات الشذوذ المغناطيسي والحراري و DEM"
            className={`w-8 h-8 rounded border flex items-center justify-center transition-colors ${
              showMagneticLayer || showThermalLayer
                ? 'bg-fuchsia-500/20 border-fuchsia-400/70 text-fuchsia-300'
                : 'bg-[#0F1622] border-[#223044] text-slate-300 hover:border-fuchsia-400/70'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>

          {activeTargets.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setToolsDrawerOpen(true);
                setSideDrawerTab('layers');
              }}
              title="فلترة الأهداف حسب نطاق العمق (ضحلة / متوسطة / عميقة)"
              className={`w-8 h-8 rounded border flex items-center justify-center transition-colors ${
                depthFilterActive
                  ? 'bg-emerald-500/20 border-emerald-400/80 text-emerald-300'
                  : 'bg-[#0F1622] border-[#223044] text-emerald-400 hover:border-emerald-400/70'
              }`}
            >
              <ArrowDownToLine className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(true);
              setSideDrawerTab('projection');
            }}
            title="جدول الإسقاط والنقاط المحيطة (WGS-84)"
            className={`w-8 h-8 rounded border flex items-center justify-center transition-colors ${
              projectedPoints.length > 0 || showSurroundingRing
                ? 'bg-sky-500/20 border-sky-400/70 text-sky-300'
                : 'bg-[#0F1622] border-[#223044] text-slate-300 hover:border-sky-400/70'
            }`}
          >
            <Compass className="w-4 h-4" />
          </button>
        </aside>
      )}
    </div>
  );
}
