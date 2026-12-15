import { bilinearSampleDemAtLatLng, offsetMetersToLatLng } from './geodesy';
import { sampleThermalAtLatLng } from './thermalOverlay';
import { sampleMagneticAtLatLng } from './magneticOverlay';
import { computeDepthCalibrationFactor, resolveEffectiveSoilProfile, type CalibrationConfig } from './precisionSuite';
import type {
  CavityInteriorMetalAssessment,
  CavityInteriorMicroZone,
  FieldInstrumentInputs,
  GeoCoordinates,
  MagneticAnomalyData,
  MaterialClassId,
  MaterialSignatureScore,
  PointAnalysisSubject,
  PointDeepAnalysisReport,
  PointDeepMicroTelemetry,
  SiteAnalysisReport,
  SubsurfaceTarget,
  ThermalInfraredAnomalyData,
} from '../types/geo';

export const DEFAULT_FIELD_INSTRUMENT_INPUTS: FieldInstrumentInputs = {
  enabled: false,
  vlfTargetId: 58,
  phaseAngleDeg: 32,
  piDecayUs: 54,
  magDeltaNt: 8,
  multiFreqHaloShift: 'none',
  gprDielectricContrast: 'none',
};

export interface FieldSignalPreset {
  id: string;
  labelAr: string;
  subtitleAr: string;
  inputs: FieldInstrumentInputs;
}

export const FIELD_SIGNAL_PRESETS: FieldSignalPreset[] = [
  {
    id: 'gold_medium',
    labelAr: 'إشارة ذهب محتمل',
    subtitleAr: 'ID 54 · طور +28° · غير مغناطيسي',
    inputs: {
      enabled: true,
      vlfTargetId: 54,
      phaseAngleDeg: 28,
      piDecayUs: 46,
      magDeltaNt: 1,
      multiFreqHaloShift: 'none',
      gprDielectricContrast: 'moderate_cavity',
    },
  },
  {
    id: 'silver_coin_cache',
    labelAr: 'فضة عالية التوصيل',
    subtitleAr: 'ID 91 · طور +78° · τ=138µs',
    inputs: {
      enabled: true,
      vlfTargetId: 91,
      phaseAngleDeg: 78,
      piDecayUs: 138,
      magDeltaNt: 0,
      multiFreqHaloShift: 'none',
      gprDielectricContrast: 'moderate_cavity',
    },
  },
  {
    id: 'copper_vessel',
    labelAr: 'نحاس قديم / وعاء',
    subtitleAr: 'ID 83 · طور +68° · τ=104µs',
    inputs: {
      enabled: true,
      vlfTargetId: 83,
      phaseAngleDeg: 68,
      piDecayUs: 104,
      magDeltaNt: 2,
      multiFreqHaloShift: 'none',
      gprDielectricContrast: 'moderate_cavity',
    },
  },
  {
    id: 'ancient_bronze',
    labelAr: 'برونز أثري (Cu-Sn)',
    subtitleAr: 'ID 66 · طور +45° · τ=64µs',
    inputs: {
      enabled: true,
      vlfTargetId: 66,
      phaseAngleDeg: 45,
      piDecayUs: 64,
      magDeltaNt: 5,
      multiFreqHaloShift: 'none',
      gprDielectricContrast: 'moderate_cavity',
    },
  },
  {
    id: 'ancient_oxidized_iron',
    labelAr: 'حديد قديم متأكسد (أثري)',
    subtitleAr: 'ID 32 · هالة صدأ واسعة · +65 nT',
    inputs: {
      enabled: true,
      vlfTargetId: 32,
      phaseAngleDeg: -28,
      piDecayUs: 72,
      magDeltaNt: 65,
      multiFreqHaloShift: 'wide_oxidized_halo',
      gprDielectricContrast: 'none',
    },
  },
  {
    id: 'modern_steel_scrap',
    labelAr: 'حديد حديث / خردة صناعية',
    subtitleAr: 'ID 12 · إشارة حادة ضيقة · +220 nT',
    inputs: {
      enabled: true,
      vlfTargetId: 12,
      phaseAngleDeg: -72,
      piDecayUs: 24,
      magDeltaNt: 220,
      multiFreqHaloShift: 'narrow_sharp',
      gprDielectricContrast: 'none',
    },
  },
  {
    id: 'gemstone_geode',
    labelAr: 'جيب أحجار كريمة / كوارتز',
    subtitleAr: 'عازل (0 EM) · تباين GPR بلوري عالٍ',
    inputs: {
      enabled: true,
      vlfTargetId: 0,
      phaseAngleDeg: 0,
      piDecayUs: 8,
      magDeltaNt: 0,
      multiFreqHaloShift: 'none',
      gprDielectricContrast: 'high_crystal_pocket',
    },
  },
  {
    id: 'fired_pottery_jar',
    labelAr: 'فخار محروق / جرة أثرية',
    subtitleAr: 'عازل (0 EM) · TRM +9 nT · صدى GPR مجوّف',
    inputs: {
      enabled: true,
      vlfTargetId: 0,
      phaseAngleDeg: 0,
      piDecayUs: 8,
      magDeltaNt: 9,
      multiFreqHaloShift: 'none',
      gprDielectricContrast: 'moderate_cavity',
    },
  },
  {
    id: 'ancient_bones_burial',
    labelAr: 'عظام ورفات داخل مدفن',
    subtitleAr: '0 EM · 0 nT (ديامغناطيسي) · تباين GPR/فراغ',
    inputs: {
      enabled: true,
      vlfTargetId: 0,
      phaseAngleDeg: 0,
      piDecayUs: 8,
      magDeltaNt: 0,
      multiFreqHaloShift: 'none',
      gprDielectricContrast: 'moderate_cavity',
    },
  },
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function deterministicUnit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function gaussianScore(value: number, mean: number, sigma: number): number {
  const z = (value - mean) / Math.max(0.001, sigma);
  return Math.exp(-0.5 * z * z);
}

/**
 * Helper to build a clean PointAnalysisSubject from any SubsurfaceTarget.
 */
export function buildSubjectFromTarget(
  target: SubsurfaceTarget,
  center: GeoCoordinates,
  radiusMeters: number
): PointAnalysisSubject {
  const coord: GeoCoordinates =
    typeof target.lat === 'number' &&
    typeof target.lng === 'number' &&
    Number.isFinite(target.lat) &&
    Number.isFinite(target.lng)
      ? { lat: target.lat, lng: target.lng }
      : offsetMetersToLatLng(center, target.offsetX * radiusMeters, target.offsetZ * radiusMeters);

  return {
    id: target.id,
    label: target.label,
    sourceKind: 'subsurface_target',
    coordinates: coord,
    depthMeters: target.depthMeters,
    radiusMeters: target.radiusMeters,
    heightMeters: target.heightMeters,
    targetType: target.type,
    shapeKind: target.shapeKind,
    confidencePct: target.confidencePct,
    materialOrSignature: target.materialOrSignature,
    description: target.description,
    rawTarget: target,
  };
}

/**
 * Evaluates whether a subject represents a burial chamber, tomb, vault, shaft, or cavity.
 */
export function isSubjectTombOrCavity(subject: PointAnalysisSubject): boolean {
  if (subject.sourceKind === 'thermal_void') return true;
  if (subject.targetType === 'void' || subject.targetType === 'archaeological') return true;
  if (
    subject.shapeKind === 'shaft_grave' ||
    subject.shapeKind === 'vault_chamber' ||
    subject.shapeKind === 'tunnel_corridor' ||
    subject.shapeKind === 'bunker_shelter'
  ) {
    return true;
  }
  const text = `${subject.label} ${subject.materialOrSignature ?? ''} ${subject.description ?? ''}`.toLowerCase();
  return /مدفن|مقبر|قبر|فراغ|تجويف|غرف|سرداب|نفق|كهف|بئر|قوس|قبو|tomb|grave|void|chamber|vault|tunnel|cavity/i.test(
    text
  );
}

export interface ServerMicroTelemetryPayload {
  microElevationM?: number;
  microReliefM?: number;
  microSlopeDeg?: number;
  microSubsidenceCm?: number;
  surfaceMoisturePct?: number;
  deepMoisturePct?: number;
  hostLithologyAr?: string;
  locationLabelAr?: string;
}

/**
 * Computes the complete localized single-point deep analysis report, combining:
 * 1) Real site DEM / micro-DEM, soil moisture, Thermal TIR, Magnetic RTP/1VD/|AS|, calibration
 * 2) Tomb/Cavity interior shielding & residual micro-metallic screening
 * 3) 7-Class Material Discrimination Spectrum (Gold, Silver, Copper, Bronze, Ancient Iron, Modern Iron, Gemstones)
 * 4) Live Field Instrument (VLF / PI / Magnetometer / GPR) fusion recalculation
 */
export function buildPointDeepAnalysis(params: {
  subject: PointAnalysisSubject;
  report: SiteAnalysisReport | null;
  thermalData: ThermalInfraredAnomalyData | null;
  magneticData: MagneticAnomalyData | null;
  calibration?: CalibrationConfig;
  fieldInputs: FieldInstrumentInputs;
  serverMicro?: ServerMicroTelemetryPayload | null;
}): PointDeepAnalysisReport {
  const { subject, report, thermalData, magneticData, calibration, fieldInputs, serverMicro } = params;
  const coord = subject.coordinates;

  const soilProfile = calibration
    ? resolveEffectiveSoilProfile(calibration, report)
    : null;
  const depthFactor = calibration ? computeDepthCalibrationFactor(calibration, report) : 1;
  const effectiveDepthM = Number(clamp(subject.depthMeters * depthFactor, 0.4, 120).toFixed(1));

  // Sample real local elevation & micro-subsidence from DEM or server micro-DEM
  let microElevationM = serverMicro?.microElevationM ?? report?.dem.centerElevation ?? 600;
  let microReliefM = serverMicro?.microReliefM ?? Math.min(4.2, (report?.dem.reliefMeters ?? 6) * 0.25);
  let microSlopeDeg = serverMicro?.microSlopeDeg ?? report?.dem.averageSlopeDeg ?? 3.5;
  let microSubsidenceCm = serverMicro?.microSubsidenceCm ?? 0;

  if (report?.dem && report.dem.points.length >= 9 && serverMicro?.microElevationM === undefined) {
    const cElev = bilinearSampleDemAtLatLng(report.dem, coord.lat, coord.lng, report.coordinates);
    const nElev = bilinearSampleDemAtLatLng(
      report.dem,
      offsetMetersToLatLng(coord, 0, 12).lat,
      coord.lng,
      report.coordinates
    );
    const sElev = bilinearSampleDemAtLatLng(
      report.dem,
      offsetMetersToLatLng(coord, 0, -12).lat,
      coord.lng,
      report.coordinates
    );
    const eElev = bilinearSampleDemAtLatLng(
      report.dem,
      coord.lat,
      offsetMetersToLatLng(coord, 12, 0).lng,
      report.coordinates
    );
    const wElev = bilinearSampleDemAtLatLng(
      report.dem,
      coord.lat,
      offsetMetersToLatLng(coord, -12, 0).lng,
      report.coordinates
    );
    const rimAvg = (nElev + sElev + eElev + wElev) / 4;
    microElevationM = Number(cElev.toFixed(1));
    microSubsidenceCm = Number(((rimAvg - cElev) * 100).toFixed(1));
    microReliefM = Number(
      (Math.max(cElev, nElev, sElev, eElev, wElev) - Math.min(cElev, nElev, sElev, eElev, wElev)).toFixed(2)
    );
    const dzDx = (eElev - wElev) / 24;
    const dzDy = (nElev - sElev) / 24;
    microSlopeDeg = Number(((Math.atan(Math.hypot(dzDx, dzDy)) * 180) / Math.PI).toFixed(1));
  }

  const surfaceMoisturePct = Number(
    (serverMicro?.surfaceMoisturePct ?? report?.moisture.surfaceMoisturePct ?? 16).toFixed(1)
  );
  const deepMoisturePct = Number(
    (serverMicro?.deepMoisturePct ?? report?.moisture.deepMoisturePct ?? 21).toFixed(1)
  );

  // Sample real thermal & magnetic grids at this exact coordinate
  const tSample = thermalData ? sampleThermalAtLatLng(thermalData, coord.lat, coord.lng) : null;
  const mSample = magneticData ? sampleMagneticAtLatLng(magneticData, coord.lat, coord.lng) : null;

  const localThermalInversionC = tSample ? Number(tSample.inversionContrastC.toFixed(2)) : null;
  const localMagneticRtpNt = mSample ? Number(mSample.rtpAnomalyNt.toFixed(1)) : null;
  const localAnalyticSignalNtM = mSample ? Number(mSample.analyticSignalNtM.toFixed(2)) : null;
  const localVerticalGradientNtM = mSample ? Number(mSample.verticalGradientNtM.toFixed(2)) : null;

  const hostLithologyAr =
    serverMicro?.hostLithologyAr ??
    soilProfile?.labelAr ??
    report?.minerals.dominantLithology ??
    'صخور جيرية وطمي رسوبي';
  const lithLower = `${hostLithologyAr} ${report?.geologicalProvince ?? ''}`.toLowerCase();

  const isBasaltHost = /بازلت|خفان|بركاني|حرة|سكوريا|basalt|volcanic/i.test(lithLower);
  const isLimestoneHost = /جيري|كلسي|كربونات|دولوميت|كارست|limestone|carbonate/i.test(lithLower);
  const isShieldHydrothermal = /درع|جرانيت|كوارتز|متحول|شيست|أفيوليت|ناري|shield|granite|quartz|hydrothermal/i.test(
    lithLower
  );
  const isSandstoneAlluvial = /رملي|غريني|وادي|طمي|alluvial|sandstone/i.test(lithLower);

  // Topp's dielectric model + lithology baseline
  const moistureFrac = clamp(deepMoisturePct / 100, 0.02, 0.48);
  const baseRockEr = isBasaltHost ? 8.2 : isLimestoneHost ? 6.8 : isSandstoneAlluvial ? 5.2 : 6.4;
  const dielectricEpsilonR = Number(
    clamp(
      baseRockEr * 0.65 + 3.03 + 9.3 * moistureFrac + 146 * moistureFrac * moistureFrac - 76.7 * Math.pow(moistureFrac, 3),
      3.8,
      28
    ).toFixed(1)
  );

  // Electromagnetic skin depth at 15 kHz VLF & 400 MHz GPR practical penetration
  const soilCondSm = clamp(0.004 + moistureFrac * 0.09 + (isBasaltHost ? 0.018 : 0.005), 0.004, 0.12);
  const emSkinDepthM = Number(clamp(503 / Math.sqrt(15000 * soilCondSm) * 0.14, 1.4, 9.5).toFixed(1));
  const gprMaxDepthM = Number(
    clamp((6.8 - moistureFrac * 9.5 - (isBasaltHost ? 1.4 : 0)), 1.5, 8.5).toFixed(1)
  );

  const telemetry: PointDeepMicroTelemetry = {
    microElevationM,
    microReliefM,
    microSlopeDeg,
    microSubsidenceCm,
    surfaceMoisturePct,
    deepMoisturePct,
    dielectricEpsilonR,
    emSkinDepthM,
    gprMaxDepthM,
    localThermalInversionC,
    localMagneticRtpNt,
    localAnalyticSignalNtM,
    localVerticalGradientNtM,
    hostLithologyAr,
    locationLabelAr: serverMicro?.locationLabelAr ?? report?.locationName ?? 'الموقع المحدد',
    serverEnriched: Boolean(serverMicro),
  };

  // ---------------------------------------------------------------------------
  // 2. CAVITY / TOMB INTERIOR METALLIC SCREENING
  // ---------------------------------------------------------------------------
  const isCavityOrTomb = isSubjectTombOrCavity(subject);
  const seed = `${coord.lat.toFixed(5)}_${coord.lng.toFixed(5)}_${subject.id}`;
  const u1 = deterministicUnit(`${seed}_z1`);
  const u2 = deterministicUnit(`${seed}_z2`);
  const u3 = deterministicUnit(`${seed}_z3`);

  const chamberHeightM = Number(
    clamp(subject.heightMeters ?? (isCavityOrTomb ? 2.2 : 1.4), 0.8, 5.5).toFixed(1)
  );
  const roofDepthM = Number(Math.max(0.8, effectiveDepthM - chamberHeightM * 0.55).toFixed(1));
  const floorDepthM = Number((roofDepthM + chamberHeightM).toFixed(1));

  // Physical attenuation budget (explains why a satellite sees a tomb void without seeing small metal inside)
  const overburdenAttenuationDb = Number(
    clamp(roofDepthM * (2.6 + moistureFrac * 8.5 + (isBasaltHost ? 2.4 : 0.6)), 4.5, 48).toFixed(1)
  );
  const airGapShieldingPct = isCavityOrTomb
    ? Math.round(clamp(54 + chamberHeightM * 11 + roofDepthM * 3.5, 58, 94))
    : Math.round(clamp(22 + effectiveDepthM * 4.5, 22, 82));

  const satelliteMinDetectableMassKg = Math.round(
    clamp(18 + Math.pow(floorDepthM, 1.75) * 4.2 + (isBasaltHost ? 35 : 0), 22, 340)
  );

  // Check residual subtle indicators inside the cavity
  const absRtp = Math.abs(localMagneticRtpNt ?? 0);
  const abs1Vd = Math.abs(localVerticalGradientNtM ?? 0);
  const absAs = localAnalyticSignalNtM ?? 0;
  const thermalInv = localThermalInversionC ?? 0;

  const hasSubtleMagResidual = absRtp >= 9 || abs1Vd >= 0.45 || absAs >= 0.55;
  const hasStrongThermalCavity = Math.abs(thermalInv) >= 1.8;

  let interiorMetalLikelihoodPct = isCavityOrTomb ? 36 : 48;
  if (subject.targetType === 'metallic' || subject.sourceKind === 'magnetic_ore') {
    interiorMetalLikelihoodPct = 76;
  }
  if (hasSubtleMagResidual) interiorMetalLikelihoodPct += 18;
  if (hasStrongThermalCavity && isCavityOrTomb) interiorMetalLikelihoodPct += 7;
  if (subject.targetType === 'archaeological') interiorMetalLikelihoodPct += 11;
  if (isLimestoneHost && isCavityOrTomb) interiorMetalLikelihoodPct += 6; // cleaner signal-to-noise vs basalt
  if (isBasaltHost) interiorMetalLikelihoodPct -= 8;
  if (fieldInputs.enabled) {
    if (fieldInputs.vlfTargetId >= 38 || Math.abs(fieldInputs.magDeltaNt) >= 15) {
      interiorMetalLikelihoodPct += 24;
    } else if (fieldInputs.gprDielectricContrast === 'high_crystal_pocket') {
      interiorMetalLikelihoodPct += 12;
    }
  }
  interiorMetalLikelihoodPct = Math.round(clamp(interiorMetalLikelihoodPct + (u1 - 0.5) * 10, 14, 92));

  const disturbanceScore = Math.round(
    clamp(
      (microSubsidenceCm > 28 ? 55 : 22) +
        (surfaceMoisturePct > deepMoisturePct + 6 ? 16 : 0) +
        u2 * 24,
      12,
      86
    )
  );

  const disturbanceRiskAr =
    disturbanceScore >= 62
      ? 'احتمال اضطراب أو فتح/نبش قديم في سقف الفراغ — يُنصح بفحص العتبة والزوايا قبل الجزم'
      : disturbanceScore >= 38
        ? 'استقرار متوسط مع ترسّبات ردم جزئية — احتمال بقاء مقتنيات جانبية وارد'
        : 'سقف مستقر وطبقة ردم متجانسة مرجّحاً (احتمال سلامة الفراغ من النبش الحديث مرتفع)';

  const chamberStructureAr =
    subject.shapeKind === 'shaft_grave'
      ? 'بئر دفن عمودي يؤدي إلى لحد جانبي مغلق'
      : subject.shapeKind === 'tunnel_corridor'
        ? 'سرداب أو ممر تحت سطحي ممتد'
        : subject.shapeKind === 'vault_chamber'
          ? 'غرفة دفن مقبّبة / فراغ صخري منتظم'
          : isCavityOrTomb
            ? 'فراغ أو حجرة دفن تحت سطحية مرصودة حرارياً/طبوغرافياً'
            : 'شذوذ موضعي مركّز داخل الطبقة الصخرية';

  const whyWideScanMissedMetalAr = isCavityOrTomb
    ? `في المسح الفضائي العام، يظهر المدفن بوضوح كـ«فراغ هوائي» بسبب تباين القصور الحراري (ATI) والانخساف الميكروي، بينما تُحجَب الأجسام المعدنية الصغيرة داخله (عملات، حُلي، أوانٍ برونزية أو حديدية) بفعل سماكة الغطاء الصخري (${roofDepthM} م، توهين ${overburdenAttenuationDb} dB) وفجوة الهواء العازلة (${airGapShieldingPct}% حجب)، إضافةً إلى أن الحد الفيزيائي الأدنى لرصد معدن من مدار القمر الصناعي عند عمق ${floorDepthM} م يتجاوز ~${satelliteMinDetectableMassKg} كغ من الحديد الصلب؛ لذلك فإن غياب علامة «معدن» في الخريطة العامة لا يعني خلوّ المدفن، بل يتطلب فحص الشذوذ الميكروي في أرضية الحجرة وزواياها ميدانياً.`
    : `تُظهر هذه النقطة شذوذاً موضعياً عند عمق تقديري ${effectiveDepthM} م داخل ${hostLithologyAr}. تزداد دقة فصل المعدن عن خلفية الصخر عند تطبيق المعايرة الموضعية ومطابقة التدرج المغناطيسي (1VD) مع قياس أرضي متعدد التردد.`;

  const cavityVerdictAr = !isCavityOrTomb
    ? interiorMetalLikelihoodPct >= 62
      ? 'نقطة ذات مؤشر معدني/مادي مركّز وتستحق تحققاً ميدانياً بالتمييز الطوري'
      : 'شذوذ جيولوجي/موضعي معتدل يتطلب فحصاً ميدانياً لتأكيد طبيعته'
    : interiorMetalLikelihoodPct >= 60
      ? 'فراغ مدفني مرجّح مع مؤشرات تباين معدني ثانوية في نطاق الأرضية (يستحق فحصاً أرضياً فورياً)'
      : interiorMetalLikelihoodPct >= 38
        ? 'مدفن/فراغ واضح حرارياً — المعادن المحتملة داخله تقع تحت عتبة دقة القمر الصناعي وتحتاج كاشفاً أرضياً'
        : 'فراغ هوائي واضح دون توقيع مغناطيسي حديدي كبير (إما فارغ أو يحتوي مقتنيات غير حديدية دقيقة كالذهب/الفضة/الأحجار)';

  const microZones: CavityInteriorMicroZone[] = isCavityOrTomb
    ? [
        {
          id: 'floor-center',
          zoneNameAr: 'أرضية الحجرة الجنائزية (نطاق اللحد الرئيسي)',
          relativeDepthM: floorDepthM,
          horizontalOffsetLabelAr: 'مركز الفراغ ±0.8 م',
          residualMetalLikelihoodPct: Math.round(clamp(interiorMetalLikelihoodPct + 8, 18, 94)),
          dominantSignalNoteAr: hasSubtleMagResidual
            ? `تدرج مغناطيسي متبقٍ (${localVerticalGradientNtM ?? 0.5} nT/m) مع تباين كثافة أسفل الفراغ`
            : 'أعلى منطقة ترسّب للمقتنيات الجنائزية — محجوبة هوائياً عن المسح المداري العام',
          probableContentsAr: 'مقتنيات معدنية شخصية (برونز/ذهب/فضة/خواتم وأحجار كريمة) أو أسلحة حديدية قديمة',
        },
        {
          id: 'side-niche',
          zoneNameAr: 'الكوّة الجدارية / الزاوية الشرقية للحجرة',
          relativeDepthM: Number((roofDepthM + chamberHeightM * 0.68).toFixed(1)),
          horizontalOffsetLabelAr: `شرق–شمال شرق ~${(Math.max(1.2, subject.radiusMeters * 0.45)).toFixed(1)} م`,
          residualMetalLikelihoodPct: Math.round(clamp(interiorMetalLikelihoodPct - 4 + (u2 - 0.4) * 14, 15, 88)),
          dominantSignalNoteAr:
            Math.abs(thermalInv) >= 1.5
              ? `تباين حراري محيطي ΔT ${thermalInv}°C يرجّح وجود كوّة أو خزانة جانبية`
              : 'امتداد جداري صخري منخفض الرطوبة مناسب لحفظ الأواني المعدنية والزجاجية',
          probableContentsAr: 'أوانٍ برونزية/نحاسية، قوارير، حُلي مرصّعة بأحجار كريمة (عقيق/فيروز/جمشت)',
        },
        {
          id: 'entrance-seal',
          zoneNameAr: 'عتبة المدخل وحجر الإغلاق',
          relativeDepthM: Number((roofDepthM + 0.4).toFixed(1)),
          horizontalOffsetLabelAr: `حافة الفراغ ~${(Math.max(1.5, subject.radiusMeters * 0.72)).toFixed(1)} م`,
          residualMetalLikelihoodPct: Math.round(clamp(interiorMetalLikelihoodPct - 12 + u3 * 18, 14, 82)),
          dominantSignalNoteAr: 'منطقة تجمع مسامير/أقفال حديدية متأكسدة أو قطع معدنية ساقطة أثناء الإغلاق',
          probableContentsAr: 'حديد قديم متأكسد (أقفال، مشابك، مسامير) أو عملات نذرية عند العتبة',
        },
      ]
    : [
        {
          id: 'core-anomaly',
          zoneNameAr: 'نواة الشذوذ المركزية',
          relativeDepthM: effectiveDepthM,
          horizontalOffsetLabelAr: 'المركز ±0.5 م',
          residualMetalLikelihoodPct: interiorMetalLikelihoodPct,
          dominantSignalNoteAr: hasSubtleMagResidual
            ? `ذروة إشارة RTP ${localMagneticRtpNt ?? 0} nT وإشارة تحليلية ${localAnalyticSignalNtM ?? 0} nT/m`
            : 'تباين طيفي/طبوغرافي موضعي متمركز عند الإحداثية',
          probableContentsAr: 'كتلة معدنية مركّزة أو عرق تمعدن/جيب بلوري ضمن الصخر المضيف',
        },
        {
          id: 'halo-zone',
          zoneNameAr: 'هالة التشتت والأكسدة المحيطة',
          relativeDepthM: Number(Math.max(0.5, effectiveDepthM - 0.6).toFixed(1)),
          horizontalOffsetLabelAr: `نصف قطر ${(Math.max(1.0, subject.radiusMeters * 0.6)).toFixed(1)} م`,
          residualMetalLikelihoodPct: Math.round(clamp(interiorMetalLikelihoodPct * 0.74, 12, 80)),
          dominantSignalNoteAr: 'نطاق انتشار أكاسيد الحديد/النحاس في التربة المحيطة بالهدف',
          probableContentsAr: 'هالة صدأ حديد قديم أو تلطّخ أخضر لأملاح النحاس/البرونز',
        },
      ];

  const recommendedFieldSequence = isCavityOrTomb
    ? [
        {
          step: 1,
          instrumentAr: 'رادار اختراق الأرض GPR (هوائي 400–270 MHz)',
          settingAr: `مسح شبكي متعامد بخطوط كل 0.5 م (عمق متوقع ${gprMaxDepthM} م)`,
          goalAr: 'تأكيد حدود سقف وجدران المدفن بدقة سنتيمترية ورصد الجيوب البلورية غير المعدنية',
        },
        {
          step: 2,
          instrumentAr: 'ماغنتوميتر تفاضلي (Gradiometer) ثنائي الحساس',
          settingAr: 'قياس التدرج الرأسي ∂B/∂z فوق مركز الحجرة والزوايا',
          goalAr: 'فصل الحديد القديم المتأكسد والحديد الحديث واستبعاد الخلفية البازلتية',
        },
        {
          step: 3,
          instrumentAr: 'كاشف حث نبضي (PI) بملف كبير + VLF متعدد التردد',
          settingAr: 'موازنة أرضية يدوية + قياس زمن التلاشي τ وزاوية الطور عبر ترددين (5 kHz و 20 kHz)',
          goalAr: 'التمييز الفعلي داخل المدفن بين الذهب والفضة والنحاس والبرونز والحديد المتأكسد',
        },
      ]
    : [
        {
          step: 1,
          instrumentAr: 'كاشف VLF متعدد التردد (Multi-Frequency Simultaneous)',
          settingAr: 'مقارنة رقم Target ID وثبات زاوية الطور بين 4 kHz و 20 kHz',
          goalAr: 'عزل المعادن النفيسة وغير الحديدية (ذهب/فضة/نحاس/برونز) عن الحديد المتأكسد',
        },
        {
          step: 2,
          instrumentAr: 'ماغنتوميتر / قارئ قابلية مغناطيسية',
          settingAr: 'مسح نقطة المركز وأربع نقاط حولها على مسافة 1.5 م',
          goalAr: 'التمييز القاطع بين الحديد الحديث (ذروة ضيقة حادة) والحديد القديم (هالة صدأ عريضة)',
        },
        {
          step: 3,
          instrumentAr: 'رادار GPR عالي التردد + مطياف رامان/فحص بصري عند العينة',
          settingAr: 'تتبع انعكاسات العزل الكهربائي (εr) في الشقوق وعروق الكوارتز',
          goalAr: 'رصد الجيوب غير المعدنية المحتملة للأحجار الكريمة والبلورات',
        },
      ];

  const cavityAssessment: CavityInteriorMetalAssessment = {
    isCavityOrTomb,
    chamberStructureAr,
    whyWideScanMissedMetalAr,
    overburdenAttenuationDb,
    airGapShieldingPct,
    satelliteMinDetectableMassKg,
    interiorMetalLikelihoodPct,
    cavityVerdictAr,
    disturbanceRiskAr,
    microZones,
    recommendedFieldSequence,
  };

  // ---------------------------------------------------------------------------
  // 3. 7-CLASS MATERIAL DISCRIMINATION ENGINE
  //    (Gold, Silver, Copper, Bronze, Ancient Iron, Modern Iron, Gemstones)
  // ---------------------------------------------------------------------------
  const isHistoricEraSite =
    Boolean(report?.historical.romanArchive || report?.historical.ottomanArchive) ||
    subject.targetType === 'archaeological';
  const isShallow = effectiveDepthM <= 1.6;
  const isDeepAncient = effectiveDepthM >= 2.2;

  // Satellite / geological / contextual priors (honest contextual weights before ground EM reading)
  const satPriors: Record<MaterialClassId, number> = {
    gold: clamp(
      (isCavityOrTomb ? 44 : 30) +
        (isShieldHydrothermal ? 24 : 4) +
        (isHistoricEraSite ? 12 : 0) +
        (absRtp < 18 ? 10 : -12) +
        (subject.targetType === 'mineral_vein' ? 16 : 0) +
        (u1 - 0.5) * 10,
      12,
      82
    ),
    silver: clamp(
      (isCavityOrTomb ? 42 : 24) +
        (isHistoricEraSite ? 16 : 0) +
        (isLimestoneHost ? 10 : 0) +
        (absRtp < 15 ? 9 : -10) +
        (u2 - 0.5) * 10,
      10,
      78
    ),
    copper: clamp(
      (isCavityOrTomb ? 46 : 34) +
        (isShieldHydrothermal || isSandstoneAlluvial ? 14 : 4) +
        (isHistoricEraSite ? 10 : 0) +
        (absRtp < 25 ? 6 : -8) +
        (u3 - 0.5) * 10,
      14,
      80
    ),
    bronze: clamp(
      (isCavityOrTomb ? 58 : 32) +
        (isHistoricEraSite ? 18 : 2) +
        (isDeepAncient ? 8 : -4) +
        (absRtp < 28 ? 6 : -8) +
        (u1 - 0.5) * 8,
      16,
      84
    ),
    ancient_iron: clamp(
      (isCavityOrTomb ? 54 : 44) +
        (absRtp >= 18 ? 22 : absRtp >= 8 ? 10 : -8) +
        (isDeepAncient ? 14 : -4) +
        (isHistoricEraSite ? 10 : 0) +
        (isBasaltHost ? -6 : 4),
      14,
      88
    ),
    modern_iron: clamp(
      (isShallow ? 56 : 22) +
        (absRtp >= 40 ? 24 : absRtp >= 18 ? 10 : -10) +
        (abs1Vd >= 1.2 ? 16 : 0) +
        (isCavityOrTomb && isDeepAncient ? -18 : 4),
      8,
      88
    ),
    gemstones: clamp(
      (isShieldHydrothermal ? 56 : isBasaltHost ? 46 : isSandstoneAlluvial ? 38 : 28) +
        (isCavityOrTomb ? 16 : 0) + // funerary inlays (carnelian, turquoise, amethyst, lapis)
        (absRtp < 10 ? 8 : -10) +
        (subject.targetType === 'non_metallic' || subject.targetType === 'mineral_vein' ? 14 : 0),
      12,
      82
    ),
    fired_pottery: clamp(
      (isCavityOrTomb ? 64 : subject.targetType === 'archaeological' ? 68 : 32) +
        (isHistoricEraSite ? 14 : 0) +
        (absRtp >= 2 && absRtp <= 22 ? 12 : absRtp > 45 ? -14 : 2) +
        (subject.shapeKind === 'shaft_grave' || subject.shapeKind === 'building_foundation' ? 8 : 0) +
        (u2 - 0.5) * 8,
      14,
      89
    ),
    ancient_bones: clamp(
      (subject.shapeKind === 'shaft_grave' ? 76 : isCavityOrTomb ? 62 : subject.targetType === 'archaeological' ? 38 : 14) +
        (isLimestoneHost ? 14 : isBasaltHost ? -6 : 2) +
        (deepMoisturePct <= 24 ? 8 : -10) +
        (absRtp < 12 ? 6 : -14) +
        (u3 - 0.5) * 8,
      8,
      88
    ),
  };

  // Optional Field Instrument Matching (VLF Target ID + Phase + PI Decay + Magnetometer + Halo + GPR)
  const computeFieldMatch = (id: MaterialClassId): number | null => {
    if (!fieldInputs.enabled) return null;
    const {
      vlfTargetId: vid,
      phaseAngleDeg: phase,
      piDecayUs: tau,
      magDeltaNt: mag,
      multiFreqHaloShift: halo,
      gprDielectricContrast: gpr,
    } = fieldInputs;
    const absMag = Math.abs(mag);

    switch (id) {
      case 'gold': {
        // Gold: VLF ID 42..68 (size-dependent), positive phase +12..+55°, PI decay 18..95µs, ZERO magnetic pull
        const sId = gaussianScore(vid, 55, 13);
        const sPhase = gaussianScore(phase, 30, 22);
        const sPi = gaussianScore(tau, 50, 32);
        const sMag = absMag <= 4 ? 1.0 : absMag <= 15 ? 0.55 : 0.08;
        const sHalo = halo === 'none' ? 1.0 : halo === 'wide_oxidized_halo' ? 0.25 : 0.1;
        const zeroPenalty = vid === 0 ? 0.05 : 1;
        return Math.round(clamp((sId * 0.34 + sPhase * 0.22 + sPi * 0.18 + sMag * 0.18 + sHalo * 0.08) * 100 * zeroPenalty, 2, 98));
      }
      case 'silver': {
        // Silver: Highest conductivity (63 MS/m), VLF ID 84..98, phase +65..+88°, long PI decay 85..190µs, ZERO magnetic pull
        const sId = gaussianScore(vid, 91, 8);
        const sPhase = gaussianScore(phase, 76, 14);
        const sPi = gaussianScore(tau, 135, 42);
        const sMag = absMag <= 4 ? 1.0 : absMag <= 14 ? 0.5 : 0.06;
        const sHalo = halo === 'none' ? 1.0 : 0.18;
        const zeroPenalty = vid === 0 ? 0.04 : 1;
        return Math.round(clamp((sId * 0.38 + sPhase * 0.22 + sPi * 0.18 + sMag * 0.14 + sHalo * 0.08) * 100 * zeroPenalty, 2, 98));
      }
      case 'copper': {
        // Copper: Very high conductivity (59.6 MS/m), VLF ID 76..89, phase +55..+78°, PI decay 65..140µs, ZERO/tiny mag
        const sId = gaussianScore(vid, 82, 8.5);
        const sPhase = gaussianScore(phase, 66, 15);
        const sPi = gaussianScore(tau, 100, 35);
        const sMag = absMag <= 6 ? 1.0 : absMag <= 18 ? 0.55 : 0.1;
        const sHalo = halo === 'none' ? 1.0 : 0.25;
        const zeroPenalty = vid === 0 ? 0.04 : 1;
        return Math.round(clamp((sId * 0.38 + sPhase * 0.22 + sPi * 0.18 + sMag * 0.14 + sHalo * 0.08) * 100 * zeroPenalty, 2, 98));
      }
      case 'bronze': {
        // Ancient Bronze (Cu-Sn): Medium-high conductivity, VLF ID 58..76, phase +34..+58°, PI decay 38..90µs, low/trace mag
        const sId = gaussianScore(vid, 67, 10);
        const sPhase = gaussianScore(phase, 45, 16);
        const sPi = gaussianScore(tau, 64, 28);
        const sMag = absMag <= 12 ? 0.96 : absMag <= 28 ? 0.55 : 0.15;
        const sHalo = halo === 'none' ? 0.95 : halo === 'wide_oxidized_halo' ? 0.45 : 0.15;
        const zeroPenalty = vid === 0 ? 0.04 : 1;
        return Math.round(clamp((sId * 0.36 + sPhase * 0.24 + sPi * 0.18 + sMag * 0.14 + sHalo * 0.08) * 100 * zeroPenalty, 2, 98));
      }
      case 'ancient_iron': {
        // Ancient Oxidized Iron: Ferritic + thick magnetite/hematite rust halo -> VLF ID 22..44 (jumpy), negative/drifting phase -45..+5°, wider PI decay 45..120µs, moderate-high mag 25..160 nT, WIDE OXIDIZED HALO
        const sId = gaussianScore(vid, 32, 13);
        const sPhase = gaussianScore(phase, -25, 28);
        const sPi = gaussianScore(tau, 74, 34);
        const sMag = absMag >= 20 ? gaussianScore(absMag, 75, 65) : 0.12;
        const sHalo = halo === 'wide_oxidized_halo' ? 1.0 : halo === 'narrow_sharp' ? 0.32 : 0.15;
        const zeroPenalty = vid === 0 && absMag < 10 ? 0.05 : 1;
        return Math.round(clamp((sId * 0.24 + sPhase * 0.18 + sPi * 0.16 + sMag * 0.22 + sHalo * 0.2) * 100 * zeroPenalty, 2, 98));
      }
      case 'modern_iron': {
        // Modern Steel / Fresh Iron: Sharp ferrous ID 2..22, steep negative phase -85..-45°, short/medium PI decay 12..48µs, VERY HIGH sharp mag >100 nT, NARROW SHARP HALO
        const sId = gaussianScore(vid, 11, 11);
        const sPhase = gaussianScore(phase, -70, 22);
        const sPi = gaussianScore(tau, 26, 22);
        const sMag = absMag >= 60 ? clamp(0.65 + (absMag - 60) / 300, 0.65, 1) : absMag >= 25 ? 0.45 : 0.06;
        const sHalo = halo === 'narrow_sharp' ? 1.0 : halo === 'wide_oxidized_halo' ? 0.28 : 0.12;
        const zeroPenalty = vid === 0 && absMag < 10 ? 0.05 : 1;
        return Math.round(clamp((sId * 0.26 + sPhase * 0.2 + sPi * 0.14 + sMag * 0.22 + sHalo * 0.18) * 100 * zeroPenalty, 2, 98));
      }
      case 'gemstones': {
        // Gemstones: Insulator! Zero EM eddy current (VLF ID ~0, minimal PI decay), zero magnetic pull, HIGH GPR dielectric crystal contrast!
        const sZeroEm = vid <= 6 ? 1.0 : vid <= 18 ? 0.35 : 0.05;
        const sLowPi = tau <= 16 ? 1.0 : tau <= 30 ? 0.45 : 0.08;
        const sMag = absMag <= 5 ? 1.0 : 0.12;
        const sGpr = gpr === 'high_crystal_pocket' ? 1.0 : gpr === 'moderate_cavity' ? 0.58 : 0.14;
        return Math.round(clamp((sZeroEm * 0.34 + sLowPi * 0.22 + sMag * 0.14 + sGpr * 0.3) * 100, 3, 96));
      }
      case 'fired_pottery': {
        // Fired Pottery / Kiln Clay: Non-conductive (VLF ~0, PI <= 16µs), subtle Thermoremanent Magnetism (TRM +2..+22 nT), crisp GPR cavity/vessel echo!
        const sZeroEm = vid <= 6 ? 1.0 : vid <= 16 ? 0.3 : 0.05;
        const sLowPi = tau <= 16 ? 1.0 : tau <= 28 ? 0.4 : 0.08;
        const sTrm = absMag >= 2 && absMag <= 24 ? gaussianScore(absMag, 9, 8) : absMag < 2 ? 0.45 : 0.12;
        const sGpr = gpr === 'moderate_cavity' ? 1.0 : gpr === 'high_crystal_pocket' ? 0.42 : 0.28;
        return Math.round(clamp((sZeroEm * 0.3 + sLowPi * 0.18 + sTrm * 0.28 + sGpr * 0.24) * 100, 4, 95));
      }
      case 'ancient_bones': {
        // Skeletal Bones (Calcium Hydroxyapatite): Completely non-conductive (0 EM) AND diamagnetic (0 nT), subtle GPR cavity/niche echo!
        const sZeroEm = vid <= 4 ? 1.0 : vid <= 12 ? 0.2 : 0.03;
        const sLowPi = tau <= 14 ? 1.0 : tau <= 24 ? 0.3 : 0.05;
        const sZeroMag = absMag <= 3 ? 1.0 : absMag <= 10 ? 0.4 : 0.05;
        const sGpr = gpr === 'moderate_cavity' ? 0.96 : gpr === 'none' ? 0.35 : 0.25;
        return Math.round(clamp((sZeroEm * 0.32 + sLowPi * 0.18 + sZeroMag * 0.28 + sGpr * 0.22) * 100, 3, 94));
      }
    }
  };

  const materialDefinitions: Array<{
    id: MaterialClassId;
    nameAr: string;
    shortNameAr: string;
    symbolOrFormula: string;
    categoryAr: MaterialSignatureScore['categoryAr'];
    colorHex: string;
    electricalConductivityMsM: string;
    magneticResponseAr: string;
    vlfIdRangeLabel: string;
    piDecayRangeLabel: string;
    densityGcm3: string;
    dielectricNoteAr: string;
    hostAndSpectralNoteAr: string;
    fieldDiscriminationRuleAr: string;
    probableVarietiesAr: string[];
  }> = [
    {
      id: 'gold',
      nameAr: 'الذهب (عروق حرة أو مقتنيات ذهبية)',
      shortNameAr: 'ذهب',
      symbolOrFormula: 'Au',
      categoryAr: 'معدن نفيس',
      colorHex: '#FACC15',
      electricalConductivityMsM: '45.2 MS/m',
      magneticResponseAr: 'ديامغناطيسي (لا ينجذب للمغناطيس، ΔB ≈ 0 nT)',
      vlfIdRangeLabel: '42 – 68 (يتغير حسب الوزن والشكل)',
      piDecayRangeLabel: '18 – 95 µs',
      densityGcm3: '19.32 g/cm³',
      dielectricNoteAr: 'عاكس كهرومغناطيسي ممتاز دون استجابة مغناطيسية حديدية',
      hostAndSpectralNoteAr: isCavityOrTomb
        ? 'في المدافن: حُلي، خواتم، عملات ذهبية أو رقائق دفن — لا تتأكسد ولا تترك هالة صدأ'
        : 'في الجيولوجيا: يرتبط بعروق الكوارتز وتحوّل الطين والحديد الهيدروحراري (B11/B12)',
      fieldDiscriminationRuleAr:
        'إشارة VLF متوسطة وثابتة عبر الترددات (بدون قفز حديدي)، وصفر قراءة على الماغنتوميتر؛ يُفرَّق عن الألمنيوم/القصدير الميداني بثبات زمن التلاشي PI وعمق السياق الطبقي.',
      probableVarietiesAr: ['عملات ذهبية قديمة', 'حُلي وخواتم جنائزية', 'رقائق أو سبائك', 'عروق ذهب حر'],
    },
    {
      id: 'silver',
      nameAr: 'الفضة (عملات، حُلي، أوانٍ فضية)',
      shortNameAr: 'فضة',
      symbolOrFormula: 'Ag',
      categoryAr: 'معدن نفيس',
      colorHex: '#E2E8F0',
      electricalConductivityMsM: '63.0 MS/m (الأعلى كهربائياً)',
      magneticResponseAr: 'ديامغناطيسي (ΔB ≈ 0 nT)',
      vlfIdRangeLabel: '84 – 98 (أعلى نطاق توصيل)',
      piDecayRangeLabel: '85 – 190 µs (تلاشي بطيء طويل)',
      densityGcm3: '10.49 g/cm³',
      dielectricNoteAr: 'أعلى موصلية كهربائية بين جميع المعادن — زاوية طور إيجابية قصوى (+70° إلى +88°)',
      hostAndSpectralNoteAr:
        'تتكوّن عليها طبقة كبريتيد فضة رقيقة سوداء في التربة دون هالة مغناطيسية؛ شائعة في الدفائن الرومانية والإسلامية والعثمانية.',
      fieldDiscriminationRuleAr:
        'تقفز دائماً إلى أعلى رقم VLF Target ID (فوق 85) وزمن تلاشي PI طويل جداً مقارنة بالذهب والبرونز، مع انعدام كامل للشذوذ المغناطيسي.',
      probableVarietiesAr: ['دراهم ودنانير فضية', 'أساور وحُلي فضية', 'أوانٍ وملاعق أثرية'],
    },
    {
      id: 'copper',
      nameAr: 'النحاس (أوانٍ، أدوات، خام نحاس)',
      shortNameAr: 'نحاس',
      symbolOrFormula: 'Cu',
      categoryAr: 'معدن غير حديدي',
      colorHex: '#FB923C',
      electricalConductivityMsM: '59.6 MS/m (مرتفع جداً)',
      magneticResponseAr: 'ديامغناطيسي (ΔB ≈ 0 nT)',
      vlfIdRangeLabel: '76 – 89 (مرتفع قريب من الفضة)',
      piDecayRangeLabel: '65 – 145 µs',
      densityGcm3: '8.96 g/cm³',
      dielectricNoteAr: 'موصلية قريبة من الفضة وتكوين طبقة زنجار/مالاكيت خضراء (Cu2CO3(OH)2) حول الجسم القديم',
      hostAndSpectralNoteAr:
        'أكسدة النحاس في التربة ترفع الامتصاص الطيفي قرب 0.8–0.9 µm عند التركيزات الكبيرة (مناجم أو ورش صهر قديمة).',
      fieldDiscriminationRuleAr:
        'رقم VLF ID بين 76 و88 (أقل قليلاً من الفضة النقية)، غير مغناطيسي، ويُحدث استجابة قوية وواضحة على ترددات VLF المنخفضة (4–8 kHz).',
      probableVarietiesAr: ['قدور وأوانٍ نحاسية', 'عملات نحاسية (فلوس)', 'خام مالاكيت/كالكوبيريت'],
    },
    {
      id: 'bronze',
      nameAr: 'البرونز الأثري (سبيكة نحاس + قصدير)',
      shortNameAr: 'برونز',
      symbolOrFormula: 'Cu-Sn',
      categoryAr: 'معدن غير حديدي',
      colorHex: '#D97706',
      electricalConductivityMsM: '7.5 – 15.0 MS/m (متوسط)',
      magneticResponseAr: 'غير مغناطيسي (قد يحوي شوائب حديد طفيفة < 8 nT)',
      vlfIdRangeLabel: '56 – 75 (متوسط ثابت)',
      piDecayRangeLabel: '35 – 85 µs',
      densityGcm3: '8.70 – 8.90 g/cm³',
      dielectricNoteAr: 'إضافة القصدير تخفض الموصلية بشكل حاد عن النحاس النقي، ما يميزه بوضوح في زاوية الطور (+35° إلى +56°)',
      hostAndSpectralNoteAr:
        'المعدن الأكثر حضوراً في المدافن الكلاسيكية (البرونزية والرومانية والبيزنطية): تماثيل، أباريق، أختام، مرايا، وحُلي.',
      fieldDiscriminationRuleAr:
        'يقع في المنطقة الوسطى المستقرة (ID 58–74) بين الذهب المتوسط والنحاس النقي، دون استجابة مغناطيسية حديدية، مع إشارة ناعمة متزنة في كلا الاتجاهين.',
      probableVarietiesAr: ['تماثيل وأباريق برونزية', 'مرايا ومشابك رومانية', 'رؤوس سهام وخناجر قديمة', 'عملات برونزية'],
    },
    {
      id: 'ancient_iron',
      nameAr: 'الحديد القديم المتأكسد (أثري / مطروق)',
      shortNameAr: 'حديد قديم',
      symbolOrFormula: 'Fe + Fe₃O₄ / Fe₂O₃',
      categoryAr: 'معدن حديدي',
      colorHex: '#EA580C',
      electricalConductivityMsM: '1.2 – 4.5 MS/m (متأثر بالصدأ)',
      magneticResponseAr: 'مغناطيسي حديدي مع هالة أكاسيد ماغنتيت عريضة (+25 إلى +160 nT)',
      vlfIdRangeLabel: '22 – 44 (متذبذب بين السالب والمتوسط)',
      piDecayRangeLabel: '42 – 115 µs (تلاشي ممتد بسبب الهالة)',
      densityGcm3: '5.2 – 6.8 g/cm³ (مع قشرة الأكسدة)',
      dielectricNoteAr: 'قشرة الصدأ المتراكمة لقرون تحيط المعدن بهالة شبه موصلة تُوسّع البصمة الظاهرية للجسم',
      hostAndSpectralNoteAr:
        'يمثل السيوف، المسامير، الأقفال، ومشابك التوابيت القديمة؛ غالباً ما يختلط في الكاشفات البسيطة بالمعادن غير الحديدية بسبب تأثير هالة الصدأ!',
      fieldDiscriminationRuleAr:
        'يُفرَّق عن الحديد الحديث بوجود «هالة صدأ واسعة» تجعل الإشارة تتسع مكانياً وتتغير زاوية طورها بشكل ملحوظ عند التبديل بين تردد منخفض (5 kHz) ومرتفع (20 kHz)، مع عمق طبقي أكبر.',
      probableVarietiesAr: ['مسامير وأقفال توابيت', 'أسلحة وأدوات مطروقة قديمة', 'حلقات ومشابك حديدية متأكسدة'],
    },
    {
      id: 'modern_iron',
      nameAr: 'الحديد الحديث / الصلب الصناعي (خردة سطحية)',
      shortNameAr: 'حديد حديث',
      symbolOrFormula: 'Fe-C (Steel)',
      categoryAr: 'معدن حديدي',
      colorHex: '#94A3B8',
      electricalConductivityMsM: '6.5 – 10.2 MS/m',
      magneticResponseAr: 'مغناطيسي حديدي حاد جداً (ذروة ضيقة > +120 nT ومغنطة متبقية قوية)',
      vlfIdRangeLabel: '0 – 22 (إشارة حديدية سالبة/حادة)',
      piDecayRangeLabel: '12 – 42 µs (قصير وحاد)',
      densityGcm3: '7.85 g/cm³',
      dielectricNoteAr: 'حواف معدنية نظيفة غير متآكلة تعطي نبضة ارتدادية حادة وضيقاً مكانياً واضحاً',
      hostAndSpectralNoteAr:
        'أسلاك، علب، شظايا، مخلفات زراعية أو إنشائية؛ تتركز عادةً في أول 0.1–1.2 م من السطح وتعطي تدرجاً مغناطيسياً رأسياً (1VD) حاداً جداً.',
      fieldDiscriminationRuleAr:
        'إشارة VLF سريعة وحادة عند أسفل المقياس (ID < 20) وطور سالب شديد (-60° إلى -85°) دون هالة صدأ واسعة، وذروة ماغنتوميتر ضيقة تختفي سريعاً عند رفع الملف 30 سم.',
      probableVarietiesAr: ['مخلفات حديدية زراعية/إنشائية', 'أسلاك ومسامير حديثة', 'أنابيب أو علب صفيح'],
    },
    {
      id: 'gemstones',
      nameAr: 'الأحجار الكريمة والبلورات الثمينة (غير فلزية)',
      shortNameAr: 'أحجار كريمة',
      symbolOrFormula: 'SiO₂ · Al₂O₃ · Be₃Al₂Si₆O₁₈',
      categoryAr: 'حجر كريم / بلوري',
      colorHex: '#22D3EE',
      electricalConductivityMsM: '< 10⁻¹² MS/m (عازل كهربائي تام)',
      magneticResponseAr: 'غير مغناطيسي (ديامغناطيسي / بارامغناطيسي ضئيل جداً)',
      vlfIdRangeLabel: 'لا يستجيب لكاشفات المعادن (0 EM)',
      piDecayRangeLabel: 'لا يولّد تيارات دوّامة (0 µs)',
      densityGcm3: '2.65 – 4.05 g/cm³',
      dielectricNoteAr: 'ثابت عزل كهربائي مرتفع (εr = 4.5 إلى 11.5 للكورندوم/الزمرد) يظهر فقط في رادار GPR كجيوب بلورية أو فجوات جيود',
      hostAndSpectralNoteAr: isBasaltHost
        ? 'في الصخور البازلتية والفجوات البركانية: بيئة ملائمة طبيعياً للعقيق (Agate)، الزبرجد (Peridot)، والكوارتز الجيودي'
        : isShieldHydrothermal
          ? 'في الصخور النارية والمتحولة وعروق البغماتيت: بيئة ملائمة للكوارتز والجمشت (Amethyst)، البيريل/الزمرد، والتورمالين'
          : isSandstoneAlluvial
            ? 'في الرمال والصخور الرملية الغنية بأكاسيد النحاس: بيئة ملائمة للفيروز (Turquoise) والعقيق النهري'
            : 'في المدافن الكلسية: لا تنشأ الأحجار الكريمة طبيعياً بكثرة، لكنها توجد كفصوص وخواتم مرصّعة (عقيق، فيروز، لازورد، جمشت) بجوار المعادن الجنائزية',
      fieldDiscriminationRuleAr:
        'علمياً لا يمكن لأي قمر صناعي أو كاشف معادن تقليدي رصد حجر كريم بمفرده تحت الأرض لأنه عازل كهربائياً؛ يُستدل عليه غير مباشر عبر (1) الجيوب البلورية في GPR + (2) عروق الكوارتز/البغماتيت الطيفية + (3) فحص العينة بمقياس الانكسار/مطياف رامان.',
      probableVarietiesAr: isBasaltHost
        ? ['عقيق (Agate/Carnelian)', 'زبرجد (Peridot)', 'جيود كوارتز وجمشت']
        : isShieldHydrothermal
          ? ['كوارتز وجمشت (Amethyst)', 'بيريل / زمرد', 'تورمالين وجارنيت']
          : ['عقيق يماني/أحمر (فصوص أثرية)', 'فيروز (Turquoise)', 'لازورد وجمشت'],
    },
    {
      id: 'fired_pottery',
      nameAr: 'الفخار الأثري المحروق (جرار، أمفورات، أوانٍ طينية)',
      shortNameAr: 'فخار أثري',
      symbolOrFormula: 'Al₂Si₂O₅ + Fe₂O₃ (TRM)',
      categoryAr: 'فخار / خزف أثري',
      colorHex: '#E07A5F',
      electricalConductivityMsM: '< 10⁻⁹ MS/m (عازل كهربائي)',
      magneticResponseAr: 'مغنطة حرارية متبقية ضعيفة إلى متوسطة (TRM: +2 إلى +18 nT)',
      vlfIdRangeLabel: '0 (لا يستجيب إلا إذا حوى معادن بداخله)',
      piDecayRangeLabel: '0 µs (عازل تماماً للتيارات الدوّامة)',
      densityGcm3: '1.75 – 2.25 g/cm³',
      dielectricNoteAr: 'ثابت عزل εr ≈ 4.5–6.5 مع صدى راداري (GPR) واضح إذا كانت الجرة سليمة ومجوّفة بالهواء',
      hostAndSpectralNoteAr: isCavityOrTomb
        ? 'في المدافن: العنصر الأكثر شيوعاً (جرار جنائزية، سرج زيتية، أباريق طينية) وقد تحتوي أحياناً عملات معدنية داخلها'
        : 'في المباني والمستوطنات: كسر فخار وأفران حرق تعطي شذوذ TRM مغناطيسي طفيف في الماغنتوميتر التفاضلي',
      fieldDiscriminationRuleAr:
        'لا يظهر على كاشف المعادن VLF/PI إطلاقاً، لكنه يترك توقيع «مغنطة حرارية متبقية TRM» (+2 إلى +18 nT) على الماغنتوميتر التفاضلي (Gradiometer) وصدى تجويف صغير على رادار GPR (400–900 MHz).',
      probableVarietiesAr: ['جرار وأمفورات جنائزية', 'سرج فخارية رومانية/بيزنطية', 'أوانٍ تخزين وطهو محروقة', 'أفران وكِسَر فخار'],
    },
    {
      id: 'ancient_bones',
      nameAr: 'العظام والرفات الأثرية (هيدروكسي أباتيت الكالسيوم)',
      shortNameAr: 'عظام ورفات',
      symbolOrFormula: 'Ca₁₀(PO₄)₆(OH)₂',
      categoryAr: 'عظام / بقايا عضوية',
      colorHex: '#E7E5E4',
      electricalConductivityMsM: 'عازل (ارتشاح رطوبي طفيف)',
      magneticResponseAr: 'ديامغناطيسي تام (ΔB = 0 nT — صفر استجابة مغناطيسية)',
      vlfIdRangeLabel: '0 (لا يستجيب لكاشفات المعادن أبداً)',
      piDecayRangeLabel: '0 µs (غير موصّل كهربائياً)',
      densityGcm3: '1.85 – 2.10 g/cm³ (العظم القشري)',
      dielectricNoteAr: 'ثابت عزل εr ≈ 10–14 (رطب/متمعدن) يولّد انعكاسات ميكروية ضعيفة فقط على GPR عالي التردد (900–1600 MHz)',
      hostAndSpectralNoteAr: isLimestoneHost
        ? 'التربة الكلسية القلوية (pH 7.6–8.4) تُعد بيئة حفظ مثالية للعظام الأثرية لآلاف السنين دون ذوبان كامل'
        : 'في الترب الأقل قلوية أو الرطبة تتحلل العظام تدريجياً تاركةً هالة إثراء «فوسفات التربة P₂O₅» ورطوبة عضوية في أرضية اللحد',
      fieldDiscriminationRuleAr:
        'العظام غير معدنية وغير مغناطيسية تماماً؛ لذلك يظهر المدفن الذي يحتوي رفاتاً فقط كفراغ خالٍ من المعدن! يُستدل عليها بسياق اللحد/القبر + رادار GPR عالي التردد (≥ 900 MHz) + فحص فوسفات التربة (Soil Phosphate Test).',
      probableVarietiesAr: ['هيكل عظمي داخل لحد صخري', 'بقايا عظمية متمعدنة', 'بصمة فوسفاتية (P₂O₅) في أرضية القبر'],
    },
  ];

  const materialSpectrum: MaterialSignatureScore[] = materialDefinitions
    .map((def) => {
      const sat = Math.round(satPriors[def.id]);
      const fieldMatch = computeFieldMatch(def.id);
      const combined =
        fieldMatch !== null
          ? Math.round(clamp(fieldMatch * 0.78 + sat * 0.22, 2, 98))
          : sat;
      return {
        ...def,
        satellitePriorPct: sat,
        fieldMatchPct: fieldMatch,
        combinedScorePct: combined,
      };
    })
    .sort((a, b) => b.combinedScorePct - a.combinedScorePct);

  // Iron Age (Ancient vs Modern Iron) dedicated diagnostic
  const ancientScore =
    materialSpectrum.find((m) => m.id === 'ancient_iron')?.combinedScorePct ?? 50;
  const modernScore =
    materialSpectrum.find((m) => m.id === 'modern_iron')?.combinedScorePct ?? 50;
  const ironSum = Math.max(1, ancientScore + modernScore);
  const ancientIronProbabilityPct = Math.round((ancientScore / ironSum) * 100);
  const modernIronProbabilityPct = 100 - ancientIronProbabilityPct;

  const ironAgeDiagnostic = {
    ancientIronProbabilityPct,
    modernIronProbabilityPct,
    rustHaloThicknessMmEst:
      ancientIronProbabilityPct >= 55
        ? `6 – 18 مم (هالة أكسيد ماغنتيت/هيماتيت متطورة في رطوبة ${deepMoisturePct}%)`
        : '0.5 – 3 مم (تآكل سطحي طفيف أو صلب حديث)',
    keyDifferentiatorsAr: [
      {
        factorAr: 'هالة الصدأ والتمدد المكاني',
        ancientIronAr: 'قشرة Fe₃O₄/Fe₂O₃ سميكة توسّع إشارة الكاشف إلى 2–3 أضعاف حجم الجسم',
        modernIronAr: 'إشارة ضيقة وحادة تنتهي فجأة عند حواف القطعة الحديدية',
      },
      {
        factorAr: 'انزياح الطور متعدد التردد',
        ancientIronAr: 'يتذبذب رقم Target ID بين (22–44) ويتغيّر عند التبديل بين 5 kHz و 20 kHz',
        modernIronAr: 'ثابت عند أسفل المقياس (0–20) بزاوية طور سالبة حادة (-65° إلى -85°)',
      },
      {
        factorAr: 'التدرج المغناطيسي (1VD)',
        ancientIronAr: 'شذوذ عريض القاعدة ومتوسط الانحدار متوافق مع عمق > 1.5 م',
        modernIronAr: 'شذوذ حاد القمة وسريع التلاشي عند رفع الحساس 30 سم (قريب من السطح)',
      },
    ],
  };

  // Gemstone host-environment diagnostic
  const gemstoneScore =
    materialSpectrum.find((m) => m.id === 'gemstones')?.combinedScorePct ?? 35;

  const probableGemstonesAr = isBasaltHost
    ? [
        {
          nameAr: 'العقيق والخلقدوني (Agate / Carnelian)',
          formula: 'SiO₂ (سيليكا ميكروبلورية)',
          dielectricEr: '4.5 – 5.2',
          hostIndicatorAr: 'فجوات البازلت الغازية (Vesicles) وعروق السيليكا الثانوية',
          matchPct: Math.round(clamp(gemstoneScore + 8, 22, 90)),
        },
        {
          nameAr: 'الزبرجد (Peridot / Olivine)',
          formula: '(Mg,Fe)₂SiO₄',
          dielectricEr: '6.8 – 7.4',
          hostIndicatorAr: 'شوائب الوشاح الخضراء داخل التدفقات البازلتية الحديثة',
          matchPct: Math.round(clamp(gemstoneScore + 2, 18, 86)),
        },
        {
          nameAr: 'الكوارتز والجمشت الجيودي (Amethyst)',
          formula: 'SiO₂ + Fe³⁺',
          dielectricEr: '4.5 – 4.7',
          hostIndicatorAr: 'تجويفات الجيود البلورية المبطّنة بالسيليكا',
          matchPct: Math.round(clamp(gemstoneScore - 6, 15, 80)),
        },
      ]
    : isShieldHydrothermal
      ? [
          {
            nameAr: 'الكوارتز النقي والجمشت (Quartz / Amethyst)',
            formula: 'SiO₂',
            dielectricEr: '4.5 – 4.8',
            hostIndicatorAr: 'عروق الكوارتز الهيدروحرارية المصاحبة لتحول الطين (SWIR B11/B12)',
            matchPct: Math.round(clamp(gemstoneScore + 10, 25, 92)),
          },
          {
            nameAr: 'البيريل والزمرد (Beryl / Emerald)',
            formula: 'Be₃Al₂Si₆O₁₈',
            dielectricEr: '6.1 – 7.0',
            hostIndicatorAr: 'عدسات البغماتيت والشيست المتحول عالية التحول الحراري',
            matchPct: Math.round(clamp(gemstoneScore - 2, 18, 84)),
          },
          {
            nameAr: 'الكورندوم / الياقوت والعقيق المتحول',
            formula: 'Al₂O₃ / Garnet',
            dielectricEr: '9.3 – 11.5',
            hostIndicatorAr: 'صخور التحول عالي الضغط والرواسب الغرينية الثقيلة',
            matchPct: Math.round(clamp(gemstoneScore - 10, 14, 76)),
          },
        ]
      : [
          {
            nameAr: 'فصوص العقيق الأحمر واليماني (سياق مدفني/رسوبي)',
            formula: 'SiO₂ + Fe₂O₃',
            dielectricEr: '4.6 – 5.2',
            hostIndicatorAr: isCavityOrTomb
              ? 'الأكثر شيوعاً في خواتم وأختام المدافن الرومانية والبيزنطية والإسلامية'
              : 'حصى سيليكا مصقولة ضمن الرواسب الوادية القديمة',
            matchPct: Math.round(clamp(gemstoneScore + 6, 20, 86)),
          },
          {
            nameAr: 'الفيروز (Turquoise)',
            formula: 'CuAl₆(PO₄)₄(OH)₈·4H₂O',
            dielectricEr: '5.5 – 6.2',
            hostIndicatorAr: 'عروق الصخر الرملي/الكلسي المتأثرة بأكاسيد النحاس أو كفصوص أثرية',
            matchPct: Math.round(clamp(gemstoneScore - 2, 16, 80)),
          },
          {
            nameAr: 'اللازورد والجمشت (مقتنيات جنائزية)',
            formula: 'Lazurite / SiO₂',
            dielectricEr: '4.7 – 6.4',
            hostIndicatorAr: 'يرتبط بحُلي الذهب والبرونز داخل حجرات الدفن المغلقة',
            matchPct: Math.round(clamp(gemstoneScore - 8, 12, 74)),
          },
        ];

  const gemstoneDiagnostic = {
    hostSuitabilityPct: gemstoneScore,
    hostEnvironmentAr: isBasaltHost
      ? 'بيئة بركانية بازلتية (جيود عقيق وزبرجد)'
      : isShieldHydrothermal
        ? 'بيئة هيدروحرارية/متحولة (عروق كوارتز وبيريل)'
        : isCavityOrTomb
          ? 'بيئة أثرية/مدفنية (أحجار مرصّعة في خواتم وحُلي)'
          : 'بيئة رسوبية/جيرية (عقيق وفيروز ثانوي)',
    probableGemstonesAr,
    detectionRealityNoteAr:
      'الأحجار الكريمة عوازل كهربائية غير مغناطيسية تماماً؛ لذا لا تلتقطها الأقمار الصناعية مباشرةً ولا كاشفات المعادن (VLF/PI)، وإنما تُستنتج من «البيئة الصخرية الحاضنة» أو «الجيوب البلورية عالية العزل εr» عبر رادار GPR عالي التردد، أو كفصوص مصاحبة لمقتنيات الذهب والبرونز داخل المدافن.',
  };

  // Dedicated Fired Pottery (Ceramics / TRM) & Ancient Skeletal Bones (Osteology / Phosphate) Diagnostic
  const potteryLikelihoodPct =
    materialSpectrum.find((m) => m.id === 'fired_pottery')?.combinedScorePct ?? 45;
  const boneLikelihoodPct =
    materialSpectrum.find((m) => m.id === 'ancient_bones')?.combinedScorePct ?? 35;

  const bonePreservationPct = Math.round(
    clamp(
      (isLimestoneHost ? 84 : isSandstoneAlluvial ? 62 : isBasaltHost ? 56 : 52) -
        Math.max(0, deepMoisturePct - 22) * 1.15 +
        (isCavityOrTomb ? 8 : 0),
      20,
      94
    )
  );
  const bonePreservationClassAr =
    bonePreservationPct >= 74
      ? 'حفظ ممتاز (بيئة كلسية قلوية جافة نسبياً)'
      : bonePreservationPct >= 52
        ? 'حفظ متوسط (احتمال تمعدن جزئي وهشاشة)'
        : 'حفظ ضعيف (تحلّل مرتفع — تبقى بصمة فوسفات P₂O₅)';

  const estimatedSoilPhLabel = isLimestoneHost
    ? 'قلوي كلسي (pH ~ 7.7 – 8.3)'
    : isBasaltHost
      ? 'متعادل إلى شبه قلوي (pH ~ 6.8 – 7.5)'
      : isSandstoneAlluvial
        ? 'متعادل رسوبي (pH ~ 6.6 – 7.4)'
        : 'متعادل إلى حامضي خفيف (pH ~ 6.1 – 7.0)';

  const ceramicBoneDiagnostic: PointDeepAnalysisReport['ceramicBoneDiagnostic'] = {
    potteryLikelihoodPct,
    boneLikelihoodPct,
    potteryTrmRangeNt:
      absRtp >= 2 && absRtp <= 20
        ? `قراءة الموقع (${localMagneticRtpNt ?? 0} nT) متوافقة مع نطاق المغنطة الحرارية للفخار TRM (+2 إلى +18 nT)`
        : 'النطاق القياسي للفخار المحروق: +2 إلى +18 nT (أضعف كثيراً من الحديد)',
    potteryDielectricEr: '4.5 – 6.5 (فخار محروق جاف)',
    potteryContextVerdictAr: isCavityOrTomb
      ? 'سياق المدفن/الفراغ يرفع بشدة احتمال وجود أوانٍ فخارية جنائزية (جرار، سرج زيتية، أباريق) على أرضية الحجرة أو في الكوات الجانبية، وغياب الإشارة المعدنية لا يستبعد وجود جرار فخارية سليمة.'
      : subject.targetType === 'archaeological'
        ? 'الأساسات والجدران الأثرية تقترن عادةً بتركّز كثيف لكِسَر الفخار المحروق وأوانٍ منزلية وأفران طينية قابلة للرصد بالمغنطة الحرارية (TRM).'
        : 'لا يظهر سياق مدفني صريح في هذه النقطة، لذا يبقى احتمال الفخار متوسطاً ومرتبطاً بوجود طبقات استيطان أو ردم أثري قديم.',
    probablePotteryTypesAr: isCavityOrTomb
      ? ['جرار وأمفورات جنائزية', 'سرج فخارية للإنارة', 'أباريق وأطباق نذرية', 'توابيت أو أوانٍ فخارية لحفظ الرماد/المقتنيات']
      : ['كِسَر فخار استيطاني محروق', 'جرار تخزين (Pithoi / Amphorae)', 'بقايا طوب مشوي أو فرن طيني'],
    bonePreservationPct,
    bonePreservationClassAr,
    estimatedSoilPhLabel,
    phosphateEnrichmentVerdictAr: isCavityOrTomb
      ? `داخل حجرة الدفن يُتوقّع ارتفاع موضعي في فوسفات التربة (P₂O₅) عند مستوى الأرضية (-${floorDepthM} م) نتيجة تحلل المواد العضوية والعظمية، وهو مؤشر كيميائي قاطع على الاستخدام الجنائزي.`
      : 'إثراء فوسفات التربة (P₂O₅) يُقاس فقط في سياق مقابر أو نفايات استيطان قديمة عبر تحليل عينة تربة حقلية.',
    boneContextVerdictAr: isCavityOrTomb
      ? `بما أن العظام (هيدروكسي أباتيت الكالسيوم) ديامغناطيسية وغير موصلة كهربائياً (0 EM / 0 nT)، فإن ظهور مدفن دون إشارة معدن هو السيناريو الطبيعي تماماً لمدفن يحتوي رفاتاً عظمية وفخاراً فقط دون معادن. جودة الحفظ المتوقعة في تربة هذا الموقع: ${bonePreservationClassAr}.`
      : 'احتمال وجود بقايا عظمية خارج سياق قبر أو حجرة دفن منخفض نسبياً ما لم توجد دلائل استيطان أو مقبرة مجاورة.',
    comparisonMatrixAr: [
      {
        criterionAr: 'البصمة المغناطيسية',
        potteryAr: 'مغنطة حرارية متبقية TRM (+2 إلى +18 nT) ناتجة عن حرق الطين الغني بالحديد في الأفران',
        bonesAr: 'ديامغناطيسية تامة (0 nT) — لا تُحدث أي انحراف في الماغنتوميتر إطلاقاً',
      },
      {
        criterionAr: 'كاشفات المعادن (VLF / PI)',
        potteryAr: 'صفر استجابة (عازل)، ويُصدر صوتاً فقط إذا احتوت الجرة عملات أو معادن بداخلها',
        bonesAr: 'صفر استجابة تماماً (لا تحتوي أي موصلية فلزية)',
      },
      {
        criterionAr: 'رادار اختراق الأرض (GPR)',
        potteryAr: 'انعكاس واضح لجدران الجرة السليمة والفراغ الهوائي داخلها (هوائي 400–900 MHz)',
        bonesAr: 'انعكاس ميكروي ضعيف جداً لا يُميّز إلا بهوائي عالي التردد (900–1600 MHz) وبسياق لحد معروف',
      },
      {
        criterionAr: 'أداة التحقق الحقلي القاطعة',
        potteryAr: 'ماغنتوميتر تفاضلي فائق الحساسية (Fluxgate Gradiometer ≤ 0.5 nT) + GPR 500 MHz',
        bonesAr: 'تأكيد حجرة اللحد بـ GPR + فحص كيميائي لفوسفات التربة (Soil Phosphate P₂O₅) عند الأرضية',
      },
    ],
    scientificRealityNoteAr:
      'أمانة علمية: لا يوجد قمر صناعي يستطيع تصوير «عظمة» أو «جرة فخار صغيرة» مباشرةً من الفضاء. لكن المنصة تدمج بين (1) السياق البنيوي للمدفن أو الأساس الأثري، (2) كيمياء حفظ العظام وفق نوع الصخر والرطوبة، و(3) التوقيع المغناطيسي الدقيق (TRM) للفخار المحروق، لتقديم تقييم احتمالي وتوجيهك لأدق جهاز ميداني مناسب.',
  };

  // Vertical micro-section column (for Canvas diagram)
  const totalDiagramDepth = Number(Math.max(floorDepthM + 2.4, effectiveDepthM + 3.0, 5.5).toFixed(1));
  const verticalColumn: PointDeepAnalysisReport['verticalColumn'] = isCavityOrTomb
    ? [
        {
          labelAr: 'تربة سطحية وغطاء زراعي/ردم علوي',
          depthFromM: 0,
          depthToM: Number(Math.min(0.8, roofDepthM * 0.45).toFixed(1)),
          colorHex: '#78573B',
          kind: 'topsoil',
          noteAr: `رطوبة سطحية ${surfaceMoisturePct}% — نطاق الخردة الحديدية الحديثة المحتملة`,
        },
        {
          labelAr: `غطاء صخري / ردم فوق السقف (${hostLithologyAr})`,
          depthFromM: Number(Math.min(0.8, roofDepthM * 0.45).toFixed(1)),
          depthToM: roofDepthM,
          colorHex: '#4B5563',
          kind: 'overburden',
          noteAr: `توهين إشارة ~${overburdenAttenuationDb} dB · ثابت عزل εr=${dielectricEpsilonR}`,
        },
        {
          labelAr: 'سقف الحجرة / قبة المدفن',
          depthFromM: roofDepthM,
          depthToM: Number((roofDepthM + 0.45).toFixed(1)),
          colorHex: '#92673E',
          kind: 'cavity_roof',
          noteAr: 'حد انعكاس حراري وراداري قوي (انتقال من صخر إلى هواء)',
        },
        {
          labelAr: `فراغ الحجرة الهوائي (${chamberStructureAr})`,
          depthFromM: Number((roofDepthM + 0.45).toFixed(1)),
          depthToM: Number(Math.max(roofDepthM + 0.9, floorDepthM - 0.35).toFixed(1)),
          colorHex: '#0B1220',
          kind: 'cavity_void',
          noteAr: `فجوة هوائية تحجب الإشارات المعدنية الصغيرة بنسبة ~${airGapShieldingPct}%`,
        },
        {
          labelAr: 'نطاق أرضية المدفن والمقتنيات المحتملة',
          depthFromM: Number(Math.max(roofDepthM + 0.9, floorDepthM - 0.35).toFixed(1)),
          depthToM: Number((floorDepthM + 0.45).toFixed(1)),
          colorHex: '#B45309',
          kind: 'floor_deposit',
          noteAr: `احتمال بقايا معدنية/مقتنيات ${interiorMetalLikelihoodPct}% — هدف الفحص الأرضي الأساسي`,
        },
        {
          labelAr: 'الصخر الأم السليم أسفل الفراغ',
          depthFromM: Number((floorDepthM + 0.45).toFixed(1)),
          depthToM: totalDiagramDepth,
          colorHex: '#1E293B',
          kind: 'bedrock',
          noteAr: 'طبقة صخرية أساسية غير مضطربة',
        },
      ]
    : [
        {
          labelAr: 'تربة سطحية',
          depthFromM: 0,
          depthToM: Number(Math.min(0.7, effectiveDepthM * 0.35).toFixed(1)),
          colorHex: '#78573B',
          kind: 'topsoil',
          noteAr: `رطوبة سطحية ${surfaceMoisturePct}%`,
        },
        {
          labelAr: `طبقة غطاء (${hostLithologyAr})`,
          depthFromM: Number(Math.min(0.7, effectiveDepthM * 0.35).toFixed(1)),
          depthToM: Number(Math.max(0.8, effectiveDepthM - 0.7).toFixed(1)),
          colorHex: '#475569',
          kind: 'overburden',
          noteAr: `عمق اختراق GPR التقديري ${gprMaxDepthM} م · VLF ${emSkinDepthM} م`,
        },
        {
          labelAr: `نطاق النقطة / الشذوذ المركّز (${subject.label})`,
          depthFromM: Number(Math.max(0.8, effectiveDepthM - 0.7).toFixed(1)),
          depthToM: Number((effectiveDepthM + 0.9).toFixed(1)),
          colorHex: '#D97706',
          kind: 'target_core',
          noteAr: `المرشح الأعلى: ${materialSpectrum[0]?.nameAr ?? 'هدف موضعي'} (${materialSpectrum[0]?.combinedScorePct ?? 0}%)`,
        },
        {
          labelAr: 'الصخر القاعدي العميق',
          depthFromM: Number((effectiveDepthM + 0.9).toFixed(1)),
          depthToM: totalDiagramDepth,
          colorHex: '#1E293B',
          kind: 'bedrock',
          noteAr: 'امتداد جيولوجي عميق',
        },
      ];

  return {
    subject: {
      ...subject,
      depthMeters: effectiveDepthM,
    },
    timestamp: new Date().toISOString(),
    telemetry,
    cavityAssessment,
    ironAgeDiagnostic,
    gemstoneDiagnostic,
    ceramicBoneDiagnostic,
    materialSpectrum,
    verticalColumn,
    scientificLimitsNoteAr:
      'الشفافية العلمية: الأقمار الصناعية والنماذج الطبوغرافية والحرارية قادرة على تحديد الفراغات والمدافن والبيئة الصخرية والكتل الحديدية الكبيرة، لكنها لا تستطيع من المدار وحدها الجزم بنوع معدن صغير (ذهب/فضة/برونز/نحاس) أو حجر كريم أو فخار أو عظام داخل مدفن. لذلك يدمج هذا المختبر بين المؤشرات المدارية والبيئة الجيولوجية وبين أداة «مطابقة قراءات الجهاز الميداني (VLF / PI / الماغنتوميتر / GPR)» للوصول إلى التمييز الفيزيائي الدقيق.',
  };
}

/**
 * Renders the vertical micro-cross-section diagram for a single point onto a Canvas 2D element.
 */
export function drawPointMicroSectionCanvas(
  canvas: HTMLCanvasElement,
  analysis: PointDeepAnalysisReport
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#070B11';
  ctx.fillRect(0, 0, w, h);

  const padL = 62;
  const padR = 24;
  const padT = 36;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxDepth = Math.max(
    4,
    ...analysis.verticalColumn.map((l) => l.depthToM)
  );
  const yOfDepth = (d: number) => padT + (d / maxDepth) * plotH;

  // Title bar
  ctx.font = '600 12px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'right';
  ctx.fillText(
    `مقطع عمودي مجهري للنقطة (±6 م) — ${analysis.subject.label}`,
    w - padR,
    22
  );
  ctx.textAlign = 'left';
  ctx.font = '11px monospace';
  ctx.fillStyle = '#64748B';
  ctx.fillText(
    `${analysis.subject.coordinates.lat.toFixed(5)}°N, ${analysis.subject.coordinates.lng.toFixed(5)}°E`,
    padL,
    22
  );

  // Draw strata layers
  for (const layer of analysis.verticalColumn) {
    const y0 = yOfDepth(layer.depthFromM);
    const y1 = yOfDepth(layer.depthToM);
    const lh = Math.max(2, y1 - y0);

    if (layer.kind === 'cavity_void') {
      // Draw host rock on sides and arched chamber in center!
      ctx.fillStyle = '#2B3748';
      ctx.fillRect(padL, y0, plotW, lh);

      const chW = plotW * 0.48;
      const chX = padL + (plotW - chW) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(chX, y1);
      ctx.lineTo(chX, y0 + lh * 0.28);
      ctx.quadraticCurveTo(chX + chW / 2, y0 - lh * 0.14, chX + chW, y0 + lh * 0.28);
      ctx.lineTo(chX + chW, y1);
      ctx.closePath();
      ctx.fillStyle = '#06090F';
      ctx.fill();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Label inside void
      ctx.font = '700 11px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillStyle = '#FDE68A';
      ctx.textAlign = 'center';
      ctx.fillText('فراغ هوائي / حجرة دفن', padL + plotW / 2, y0 + lh * 0.56);

      // Draw residual micro-metallic glow spots along the floor
      const floorY = y1 - 4;
      const spots = [
        { x: chX + chW * 0.5, label: 'نطاق اللحد', color: '#FACC15' },
        { x: chX + chW * 0.82, label: 'كوّة جانبية', color: '#38BDF8' },
        { x: chX + chW * 0.16, label: 'عتبة', color: '#FB923C' },
      ];
      spots.forEach((sp) => {
        const grd = ctx.createRadialGradient(sp.x, floorY, 1, sp.x, floorY, 18);
        grd.addColorStop(0, `${sp.color}99`);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(sp.x, floorY, 18, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, floorY, 3.5, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (layer.kind === 'target_core') {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(padL, y0, plotW, lh);
      const cx = padL + plotW / 2;
      const cy = (y0 + y1) / 2;
      const rx = Math.min(plotW * 0.22, 65);
      const ry = Math.max(10, lh * 0.36);

      const grd = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx * 1.4);
      grd.addColorStop(0, 'rgba(250, 204, 21, 0.55)');
      grd.addColorStop(0.55, 'rgba(217, 119, 6, 0.2)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 1.4, ry * 1.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.72, ry * 0.75, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#FEF08A';
      ctx.font = '700 11px "IBM Plex Sans Arabic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(analysis.materialSpectrum[0]?.shortNameAr ?? 'شذوذ', cx, cy + 4);
    } else {
      ctx.fillStyle = layer.colorHex;
      ctx.globalAlpha = layer.kind === 'floor_deposit' ? 0.52 : 0.42;
      ctx.fillRect(padL, y0, plotW, lh);
      ctx.globalAlpha = 1;
    }

    // Layer border line
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y1);
    ctx.lineTo(w - padR, y1);
    ctx.stroke();

    // Right-side Arabic layer tag
    if (lh >= 18) {
      ctx.font = '500 10.5px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillStyle = '#CBD5E1';
      ctx.textAlign = 'right';
      ctx.fillText(layer.labelAr, w - padR - 8, y0 + Math.min(lh - 5, 14));
    }
  }

  // Draw GPR and VLF penetration guide lines
  const gprY = yOfDepth(Math.min(maxDepth, analysis.telemetry.gprMaxDepthM));
  ctx.save();
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(padL, gprY);
  ctx.lineTo(padL + plotW * 0.28, gprY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = '10px monospace';
  ctx.fillStyle = '#38BDF8';
  ctx.textAlign = 'left';
  ctx.fillText(`GPR 400MHz (~${analysis.telemetry.gprMaxDepthM}m)`, padL + 6, gprY - 4);
  ctx.restore();

  // Left depth axis
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, plotH);

  const step = maxDepth <= 6 ? 1 : maxDepth <= 14 ? 2 : 5;
  ctx.font = '10.5px monospace';
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'right';
  for (let d = 0; d <= maxDepth + 0.01; d += step) {
    const y = yOfDepth(Math.min(maxDepth, d));
    ctx.fillText(`-${d.toFixed(0)}m`, padL - 8, y + 4);
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + 6, y);
    ctx.stroke();
  }

  // Surface line highlight
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(w - padR, padT);
  ctx.stroke();
}

/**
 * Exports a publication-grade 1400px PNG sheet for this single-point deep analysis report.
 */
export async function exportPointDeepAnalysisPng(
  analysis: PointDeepAnalysisReport,
  fieldInputs: FieldInstrumentInputs
): Promise<void> {
  const W = 1400;
  const H = 1140;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }

  // Obsidian background
  ctx.fillStyle = '#070B11';
  ctx.fillRect(0, 0, W, H);

  // Header band
  ctx.fillStyle = '#0F1622';
  ctx.fillRect(0, 0, W, 118);
  ctx.strokeStyle = '#223044';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 118);
  ctx.lineTo(W, 118);
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.font = '700 26px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(`التحليل المجهري المنفرد — ${analysis.subject.label}`, W - 36, 52);

  ctx.font = '500 14px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#F59E0B';
  ctx.fillText(
    `راصد ألفا · ${analysis.telemetry.locationLabelAr} · ${analysis.cavityAssessment.chamberStructureAr}`,
    W - 36,
    84
  );

  ctx.textAlign = 'left';
  ctx.font = '600 13px monospace';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    `WGS-84: ${analysis.subject.coordinates.lat.toFixed(6)}°N, ${analysis.subject.coordinates.lng.toFixed(6)}°E`,
    36,
    46
  );
  ctx.fillStyle = '#38BDF8';
  ctx.fillText(
    `Depth: -${analysis.subject.depthMeters}m | Elev: ${analysis.telemetry.microElevationM}m | εr: ${analysis.telemetry.dielectricEpsilonR}`,
    36,
    72
  );
  ctx.fillStyle = '#64748B';
  ctx.fillText(
    fieldInputs.enabled
      ? `Field Calibration ACTIVE (VLF ID:${fieldInputs.vlfTargetId}, PI:${fieldInputs.piDecayUs}us, Mag:${fieldInputs.magDeltaNt}nT)`
      : 'Mode: Satellite & Lithological Prior Analysis',
    36,
    96
  );

  // Left half: Micro-Section diagram
  const microCanvas = document.createElement('canvas');
  microCanvas.width = 640;
  microCanvas.height = 360;
  drawPointMicroSectionCanvas(microCanvas, analysis);
  ctx.drawImage(microCanvas, 36, 140);
  ctx.strokeStyle = '#223044';
  ctx.strokeRect(36, 140, 640, 360);

  // Right half: Tomb/Cavity Metallic Assessment Box
  const rx = 700;
  const rw = 664;
  ctx.fillStyle = '#0F1622';
  ctx.fillRect(rx, 140, rw, 360);
  ctx.strokeStyle = '#223044';
  ctx.strokeRect(rx, 140, rw, 360);

  ctx.textAlign = 'right';
  ctx.font = '700 17px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#FDE68A';
  ctx.fillText('فحص المحتوى المعدني داخل النقطة / المدفن', rx + rw - 20, 174);

  // 4 mini KPI tiles
  const kpis = [
    { label: 'احتمال معادن بالداخل', val: `${analysis.cavityAssessment.interiorMetalLikelihoodPct}%`, col: '#FACC15' },
    { label: 'حجب فجوة الهواء', val: `${analysis.cavityAssessment.airGapShieldingPct}%`, col: '#FB923C' },
    { label: 'توهين الغطاء الصخري', val: `${analysis.cavityAssessment.overburdenAttenuationDb} dB`, col: '#38BDF8' },
    { label: 'الحد الأدنى المداري', val: `>${analysis.cavityAssessment.satelliteMinDetectableMassKg} kg`, col: '#F472B6' },
  ];
  kpis.forEach((k, idx) => {
    const kw = (rw - 56) / 4;
    const kx = rx + rw - 20 - (idx + 1) * kw - idx * 6;
    ctx.fillStyle = '#080C12';
    ctx.fillRect(kx, 192, kw, 62);
    ctx.strokeStyle = '#1E2A3C';
    ctx.strokeRect(kx, 192, kw, 62);
    ctx.textAlign = 'center';
    ctx.font = '500 11px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(k.label, kx + kw / 2, 212);
    ctx.font = '700 17px monospace';
    ctx.fillStyle = k.col;
    ctx.fillText(k.val, kx + kw / 2, 239);
  });

  // Verdict + micro-zones list
  ctx.textAlign = 'right';
  ctx.font = '600 13px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#E2E8F0';
  ctx.fillText(analysis.cavityAssessment.cavityVerdictAr.slice(0, 88), rx + rw - 20, 282);

  analysis.cavityAssessment.microZones.slice(0, 3).forEach((z, idx) => {
    const zy = 314 + idx * 58;
    ctx.fillStyle = '#080C12';
    ctx.fillRect(rx + 20, zy, rw - 40, 48);
    ctx.strokeStyle = '#1E2A3C';
    ctx.strokeRect(rx + 20, zy, rw - 40, 48);
    ctx.textAlign = 'right';
    ctx.font = '600 12.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(`${z.zoneNameAr} (-${z.relativeDepthM} م)`, rx + rw - 32, zy + 20);
    ctx.font = '400 11px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(z.probableContentsAr.slice(0, 74), rx + rw - 32, zy + 38);
    ctx.textAlign = 'left';
    ctx.font = '700 14px monospace';
    ctx.fillStyle = '#FACC15';
    ctx.fillText(`${z.residualMetalLikelihoodPct}%`, rx + 34, zy + 29);
  });

  // Bottom full-width 9-Class Material, Ceramic & Bone Discrimination Spectrum Table
  const ty = 524;
  ctx.fillStyle = '#0F1622';
  ctx.fillRect(36, ty, W - 72, 514);
  ctx.strokeStyle = '#223044';
  ctx.strokeRect(36, ty, W - 72, 514);

  ctx.textAlign = 'right';
  ctx.font = '700 17px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(
    'طيف التمييز الفيزيائي الشامل (9 فئات: المعادن السبعة · الأحجار الكريمة · الفخار الأثري المحروق · العظام والرفات)',
    W - 56,
    ty + 32
  );

  analysis.materialSpectrum.forEach((mat, idx) => {
    const rowY = ty + 50 + idx * 49;
    ctx.fillStyle = idx === 0 ? 'rgba(245,158,11,0.11)' : '#080C12';
    ctx.fillRect(54, rowY, W - 108, 41);
    ctx.strokeStyle = idx === 0 ? 'rgba(245,158,11,0.45)' : '#1E2A3C';
    ctx.strokeRect(54, rowY, W - 108, 41);

    // Material name
    ctx.textAlign = 'right';
    ctx.font = '700 13.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = mat.colorHex;
    ctx.fillText(`${idx + 1}. ${mat.nameAr}`, W - 68, rowY + 25);

    // Specs middle
    ctx.font = '11.5px monospace';
    ctx.fillStyle = '#CBD5E1';
    ctx.textAlign = 'center';
    ctx.fillText(
      `VLF: ${mat.vlfIdRangeLabel.split('(')[0].trim()}  |  PI: ${mat.piDecayRangeLabel.split('(')[0].trim()}  |  σ: ${mat.electricalConductivityMsM.split('(')[0].trim()}`,
      W * 0.45,
      rowY + 25
    );

    // Bar + score on left
    const barX = 148;
    const barW = 210;
    ctx.fillStyle = '#152033';
    ctx.fillRect(barX, rowY + 14, barW, 12);
    ctx.fillStyle = mat.colorHex;
    ctx.fillRect(barX, rowY + 14, (barW * mat.combinedScorePct) / 100, 12);

    ctx.textAlign = 'left';
    ctx.font = '700 15px monospace';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(`${mat.combinedScorePct}%`, 68, rowY + 26);
  });

  // Footer scientific note
  ctx.textAlign = 'right';
  ctx.font = '400 11.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    `حديد قديم ${analysis.ironAgeDiagnostic.ancientIronProbabilityPct}% / حديث ${analysis.ironAgeDiagnostic.modernIronProbabilityPct}% · فخار محروق (TRM) ${analysis.ceramicBoneDiagnostic.potteryLikelihoodPct}% · عظام ورفات ${analysis.ceramicBoneDiagnostic.boneLikelihoodPct}% (حفظ التربة ${analysis.ceramicBoneDiagnostic.bonePreservationPct}%)`,
    W - 36,
    H - 54
  );
  ctx.fillStyle = '#64748B';
  ctx.fillText(
    'تنبيه علمي: التقييم المداري استرشادي؛ يتطلب تأكيد نوع المعدن الدقيق أو الفخار أو العظام داخل المدافن قياساً أرضياً (VLF/PI/Gradiometer/GPR).',
    W - 36,
    H - 28
  );

  const blob: Blob | null = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png', 1)
  );
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rasid-point-analysis-${analysis.subject.coordinates.lat.toFixed(4)}-${analysis.subject.coordinates.lng.toFixed(4)}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
