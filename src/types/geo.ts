export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface DemGridData {
  gridSize: number; // e.g., 9x9
  radiusMeters: number;
  centerElevation: number;
  minElevation: number;
  maxElevation: number;
  reliefMeters: number;
  averageSlopeDeg: number;
  points: {
    row: number;
    col: number;
    lat: number;
    lng: number;
    elevation: number;
    insidePolygon?: boolean;
  }[];
}

export interface SoilMoistureProfile {
  airTemperatureC: number;
  relativeHumidityPct: number;
  precipitationMm: number;
  surfacePressureHpa: number;
  layers: {
    depthLabel: string;
    depthCm: number;
    moisturePct: number; // 0-100 volumetric percentage
    temperatureC: number;
  }[];
  surfaceMoisturePct: number;
  deepMoisturePct: number;
  ndmiEstimate: number; // -1 to +1
  ndviEstimate: number; // -1 to +1
  moistureVerdict: string;
}

export interface LandOriginEvidence {
  title: string;
  verdict: 'طبيعي بكر' | 'أثر ردم/حفر' | 'مختلط';
  detail: string;
}

export interface LandOriginAnalysis {
  disturbanceVerdict:
    | 'أرض طبيعية بكر (غير مردومة)'
    | 'أرض مردومة / مُعاد تسويتها'
    | 'مختلطة (ردم سطحي فوق طبيعي بكر)';
  virginProbabilityPct: number;
  backfillProbabilityPct: number;
  estimatedBackfillDepthM: number;
  stratigraphicContinuity: 'متصلة ومتجانسة طبيعياً' | 'مقطّعة جزئياً' | 'مقلوبة / غير متجانسة';
  compactionIndex: string;
  summary: string;
  forensicEvidence: LandOriginEvidence[];
}

export interface DetailedGeologicalMetrics {
  estimatedRockDensityGcm3: number;
  averagePorosityPct: number;
  permeabilityClass: string;
  salinityRiskLevel: 'منخفض' | 'متوسط' | 'مرتفع';
  tectonicFractureDensity: string;
  thermalInertiaNote: string;
  groundwaterRechargeClass: string;
}

export interface TerrainChangeAnalysis {
  naturalPercentage: number;
  unnaturalPercentage: number;
  classification: string;
  summary: string;
  landOrigin?: LandOriginAnalysis;
  indicators: {
    title: string;
    origin: 'طبيعي' | 'غير طبيعي' | 'مختلط';
    confidence: number;
    description: string;
  }[];
}

export interface MineralComponent {
  name: string;
  chemicalFormula: string;
  percentage: number;
  spectralBand: string;
  significance: string;
  colorHex: string;
}

export interface GeologicalStratum {
  name: string;
  rockType: string;
  depthFromM: number;
  depthToM: number;
  porosityPct: number;
  waterBearing: boolean;
  colorHex: string;
  notes: string;
}

export type SubsurfaceTargetType =
  | 'groundwater'
  | 'void'
  | 'metallic'
  | 'non_metallic'
  | 'mineral_vein'
  | 'archaeological';

export type SubsurfaceShapeKind =
  | 'tunnel_corridor'
  | 'vault_chamber'
  | 'shaft_grave'
  | 'bunker_shelter'
  | 'building_foundation'
  | 'metallic_cluster'
  | 'hand_metal_artifact'
  | 'mineral_vein_line'
  | 'stone_monolith'
  | 'aquifer_lens'
  | 'ore_vein_network'
  | 'disseminated_ore_lens'
  | 'solid_metal_ingot_cache'
  | 'metallic_vessel_jar'
  | 'coin_jewelry_cluster';

export type MetalEntityCategory =
  | 'natural_ore'
  | 'solid_metal_mass'
  | 'mixed_ore_and_mass';

export interface TargetShapeOverride {
  shapeKind: SubsurfaceShapeKind;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotationDeg: number;
  dipDeg?: number;
}

export type TargetMetalNature =
  | 'natural_mineralization'
  | 'discrete_metal_object'
  | 'mixed_anomaly';

export interface SubsurfaceTarget {
  id: string;
  label: string;
  type: SubsurfaceTargetType;
  offsetX: number; // normalized -1 to 1 within scan radius
  offsetZ: number; // normalized -1 to 1 within scan radius
  lat?: number; // exact map latitude when constrained inside a polygon
  lng?: number; // exact map longitude when constrained inside a polygon
  depthMeters: number; // positive depth below surface (e.g., 14.5m)
  heightMeters: number; // vertical thickness/size in meters
  radiusMeters: number; // horizontal radius in meters
  confidencePct: number;
  materialOrSignature: string;
  description: string;
  shapeKind?: SubsurfaceShapeKind;
  estimatedShapeAr?: string;
  estimatedVolumeM3?: number;
  dimensionsLabel?: string;
  orientationDeg?: number;
  metalNature?: TargetMetalNature;
}

export interface HistoricalArchiveEntry {
  era: 'العثماني' | 'الروماني' | 'البيزنطي' | 'الإسلامي' | 'القديم' | 'الحديث';
  periodLabel: string;
  archiveSource: string;
  historicalName: string;
  relevanceSummary: string;
  recordedFeatures: string[];
  landChangeNotes: string;
}

export interface HistoricalTimelineStep {
  yearRange: string;
  title: string;
  landscapeChange: string;
}

export interface GroundingCitation {
  title: string;
  uri: string;
}

export interface SiteAnalysisReport {
  id: string;
  timestamp: string;
  coordinates: GeoCoordinates;
  radiusMeters: number;
  polygonAoi?: PolygonAOI;
  locationName: string;
  regionName: string;
  countryName: string;
  geologicalProvince: string;
  executiveSummary: string;
  methodologyNote: string;
  dem: DemGridData;
  moisture: SoilMoistureProfile;
  terrainChanges: TerrainChangeAnalysis;
  detailedMetrics?: DetailedGeologicalMetrics;
  minerals: {
    dominantLithology: string;
    summary: string;
    components: MineralComponent[];
  };
  subsurface: {
    groundwaterProbabilityPct: number;
    estimatedWaterTableDepthM: number;
    aquiferType: string;
    voidProbabilityPct: number;
    voidSummary: string;
    metallicSummary: string;
    nonMetallicSummary: string;
    strata: GeologicalStratum[];
    targets: SubsurfaceTarget[];
  };
  historical: {
    overview: string;
    ottomanArchive: HistoricalArchiveEntry;
    romanArchive: HistoricalArchiveEntry;
    otherArchives: HistoricalArchiveEntry[];
    landUseTimeline: HistoricalTimelineStep[];
  };
  citations: GroundingCitation[];
}

export interface PlaceSearchResult {
  displayName: string;
  lat: number;
  lng: number;
  type: string;
}

export interface PresetSite {
  id: string;
  name: string;
  region: string;
  lat: number;
  lng: number;
  tag: string;
}

export interface WaybackSnapshot {
  releaseId: string;
  year: number;
  releaseDate: string; // YYYY-MM-DD
  title: string;
  tileUrl: string; // Leaflet {z}/{y}/{x} template
}

export interface HistoricalClimatePoint {
  year: number;
  meanTempC: number;
  annualPrecipMm: number;
  annualEt0Mm: number;
  aridityIndex: number; // precip / et0
}

export interface LandCoverYearMetric {
  year: number;
  desertBarePct: number;
  urbanBuiltPct: number;
  vegetationPct: number;
  waterOrMoistPct: number;
  observation: string;
}

export interface EnvironmentalChangeHighlight {
  category: 'زحف الصحراء' | 'التوسع العمراني' | 'الغطاء النباتي' | 'الموارد المائية';
  severity: 'مرتفع' | 'متوسط' | 'منخفض';
  deltaLabel: string;
  title: string;
  description: string;
}

export interface TimelapseAnalysisReport {
  coordinates: GeoCoordinates;
  locationName: string;
  regionName: string;
  countryName: string;
  snapshots: WaybackSnapshot[];
  climateHistory: HistoricalClimatePoint[];
  summary: string;
  desertificationRisk: 'مرتفع' | 'متوسط' | 'منخفض';
  desertEncroachmentDeltaPct: number; // e.g. +8.4
  urbanExpansionDeltaPct: number; // e.g. +14.2
  vegetationDeltaPct: number; // e.g. -6.5
  tempChangeC: number; // real ERA5 delta
  precipChangePct: number; // real ERA5 delta
  landCoverSeries: LandCoverYearMetric[];
  highlights: EnvironmentalChangeHighlight[];
  citations: GroundingCitation[];
}

export interface SiteComparisonMonthlyPoint {
  ym: string;
  label: string;
  fullLabel: string;
  ndvi: number;
  ndmi: number;
  ndsi: number;
  mineralExposureIndex: number;
  soilMoisturePct: number;
  precipMm: number;
  meanTempC: number;
}

export interface ComparedSiteSnapshot {
  coordinates: GeoCoordinates;
  locationName: string;
  regionName: string;
  countryName: string;
  dem: DemGridData;
  moisture: SoilMoistureProfile;
  avgNdvi: number;
  avgNdmi: number;
  avgNdsi: number;
  avgMineralExposure: number;
  annualPrecipMm: number;
  annualEt0Mm: number;
  groundwaterScorePct: number;
  estimatedWaterTableDepthM: number;
  groundwaterClass: string;
  virginScorePct: number;
  backfillScorePct: number;
  landOriginLabel: string;
  monthlySpectral: SiteComparisonMonthlyPoint[];
}

export interface DualSiteComparisonResponse {
  radiusMeters: number;
  distanceKm: number;
  siteA: ComparedSiteSnapshot;
  siteB: ComparedSiteSnapshot;
}

export type SatelliteSensorMode = 'sar' | 'thermal' | 'nir' | 'optical';

export interface SensorColorBandMeaning {
  id: string;
  colorHex: string;
  colorNameAr: string;
  valueRangeLabel: string;
  areaSharePct: number;
  geologicalMeaning: string;
  depthSensitivityLabel: string;
}

export interface SensorModeColorAnalysis {
  mode: SatelliteSensorMode;
  sensorTitle: string;
  wavelengthSpec: string;
  scientificNote: string;
  dominantColorHex: string;
  dominantColorName: string;
  dominantInterpretation: string;
  minLabel: string;
  midLabel: string;
  maxLabel: string;
  legendGradientCss: string;
  bands: SensorColorBandMeaning[];
}

export interface MultiSensorGridCell {
  row: number;
  col: number;
  lat: number;
  lng: number;
  elevationM: number;
  slopeDeg: number;
  sarDb: number;
  thermalC: number;
  nirIndex: number;
}

export interface TrueStratumThicknessRow {
  index: number;
  name: string;
  rockType: string;
  depthFromM: number;
  depthToM: number;
  thicknessM: number;
  elevationTopM: number;
  elevationBottomM: number;
  porosityPct: number;
  moisturePct: number;
  densityGcm3: number;
  waterBearing: boolean;
  colorHex: string;
  sensorSignatureNote: string;
  dataOrigin: string;
}

export interface MultiSensorSiteData {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  locationName: string;
  regionName: string;
  countryName: string;
  dem: DemGridData;
  moisture: SoilMoistureProfile;
  radiometry: {
    sarBackscatterDb: number;
    sarCoherenceIndex: number;
    sarPenetrationDepthM: number;
    surfaceTempC: number;
    deepSoilTemp54cmC: number;
    thermalDelta24hC: number;
    thermalInertiaIndex: number;
    shortwaveRadiationWm2: number;
    nirReflectancePct: number;
    redReflectancePct: number;
    ndviValue: number;
    ndmiValue: number;
  };
  grid9x9: MultiSensorGridCell[];
  colorAnalysis: Record<SatelliteSensorMode, SensorModeColorAnalysis>;
  trueDepthProfile: {
    surfaceElevationM: number;
    measuredSoilDepthMaxM: number;
    estimatedWaterTableDepthM: number;
    estimatedWaterTableElevationM: number;
    totalModeledDepthM: number;
    shallowMeasuredLayers: {
      label: string;
      depthFromCm: number;
      depthToCm: number;
      thicknessCm: number;
      moisturePct: number;
      temperatureC: number;
    }[];
    strata: TrueStratumThicknessRow[];
  };
}

export type GeologicalEraId =
  | 'quaternary'
  | 'neogene'
  | 'paleogene'
  | 'cretaceous'
  | 'jurassic'
  | 'triassic'
  | 'paleozoic';

export type TectonicFaultStyle = 'transform' | 'normal' | 'thrust' | 'stable';

export interface GeologicalEraSpec {
  id: GeologicalEraId;
  nameAr: string;
  nameEn: string;
  startMa: number; // older boundary (millions of years ago)
  endMa: number; // younger boundary (Ma)
  durationMyr: number;
  icsColorHex: string;
  lithologyPattern: 'alluvium' | 'sandstone' | 'limestone' | 'marl' | 'dolomite' | 'shale';
  dominantLithologyAr: string;
  depositionalEnvAr: string;
  tectonicEventAr: string;
  seaLevelOffsetM: number; // Paleo sea-level relative to present (positive = marine transgression)
  baseSedRateMPerMyr: number; // meters per million years
  baseUpliftMmPerYr: number; // mm/yr net vertical tectonic rate
  initialPorosityPct: number;
  compactionCoeffPerKm: number; // Athy's law c (1/km)
  fossilAndMineralNote: string;
}

export interface TectonicEvolutionSiteData {
  coordinates: GeoCoordinates;
  locationName: string;
  regionName: string;
  countryName: string;
  dem: DemGridData;
  tectonicContext: {
    plateNameAr: string;
    structuralZoneAr: string;
    regimeLabelAr: string;
    faultStyle: TectonicFaultStyle;
    dominantSurfaceEraId: GeologicalEraId;
    defaultUpliftMmYr: number;
    defaultSedRateMultiplier: number;
    defaultErosionMmKyr: number;
    defaultStrainPct: number;
    summaryAr: string;
  };
  eras: GeologicalEraSpec[];
}

export interface PolygonAOI {
  vertices: GeoCoordinates[];
  areaSqMeters: number;
  areaDonums: number;
  perimeterMeters: number;
  centroid: GeoCoordinates;
  boundingRadiusMeters: number;
}

export interface PolygonMicroAnomaly {
  id: string;
  lat: number;
  lng: number;
  elevationM: number;
  deltaFromMeanM: number;
  kind: 'منخفض موضعي / احتمال تجويف أو ردم' | 'بروز صخري / مرتفع موضعي';
  note: string;
}

export interface PolygonQuickScanResult {
  polygon: PolygonAOI;
  locationName: string;
  regionName: string;
  countryName: string;
  dem: DemGridData;
  interiorPointCount: number;
  moisture: SoilMoistureProfile;
  anomalies: PolygonMicroAnomaly[];
  indicativeTargets: SubsurfaceTarget[];
  scientificFeasibilityNote: string;
  recommendedFieldTools: {
    toolName: string;
    targetCapability: string;
    practicalDepthRange: string;
  }[];
}

export interface SurfaceBuildingFootprint {
  id: string;
  name?: string;
  kind: string;
  heightMeters: number;
  levels?: number;
  polygon: GeoCoordinates[];
  centroid: GeoCoordinates;
}

export interface SurfaceRoadLine {
  id: string;
  name?: string;
  kind: string;
  points: GeoCoordinates[];
}

export interface SurfaceFeaturesResponse {
  buildings: SurfaceBuildingFootprint[];
  roads: SurfaceRoadLine[];
  source: string;
  osmCoverageStatus?: 'mapped' | 'partial_roads_only' | 'unmapped_in_osm';
}

export interface SurroundingReferencePoint {
  id: string;
  directionLabelAr: string;
  lat: number;
  lng: number;
  elevationM: number;
  distanceM: number;
  bearingDeg: number;
}

export interface ProjectedMapPoint {
  id: string;
  label: string;
  lat: number;
  lng: number;
  elevationM: number;
  depthMeters: number;
  stratumName?: string;
  kind: 'probe' | 'target';
  dimensionsLabel?: string;
  estimatedVolumeM3?: number;
  originCenter?: GeoCoordinates;
  distanceFromCenterM?: number;
  bearingFromCenterDeg?: number;
  bearingAr?: string;
  surroundingPoints?: SurroundingReferencePoint[];
  shapeKind?: SubsurfaceShapeKind;
  metalCategory?: MetalEntityCategory;
}

export interface CoronaSceneMatch {
  id: string;
  missionLabel: string;
  dateLabel: string;
  year: number;
  frameLabel: string;
  layerName: string; // GeoServer layer e.g. corona:1101-2168df032
  wmsUrl: string;
  resolutionMeters: number;
  cameraType: string;
  lookAngleLabel?: string; // e.g. 'أمامية Fore (+15°)' | 'خلفية Aft (-15°)'
}

export interface AnnualSatelliteLayer {
  year: number;
  source: 'sentinel2_eox' | 'esri_wayback' | 'corona_cast';
  label: string;
  tileUrl: string;
  layerName?: string;
  maxNativeZoom: number;
}

export interface CoronaScenesResponse {
  coordinates: GeoCoordinates;
  coronaAvailable: boolean;
  stereoPairAvailable?: boolean;
  coronaScenes: CoronaSceneMatch[];
  sentinelAnnualLayers: AnnualSatelliteLayer[];
  coverageNoteAr: string;
}

export interface ArchaeologicalStratumLayer {
  levelCode: string; // e.g. L-01, L-02
  eraName: string;
  approxDateRange: string;
  depthFromM: number;
  depthToM: number;
  soilMatrixAr: string;
  culturalIndicators: string[];
  disturbanceStatus: 'سليم بكر' | 'اضطراب سطحي جزئي' | 'قطع حفر / نبش محتمل';
  colorHex: string;
  notes: string;
}

export interface AncientTombCandidate {
  id: string;
  title: string;
  tombType: 'مقبرة صخرية منحوتة' | 'بئر دفن عمودي' | 'تل جنائزي (تومولوس)' | 'غرفة دفن مقببة' | 'سرداب جنائزي';
  eraHint: string;
  lat: number;
  lng: number;
  approxDepthM: number;
  approxDimensions: string;
  soilAndVoidSignature: string;
  lootingStatus: 'سليم غير منبوش (مرجّح)' | 'مضطرب جزئياً' | 'احتمال نبش/سرقة قديمة أو حديثة';
  confidencePct: number;
  verificationSteps: string;
}

export interface SmallMetalAnomalyZone {
  id: string;
  label: string;
  lat: number;
  lng: number;
  approxDepthM: number;
  estimatedSizeClass: 'صغير جداً (< 15 سم)' | 'صغير (15–40 سم)' | 'متوسط (40–100 سم)';
  natureClassification: 'تمعدن صخري طبيعي' | 'شذوذ معدني موضعي محتمل' | 'تداخل معدني سطحي/حديث';
  mineralizationInterferencePct: number;
  confidencePct: number;
  recommendedDetectorMode: string;
  rationale: string;
  hostRockClutterScorePct?: number;
  spectralResidualScorePct?: number;
  separationConfidencePct?: number;
  targetSizeCmLabel?: string;
  hotRockRejectionRuleAr?: string;
  surroundingContextAr?: string;
  metalCategory?: MetalEntityCategory;
  oreProbabilityPct?: number;
  metalMassProbabilityPct?: number;
  expectedRealShapeKind?: SubsurfaceShapeKind;
  oreVsMassDiagnosticAr?: string;
}

export interface LootingTargetAssessment {
  id: string;
  zoneName: string;
  lat: number;
  lng: number;
  status: 'سليم غير منبوش' | 'مؤشر حفر/نبش قديم' | 'مؤشر نبش حديث / هدف مسروق محتمل';
  disturbancePct: number;
  coronaVsModernNote: string;
  soilBackfillSignature: string;
}

export interface ReferenceSatelliteFeed {
  id: string;
  satelliteName: string;
  agency: string;
  spectralOrSensorType: string;
  temporalSpan: string;
  spatialResolution: string;
  status: 'متصل ومقاس' | 'متاح بالمقارنة' | 'مرجعي إقليمي';
  siteReading: string;
}

export interface MultiAngleDetection {
  id: string;
  title: string;
  sensorAngleSource: 'CORONA Stereo (Fore/Aft)' | 'SAR مسار صاعد/هابط' | 'ظل شمسي مائل منخفض';
  lat: number;
  lng: number;
  surfaceSignatureAr: string;
  subsurfaceLinkAr: string;
}

export interface OffNadirSatellitePass {
  id: string;
  sensorName: string;
  offNadirAngleDeg: number;
  lookAzimuthDeg: number;
  uncorrectedRimShiftM: number;
  orthorectifiedResidualM: number;
  rimDistortionClassAr: 'تداخل مرتفع عند الحافة' | 'إزاحة متوسطة' | 'انحراف منخفض مستقر';
  matchWeightPct: number;
  statusAr: string;
}

export interface OffNadirRimCorrection {
  hillReliefM: number;
  rimSlopeDeg: number;
  basaltRimInterferencePct: number;
  maxUncorrectedShiftM: number;
  postCorrectionResidualM: number;
  interferenceReductionPct: number;
  dominantRimAspectAr: string;
  layoverRiskAr: string;
  correctionSummaryAr: string;
  matchedPasses: OffNadirSatellitePass[];
  correctionPipelineStepsAr: string[];
}

export interface MultiAngleSatelliteAnalysis {
  coronaStereoAvailable: boolean;
  coronaStereoSummaryAr: string;
  sarAscendingLookAzimuthDeg: number;
  sarDescendingLookAzimuthDeg: number;
  ascendingClearFlankPct: number;
  descendingClearFlankPct: number;
  dualPassShadowEliminatedPct: number;
  optimalSunAzimuthDeg: number;
  optimalSunElevationDeg: number;
  rakingLightGuidanceAr: string;
  multiAngleDetections: MultiAngleDetection[];
  offNadirRimCorrection?: OffNadirRimCorrection;
}

export interface HandSizedTombMetalGuidance {
  targetSizeRangeAr: string;
  directSatelliteDetectabilityAr: string;
  tombIndirectLocalizationScorePct: number;
  expectedMetalTypesAr: string[];
  twoStageProtocolAr: string[];
  detectorCalibration: {
    recommendedFrequencyKhz: string;
    coilSizeCm: string;
    groundBalanceStrategyAr: string;
    ironDiscriminationNoteAr: string;
  };
}

export interface SpectralDeconvolutionStage {
  stageCode: string;
  stageNameAr: string;
  bandOrPhysics: string;
  clutterSuppressedPct: number;
  resultSummaryAr: string;
}

export interface BasaltVsMetalComparisonRow {
  parameterAr: string;
  basaltScoriaSignatureAr: string;
  handMetalSignatureAr: string;
  separationMethodAr: string;
}

export interface SpectralMicroMetalSeparation {
  hostLithologyClass:
    | 'خفان بركاني مسامي (سكوريا)'
    | 'بازلت صلب عالي التمعدن'
    | 'مختلط (بازلت/خفان فوق رسوبي)'
    | 'صخر جيري / رسوبي منخفض التمعدن';
  basaltScoriaClutterIndexPct: number;
  naturalIronOxideBackgroundPct: number;
  spectralNoiseFloorPct: number;
  isolatedMicroAnomalyIndexPct: number;
  signalToClutterRatio: number;
  algorithmVerdictAr: string;
  deconvolutionSteps: SpectralDeconvolutionStage[];
  basaltVsSmallMetalMatrix: BasaltVsMetalComparisonRow[];
}

export interface ArchaeologySuiteReport {
  id: string;
  timestamp: string;
  coordinates: GeoCoordinates;
  radiusMeters: number;
  locationName: string;
  regionName: string;
  countryName: string;
  geologicalProvince: string;
  mineralizationBreakdown: {
    naturalMineralizationPct: number;
    localizedMetalAnomalyPct: number;
    magneticNoiseLevel: 'منخفض' | 'متوسط' | 'مرتفع (بازلتي/حديدي)';
    hostRockEffectSummary: string;
    smallMetalFeasibilityPct: number;
    smallMetalScientificHonestyNote: string;
    recommendedFieldSetup: string;
  };
  lootingOverview: {
    intactProbabilityPct: number;
    lootedOrDisturbedPct: number;
    overallVerdictAr: string;
    historicalVsModernSummary: string;
    assessments: LootingTargetAssessment[];
  };
  multiAngleAnalysis?: MultiAngleSatelliteAnalysis;
  handSizedTombMetal?: HandSizedTombMetalGuidance;
  spectralMicroMetalSeparation?: SpectralMicroMetalSeparation;
  archaeologicalStrata: ArchaeologicalStratumLayer[];
  tombCandidates: AncientTombCandidate[];
  smallMetalZones: SmallMetalAnomalyZone[];
  referenceSatellites: ReferenceSatelliteFeed[];
}

export type ThermalAnomalyPhase = 'diurnal_inversion' | 'day_peak' | 'pre_dawn';

export interface ThermalDiurnalSample {
  hourLabel: string;
  surfaceTempC: number;
  soil6cmTempC: number;
  deep54cmTempC: number;
  radiationWm2: number;
}

export interface ThermalAnomalyGridCell {
  row: number;
  col: number;
  lat: number;
  lng: number;
  elevationM: number;
  dayLstC: number;
  nightLstC: number;
  dayAnomalyC: number; // terrain-detrended daytime thermal anomaly (°C)
  nightAnomalyC: number; // terrain-detrended pre-dawn thermal anomaly (°C)
  diurnalDeltaC: number; // dayLstC - nightLstC
  inversionContrastC: number; // dayAnomalyC - nightAnomalyC (peaks sharply over air-filled voids)
  apparentThermalInertia: number; // 0-100 (low ATI = trapped air void/cavity; high ATI = dense rock/water)
  voidProbabilityPct: number; // 0-100
}

export interface ThermalVoidCavityCandidate {
  id: string;
  label: string;
  lat: number;
  lng: number;
  estimatedDepthM: number;
  approxDiameterM: number;
  dayAnomalyC: number;
  nightAnomalyC: number;
  inversionContrastC: number;
  atiDropPct: number;
  cavityLikelihoodPct: number;
  thermalSignatureClassAr:
    | 'انقلاب حراري نهاري-ليلي قوي (فراغ/تجويف مرجّح)'
    | 'بؤرة قصور حراري منخفض (حجرة أو سرداب ضحل)'
    | 'تباين تبريد ليلي (مدخل أو تربة ردم مفككة)';
  interpretationAr: string;
  recommendedScanTimeAr: string;
}

export interface ThermalInfraredAnomalyData {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  locationName: string;
  timestamp: string;
  modisGibsDate: string;
  baselineDayLstC: number;
  baselineNightLstC: number;
  diurnalAmplitudeC: number;
  siteThermalInertiaIndex: number; // 0-100
  dampingDepthCm: number; // thermal skin/damping depth estimated from diurnal wave
  peakSolarRadiationWm2: number;
  surfaceMoisturePct: number;
  optimalThermalWindowAr: string;
  scientificNoteAr: string;
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  hourlyProfile: ThermalDiurnalSample[];
  grid9x9: ThermalAnomalyGridCell[];
  voidCandidates: ThermalVoidCavityCandidate[];
}

export type InsarOrbitTrack = 'ascending' | 'descending' | 'decomposed';
export type InsarDisplayLayer = 'wrapped_phase' | 'los_velocity' | 'vertical_du' | 'coherence';

export interface InsarGridCell {
  row: number;
  col: number;
  lat: number;
  lng: number;
  elevationM: number;
  slopeDeg: number;
  losAscMmYr: number; // Sentinel-1 Ascending Line-of-Sight velocity (mm/yr, + towards satellite)
  losDescMmYr: number; // Sentinel-1 Descending Line-of-Sight velocity (mm/yr)
  verticalMmYr: number; // Decomposed vertical dU (+ uplift, - subsidence) mm/yr
  eastWestMmYr: number; // Decomposed horizontal dE (+ east, - west) mm/yr
  coherence: number; // Interferometric coherence gamma (0.15 - 0.96)
  wrappedPhaseRad: number; // Wrapped interferometric phase [-pi, +pi] at 1-year baseline
  deformationClassAr:
    | 'هبوط أرضي موضعي نشط'
    | 'رفع تكتوني / انتفاخ سطحي'
    | 'زحف منحدر / قص جانبي'
    | 'نطاق مستقر تكتونياً';
}

export interface InsarTimeSeriesPoint {
  ym: string;
  label: string;
  ascLosMm: number;
  descLosMm: number;
  verticalMm: number;
  eastWestMm: number;
  seasonalHydroMm: number;
  coherence: number;
  seismicEventMag?: number;
}

export interface InsarDeformationHotspot {
  id: string;
  label: string;
  lat: number;
  lng: number;
  verticalMmYr: number;
  eastWestMmYr: number;
  losAscMmYr: number;
  losDescMmYr: number;
  coherence: number;
  cumulative24mMm: number;
  approxRadiusM: number;
  hazardLevelAr: 'حرج / مراقبة فورية' | 'متوسط / نشاط موضعي' | 'خفيف / زحف بطيء';
  causeClassAr:
    | 'هبوط موضعي (تكهّف أو سحب جوفي)'
    | 'إزاحة قص تكتوني على امتداد صدع'
    | 'زحف منحدر طبوغرافي نشط'
    | 'رفع تكتوني / انضغاط قشري بطيء';
  interpretationAr: string;
  recommendedActionAr: string;
}

export interface InsarSeismicEvent {
  id: string;
  magnitude: number;
  depthKm: number;
  distanceKm: number;
  timeIso: string;
  dateLabel: string;
  place: string;
  lat: number;
  lng: number;
}

export interface InsarDeformationResponse {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  locationName: string;
  timestamp: string;
  sensor: {
    mission: string;
    band: string;
    wavelengthMm: number; // 55.46 mm (Sentinel-1 C-band)
    halfWavelengthFringeMm: number; // 27.73 mm per 2π fringe
    ascIncidenceDeg: number;
    descIncidenceDeg: number;
    ascHeadingDeg: number;
    descHeadingDeg: number;
    revisitDays: number;
  };
  tectonicRegime: {
    provinceNameAr: string;
    activeFaultSystemAr: string;
    strainRateMicrostrainYr: number;
    principalStressAzimuthDeg: number;
    tectonicActivityLevelAr: 'مرتفع (حزام صدوع نشط)' | 'متوسط (صدوع ثانوية)' | 'منخفض (رصيف مستقر)';
  };
  summary: {
    meanVerticalMmYr: number;
    maxSubsidenceMmYr: number;
    maxUpliftMmYr: number;
    meanEastWestMmYr: number;
    meanAscLosMmYr: number;
    meanDescLosMmYr: number;
    meanCoherence: number;
    psScattererDensityPct: number;
    cumulative24mVerticalMm: number;
    verdictLabelAr: string;
    scientificSummaryAr: string;
  };
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  grid9x9: InsarGridCell[];
  timeSeries: InsarTimeSeriesPoint[];
  hotspots: InsarDeformationHotspot[];
  recentEarthquakes: InsarSeismicEvent[];
  usgsSeismicCount180km: number;
  seismicSourceNoteAr: string;
}

export type GoldDisplayLayer =
  | 'combined'
  | 'vein'
  | 'placer'
  | 'clay_index'
  | 'iron_gossan';

export type GoldDepositType = 'free_gold_vein' | 'placer_gold' | 'hybrid_eluvial';

export interface GoldCalibrationWeights {
  clayWeight: number; // 0.3 .. 1.8 (default 1.0)
  ironWeight: number; // 0.3 .. 1.8 (default 1.0)
  hydraulicTrapWeight: number; // 0.3 .. 1.8 (default 1.0)
  basaltSuppressionPct: number; // 0 .. 100 (default 80)
}

export interface GoldGridCell {
  row: number;
  col: number;
  lat: number;
  lng: number;
  elevationM: number;
  slopeDeg: number;
  curvature: number; // + convex ridge/outcrop, - concave channel/basin
  flowAccumulation: number; // D8 contributing upstream cells (1..81)
  twi: number; // Topographic Wetness Index
  slopeBreakFactor: number; // 0..1 hydraulic deceleration at alluvial fans/bends
  clayHydroxylIndex: number; // Sentinel-2 B11/B12 (kaolinite/illite/sericite OH- absorption)
  ferricIronIndex: number; // Sentinel-2 B4/B2 (hematite/goethite/limonite Fe3+ gossan)
  ferrousBlackSandIndex: number; // Fe2+ magnetite/ilmenite placer heavy-mineral co-concentrate
  gossanIndex: number; // Composite oxidized sulfide cap index
  quartzSilicaIndex: number; // SWIR1 silica/quartz vein brightness index
  crostaHydrothermalScore: number; // 0..100 Crosta H-F combined alteration intensity
  veinGoldScore: number; // 0..100 Free-gold hydrothermal/orogenic vein probability
  placerGoldScore: number; // 0..100 Alluvial placer gold trap probability
  basaltPenaltyPct: number; // 0..100 volcanic/mafic false-positive rejection penalty
  dominantClassAr:
    | 'عرق ذهب حر محتمل (تحول طيني-حديدي)'
    | 'مصيدة ذهب غريني نزحي (Placer)'
    | 'هالة تشتت إلوفيال مختلطة'
    | 'نطاق صخري خلفي / قليل التمعدن';
}

export interface GoldTargetCandidate {
  id: string;
  label: string;
  depositType: GoldDepositType;
  depositTypeAr: string;
  lat: number;
  lng: number;
  elevationM: number;
  scorePct: number;
  clayHydroxylIndex: number;
  ferricIronIndex: number;
  ferrousBlackSandIndex: number;
  quartzSilicaIndex: number;
  slopeDeg: number;
  flowAccumulation: number;
  estimatedDepthRangeAr: string;
  hostMineralogyAr: string;
  geomorphologyNoteAr: string;
  fieldSamplingActionAr: string;
  confidenceAr: 'مرتفعة' | 'متوسطة-مرتفعة' | 'متوسطة';
}

export interface GoldAlterationZoneStat {
  id: string;
  nameAr: string;
  coveragePct: number;
  meanIndexValue: number;
  diagnosticBandFormula: string;
  colorHex: string;
}

export interface GoldProspectivityResponse {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  locationName: string;
  timestamp: string;
  metallogenicContext: {
    beltNameAr: string;
    hostLithologyAr: string;
    dominantGoldStyleAr: string;
    structuralControlAr: string;
    basaltInterferenceRiskAr: 'مرتفع' | 'متوسط' | 'منخفض';
  };
  siteSpectralBaseline: {
    meanClayIndex: number;
    peakClayIndex: number;
    meanFerricIndex: number;
    peakFerricIndex: number;
    meanFerrousBlackSand: number;
    meanQuartzSilica: number;
    ndviEstimate: number;
    surfaceMoisturePct: number;
    basaltBackgroundPct: number;
  };
  summary: {
    peakVeinGoldScore: number;
    peakPlacerGoldScore: number;
    meanCrostaScore: number;
    veinZoneCellsCount: number;
    placerZoneCellsCount: number;
    verdictLabelAr: string;
    scientificSummaryAr: string;
  };
  alterationZones: GoldAlterationZoneStat[];
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  grid9x9: GoldGridCell[];
  targets: GoldTargetCandidate[];
  methodologyNoteAr: string;
}

export type MagneticAnomalyMode = 'rtp' | 'tmi' | 'analytic_signal' | 'vertical_gradient';

export interface MagneticAnomalyGridCell {
  row: number;
  col: number;
  lat: number;
  lng: number;
  elevationM: number;
  tmiAnomalyNt: number; // Total Magnetic Intensity residual (nT, bipolar)
  rtpAnomalyNt: number; // Reduction-to-Pole centered anomaly (nT)
  analyticSignalNtM: number; // 3D Analytic Signal amplitude |AS| (nT/m, >= 0)
  verticalGradientNtM: number; // First Vertical Derivative ∂T/∂z (nT/m)
  susceptibilitySi1e3: number; // Estimated apparent magnetic susceptibility (×10^-3 SI)
  eulerDepthM: number; // Estimated Euler deconvolution source depth (m)
  ferrousLikelihoodPct: number; // 0..100 likelihood of high-concentration iron/metallic ore
  anomalyClassAr:
    | 'تركيز خام حديدي / ماغنتيت مرتفع'
    | 'شذوذ فلزي أو عرق معدني مغناطيسي'
    | 'استجابة صخرية بازلتية/مافية معتدلة'
    | 'خلفية مغناطيسية ضعيفة (صخور رسوبية)';
}

export interface MagneticOreCandidate {
  id: string;
  label: string;
  lat: number;
  lng: number;
  tmiPeakNt: number;
  tmiTroughNt: number;
  rtpPeakNt: number;
  analyticSignalNtM: number;
  verticalGradientNtM: number;
  apparentSusceptibilitySi1e3: number;
  eulerDepthM: number;
  approxDiameterM: number;
  ferrousLikelihoodPct: number;
  oreClassAr:
    | 'تركيز خام حديدي (ماغنتيت/هيماتيت)'
    | 'عرق معدني كبريتيدي / حديدي'
    | 'تكتّل فلزي حديدي ضحل (عالي التدرج 1VD)'
    | 'عدسة معادن ثقيلة / بازلت غني بالحديد';
  interpretationAr: string;
  fieldVerificationAr: string;
}

export interface MagneticProfileSample {
  offsetM: number;
  label: string;
  tmiNt: number;
  rtpNt: number;
  analyticSignalNtM: number;
}

export interface MagneticAnomalyData {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  locationName: string;
  timestamp: string;
  geomagneticBaseline: {
    igrfModelLabel: string;
    ambientFieldNt: number; // Regional Earth total field F0 (nT)
    inclinationDeg: number; // Magnetic dip angle I (°)
    declinationDeg: number; // Magnetic declination D (°)
    basaltBackgroundNt: number; // Regional volcanic magnetic noise floor (nT)
  };
  summary: {
    peakRtpNt: number;
    minTmiNt: number;
    maxTmiNt: number;
    peakAnalyticSignalNtM: number;
    meanSusceptibilitySi1e3: number;
    strongOreCellsCount: number;
    verdictLabelAr: string;
    scientificNoteAr: string;
  };
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  ewProfile: MagneticProfileSample[];
  grid9x9: MagneticAnomalyGridCell[];
  oreCandidates: MagneticOreCandidate[];
}

export type MaterialClassId =
  | 'gold'
  | 'silver'
  | 'copper'
  | 'bronze'
  | 'ancient_iron'
  | 'modern_iron'
  | 'gemstones'
  | 'fired_pottery'
  | 'ancient_bones';

export interface FieldInstrumentInputs {
  enabled: boolean;
  vlfTargetId: number; // 0..99 conductivity/phase target ID
  phaseAngleDeg: number; // -90..+90 deg
  piDecayUs: number; // 8..240 microseconds eddy-current decay
  magDeltaNt: number; // -30..+400 nT local gradiometer/magnetometer anomaly
  multiFreqHaloShift: 'none' | 'narrow_sharp' | 'wide_oxidized_halo';
  gprDielectricContrast: 'none' | 'moderate_cavity' | 'high_crystal_pocket';
}

export interface PointAnalysisSubject {
  id: string;
  label: string;
  sourceKind: 'subsurface_target' | 'thermal_void' | 'magnetic_ore' | 'projected_point' | 'custom_coord';
  coordinates: GeoCoordinates;
  depthMeters: number;
  radiusMeters: number;
  heightMeters?: number;
  targetType?: SubsurfaceTargetType;
  shapeKind?: SubsurfaceShapeKind;
  confidencePct?: number;
  materialOrSignature?: string;
  description?: string;
  rawTarget?: SubsurfaceTarget;
}

export interface CavityInteriorMicroZone {
  id: string;
  zoneNameAr: string;
  relativeDepthM: number;
  horizontalOffsetLabelAr: string;
  residualMetalLikelihoodPct: number;
  dominantSignalNoteAr: string;
  probableContentsAr: string;
}

export interface CavityInteriorMetalAssessment {
  isCavityOrTomb: boolean;
  chamberStructureAr: string;
  whyWideScanMissedMetalAr: string;
  overburdenAttenuationDb: number;
  airGapShieldingPct: number;
  satelliteMinDetectableMassKg: number;
  interiorMetalLikelihoodPct: number;
  cavityVerdictAr: string;
  disturbanceRiskAr: string;
  microZones: CavityInteriorMicroZone[];
  recommendedFieldSequence: {
    step: number;
    instrumentAr: string;
    settingAr: string;
    goalAr: string;
  }[];
}

export interface MaterialSignatureScore {
  id: MaterialClassId;
  nameAr: string;
  shortNameAr: string;
  symbolOrFormula: string;
  categoryAr:
    | 'معدن نفيس'
    | 'معدن غير حديدي'
    | 'معدن حديدي'
    | 'حجر كريم / بلوري'
    | 'فخار / خزف أثري'
    | 'عظام / بقايا عضوية';
  colorHex: string;
  satellitePriorPct: number; // 0..100 from orbital/lithological/contextual sensors
  fieldMatchPct: number | null; // 0..100 when FieldInstrumentInputs.enabled === true
  combinedScorePct: number; // weighted final rank score 0..100
  electricalConductivityMsM: string;
  magneticResponseAr: string;
  vlfIdRangeLabel: string;
  piDecayRangeLabel: string;
  densityGcm3: string;
  dielectricNoteAr: string;
  hostAndSpectralNoteAr: string;
  fieldDiscriminationRuleAr: string;
  probableVarietiesAr: string[];
}

export interface PointDeepMicroTelemetry {
  microElevationM: number;
  microReliefM: number;
  microSlopeDeg: number;
  microSubsidenceCm: number; // local depression relative to 15m rim
  surfaceMoisturePct: number;
  deepMoisturePct: number;
  dielectricEpsilonR: number;
  emSkinDepthM: number; // at 15 kHz VLF
  gprMaxDepthM: number; // at 400 MHz
  localThermalInversionC: number | null;
  localMagneticRtpNt: number | null;
  localAnalyticSignalNtM: number | null;
  localVerticalGradientNtM: number | null;
  hostLithologyAr: string;
  locationLabelAr: string;
  serverEnriched: boolean;
}

export interface PointDeepAnalysisReport {
  subject: PointAnalysisSubject;
  timestamp: string;
  telemetry: PointDeepMicroTelemetry;
  cavityAssessment: CavityInteriorMetalAssessment;
  ironAgeDiagnostic: {
    ancientIronProbabilityPct: number;
    modernIronProbabilityPct: number;
    rustHaloThicknessMmEst: string;
    keyDifferentiatorsAr: {
      factorAr: string;
      ancientIronAr: string;
      modernIronAr: string;
    }[];
  };
  gemstoneDiagnostic: {
    hostSuitabilityPct: number;
    hostEnvironmentAr: string;
    probableGemstonesAr: {
      nameAr: string;
      formula: string;
      dielectricEr: string;
      hostIndicatorAr: string;
      matchPct: number;
    }[];
    detectionRealityNoteAr: string;
  };
  ceramicBoneDiagnostic: {
    potteryLikelihoodPct: number;
    boneLikelihoodPct: number;
    potteryTrmRangeNt: string;
    potteryDielectricEr: string;
    potteryContextVerdictAr: string;
    probablePotteryTypesAr: string[];
    bonePreservationPct: number;
    bonePreservationClassAr: string;
    estimatedSoilPhLabel: string;
    phosphateEnrichmentVerdictAr: string;
    boneContextVerdictAr: string;
    comparisonMatrixAr: {
      criterionAr: string;
      potteryAr: string;
      bonesAr: string;
    }[];
    scientificRealityNoteAr: string;
  };
  materialSpectrum: MaterialSignatureScore[];
  verticalColumn: {
    labelAr: string;
    depthFromM: number;
    depthToM: number;
    colorHex: string;
    kind: 'topsoil' | 'overburden' | 'cavity_roof' | 'cavity_void' | 'floor_deposit' | 'target_core' | 'bedrock';
    noteAr: string;
  }[];
  scientificLimitsNoteAr: string;
}




