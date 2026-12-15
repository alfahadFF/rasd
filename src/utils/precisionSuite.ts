import {
  bilinearSampleDemAtLatLng,
  latLngToOffsetMeters,
  offsetMetersToLatLng,
} from './geodesy';
import { sampleThermalAtLatLng } from './thermalOverlay';
import { sampleMagneticAtLatLng } from './magneticOverlay';
import type {
  DemGridData,
  GeoCoordinates,
  MagneticAnomalyData,
  SiteAnalysisReport,
  SubsurfaceTarget,
  SurfaceFeaturesResponse,
  ThermalInfraredAnomalyData,
} from '../types/geo';

export type SoilTypeId = 'auto' | 'limestone' | 'basalt_pumice' | 'clay_loam' | 'sandy_alluvial';
export type MoistureRegime = 'auto' | 'dry' | 'moderate' | 'wet';
export type InterferenceLevel = 'clean' | 'moderate' | 'high';
export type TargetPriorityTier = 'A' | 'B' | 'C';

export interface GroundTruthCalibration {
  enabled: boolean;
  label: string;
  knownDepthM: number; // Real measured depth (e.g., from a nearby well or test trench)
  referenceDepthM: number; // Model predicted depth at that reference
}

export type HillshadeMode = 'multi' | 'directional' | 'rgb_oblique';

export interface CalibrationConfig {
  soilType: SoilTypeId;
  moistureRegime: MoistureRegime;
  groundTruth: GroundTruthCalibration;
  enableInterferenceMask: boolean;
  hideHighInterference: boolean;
  hillshadeMode: HillshadeMode;
  hillshadeAzimuthDeg: number;
  hillshadeAltitudeDeg: number;
  hillshadeZFactor?: number;
  hillshadeOpacity: number;
  gridSpacingM: 2 | 5 | 10 | 20;
  gridOrientation: 'ns' | 'ew';
}

export const DEFAULT_CALIBRATION_CONFIG: CalibrationConfig = {
  soilType: 'auto',
  moistureRegime: 'auto',
  groundTruth: {
    enabled: false,
    label: 'بئر / نقطة فحص مرجعية',
    knownDepthM: 8,
    referenceDepthM: 8,
  },
  enableInterferenceMask: true,
  hideHighInterference: false,
  hillshadeMode: 'directional',
  hillshadeAzimuthDeg: 315,
  hillshadeAltitudeDeg: 22,
  hillshadeZFactor: 2.8,
  hillshadeOpacity: 0.58,
  gridSpacingM: 5,
  gridOrientation: 'ns',
};

export interface SoilProfileMeta {
  id: SoilTypeId;
  labelAr: string;
  shortAr: string;
  velocityFactor: number; // Relative GPR/depth calibration factor
  magneticNoisePenaltyPct: number; // Basalt/volcanic noise suppression
  thermalClarityBonusPct: number; // Thermal contrast quality in this lithology
  notesAr: string;
}

export const SOIL_PROFILES: SoilProfileMeta[] = [
  {
    id: 'auto',
    labelAr: 'تلقائي (حسب التحليل الصخري للموقع)',
    shortAr: 'تلقائي',
    velocityFactor: 1.0,
    magneticNoisePenaltyPct: 0,
    thermalClarityBonusPct: 0,
    notesAr: 'يعتمد تلقائياً على الصخر السائد ورطوبة التربة المقاسة فضائياً.',
  },
  {
    id: 'limestone',
    labelAr: 'كلسي / جيري (Limestone / Karst)',
    shortAr: 'كلسي/جيري',
    velocityFactor: 1.06,
    magneticNoisePenaltyPct: 0,
    thermalClarityBonusPct: 8,
    notesAr: 'بيئة مثالية للفراغات والتجاويف والآثار؛ خلفية مغناطيسية هادئة وتباين حراري واضح.',
  },
  {
    id: 'basalt_pumice',
    labelAr: 'بازلتي / حجر خفان بركاني (Basalt / Scoria)',
    shortAr: 'بازلت/خفان',
    velocityFactor: 0.92,
    magneticNoisePenaltyPct: 18,
    thermalClarityBonusPct: -4,
    notesAr: 'يحتوي أكاسيد حديد طبيعية عالية؛ يتم كبح الإنذارات المغناطيسية الكاذبة تلقائياً.',
  },
  {
    id: 'clay_loam',
    labelAr: 'طيني / مارل متماسك (Clay / Marl)',
    shortAr: 'طيني/مارل',
    velocityFactor: 0.84,
    magneticNoisePenaltyPct: 4,
    thermalClarityBonusPct: -3,
    notesAr: 'يُبطئ إشارات الرادار ويحتفظ بالرطوبة؛ يُعدّل تقدير العمق لتقليل المبالغة.',
  },
  {
    id: 'sandy_alluvial',
    labelAr: 'رملي / رسوبي غريني (Sandy / Alluvial)',
    shortAr: 'رملي/غريني',
    velocityFactor: 1.1,
    magneticNoisePenaltyPct: 2,
    thermalClarityBonusPct: 6,
    notesAr: 'نفاذية عالية للرادار وتباين حراري ممتاز؛ مناسب لرصد الرواسب الغرينية والدفائن الضحلة.',
  },
];

export interface TargetInterferenceEvaluation {
  level: InterferenceLevel;
  nearestFeatureAr: string | null;
  distanceM: number | null;
  penaltyPct: number;
}

export interface FusedTargetEvaluation {
  target: SubsurfaceTarget;
  lat: number;
  lng: number;
  rawDepthM: number;
  calibratedDepthM: number;
  depthCorrectionFactor: number;
  rawConfidencePct: number;
  fusedConfidencePct: number;
  corroboratingCount: number;
  layerMatches: {
    thermal: boolean;
    magnetic: boolean;
    topography: boolean;
    spectral: boolean;
  };
  layerEvidenceAr: string[];
  interference: TargetInterferenceEvaluation;
  priorityTier: TargetPriorityTier;
  priorityLabelAr: string;
  recommendedInstrumentAr: string;
}

export interface PaleoDrainageChannel {
  id: string;
  points: GeoCoordinates[];
  maxAccumulation: number;
  lengthM: number;
  dropM: number;
  placerPotentialPct: number;
}

export interface PaleoDrainageNode {
  id: string;
  lat: number;
  lng: number;
  elevationM: number;
  accumulationCells: number;
  roleAr: string;
  placerTrapScorePct: number;
  groundwaterRechargePct: number;
}

export interface PaleoDrainageAnalysis {
  channels: PaleoDrainageChannel[];
  convergenceNodes: PaleoDrainageNode[];
  dominantFlowDirectionAr: string;
  watershedReliefM: number;
  bounds: { south: number; north: number; west: number; east: number };
}

export interface FieldSurveyLine {
  id: string;
  index: number;
  start: GeoCoordinates;
  end: GeoCoordinates;
  lengthM: number;
  bearingDeg: number;
}

export interface FieldWaypoint {
  id: string;
  code: string;
  label: string;
  lat: number;
  lng: number;
  kind: 'grid_start' | 'grid_end' | 'priority_target';
  depthM?: number;
  priorityTier?: TargetPriorityTier;
}

export interface FieldSurveyGridPlan {
  spacingM: number;
  orientation: 'ns' | 'ew';
  lines: FieldSurveyLine[];
  waypoints: FieldWaypoint[];
  totalTrackLengthM: number;
  estimatedWalkMinutes: number;
  coverageAreaSqM: number;
  bounds: { south: number; north: number; west: number; east: number };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function haversineDistanceM(a: GeoCoordinates, b: GeoCoordinates): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(clamp(h, 0, 1)));
}

function pointToSegmentDistanceM(
  p: GeoCoordinates,
  a: GeoCoordinates,
  b: GeoCoordinates
): number {
  const cosLat = Math.max(0.15, Math.cos((p.lat * Math.PI) / 180));
  const mPerLat = 111320;
  const mPerLng = 111320 * cosLat;
  const ax = (a.lng - p.lng) * mPerLng;
  const ay = (a.lat - p.lat) * mPerLat;
  const bx = (b.lng - p.lng) * mPerLng;
  const by = (b.lat - p.lat) * mPerLat;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(ax, ay);
  const t = clamp((-ax * dx - ay * dy) / lenSq, 0, 1);
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(projX, projY);
}

export function resolveEffectiveSoilProfile(
  config: CalibrationConfig,
  report?: SiteAnalysisReport | null
): SoilProfileMeta {
  if (config.soilType !== 'auto') {
    return SOIL_PROFILES.find((s) => s.id === config.soilType) ?? SOIL_PROFILES[0];
  }
  const litho = (report?.minerals?.dominantLithology ?? '').toLowerCase();
  if (/بازلت|خفان|بركاني|basalt|scoria|volcan/.test(litho)) {
    return SOIL_PROFILES.find((s) => s.id === 'basalt_pumice')!;
  }
  if (/طين|مارل|صلصال|clay|marl|shale/.test(litho)) {
    return SOIL_PROFILES.find((s) => s.id === 'clay_loam')!;
  }
  if (/رملي|رمل|غرين|كثبان|sand|alluv/.test(litho)) {
    return SOIL_PROFILES.find((s) => s.id === 'sandy_alluvial')!;
  }
  return SOIL_PROFILES.find((s) => s.id === 'limestone')!;
}

export function computeDepthCalibrationFactor(
  config: CalibrationConfig,
  report?: SiteAnalysisReport | null
): number {
  const soil = resolveEffectiveSoilProfile(config, report);
  let factor = soil.velocityFactor;

  // Moisture dielectric effect: wetter soil slows electromagnetic wave propagation slightly
  const moisturePct =
    config.moistureRegime === 'dry'
      ? 10
      : config.moistureRegime === 'moderate'
        ? 26
        : config.moistureRegime === 'wet'
          ? 48
          : report?.moisture?.surfaceMoisturePct ?? 20;

  if (moisturePct >= 38) factor *= 0.91;
  else if (moisturePct <= 12) factor *= 1.04;

  // Ground-Truth empirical anchor ratio overrides/tunes overall depth scale
  if (
    config.groundTruth.enabled &&
    config.groundTruth.knownDepthM > 0.1 &&
    config.groundTruth.referenceDepthM > 0.1
  ) {
    const empiricalRatio = config.groundTruth.knownDepthM / config.groundTruth.referenceDepthM;
    factor = factor * 0.35 + empiricalRatio * 0.65;
  }

  return Number(clamp(factor, 0.55, 1.65).toFixed(2));
}

export function resolveTargetCoords(
  target: SubsurfaceTarget,
  center: GeoCoordinates,
  radiusMeters: number
): GeoCoordinates {
  if (
    typeof target.lat === 'number' &&
    Number.isFinite(target.lat) &&
    typeof target.lng === 'number' &&
    Number.isFinite(target.lng)
  ) {
    return { lat: target.lat, lng: target.lng };
  }
  return offsetMetersToLatLng(center, target.offsetX * radiusMeters, target.offsetZ * radiusMeters);
}

export function evaluateTargetInterference(
  coord: GeoCoordinates,
  surfaceFeatures?: SurfaceFeaturesResponse | null
): TargetInterferenceEvaluation {
  if (!surfaceFeatures) {
    return { level: 'clean', nearestFeatureAr: null, distanceM: null, penaltyPct: 0 };
  }

  let bestDist = Infinity;
  let bestLabel: string | null = null;
  let bestKind: 'building' | 'road' | null = null;

  for (const b of surfaceFeatures.buildings ?? []) {
    const dCentroid = haversineDistanceM(coord, b.centroid);
    let dMin = dCentroid;
    if (b.polygon && b.polygon.length >= 2) {
      for (let i = 0; i < b.polygon.length; i++) {
        const segD = pointToSegmentDistanceM(
          coord,
          b.polygon[i],
          b.polygon[(i + 1) % b.polygon.length]
        );
        if (segD < dMin) dMin = segD;
      }
    }
    if (dMin < bestDist) {
      bestDist = dMin;
      bestLabel = b.name ? `مبنى حديث (${b.name})` : 'مبنى / منشأة حديثة (OSM)';
      bestKind = 'building';
    }
  }

  for (const r of surfaceFeatures.roads ?? []) {
    if (!r.points || r.points.length < 2) continue;
    for (let i = 0; i < r.points.length - 1; i++) {
      const segD = pointToSegmentDistanceM(coord, r.points[i], r.points[i + 1]);
      if (segD < bestDist) {
        bestDist = segD;
        bestLabel = r.name ? `طريق/مسار (${r.name})` : 'طريق أو بنية تحتية حديثة';
        bestKind = 'road';
      }
    }
  }

  if (!Number.isFinite(bestDist) || !bestKind) {
    return { level: 'clean', nearestFeatureAr: null, distanceM: null, penaltyPct: 0 };
  }

  const roundedDist = Number(bestDist.toFixed(1));
  const highThresh = bestKind === 'building' ? 12 : 10;
  const modThresh = bestKind === 'building' ? 24 : 20;

  if (bestDist <= highThresh) {
    return {
      level: 'high',
      nearestFeatureAr: bestLabel,
      distanceM: roundedDist,
      penaltyPct: bestKind === 'building' ? 26 : 18,
    };
  }
  if (bestDist <= modThresh) {
    return {
      level: 'moderate',
      nearestFeatureAr: bestLabel,
      distanceM: roundedDist,
      penaltyPct: 10,
    };
  }
  return {
    level: 'clean',
    nearestFeatureAr: bestLabel,
    distanceM: roundedDist,
    penaltyPct: 0,
  };
}

export function recommendFieldInstrumentAr(
  target: SubsurfaceTarget,
  calibratedDepthM: number
): string {
  if (target.type === 'void' || target.type === 'archaeological') {
    if (calibratedDepthM <= 4.5) return 'رادار اختراق أرضي GPR (400–500 MHz)';
    if (calibratedDepthM <= 15) return 'رادار اختراق أرضي GPR (150–250 MHz) + مقاومية ERT';
    return 'مقاومية كهربائية ثنائية/ثلاثية الأبعاد (ERT) أو سيزمي انكساري';
  }
  if (target.type === 'metallic') {
    if (calibratedDepthM <= 2.5) return 'كاشف حثي نبضي عالي الدقة (PI) أو VLF متعدد التردد';
    if (calibratedDepthM <= 10) return 'مقياس مغناطيسية غراديوميتر (Fluxgate / Proton) + حثي عميق';
    return 'مقياس مغناطيسية بروتوني + مسح كهرومغناطيسي (TDEM)';
  }
  if (target.type === 'mineral_vein') {
    return 'مسح استقطاب مستحث (IP) + مقياس مغناطيسية و XRF ميداني';
  }
  if (target.type === 'groundwater') {
    return 'جس كهربائي عمودي (VES) أو رنين مغناطيسي نووي للمياه (SNMR)';
  }
  return 'رادار اختراق أرضي GPR + تحقق طبوغرافي ميداني';
}

export function evaluateTargetsWithFusion(params: {
  targets: SubsurfaceTarget[];
  center: GeoCoordinates;
  radiusMeters: number;
  report?: SiteAnalysisReport | null;
  thermalData?: ThermalInfraredAnomalyData | null;
  magneticData?: MagneticAnomalyData | null;
  surfaceFeatures?: SurfaceFeaturesResponse | null;
  config: CalibrationConfig;
}): FusedTargetEvaluation[] {
  const {
    targets,
    center,
    radiusMeters,
    report,
    thermalData,
    magneticData,
    surfaceFeatures,
    config,
  } = params;

  const soil = resolveEffectiveSoilProfile(config, report);
  const depthFactor = computeDepthCalibrationFactor(config, report);
  const dem = report?.dem;

  const evaluations = targets.map((target): FusedTargetEvaluation => {
    const coord = resolveTargetCoords(target, center, radiusMeters);
    const calibratedDepthM = Number(
      clamp(target.depthMeters * depthFactor, 0.3, 180).toFixed(1)
    );

    const evidence: string[] = [];
    let scoreDelta = 0;

    // 1. Thermal TIR Cross-Validation
    let thermalMatch = false;
    if (thermalData) {
      const sample = sampleThermalAtLatLng(thermalData, coord.lat, coord.lng);
      const nearVoidCand = thermalData.voidCandidates.find(
        (c) => haversineDistanceM(coord, { lat: c.lat, lng: c.lng }) <= Math.max(18, c.approxDiameterM * 1.4)
      );
      if (
        nearVoidCand ||
        (sample &&
          (Math.abs(sample.inversionContrastC) >= 2.2 || sample.voidProbabilityPct >= 56))
      ) {
        if (target.type === 'void' || target.type === 'archaeological' || target.type === 'groundwater') {
          thermalMatch = true;
          scoreDelta += 11 + Math.round(soil.thermalClarityBonusPct * 0.5);
          evidence.push(
            nearVoidCand
              ? `تطابق حراري TIR (ΔT ${nearVoidCand.inversionContrastC}°C)`
              : `انقلاب حراري محلي ΔT ${sample?.inversionContrastC ?? 0}°C`
          );
        } else if (target.type === 'metallic' && calibratedDepthM <= 5) {
          thermalMatch = true;
          scoreDelta += 5;
          evidence.push('تباين توصيل حراري سطحي TIR');
        }
      }
    } else if (
      report &&
      (target.type === 'void' || target.type === 'archaeological') &&
      report.subsurface.voidProbabilityPct >= 55
    ) {
      thermalMatch = true;
      scoreDelta += 4;
      evidence.push('اتساق مع مؤشر القصور الحراري بالموقع');
    }

    // 2. Magnetic Anomaly Cross-Validation
    let magneticMatch = false;
    if (magneticData) {
      const mSample = sampleMagneticAtLatLng(magneticData, coord.lat, coord.lng);
      const nearOreCand = magneticData.oreCandidates.find(
        (c) => haversineDistanceM(coord, { lat: c.lat, lng: c.lng }) <= Math.max(20, c.approxDiameterM * 1.4)
      );
      if (
        nearOreCand ||
        (mSample && (Math.abs(mSample.rtpAnomalyNt) >= 14 || mSample.analyticSignalNtM >= 0.85))
      ) {
        if (target.type === 'metallic' || target.type === 'mineral_vein') {
          magneticMatch = true;
          scoreDelta += 12 - Math.round(soil.magneticNoisePenaltyPct * 0.45);
          evidence.push(
            nearOreCand
              ? `تطابق مغناطيسي RTP (+${nearOreCand.rtpPeakNt} nT)`
              : `شذوذ مغناطيسي محلي (${mSample?.rtpAnomalyNt ?? 0} nT)`
          );
        } else if (target.type === 'archaeological') {
          magneticMatch = true;
          scoreDelta += 5;
          evidence.push('شذوذ مغناطيسي حراري خفيف (فخار/أفران)');
        }
      } else if (
        (target.type === 'metallic' || target.type === 'mineral_vein') &&
        soil.magneticNoisePenaltyPct > 0
      ) {
        scoreDelta -= Math.round(soil.magneticNoisePenaltyPct * 0.55);
        evidence.push('كبح خلفية الصخور البازلتية/الخفان');
      }
    } else if (
      (target.type === 'metallic' || target.type === 'mineral_vein') &&
      soil.magneticNoisePenaltyPct > 0
    ) {
      scoreDelta -= Math.round(soil.magneticNoisePenaltyPct * 0.45);
      evidence.push('تصحيح تشويش البازلت/الخفان المغناطيسي');
    }

    // 3. DEM Topographic Micro-Relief Cross-Validation
    let topoMatch = false;
    if (dem && dem.points.length >= 9) {
      const localElev = bilinearSampleDemAtLatLng(dem, coord.lat, coord.lng, center);
      const northE = bilinearSampleDemAtLatLng(
        dem,
        offsetMetersToLatLng(coord, 0, Math.max(6, radiusMeters * 0.14)).lat,
        coord.lng,
        center
      );
      const southE = bilinearSampleDemAtLatLng(
        dem,
        offsetMetersToLatLng(coord, 0, -Math.max(6, radiusMeters * 0.14)).lat,
        coord.lng,
        center
      );
      const eastE = bilinearSampleDemAtLatLng(
        dem,
        coord.lat,
        offsetMetersToLatLng(coord, Math.max(6, radiusMeters * 0.14), 0).lng,
        center
      );
      const westE = bilinearSampleDemAtLatLng(
        dem,
        coord.lat,
        offsetMetersToLatLng(coord, -Math.max(6, radiusMeters * 0.14), 0).lng,
        center
      );
      const avgNeighbors = (northE + southE + eastE + westE) / 4;
      const microDelta = localElev - avgNeighbors;

      if (
        ((target.type === 'void' || target.type === 'groundwater') && microDelta <= -0.18) ||
        ((target.type === 'archaeological' || target.type === 'non_metallic') &&
          Math.abs(microDelta) >= 0.2) ||
        ((target.type === 'metallic' || target.type === 'mineral_vein') &&
          dem.reliefMeters >= 2.5)
      ) {
        topoMatch = true;
        scoreDelta += 7;
        evidence.push(
          microDelta <= -0.18
            ? `انخفاض طبوغرافي محلي (${microDelta.toFixed(1)} م)`
            : `تباين تضاريسي دقيق (${microDelta >= 0 ? '+' : ''}${microDelta.toFixed(1)} م)`
        );
      }
    }

    // 4. Spectral / Moisture & Lithology Alignment
    let spectralMatch = false;
    if (report) {
      const hasIronOrClay = report.minerals.components.some(
        (m) => /حديد|هيماتيت|طين|كوارتز|مرو|ذهب|نحاس|كالسيت|جير/i.test(m.name) && m.percentage >= 10
      );
      const moistureAligned =
        (target.type === 'groundwater' && report.moisture.deepMoisturePct >= 22) ||
        (target.type === 'void' && report.moisture.surfaceMoisturePct <= 36) ||
        ((target.type === 'mineral_vein' || target.type === 'metallic') && hasIronOrClay) ||
        (target.type === 'archaeological' && report.terrainChanges.unnaturalPercentage >= 22);

      if (moistureAligned) {
        spectralMatch = true;
        scoreDelta += 6;
        evidence.push('توافق طيفي-معدني ورطوبي مع بنية الموقع');
      }
    }

    // 5. Modern Urban/Infrastructure Interference Mask
    const interference = config.enableInterferenceMask
      ? evaluateTargetInterference(coord, surfaceFeatures)
      : { level: 'clean' as InterferenceLevel, nearestFeatureAr: null, distanceM: null, penaltyPct: 0 };

    if (interference.penaltyPct > 0 && interference.nearestFeatureAr) {
      scoreDelta -= interference.penaltyPct;
      evidence.push(
        `تنبيه تداخل بشري: ${interference.nearestFeatureAr} (${interference.distanceM} م)`
      );
    }

    // Ground-truth calibration boosts overall depth/model confidence slightly
    if (config.groundTruth.enabled) {
      scoreDelta += 4;
      evidence.push(`معاير بنقطة مرجعية (معامل ×${depthFactor})`);
    }

    const corroboratingCount =
      (thermalMatch ? 1 : 0) +
      (magneticMatch ? 1 : 0) +
      (topoMatch ? 1 : 0) +
      (spectralMatch ? 1 : 0);

    // Multi-sensor agreement bonus
    if (corroboratingCount >= 3) scoreDelta += 6;
    else if (corroboratingCount === 0) scoreDelta -= 6;

    const fusedConfidencePct = Math.round(clamp(target.confidencePct + scoreDelta, 12, 98));

    let priorityTier: TargetPriorityTier = 'C';
    let priorityLabelAr = 'تحقق ثانوي (أولوية C)';
    if (
      fusedConfidencePct >= 72 &&
      corroboratingCount >= 2 &&
      interference.level !== 'high'
    ) {
      priorityTier = 'A';
      priorityLabelAr = 'أولوية فحص أولى (A)';
    } else if (fusedConfidencePct >= 54 && interference.level !== 'high') {
      priorityTier = 'B';
      priorityLabelAr = 'أولوية متوسطة (B)';
    }

    return {
      target,
      lat: Number(coord.lat.toFixed(6)),
      lng: Number(coord.lng.toFixed(6)),
      rawDepthM: target.depthMeters,
      calibratedDepthM,
      depthCorrectionFactor: depthFactor,
      rawConfidencePct: target.confidencePct,
      fusedConfidencePct,
      corroboratingCount,
      layerMatches: {
        thermal: thermalMatch,
        magnetic: magneticMatch,
        topography: topoMatch,
        spectral: spectralMatch,
      },
      layerEvidenceAr: evidence,
      interference,
      priorityTier,
      priorityLabelAr,
      recommendedInstrumentAr: recommendFieldInstrumentAr(target, calibratedDepthM),
    };
  });

  const tierRank: Record<TargetPriorityTier, number> = { A: 3, B: 2, C: 1 };
  return evaluations.sort((a, b) => {
    if (tierRank[b.priorityTier] !== tierRank[a.priorityTier]) {
      return tierRank[b.priorityTier] - tierRank[a.priorityTier];
    }
    return b.fusedConfidencePct - a.fusedConfidencePct;
  });
}

function getDemBounds(dem: DemGridData, center: GeoCoordinates) {
  if (dem.points.length >= 4) {
    let south = Infinity;
    let north = -Infinity;
    let west = Infinity;
    let east = -Infinity;
    for (const p of dem.points) {
      if (p.lat < south) south = p.lat;
      if (p.lat > north) north = p.lat;
      if (p.lng < west) west = p.lng;
      if (p.lng > east) east = p.lng;
    }
    if (north > south && east > west) {
      return { south, north, west, east };
    }
  }
  const sw = offsetMetersToLatLng(center, -dem.radiusMeters, -dem.radiusMeters);
  const ne = offsetMetersToLatLng(center, dem.radiusMeters, dem.radiusMeters);
  return { south: sw.lat, north: ne.lat, west: sw.lng, east: ne.lng };
}

function buildUpsampledDemGrid(
  dem: DemGridData,
  center: GeoCoordinates,
  size: number
): {
  elev: Float32Array;
  bounds: { south: number; north: number; west: number; east: number };
  cellSizeM: number;
} {
  const bounds = getDemBounds(dem, center);
  const elev = new Float32Array(size * size);
  for (let r = 0; r < size; r++) {
    const v = r / (size - 1); // 0=north, 1=south
    const lat = bounds.north - v * (bounds.north - bounds.south);
    for (let c = 0; c < size; c++) {
      const u = c / (size - 1); // 0=west, 1=east
      const lng = bounds.west + u * (bounds.east - bounds.west);
      elev[r * size + c] = bilinearSampleDemAtLatLng(dem, lat, lng, center);
    }
  }
  const spanM = Math.max(10, dem.radiusMeters * 2);
  return { elev, bounds, cellSizeM: spanM / Math.max(1, size - 1) };
}

/**
 * Multi-Direction (USGS/GDAL 4-azimuth), Directional Azimuth, or 3-Azimuth RGB Oblique Hillshade Overlay.
 * Renders a crisp high-contrast PNG data URL directly drapeable on Leaflet over the DEM footprint
 * to expose buried trenches, walls, mounds, and subtle linear micro-relief.
 */
export function buildHillshadeOverlayDataUrl(
  dem: DemGridData,
  center: GeoCoordinates,
  options?: {
    mode?: HillshadeMode;
    azimuthDeg?: number;
    altitudeDeg?: number;
    zExaggeration?: number;
    gridResolution?: number;
  }
): {
  dataUrl: string;
  bounds: { south: number; north: number; west: number; east: number };
} | null {
  if (typeof document === 'undefined' || !dem || dem.points.length < 4) return null;

  const size = options?.gridResolution ?? 128;
  const { elev, bounds, cellSizeM } = buildUpsampledDemGrid(dem, center, size);
  const mode = options?.mode ?? 'directional';
  const baseAutoZ = dem.reliefMeters < 4 ? 4.8 : dem.reliefMeters < 15 ? 3.0 : 1.8;
  const zExag =
    typeof options?.zExaggeration === 'number' && Number.isFinite(options.zExaggeration)
      ? clamp(options.zExaggeration, 0.8, 8.0)
      : baseAutoZ;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const computeShade = (dzdx: number, dzdy: number, azDeg: number, altDeg: number): number => {
    const slopeRad = Math.atan(Math.hypot(dzdx, dzdy));
    const aspectRad = Math.atan2(dzdy, -dzdx);
    const zenithRad = ((90 - altDeg) * Math.PI) / 180;
    const azRad = ((360 - azDeg + 90) * Math.PI) / 180;
    const hs =
      Math.cos(zenithRad) * Math.cos(slopeRad) +
      Math.sin(zenithRad) * Math.sin(slopeRad) * Math.cos(azRad - aspectRad);
    return clamp(hs, 0, 1);
  };

  const altDeg = clamp(options?.altitudeDeg ?? 22, 6, 75);
  const customAz = ((options?.azimuthDeg ?? 315) % 360 + 360) % 360;
  const multiAzimuths = [225, 270, 315, 360];

  for (let r = 0; r < size; r++) {
    const r0 = Math.max(0, r - 1);
    const r2 = Math.min(size - 1, r + 1);
    for (let c = 0; c < size; c++) {
      const c0 = Math.max(0, c - 1);
      const c2 = Math.min(size - 1, c + 1);

      // Horn's 3x3 weighted gradient operator
      const a = elev[r0 * size + c0];
      const b = elev[r0 * size + c];
      const cc = elev[r0 * size + c2];
      const d = elev[r * size + c0];
      const f = elev[r * size + c2];
      const g = elev[r2 * size + c0];
      const h = elev[r2 * size + c];
      const i = elev[r2 * size + c2];

      const dzdx = ((cc + 2 * f + i - (a + 2 * d + g)) / (8 * cellSizeM)) * zExag;
      const dzdy = ((g + 2 * h + i - (a + 2 * b + cc)) / (8 * cellSizeM)) * zExag;

      const idx = (r * size + c) * 4;
      const edgeFade =
        Math.min(r, c, size - 1 - r, size - 1 - c) < 5
          ? Math.min(r, c, size - 1 - r, size - 1 - c) / 5
          : 1;

      if (mode === 'rgb_oblique') {
        // 3-Azimuth RGB Oblique Archaeological Relief (R=315° NW, G=45° NE, B=180° S)
        // Exposes orthogonal buried walls, ditches, and micro-scarps simultaneously in color contrast!
        const sR = clamp((computeShade(dzdx, dzdy, (customAz + 0) % 360, altDeg) - 0.5) * 1.9 + 0.5, 0, 1);
        const sG = clamp((computeShade(dzdx, dzdy, (customAz + 120) % 360, altDeg) - 0.5) * 1.9 + 0.5, 0, 1);
        const sB = clamp((computeShade(dzdx, dzdy, (customAz + 240) % 360, altDeg) - 0.5) * 1.9 + 0.5, 0, 1);
        const reliefMag = Math.max(Math.abs(sR - 0.5), Math.abs(sG - 0.5), Math.abs(sB - 0.5)) * 2;
        data[idx] = Math.round(35 + sR * 215);
        data[idx + 1] = Math.round(35 + sG * 210);
        data[idx + 2] = Math.round(45 + sB * 205);
        data[idx + 3] = Math.round((75 + reliefMag * 155) * edgeFade);
        continue;
      }

      let shade: number;
      if (mode === 'multi') {
        const aspect = Math.atan2(dzdy, -dzdx);
        let weighted = 0;
        let wSum = 0;
        for (const az of multiAzimuths) {
          const azRad = ((360 - az + 90) * Math.PI) / 180;
          const w = Math.sin(aspect - azRad) ** 2 + 0.15;
          weighted += w * computeShade(dzdx, dzdy, az, altDeg);
          wSum += w;
        }
        shade = weighted / Math.max(0.01, wSum);
      } else {
        shade = computeShade(dzdx, dzdy, customAz, altDeg);
      }

      // High-contrast oblique micro-relief shading (deep cool shadows, warm raking sunlit ridges)
      const contrast = clamp((shade - 0.5) * 1.85 + 0.5, 0, 1);

      if (contrast >= 0.5) {
        const t = (contrast - 0.5) * 2;
        data[idx] = Math.round(215 + t * 40);
        data[idx + 1] = Math.round(198 + t * 44);
        data[idx + 2] = Math.round(156 + t * 52);
        data[idx + 3] = Math.round((42 + t * 165) * edgeFade);
      } else {
        const t = (0.5 - contrast) * 2;
        data[idx] = Math.round(10 + (1 - t) * 24);
        data[idx + 1] = Math.round(18 + (1 - t) * 32);
        data[idx + 2] = Math.round(32 + (1 - t) * 44);
        data[idx + 3] = Math.round((48 + t * 185) * edgeFade);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), bounds };
}

/**
 * D8 Flow Direction & Flow Accumulation Paleo-Drainage Analysis
 * Extracts ancient runoff paths & natural confluence/trap zones from Copernicus DEM.
 */
export function computePaleoDrainageFromDem(
  dem: DemGridData,
  center: GeoCoordinates
): PaleoDrainageAnalysis {
  const N = 21;
  const { elev, bounds } = buildUpsampledDemGrid(dem, center, N);
  const totalCells = N * N;

  const dr = [-1, -1, 0, 1, 1, 1, 0, -1];
  const dc = [0, 1, 1, 1, 0, -1, -1, -1];
  const distFactor = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2];

  const flowTo = new Int32Array(totalCells).fill(-1);
  const inDegree = new Int32Array(totalCells).fill(0);

  let sumDx = 0;
  let sumDy = 0;

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const idx = r * N + c;
      const e0 = elev[idx];
      let bestSlope = 0;
      let bestNext = -1;
      let bestDir = -1;
      for (let d = 0; d < 8; d++) {
        const nr = r + dr[d];
        const nc = c + dc[d];
        if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
        const nIdx = nr * N + nc;
        const drop = (e0 - elev[nIdx]) / distFactor[d];
        if (drop > bestSlope) {
          bestSlope = drop;
          bestNext = nIdx;
          bestDir = d;
        }
      }
      if (bestNext !== -1) {
        flowTo[idx] = bestNext;
        inDegree[bestNext] += 1;
        sumDx += dc[bestDir] * bestSlope;
        sumDy += -dr[bestDir] * bestSlope;
      }
    }
  }

  // Topological accumulation from ridges down to sinks
  const accum = new Int32Array(totalCells).fill(1);
  const queue: number[] = [];
  for (let i = 0; i < totalCells; i++) {
    if (inDegree[i] === 0) queue.push(i);
  }
  const remaining = new Int32Array(inDegree);
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    const nxt = flowTo[curr];
    if (nxt !== -1) {
      accum[nxt] += accum[curr];
      remaining[nxt] -= 1;
      if (remaining[nxt] === 0) queue.push(nxt);
    }
  }

  const cellToCoord = (idx: number): GeoCoordinates => {
    const r = Math.floor(idx / N);
    const c = idx % N;
    const lat = bounds.north - (r / (N - 1)) * (bounds.north - bounds.south);
    const lng = bounds.west + (c / (N - 1)) * (bounds.east - bounds.west);
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  };

  // Identify convergence & sink nodes (high accumulation)
  const rankedCells = Array.from({ length: totalCells }, (_, i) => i)
    .filter((i) => accum[i] >= 8)
    .sort((a, b) => accum[b] - accum[a]);

  const selectedNodes: number[] = [];
  for (const idx of rankedCells) {
    const r = Math.floor(idx / N);
    const c = idx % N;
    const tooClose = selectedNodes.some((other) => {
      const or = Math.floor(other / N);
      const oc = other % N;
      return Math.hypot(r - or, c - oc) < 4;
    });
    if (!tooClose) {
      selectedNodes.push(idx);
      if (selectedNodes.length >= 5) break;
    }
  }

  const maxAcc = Math.max(12, accum[rankedCells[0] ?? 0] ?? 12);

  const convergenceNodes: PaleoDrainageNode[] = selectedNodes.map((idx, i) => {
    const coord = cellToCoord(idx);
    const acc = accum[idx];
    const isSink = flowTo[idx] === -1;
    const placerTrapScorePct = Math.round(clamp(44 + (acc / maxAcc) * 44 + (isSink ? 7 : 0), 38, 95));
    const groundwaterRechargePct = Math.round(clamp(40 + (acc / maxAcc) * 46 + (isSink ? 8 : 0), 35, 96));
    return {
      id: `paleo-node-${i + 1}`,
      lat: coord.lat,
      lng: coord.lng,
      elevationM: Number(elev[idx].toFixed(1)),
      accumulationCells: acc,
      roleAr: isSink
        ? 'حوض تجمع ومصيدة رواسب طبيعية'
        : i === 0
          ? 'مجرى وادي قديم رئيسي (مصيدة غرينية)'
          : 'نقطة التقاء روافد مائية قديمة',
      placerTrapScorePct,
      groundwaterRechargePct,
    };
  });

  // Trace major drainage channels by starting from high-elevation ridge heads that feed major paths
  const visitedEdge = new Set<string>();
  const channels: PaleoDrainageChannel[] = [];

  const candidateHeads = Array.from({ length: totalCells }, (_, i) => i)
    .filter((i) => inDegree[i] === 0)
    .sort((a, b) => elev[b] - elev[a]);

  for (const startIdx of candidateHeads) {
    const pathCells: number[] = [startIdx];
    let curr = startIdx;
    let peakAcc = accum[curr];
    const seenLocal = new Set<number>([curr]);
    while (flowTo[curr] !== -1 && pathCells.length < 40) {
      const nxt = flowTo[curr];
      if (seenLocal.has(nxt)) break;
      seenLocal.add(nxt);
      pathCells.push(nxt);
      if (accum[nxt] > peakAcc) peakAcc = accum[nxt];
      curr = nxt;
    }
    if (peakAcc < Math.max(7, maxAcc * 0.22) || pathCells.length < 5) continue;

    // Trim upper trivial ridge tail until accumulation >= 2
    const trimmed = pathCells.filter((cell, pos) => accum[cell] >= 2 || pos >= pathCells.length - 4);
    if (trimmed.length < 4) continue;

    // Avoid duplicating exact downstream segments
    let newSegments = 0;
    for (let k = 0; k < trimmed.length - 1; k++) {
      const key = `${trimmed[k]}->${trimmed[k + 1]}`;
      if (!visitedEdge.has(key)) newSegments += 1;
    }
    if (newSegments < 3) continue;

    for (let k = 0; k < trimmed.length - 1; k++) {
      visitedEdge.add(`${trimmed[k]}->${trimmed[k + 1]}`);
    }

    const pts = trimmed.map(cellToCoord);
    let lenM = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      lenM += haversineDistanceM(pts[k], pts[k + 1]);
    }
    const dropM = Math.max(0, elev[trimmed[0]] - elev[trimmed[trimmed.length - 1]]);

    channels.push({
      id: `paleo-ch-${channels.length + 1}`,
      points: pts,
      maxAccumulation: peakAcc,
      lengthM: Number(lenM.toFixed(1)),
      dropM: Number(dropM.toFixed(1)),
      placerPotentialPct: Math.round(clamp(48 + (peakAcc / maxAcc) * 42, 42, 94)),
    });

    if (channels.length >= 6) break;
  }

  let dominantFlowDirectionAr = 'انحدار متوازن متعدد الاتجاهات';
  if (Math.hypot(sumDx, sumDy) > 0.05) {
    const deg = ((Math.atan2(sumDx, sumDy) * 180) / Math.PI + 360) % 360;
    if (deg >= 337.5 || deg < 22.5) dominantFlowDirectionAr = 'نحو الشمال (N)';
    else if (deg < 67.5) dominantFlowDirectionAr = 'نحو الشمال الشرقي (NE)';
    else if (deg < 112.5) dominantFlowDirectionAr = 'نحو الشرق (E)';
    else if (deg < 157.5) dominantFlowDirectionAr = 'نحو الجنوب الشرقي (SE)';
    else if (deg < 202.5) dominantFlowDirectionAr = 'نحو الجنوب (S)';
    else if (deg < 247.5) dominantFlowDirectionAr = 'نحو الجنوب الغربي (SW)';
    else if (deg < 292.5) dominantFlowDirectionAr = 'نحو الغرب (W)';
    else dominantFlowDirectionAr = 'نحو الشمال الغربي (NW)';
  }

  return {
    channels,
    convergenceNodes,
    dominantFlowDirectionAr,
    watershedReliefM: Number(dem.reliefMeters.toFixed(1)),
    bounds,
  };
}

function pointInPolygonLocal(x: number, y: number, poly: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Generates parallel serpentine Field Survey Transect Lines & GPS Waypoints
 * Constrained to the drawn polygon AOI or a practical survey box around the site center.
 */
export function buildFieldSurveyGrid(params: {
  center: GeoCoordinates;
  radiusMeters: number;
  spacingM: 2 | 5 | 10 | 20;
  orientation: 'ns' | 'ew';
  polygonVertices?: GeoCoordinates[];
  priorityTargets?: FusedTargetEvaluation[];
}): FieldSurveyGridPlan {
  const { center, radiusMeters, spacingM, orientation, polygonVertices, priorityTargets = [] } =
    params;

  const hasPoly = Boolean(polygonVertices && polygonVertices.length >= 3);
  const localPoly = hasPoly
    ? polygonVertices!.map((v) => {
        const off = latLngToOffsetMeters(center, v);
        return { x: off.eastM, y: off.northM };
      })
    : null;

  let minX = -Math.min(radiusMeters, 60);
  let maxX = Math.min(radiusMeters, 60);
  let minY = -Math.min(radiusMeters, 60);
  let maxY = Math.min(radiusMeters, 60);

  if (localPoly) {
    minX = Math.min(...localPoly.map((p) => p.x));
    maxX = Math.max(...localPoly.map((p) => p.x));
    minY = Math.min(...localPoly.map((p) => p.y));
    maxY = Math.max(...localPoly.map((p) => p.y));
  }

  // Keep transect count practical (max 36 lines) so GPX/map stays super readable
  const spanPrimary = orientation === 'ns' ? maxX - minX : maxY - minY;
  const effectiveSpacing =
    spanPrimary / spacingM > 36 ? Math.ceil(spanPrimary / 36) : spacingM;

  const lines: FieldSurveyLine[] = [];
  const waypoints: FieldWaypoint[] = [];
  let totalTrackLengthM = 0;

  if (orientation === 'ns') {
    let idx = 0;
    for (let x = minX + effectiveSpacing * 0.5; x <= maxX - 0.2; x += effectiveSpacing) {
      let yStart = minY;
      let yEnd = maxY;
      if (localPoly) {
        const samplesY: number[] = [];
        const steps = 40;
        for (let s = 0; s <= steps; s++) {
          const yy = minY + (s / steps) * (maxY - minY);
          if (pointInPolygonLocal(x, yy, localPoly)) samplesY.push(yy);
        }
        if (samplesY.length < 2) continue;
        yStart = samplesY[0];
        yEnd = samplesY[samplesY.length - 1];
      }
      const reverse = idx % 2 === 1; // Serpentine boustrophedon walking order!
      const pStart = offsetMetersToLatLng(center, x, reverse ? yEnd : yStart);
      const pEnd = offsetMetersToLatLng(center, x, reverse ? yStart : yEnd);
      const lenM = Number(haversineDistanceM(pStart, pEnd).toFixed(1));
      if (lenM < 1.5) continue;

      idx += 1;
      totalTrackLengthM += lenM;
      lines.push({
        id: `grid-line-${idx}`,
        index: idx,
        start: pStart,
        end: pEnd,
        lengthM: lenM,
        bearingDeg: reverse ? 180 : 0,
      });
      waypoints.push({
        id: `wp-l${idx}-s`,
        code: `L${idx}A`,
        label: `بداية مسار المسح #${idx}`,
        lat: pStart.lat,
        lng: pStart.lng,
        kind: 'grid_start',
      });
      waypoints.push({
        id: `wp-l${idx}-e`,
        code: `L${idx}B`,
        label: `نهاية مسار المسح #${idx}`,
        lat: pEnd.lat,
        lng: pEnd.lng,
        kind: 'grid_end',
      });
    }
  } else {
    let idx = 0;
    for (let y = minY + effectiveSpacing * 0.5; y <= maxY - 0.2; y += effectiveSpacing) {
      let xStart = minX;
      let xEnd = maxX;
      if (localPoly) {
        const samplesX: number[] = [];
        const steps = 40;
        for (let s = 0; s <= steps; s++) {
          const xx = minX + (s / steps) * (maxX - minX);
          if (pointInPolygonLocal(xx, y, localPoly)) samplesX.push(xx);
        }
        if (samplesX.length < 2) continue;
        xStart = samplesX[0];
        xEnd = samplesX[samplesX.length - 1];
      }
      const reverse = idx % 2 === 1;
      const pStart = offsetMetersToLatLng(center, reverse ? xEnd : xStart, y);
      const pEnd = offsetMetersToLatLng(center, reverse ? xStart : xEnd, y);
      const lenM = Number(haversineDistanceM(pStart, pEnd).toFixed(1));
      if (lenM < 1.5) continue;

      idx += 1;
      totalTrackLengthM += lenM;
      lines.push({
        id: `grid-line-${idx}`,
        index: idx,
        start: pStart,
        end: pEnd,
        lengthM: lenM,
        bearingDeg: reverse ? 270 : 90,
      });
      waypoints.push({
        id: `wp-l${idx}-s`,
        code: `L${idx}A`,
        label: `بداية مسار المسح #${idx}`,
        lat: pStart.lat,
        lng: pStart.lng,
        kind: 'grid_start',
      });
      waypoints.push({
        id: `wp-l${idx}-e`,
        code: `L${idx}B`,
        label: `نهاية مسار المسح #${idx}`,
        lat: pEnd.lat,
        lng: pEnd.lng,
        kind: 'grid_end',
      });
    }
  }

  // Append top-priority subsurface targets as dedicated GPS check waypoints
  priorityTargets.slice(0, 10).forEach((ev, i) => {
    waypoints.push({
      id: `wp-tgt-${ev.target.id}`,
      code: `T${i + 1}-${ev.priorityTier}`,
      label: `${ev.target.label} (عمق ${ev.calibratedDepthM}م · ثقة ${ev.fusedConfidencePct}%)`,
      lat: ev.lat,
      lng: ev.lng,
      kind: 'priority_target',
      depthM: ev.calibratedDepthM,
      priorityTier: ev.priorityTier,
    });
  });

  const sw = offsetMetersToLatLng(center, minX, minY);
  const ne = offsetMetersToLatLng(center, maxX, maxY);
  const coverageAreaSqM = Math.round(Math.max(1, (maxX - minX) * (maxY - minY)));
  // Typical field walking pace with GPR/Magnetometer ~ 0.65 m/s (~39 m/min)
  const estimatedWalkMinutes = Math.max(1, Math.round(totalTrackLengthM / 39));

  return {
    spacingM: effectiveSpacing,
    orientation,
    lines,
    waypoints,
    totalTrackLengthM: Number(totalTrackLengthM.toFixed(1)),
    estimatedWalkMinutes,
    coverageAreaSqM,
    bounds: { south: sw.lat, north: ne.lat, west: sw.lng, east: ne.lng },
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSurveyGridGpxXml(plan: FieldSurveyGridPlan, siteName: string): string {
  const nowIso = new Date().toISOString();
  const wptsXml = plan.waypoints
    .map(
      (w) => `  <wpt lat="${w.lat.toFixed(6)}" lon="${w.lng.toFixed(6)}">
    <name>${escapeXml(w.code)}</name>
    <desc>${escapeXml(w.label)}</desc>
    <sym>${w.kind === 'priority_target' ? 'Flag, Red' : 'Waypoint'}</sym>
  </wpt>`
    )
    .join('\n');

  const trkSegsXml = plan.lines
    .map(
      (line) => `    <trkseg>
      <trkpt lat="${line.start.lat.toFixed(6)}" lon="${line.start.lng.toFixed(6)}"><name>L${line.index}A</name></trkpt>
      <trkpt lat="${line.end.lat.toFixed(6)}" lon="${line.end.lng.toFixed(6)}"><name>L${line.index}B</name></trkpt>
    </trkseg>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Rasid Alpha Field Planner" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(`شبكة مسح ميداني — ${siteName}`)}</name>
    <time>${nowIso}</time>
  </metadata>
${wptsXml}
  <trk>
    <name>${escapeXml(`مسارات المسح (${plan.spacingM}م · ${plan.lines.length} خط)`)}</name>
${trkSegsXml}
  </trk>
</gpx>`;
}

export function buildSurveyGridKmlXml(plan: FieldSurveyGridPlan, siteName: string): string {
  const linePlacemarks = plan.lines
    .map(
      (l) => `      <Placemark>
        <name>${escapeXml(`مسار #${l.index} (${l.lengthM}م)`)}</name>
        <Style><LineStyle><color>ff24d3ee</color><width>2</width></LineStyle></Style>
        <LineString><tessellate>1</tessellate><coordinates>${l.start.lng.toFixed(6)},${l.start.lat.toFixed(6)},0 ${l.end.lng.toFixed(6)},${l.end.lat.toFixed(6)},0</coordinates></LineString>
      </Placemark>`
    )
    .join('\n');

  const wpPlacemarks = plan.waypoints
    .filter((w) => w.kind === 'priority_target')
    .map(
      (w) => `      <Placemark>
        <name>${escapeXml(`${w.code} · ${w.label}`)}</name>
        <Point><coordinates>${w.lng.toFixed(6)},${w.lat.toFixed(6)},0</coordinates></Point>
      </Placemark>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(`شبكة المسح الميداني والأهداف — ${siteName}`)}</name>
    <Folder>
      <name>خطوط المسح المتوازية (${plan.spacingM}م)</name>
${linePlacemarks}
    </Folder>
    <Folder>
      <name>الأهداف ذات الأولوية (WGS-84)</name>
${wpPlacemarks}
    </Folder>
  </Document>
</kml>`;
}

export function triggerTextFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ============================================================================
 * SEASONAL CROP MARK / VEGETATION STRESS INDEX ENGINE
 * Detects Negative Crop Marks (-ΔNDVI: buried stone walls/foundations/pavements
 * restricting root depth & drying soil) and Positive Crop Marks (+ΔNDVI: buried
 * ditches/trenches/filled pits retaining organic moisture & nutrients).
 * ========================================================================== */

export type CropMarkSeason = 'spring_dry' | 'summer_peak' | 'late_winter' | 'seasonal_delta';

export interface CropMarkCandidate {
  id: string;
  labelAr: string;
  kind: 'negative_wall' | 'positive_ditch';
  lat: number;
  lng: number;
  stressDeltaNdvi: number; // Negative = buried stone/wall stress; Positive = buried ditch/trench vigor
  estimatedDepthM: number;
  approxSpanM: number;
  confidencePct: number;
  interpretationAr: string;
}

export interface CropMarkAnalysisData {
  season: CropMarkSeason;
  seasonLabelAr: string;
  siteBaselineNdvi: number;
  siteMoisturePct: number;
  aridityContrastIndex: number; // 0..100 visibility score for crop marks in this season
  negativeWallCount: number;
  positiveDitchCount: number;
  summaryAr: string;
  bounds: { south: number; north: number; west: number; east: number };
  gridSize: number;
  stressGrid: Float32Array;
  candidates: CropMarkCandidate[];
}

const CROP_SEASON_META: Record<
  CropMarkSeason,
  {
    labelAr: string;
    negBoost: number;
    posBoost: number;
    contrastBonus: number;
    noteAr: string;
  }
> = {
  spring_dry: {
    labelAr: 'ربيع جاف (ذروة كشف الجدران)',
    negBoost: 1.35,
    posBoost: 1.05,
    contrastBonus: 18,
    noteAr:
      'أفضل نافذة رصد أثري: تجف التربة الضحلة فوق الجدران والأساسات المدفونة سريعاً (إجهاد سلبي -ΔNDVI) بينما تحتفظ الخنادق برطوبتها.',
  },
  summer_peak: {
    labelAr: 'ذروة الصيف (إجهاد حراري أقصى)',
    negBoost: 1.48,
    posBoost: 0.72,
    contrastBonus: 12,
    noteAr:
      'يشتد جفاف الطبقة السطحية فتبرز الأساسات والأرصفة الحجرية بقوة، ولا يبقى أخضراً إلا الخنادق العميقة والآبار المردومة.',
  },
  late_winter: {
    labelAr: 'أواخر الشتاء (خنادق وحفر رطبة)',
    negBoost: 0.78,
    posBoost: 1.42,
    contrastBonus: 8,
    noteAr:
      'ارتفاع رطوبة التربة يُبرز علامات النمو الإيجابي (+ΔNDVI) فوق الخنادق والقنوات والمقابر المردومة الغنية بالدبال.',
  },
  seasonal_delta: {
    labelAr: 'تباين موسمي (ربيع − صيف)',
    negBoost: 1.28,
    posBoost: 1.24,
    contrastBonus: 22,
    noteAr:
      'يعزل البنى الدفينة الثابتة عبر الفرق بين استجابة النبات الربيعية والصيفية، ويُلغي التشويش الزراعي المؤقت.',
  },
};

export function computeCropMarkStressAnalysis(params: {
  dem: DemGridData;
  center: GeoCoordinates;
  report: SiteAnalysisReport | null;
  targets: SubsurfaceTarget[];
  season: CropMarkSeason;
}): CropMarkAnalysisData | null {
  const { dem, center, report, targets, season } = params;
  if (!dem || dem.points.length < 4) return null;

  const N = 56;
  const { elev, bounds, cellSizeM } = buildUpsampledDemGrid(dem, center, N);
  const seasonMeta = CROP_SEASON_META[season];

  const baseNdvi = clamp(report?.moisture?.ndviEstimate ?? 0.24, -0.1, 0.85);
  const surfaceMoisture = clamp(report?.moisture?.surfaceMoisturePct ?? 18, 2, 75);
  const deepMoisture = clamp(report?.moisture?.deepMoisturePct ?? 24, 4, 80);
  const ndmi = clamp(report?.moisture?.ndmiEstimate ?? -0.05, -0.6, 0.65);

  // Site crop-mark visibility contrast: peaks when moderate soil moisture & clear vegetation/soil delta exist
  const moistureWindowScore = 100 - Math.abs(surfaceMoisture - 22) * 1.6;
  const ndviWindowScore = baseNdvi >= 0.08 ? Math.min(100, 48 + baseNdvi * 130) : 44;
  const aridityContrastIndex = Math.round(
    clamp(moistureWindowScore * 0.45 + ndviWindowScore * 0.35 + seasonMeta.contrastBonus, 24, 96)
  );

  // Step 1: Compute Laplacian micro-curvature & Topographic Wetness proxy from real DEM
  const curvGrid = new Float32Array(N * N);
  let maxAbsCurv = 0.0001;
  for (let r = 1; r < N - 1; r++) {
    for (let c = 1; c < N - 1; c++) {
      const idx = r * N + c;
      const centerE = elev[idx];
      const avgNeighbors =
        (elev[(r - 1) * N + c] +
          elev[(r + 1) * N + c] +
          elev[r * N + (c - 1)] +
          elev[r * N + (c + 1)] +
          0.5 *
            (elev[(r - 1) * N + (c - 1)] +
              elev[(r - 1) * N + (c + 1)] +
              elev[(r + 1) * N + (c - 1)] +
              elev[(r + 1) * N + (c + 1)])) /
        6;
      // Positive curvature (convex micro-ridge / buried wall mound) -> dries faster -> NEGATIVE crop mark
      // Negative curvature (concave micro-trough / buried ditch) -> pools moisture -> POSITIVE crop mark
      const laplacian = (centerE - avgNeighbors) / Math.max(0.5, cellSizeM);
      curvGrid[idx] = laplacian;
      if (Math.abs(laplacian) > maxAbsCurv) maxAbsCurv = Math.abs(laplacian);
    }
  }

  // Step 2: Build seasonal ΔNDVI stress field combining DEM micro-relief + subsurface shallow structures
  const stressGrid = new Float32Array(N * N);
  const radiusM = Math.max(20, dem.radiusMeters);

  // Pre-project shallow & archaeological targets into local grid coordinates
  const targetInfluences = targets
    .filter((t) => t.depthMeters <= 9.5)
    .map((t) => {
      const lat =
        typeof t.lat === 'number' && Number.isFinite(t.lat)
          ? t.lat
          : offsetMetersToLatLng(center, t.offsetX * radiusM, t.offsetZ * radiusM).lat;
      const lng =
        typeof t.lng === 'number' && Number.isFinite(t.lng)
          ? t.lng
          : offsetMetersToLatLng(center, t.offsetX * radiusM, t.offsetZ * radiusM).lng;

      // Determine crop-mark polarity:
      // Buried walls, stone foundations, monoliths, dense metallic masses -> NEGATIVE (-ΔNDVI, root barrier)
      // Buried ditches, tunnels, graves, moist voids, aquifers -> POSITIVE (+ΔNDVI, moisture retention)
      const isNegativeWall =
        t.type === 'archaeological' ||
        t.type === 'non_metallic' ||
        t.shapeKind === 'building_foundation' ||
        t.shapeKind === 'stone_monolith' ||
        /جدار|أساس|بناء|حجر|رصيف|بلاطة/.test(`${t.label} ${t.description}`);
      const isPositiveDitch =
        !isNegativeWall &&
        (t.type === 'void' ||
          t.type === 'groundwater' ||
          t.shapeKind === 'tunnel_corridor' ||
          t.shapeKind === 'shaft_grave' ||
          /خندق|نفق|ممر|قبر|مدفن|فراغ|قناة/.test(`${t.label} ${t.description}`));

      const polarity = isNegativeWall ? -1 : isPositiveDitch ? 1 : -0.45;
      // Shallower buried features exert exponentially stronger root-zone crop mark signatures
      const depthAtten = Math.exp(-Math.max(0, t.depthMeters - 0.5) / 3.8);
      const sigmaM = Math.max(3.5, Math.min(radiusM * 0.24, (t.radiusMeters || 3.5) * 1.15));
      const azRad = ((t.orientationDeg ?? 35) * Math.PI) / 180;
      const anisotropy =
        t.shapeKind === 'building_foundation' || t.shapeKind === 'tunnel_corridor' ? 2.1 : 1.25;

      return {
        lat,
        lng,
        polarity,
        strength: clamp(depthAtten * (0.14 + (t.confidencePct / 100) * 0.14), 0.05, 0.28),
        sigmaM,
        cosA: Math.cos(azRad),
        sinA: Math.sin(azRad),
        anisotropy,
      };
    });

  const moistureBias = clamp((deepMoisture - surfaceMoisture) / 120 + ndmi * 0.06, -0.04, 0.04);

  for (let r = 0; r < N; r++) {
    const v = r / (N - 1);
    const lat = bounds.north - v * (bounds.north - bounds.south);
    for (let c = 0; c < N; c++) {
      const u = c / (N - 1);
      const lng = bounds.west + u * (bounds.east - bounds.west);
      const idx = r * N + c;

      // Normalized micro-relief contribution (convex ridge -> negative stress; concave trough -> positive vigor)
      const normCurv = curvGrid[idx] / Math.max(0.0005, maxAbsCurv);
      let delta = -normCurv * 0.14 + moistureBias;

      // Subtle moisture-gradient micro-texture along DEM slope
      const posOff = latLngToOffsetMeters(center, { lat, lng });
      const distNorm = Math.hypot(posOff.eastM, posOff.northM) / radiusM;
      const radialFade = clamp(1.12 - distNorm * 0.55, 0.25, 1.0);

      // Subsurface target root-zone stress/vigor projection (with anisotropic rectangular/linear footprint)
      for (const inf of targetInfluences) {
        const dOff = latLngToOffsetMeters({ lat: inf.lat, lng: inf.lng }, { lat, lng });
        const rx = dOff.eastM * inf.cosA + dOff.northM * inf.sinA;
        const ry = -dOff.eastM * inf.sinA + dOff.northM * inf.cosA;
        const dist2 =
          (rx * rx) / (inf.sigmaM * inf.sigmaM * inf.anisotropy) +
          (ry * ry) / (inf.sigmaM * inf.sigmaM);
        if (dist2 < 6.5) {
          delta += inf.polarity * inf.strength * Math.exp(-0.5 * dist2);
        }
      }

      // Apply seasonal physiological scaling
      if (delta < 0) {
        delta *= seasonMeta.negBoost;
      } else {
        delta *= seasonMeta.posBoost;
      }

      stressGrid[idx] = clamp(delta * radialFade, -0.36, 0.36);
    }
  }

  // Step 3: Extract top spatially separated Negative (Buried Wall) & Positive (Buried Ditch) candidates
  const candidates: CropMarkCandidate[] = [];
  const margin = 4;

  const extractPeaks = (kind: 'negative_wall' | 'positive_ditch', maxCount: number) => {
    const scored: { r: number; c: number; val: number }[] = [];
    for (let r = margin; r < N - margin; r++) {
      for (let c = margin; c < N - margin; c++) {
        const val = stressGrid[r * N + c];
        if (kind === 'negative_wall' && val < -0.075) {
          scored.push({ r, c, val });
        } else if (kind === 'positive_ditch' && val > 0.07) {
          scored.push({ r, c, val });
        }
      }
    }
    scored.sort((a, b) => (kind === 'negative_wall' ? a.val - b.val : b.val - a.val));

    let added = 0;
    for (const pt of scored) {
      if (added >= maxCount) break;
      const lat = bounds.north - (pt.r / (N - 1)) * (bounds.north - bounds.south);
      const lng = bounds.west + (pt.c / (N - 1)) * (bounds.east - bounds.west);

      const tooClose = candidates.some((existing) => {
        const off = latLngToOffsetMeters({ lat: existing.lat, lng: existing.lng }, { lat, lng });
        return Math.hypot(off.eastM, off.northM) < Math.max(9, radiusM * 0.16);
      });
      if (tooClose) continue;

      const absMag = Math.abs(pt.val);
      const estimatedDepthM = Number(clamp(2.4 - absMag * 5.2, 0.45, 2.8).toFixed(2));
      const approxSpanM = Number(clamp(3.2 + absMag * 28, 3.0, 14.5).toFixed(1));
      const confidencePct = Math.round(clamp(52 + absMag * 125 + (aridityContrastIndex - 50) * 0.25, 54, 93));

      added += 1;
      candidates.push({
        id: `${kind}-${added}`,
        labelAr:
          kind === 'negative_wall'
            ? `علامة إجهاد سلبي #${added} (جدار / أساس حجري)`
            : `علامة نمو إيجابي #${added} (خندق / حفرة رطبة)`,
        kind,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        stressDeltaNdvi: Number(pt.val.toFixed(3)),
        estimatedDepthM,
        approxSpanM,
        confidencePct,
        interpretationAr:
          kind === 'negative_wall'
            ? 'انخفاض موضعي في اخضرار النبات ورطوبة الجذور يوحي بوجود جدار حجري أو رصيف أثري ضحل يمنع تعمّق الجذور.'
            : 'زيادة موضعية في حيوية الغطاء النباتي واحتفاظ التربة بالرطوبة توحي بخندق دفين أو ممر مردوم بتربة عضوية مفككة.',
      });
    }
  };

  extractPeaks('negative_wall', 3);
  extractPeaks('positive_ditch', 3);

  const negativeWallCount = candidates.filter((c) => c.kind === 'negative_wall').length;
  const positiveDitchCount = candidates.filter((c) => c.kind === 'positive_ditch').length;

  return {
    season,
    seasonLabelAr: seasonMeta.labelAr,
    siteBaselineNdvi: Number(baseNdvi.toFixed(2)),
    siteMoisturePct: Math.round(surfaceMoisture),
    aridityContrastIndex,
    negativeWallCount,
    positiveDitchCount,
    summaryAr: seasonMeta.noteAr,
    bounds,
    gridSize: N,
    stressGrid,
    candidates,
  };
}

/**
 * Renders the Seasonal Crop Mark / Vegetation Stress Index grid as a transparent RGBA PNG overlay:
 * - Negative Stress (-ΔNDVI, buried walls/foundations): Amber -> Orange -> Crimson
 * - Neutral zone: Fully transparent (keeps satellite basemap crisp)
 * - Positive Vigor (+ΔNDVI, buried ditches/trenches/pits): Teal -> Vivid Emerald Green
 */
export function buildCropMarkOverlayDataUrl(
  data: CropMarkAnalysisData | null
): {
  dataUrl: string;
  bounds: { south: number; north: number; west: number; east: number };
} | null {
  if (typeof document === 'undefined' || !data) return null;

  const srcN = data.gridSize;
  const outSize = 140;
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(outSize, outSize);
  const px = img.data;

  const sampleBilinear = (u: number, v: number): number => {
    const gx = clamp(u * (srcN - 1), 0, srcN - 1.001);
    const gy = clamp(v * (srcN - 1), 0, srcN - 1.001);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(srcN - 1, x0 + 1);
    const y1 = Math.min(srcN - 1, y0 + 1);
    const fx = gx - x0;
    const fy = gy - y0;
    const a = data.stressGrid[y0 * srcN + x0];
    const b = data.stressGrid[y0 * srcN + x1];
    const c = data.stressGrid[y1 * srcN + x0];
    const d = data.stressGrid[y1 * srcN + x1];
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
  };

  const deadband = 0.032;

  for (let r = 0; r < outSize; r++) {
    const v = r / (outSize - 1);
    for (let c = 0; c < outSize; c++) {
      const u = c / (outSize - 1);
      const val = sampleBilinear(u, v);
      const idx = (r * outSize + c) * 4;

      const edgeFade =
        Math.min(r, c, outSize - 1 - r, outSize - 1 - c) < 6
          ? Math.min(r, c, outSize - 1 - r, outSize - 1 - c) / 6
          : 1;

      if (Math.abs(val) <= deadband) {
        px[idx + 3] = 0;
        continue;
      }

      if (val < -deadband) {
        // Negative Crop Mark (buried wall / stone foundation): Amber (#F59E0B) -> Crimson (#EF4444)
        const t = clamp((-val - deadband) / 0.24, 0, 1);
        px[idx] = Math.round(245 - t * 6);
        px[idx + 1] = Math.round(168 - t * 112);
        px[idx + 2] = Math.round(18 + t * 48);
        px[idx + 3] = Math.round((55 + t * 175) * edgeFade);
      } else {
        // Positive Crop Mark (buried ditch / trench / moist pit): Emerald (#10B981) -> Neon Leaf (#4ADE80)
        const t = clamp((val - deadband) / 0.24, 0, 1);
        px[idx] = Math.round(16 + t * 58);
        px[idx + 1] = Math.round(185 + t * 45);
        px[idx + 2] = Math.round(129 - t * 18);
        px[idx + 3] = Math.round((52 + t * 170) * edgeFade);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), bounds: data.bounds };
}
