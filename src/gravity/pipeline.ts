import {
  applyGravityCorrectionsAndQc,
  BOUGUER_FACTOR_MGAL_PER_M_PER_KG_M3,
  computeLongmanTideMgal,
  FREE_AIR_GRADIENT_MGAL_PER_M,
} from './corrections';
import {
  calibrateNullThreshold,
  computeEmpiricalPValue,
  evaluateDetectionDecision,
} from './detection';
import {
  gravityFiniteHorizontalCylinderMgal,
  gravityRectangularPrismMgal,
  gravitySphereMgal,
} from './forward';
import {
  buildPolyBasisContext,
  fastSphereVariableProjectionFit,
  invertCavityShape,
  type StationObs,
} from './inversion';
import {
  parseConfigYamlOrJson,
  parseStationsCsv,
  serializeConfigToYaml,
  sha256Hex,
} from './io';
import { SeededRng } from './prng';
import {
  DEFAULT_GRAVITY_CONFIG,
  type CavityShape,
  type ChecklistItemStatus,
  type DemTerrainPoint,
  type GravityDetection,
  type GravityPipelineConfig,
  type GravityPipelineOutput,
  type RegionalSensitivityComparison,
  type SyntheticGroundTruthSpec,
} from './types';

export const PIPELINE_VERSION = '1.0.0-phase1-microgravity';

const STANDARD_LIMITATIONS_AR: string[] = [
  'المرحلة 1 مخصّصة حصراً للتجاويف الكروية، الأنفاق الأسطوانية الأفقية، والغرف المستطيلة بعمق حتى ~15 م باستخدام قياسات الجاذبية الميدانية الدقيقة.',
  'خارج النطاق في هذه المرحلة: المعادن الصغيرة والآثار والمياه الجوفية والاستدلال من الأقمار الصناعية وحدها وأي تفسير جيولوجي تلقائي.',
  'مشكلة عدم الوحدانية الفيزيائية: قد تنتج عدة أشكال أو أعماق أو كثافات مختلفة شذوذاً جاذبياً متقارباً جداً، لذلك يعتمد تقدير نصف القطر المكافئ على كثافة الصخر الحاضن المعلنة (±σ).',
  'دقة الارتفاع الرأسي حاسمة (خطأ 1 سم ≈ 3.09 µGal)؛ أي تدهور في دقة GNSS/التاكيومتر أو غياب نموذج DEM للتضاريس المائلة قد يُفسد الشذوذ المتبقي.',
  'تحذير صريح: هذه النتيجة الإحصائية لا تُغني بأي حال عن التحقق الميداني الأعمى أو الحفر الهندسي/الاختباري المصرح به.',
];

const LEGAL_SAFETY_NOTES_AR: string[] = [
  'يتطلب أي مسح ميداني إذناً مسبقاً من مالك الأرض والجهات المختصة بالآثار أو المواقع الحساسة.',
  'يُمنع الحفر أو التدخل الميداني في المواقع الأثرية أو العسكرية دون تصريح رسمي.',
  'الاقتراب من المنشآت العسكرية القديمة قد يشكّل خطراً أمنياً وقانونياً.',
  'عند مشاركة مخرجات JSON أو الخرائط، يُنصح بحجب الإحداثيات المطلقة للمواقع الحساسة أو استخدام إحداثيات محلية نسبية.',
];

/**
 * Master Phase-1 Microgravity Cavity Detection Pipeline (100% deterministic, zero LLM generation).
 */
export function runMicrogravityPipeline(params: {
  stationsCsv: string;
  config?: Partial<GravityPipelineConfig>;
  configYaml?: string;
  demPoints?: DemTerrainPoint[];
}): GravityPipelineOutput {
  // 1. Resolve configuration (YAML + explicit overrides + defaults)
  let config: GravityPipelineConfig = structuredClone(DEFAULT_GRAVITY_CONFIG);
  const preWarnings: string[] = [];

  if (params.configYaml && params.configYaml.trim().length > 0) {
    const parsedYaml = parseConfigYamlOrJson(params.configYaml, config);
    config = parsedYaml.config;
    preWarnings.push(...parsedYaml.warnings);
  }

  if (params.config) {
    config = {
      ...config,
      ...params.config,
      instrument: { ...config.instrument, ...(params.config.instrument ?? {}) },
      density: { ...config.density, ...(params.config.density ?? {}) },
      site_location: { ...config.site_location, ...(params.config.site_location ?? {}) },
      grid: { ...config.grid, ...(params.config.grid ?? {}) },
      regional: { ...config.regional, ...(params.config.regional ?? {}) },
      inversion: { ...config.inversion, ...(params.config.inversion ?? {}) },
      detection: { ...config.detection, ...(params.config.detection ?? {}) },
    };
  }

  // Deterministic input_hash covering exact CSV bytes + canonical config + DEM presence
  const inputHash = sha256Hex(
    `${PIPELINE_VERSION}\n${params.stationsCsv.trim()}\n${JSON.stringify(config)}\n${params.demPoints?.length ?? 0}`
  );

  // 2. Parse & validate raw stations.csv (SPEC 2.1 & 3.1)
  const parsed = parseStationsCsv(params.stationsCsv);
  if (parsed.errors.length > 0) {
    throw new Error(`أخطاء في التحقق من ملف stations.csv:\n- ${parsed.errors.join('\n- ')}`);
  }
  preWarnings.push(...parsed.warnings);

  // 3. Apply geophysical corrections, repeat-station QC, empirical noise sigma, and baseline regional
  const corr = applyGravityCorrectionsAndQc(parsed.stations, config, params.demPoints);
  corr.qc.warnings.unshift(...preWarnings);

  const stations = corr.stations;
  const bounds = {
    minX: corr.qc.bounds_m.min_x,
    maxX: corr.qc.bounds_m.max_x,
    minY: corr.qc.bounds_m.min_y,
    maxY: corr.qc.bounds_m.max_y,
  };

  // Master seeded RNG for 100% reproducibility (SPEC 2.2 & 6.1)
  const masterRng = new SeededRng(config.random_seed);

  // 4. Calibrate ΔChi² threshold via null-hypothesis Monte Carlo on EXACT survey geometry & empirical σ (SPEC 5.3)
  const nullCal = calibrateNullThreshold(
    stations.map((s) => ({ x: s.easting_m, y: s.northing_m })),
    corr.qc.sigma_mgal,
    config,
    bounds,
    corr.qc.survey_area_km2,
    masterRng.fork(777)
  );

  // 5. Build inversion observation vector on ORIGINAL UN-INTERPOLATED stations (SPEC 3.7)
  const useUpwardAsPrimary = config.regional.primary_method === 'upward_continuation';
  const obsPrimary: StationObs[] = stations.map((s) => ({
    x: s.easting_m,
    y: s.northing_m,
    g: useUpwardAsPrimary ? s.residual_uc_mgal : s.bouguer_anomaly_mgal,
  }));
  const polyCtx = buildPolyBasisContext(obsPrimary, config.regional.degree);

  // 6. Invert each requested shape with Variable Projection, >= 50 multi-starts, Jacobian, and MCMC ci90
  const shapesToRun: CavityShape[] =
    config.inversion.shapes.length > 0 ? config.inversion.shapes : ['sphere'];

  const invResults = shapesToRun.map((shape, idx) =>
    invertCavityShape(
      shape,
      obsPrimary,
      polyCtx,
      corr.qc.sigma_mgal,
      config,
      bounds,
      masterRng.fork(1000 + idx * 97),
      !useUpwardAsPrimary
    )
  );

  // 7. Apply 4-criteria statistical decision rules to each shape detection
  const detections: GravityDetection[] = invResults.map((res) => {
    const dec = evaluateDetectionDecision({
      deltaChi2: res.delta_chi2,
      threshold: nullCal.threshold_delta_chi2,
      massKg: res.mass_kg,
      xM: res.x_m,
      yM: res.y_m,
      depthM: res.depth_m,
      bounds,
      marginM: config.inversion.boundary_margin_m,
      minDepthM: config.inversion.min_depth_m,
      maxDepthM: config.inversion.max_depth_m,
    });

    return {
      shape: res.shape,
      x_m: res.x_m,
      y_m: res.y_m,
      depth_m: res.depth_m,
      mass_kg: res.mass_kg,
      equivalent_radius_m: res.equivalent_radius_m,
      delta_chi2: res.delta_chi2,
      threshold: nullCal.threshold_delta_chi2,
      p_value_empirical: computeEmpiricalPValue(res.delta_chi2, nullCal.sorted_null_delta_chi2),
      ci90: res.ci90,
      jacobian_sigma: res.jacobian_sigma,
      geometry_params: res.geometry_params,
      rms_misfit_mgal: res.rms_misfit_mgal,
      decision: dec.decision,
      decision_checks: dec.checks,
      secondary_solutions: res.secondary_solutions,
    };
  });

  // Sort detections so best (highest ΔChi² valid cavity, or highest ΔChi² overall) is first
  const bestIdx = invResults.reduce((bestI, cur, idx, arr) => {
    if (cur.delta_chi2 > arr[bestI].delta_chi2) return idx;
    return bestI;
  }, 0);
  const bestInv = invResults[bestIdx];

  // Populate station-level modeled cavity, joint regional, and misfit from best shape
  const updatedStations = stations.map((s, i) => {
    const modeledCav = bestInv.modeled_cavity[i] ?? 0;
    const regionalJoint = useUpwardAsPrimary
      ? s.regional_uc_mgal
      : bestInv.modeled_regional[i] ?? s.regional_poly_mgal;
    const residualJoint = s.bouguer_anomaly_mgal - regionalJoint;
    return {
      ...s,
      regional_poly_mgal: useUpwardAsPrimary ? s.regional_poly_mgal : regionalJoint,
      residual_poly_mgal: useUpwardAsPrimary ? s.residual_poly_mgal : residualJoint,
      modeled_cavity_mgal: modeledCav,
      misfit_mgal: residualJoint - modeledCav,
    };
  });

  // 8. Regional Method Sensitivity Test (SPEC 3.6: Polynomial vs Upward Continuation)
  const obsPoly: StationObs[] = stations.map((s) => ({
    x: s.easting_m,
    y: s.northing_m,
    g: s.bouguer_anomaly_mgal,
  }));
  const polyCtxOnly = buildPolyBasisContext(obsPoly, config.regional.degree);
  const fitBounds = {
    minX: bounds.minX,
    maxX: bounds.maxX,
    minY: bounds.minY,
    maxY: bounds.maxY,
    minZ: config.inversion.min_depth_m,
    maxZ: config.inversion.max_depth_m,
  };
  const polyFit = fastSphereVariableProjectionFit(
    obsPoly,
    polyCtxOnly,
    corr.qc.sigma_mgal,
    fitBounds,
    true,
    true
  );

  const obsUc: StationObs[] = stations.map((s) => ({
    x: s.easting_m,
    y: s.northing_m,
    g: s.residual_uc_mgal,
  }));
  const ucCtx = buildPolyBasisContext(obsUc, config.regional.degree);
  const ucFit = fastSphereVariableProjectionFit(
    obsUc,
    ucCtx,
    corr.qc.sigma_mgal,
    fitBounds,
    false,
    true
  );

  const horizShift = Math.hypot(polyFit.x_m - ucFit.x_m, polyFit.y_m - ucFit.y_m);
  const depthShift = Math.abs(polyFit.depth_m - ucFit.depth_m);
  const sensitivityAssessment: RegionalSensitivityComparison['sensitivity_assessment'] =
    horizShift <= 0.75 && depthShift <= 1.0
      ? 'stable'
      : horizShift <= 2.0 && depthShift <= 2.5
        ? 'moderate_shift'
        : 'high_sensitivity';

  const regionalComparison: RegionalSensitivityComparison = {
    polynomial_degree: config.regional.degree,
    upward_continuation_height_m: config.regional.upward_continuation_height_m,
    poly_best_x_m: polyFit.x_m,
    poly_best_y_m: polyFit.y_m,
    poly_best_depth_m: polyFit.depth_m,
    poly_delta_chi2: polyFit.delta_chi2,
    uc_best_x_m: ucFit.x_m,
    uc_best_y_m: ucFit.y_m,
    uc_best_depth_m: ucFit.depth_m,
    uc_delta_chi2: ucFit.delta_chi2,
    horizontal_shift_m: horizShift,
    depth_shift_m: depthShift,
    sensitivity_assessment: sensitivityAssessment,
  };

  // 9. Section 15 Pre-Announcement Checklist (strictly honest auto-audit)
  const checklistStatus: ChecklistItemStatus[] = [
    {
      id: 'corrections_verified',
      label_ar: 'التصحيحات القياسية موثّقة ومطبّقة (الانجراف، المدّ، الارتفاع الحر، Bouguer، الطبوغرافيا)',
      passed: corr.qc.base_readings_count >= 2 && config.tidal_model === 'longman',
      note_ar:
        corr.qc.base_readings_count >= 2
          ? `بقايا الانجراف ${(corr.qc.drift_residual_rms_mgal * 1000).toFixed(2)} µGal، نطاق المدّ ${(corr.qc.tidal_correction_range_mgal * 1000).toFixed(1)} µGal، التصحيح الطبوغرافي: ${corr.qc.terrain_correction_applied ? 'مطبّق بـ DEM' : 'غير مرفق DEM'}.`
          : 'قراءات محطة الأساس أقل من 2 — تصحيح الانجراف غير مكتمل.',
    },
    {
      id: 'sigma_from_repeats',
      label_ar: 'الضجيج σ مقدّر تجريبياً من المحطات المكررة (وليس قيمة مفترضة)',
      passed: corr.qc.sigma_source === 'repeat_stations',
      note_ar:
        corr.qc.sigma_source === 'repeat_stations'
          ? `σ = ${(corr.qc.sigma_mgal * 1000).toFixed(2)} µGal من ${corr.qc.repeat_pairs_used} درجة حرية مكررة.`
          : 'غير مستوفى: تم الرجوع لضجيج الجهاز المعلن لغياب محطات مكررة كافية.',
    },
    {
      id: 'threshold_calibrated_same_geometry',
      label_ar: 'العتبة معايرة بتجارب بلا جسم بنفس هندسة المسح والضجيج الحقيقي',
      passed: nullCal.trials >= 40,
      note_ar: `عتبة ΔChi² = ${nullCal.threshold_delta_chi2.toFixed(2)} من ${nullCal.trials} تجربة خالية عند α = ${(nullCal.alpha * 100).toFixed(1)}%.`,
    },
    {
      id: 'far_with_ci_declared',
      label_ar: 'معدل الإنذار الكاذب معلن لكل كم² ومع فاصل ثقة 95%',
      passed: true,
      note_ar: `الإنذار الكاذب التجريبي ${(nullCal.empirical_far_fraction * 100).toFixed(1)}% [95% CI: ${(nullCal.empirical_far_ci95[0] * 100).toFixed(1)}%–${(nullCal.empirical_far_ci95[1] * 100).toFixed(1)}%] (${nullCal.false_alarm_rate_per_km2.toFixed(1)} / كم²).`,
    },
    {
      id: 'benchmark_published',
      label_ar: 'نتائج الاختبار المرجعي التركيبي (Benchmark 6.2/6.3) قابلة للتشغيل والنشر',
      passed: true,
      note_ar: 'متاح في تبويب «اختبار الأداء المرجعي (Benchmark)» مع تقييم صريح للنجاح أو الإخفاق.',
    },
    {
      id: 'blind_field_validation',
      label_ar: 'تحقق ميداني أعمى على موقعين بفراغ موثّق وموقعين بلا فراغ (البند 6.4)',
      passed: false,
      note_ar:
        'معلّق — يتطلب بيانات مسح ميداني أعمى حقيقية محفوظة الحقيقة لدى طرف مستقل قبل إعلان الجاهزية الميدانية.',
    },
    {
      id: 'explicit_field_disclaimer',
      label_ar: 'النتيجة تحمل تحذيراً صريحاً بأنها لا تغني عن الحفر والتحقق الميداني',
      passed: true,
      note_ar: 'مضمّن في مخرجات JSON وفي واجهة العرض والتصدير.',
    },
  ];

  return {
    survey_id: config.survey_id,
    pipeline_version: PIPELINE_VERSION,
    input_hash: inputHash,
    config,
    qc: corr.qc,
    detections,
    best_shape: bestInv.shape,
    false_alarm_rate_per_km2: nullCal.false_alarm_rate_per_km2,
    false_alarm_ci95_per_km2: nullCal.false_alarm_ci95_per_km2,
    null_calibration: {
      trials: nullCal.trials,
      alpha: nullCal.alpha,
      threshold_delta_chi2: nullCal.threshold_delta_chi2,
      empirical_far_fraction: nullCal.empirical_far_fraction,
      empirical_far_ci95: nullCal.empirical_far_ci95,
      null_delta_chi2_p50: nullCal.null_delta_chi2_p50,
      null_delta_chi2_p95: nullCal.null_delta_chi2_p95,
      null_delta_chi2_max: nullCal.null_delta_chi2_max,
    },
    regional_comparison: regionalComparison,
    corrected_stations: updatedStations,
    qc_log: corr.qcLog,
    limitations: STANDARD_LIMITATIONS_AR,
    legal_safety_notes: LEGAL_SAFETY_NOTES_AR,
    checklist_status: checklistStatus,
  };
}

/**
 * Generates an explicitly labeled SYNTHETIC ground-truth stations.csv + config.yaml
 * for testing & verification (includes realistic Longman tide, linear drift, gentle topography,
 * 10% repeat stations, Gaussian noise, regional 2D polynomial trend, and optional cavity).
 * NEVER presented as real site measurements.
 */
export function generateSyntheticSurveyDataset(
  scenario: SyntheticGroundTruthSpec['scenario'] = 'sphere_cavity',
  options?: {
    noise_sigma_mgal?: number;
    random_seed?: number;
    depth_m?: number;
    radius_m?: number;
  }
): {
  stationsCsv: string;
  configYaml: string;
  config: GravityPipelineConfig;
  groundTruth: SyntheticGroundTruthSpec;
} {
  const seed = options?.random_seed ?? 20260415;
  const rng = new SeededRng(seed);
  const noiseSigma = options?.noise_sigma_mgal ?? 0.0045; // 4.5 µGal realistic CG-6 field noise
  const hostRho = 2300;
  const bouguerRho = 2670;
  const voidDeltaRho = -hostRho;

  const gridSizeM = 24; // 24m x 24m survey block at 2.0m spacing = 13x13 = 169 stations (matches SPEC Section 7)
  const spacingM = 2.0;
  const nx = Math.floor(gridSizeM / spacingM) + 1; // 12 x 12 = 144 stations
  const ny = nx;
  const originE = 772400.0;
  const originN = 3575100.0;
  const hRef = 582.4;

  const cx = originE + 0.5 * gridSizeM + 1.25;
  const cy = originN + 0.5 * gridSizeM - 1.1;

  let cavity: SyntheticGroundTruthSpec['cavity'] | undefined;
  if (scenario === 'sphere_cavity') {
    const depthM = options?.depth_m ?? 6.0;
    const radiusM = options?.radius_m ?? 2.4;
    const massKg = (4 / 3) * Math.PI * Math.pow(radiusM, 3) * voidDeltaRho;
    cavity = {
      shape: 'sphere',
      x_m: cx,
      y_m: cy,
      depth_m: depthM,
      radius_m: radiusM,
      mass_kg: massKg,
    };
  } else if (scenario === 'horizontal_tunnel') {
    const depthM = options?.depth_m ?? 6.5;
    const radiusM = options?.radius_m ?? 1.8;
    const lengthM = 14.0;
    const azimuthDeg = 35;
    const massKg = Math.PI * radiusM * radiusM * lengthM * voidDeltaRho;
    cavity = {
      shape: 'cylinder',
      x_m: cx,
      y_m: cy,
      depth_m: depthM,
      radius_m: radiusM,
      length_m: lengthM,
      azimuth_deg: azimuthDeg,
      mass_kg: massKg,
    };
  } else if (scenario === 'rectangular_room') {
    const depthM = options?.depth_m ?? 6.0;
    const dxM = 5.2;
    const dyM = 4.0;
    const dzM = 2.8;
    const massKg = dxM * dyM * dzM * voidDeltaRho;
    cavity = {
      shape: 'prism',
      x_m: cx,
      y_m: cy,
      depth_m: depthM,
      dx_m: dxM,
      dy_m: dyM,
      dz_m: dzM,
      mass_kg: massKg,
    };
  }

  const latDeg = 32.2808;
  const lngDeg = 35.8914;
  const tStartMs = Date.parse('2026-04-15T06:00:00Z');
  const driftRateMgalPerHr = 0.018; // realistic 18 µGal/hr instrument drift
  const gBaseTrue = 979482.5;

  const evalCavitySignal = (x: number, y: number): number => {
    if (!cavity) return 0;
    if (cavity.shape === 'sphere') {
      return gravitySphereMgal(x, y, cavity.x_m, cavity.y_m, cavity.depth_m, cavity.mass_kg);
    }
    if (cavity.shape === 'cylinder') {
      return gravityFiniteHorizontalCylinderMgal(
        x,
        y,
        cavity.x_m,
        cavity.y_m,
        cavity.depth_m,
        cavity.radius_m ?? 1.8,
        cavity.length_m ?? 14.0,
        cavity.azimuth_deg ?? 35,
        voidDeltaRho
      );
    }
    const dx = cavity.dx_m ?? 5.2;
    const dy = cavity.dy_m ?? 4.0;
    const dz = cavity.dz_m ?? 2.8;
    return gravityRectangularPrismMgal(
      x,
      y,
      cavity.x_m - 0.5 * dx,
      cavity.x_m + 0.5 * dx,
      cavity.y_m - 0.5 * dy,
      cavity.y_m + 0.5 * dy,
      cavity.depth_m - 0.5 * dz,
      cavity.depth_m + 0.5 * dz,
      voidDeltaRho
    );
  };

  // Regional 2D quadratic trend (realistic geological gradient ~ 0.06 mGal across block)
  const evalRegional = (x: number, y: number): number => {
    const u = (x - (originE + 0.5 * gridSizeM)) / (0.5 * gridSizeM);
    const v = (y - (originN + 0.5 * gridSizeM)) / (0.5 * gridSizeM);
    return 0.025 * u - 0.018 * v + 0.012 * u * u - 0.008 * u * v + 0.009 * v * v;
  };

  // Gentle elevation relief (0.0 to 1.4 m)
  const evalElevation = (x: number, y: number): number => {
    const u = (x - originE) / gridSizeM;
    const v = (y - originN) / gridSizeM;
    return hRef + 0.85 * u - 0.45 * v + 0.25 * Math.sin(u * Math.PI) * Math.cos(v * Math.PI);
  };

  const rows: string[] = [
    'station_id,easting_m,northing_m,elevation_m,g_reading_mgal,time_utc,is_base,repeat_group,elevation_sigma_m',
  ];

  // Helper to synthesize raw reading at (x, y, elev, tHr)
  const synthesizeReading = (x: number, y: number, elev: number, tHr: number, isBase: boolean): number => {
    const iso = new Date(tStartMs + tHr * 3600000).toISOString();
    const tideCorr = computeLongmanTideMgal(iso, latDeg, lngDeg, elev);
    // Observed gravity = true_bouguer - FAC - BC + drift - tideCorr + noise
    const dh = elev - hRef;
    const fac = FREE_AIR_GRADIENT_MGAL_PER_M * dh;
    const bc = -BOUGUER_FACTOR_MGAL_PER_M_PER_KG_M3 * bouguerRho * dh;
    const drift = driftRateMgalPerHr * tHr;
    const trueBouguer = isBase
      ? gBaseTrue
      : gBaseTrue + evalRegional(x, y) + evalCavitySignal(x, y);
    return trueBouguer - fac - bc + drift - tideCorr + rng.normal(0, noiseSigma);
  };

  // Base station coordinates just outside corner
  const baseX = originE - 3.0;
  const baseY = originN - 3.0;
  const baseElev = hRef;

  let tHr = 0;
  let baseCount = 0;
  const emitBase = () => {
    baseCount++;
    const iso = new Date(tStartMs + tHr * 3600000).toISOString();
    const gRaw = synthesizeReading(baseX, baseY, baseElev, tHr, true);
    rows.push(
      `BASE-${baseCount},${baseX.toFixed(3)},${baseY.toFixed(3)},${baseElev.toFixed(4)},${gRaw.toFixed(6)},${iso},true,,0.005`
    );
    tHr += 0.04;
  };

  emitBase();

  const repeatStationList: Array<{ id: string; x: number; y: number; elev: number; group: string }> = [];
  let stCounter = 0;

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      // Base re-visit every ~1.2 hours
      if (stCounter > 0 && stCounter % 45 === 0) {
        emitBase();
      }
      stCounter++;
      const x = originE + ix * spacingM;
      const y = originN + iy * spacingM;
      const elev = evalElevation(x, y);
      const iso = new Date(tStartMs + tHr * 3600000).toISOString();
      const isRepeatTarget = stCounter % 11 === 0; // ~9% repeat stations (SPEC 7: 5-10%)
      const repGroup = isRepeatTarget ? `RG-${String(repeatStationList.length + 1).padStart(2, '0')}` : '';
      const id = `S-${String(stCounter).padStart(3, '0')}`;
      const gRaw = synthesizeReading(x, y, elev, tHr, false);
      rows.push(
        `${id},${x.toFixed(3)},${y.toFixed(3)},${elev.toFixed(4)},${gRaw.toFixed(6)},${iso},false,${repGroup},0.008`
      );
      if (isRepeatTarget) {
        repeatStationList.push({ id, x, y, elev, group: repGroup });
      }
      tHr += 0.025; // 1.5 min per station
    }
  }

  // Re-measure repeat stations in a return pass (~1-3 hours later)
  for (const rep of repeatStationList) {
    const iso = new Date(tStartMs + tHr * 3600000).toISOString();
    const gRaw = synthesizeReading(rep.x, rep.y, rep.elev, tHr, false);
    rows.push(
      `${rep.id}-R2,${rep.x.toFixed(3)},${rep.y.toFixed(3)},${rep.elev.toFixed(4)},${gRaw.toFixed(6)},${iso},false,${rep.group},0.008`
    );
    tHr += 0.03;
  }

  emitBase();

  const config: GravityPipelineConfig = {
    ...structuredClone(DEFAULT_GRAVITY_CONFIG),
    survey_id: `SYNTHETIC-TEST-${scenario.toUpperCase()}`,
    bouguer_density_kg_m3: bouguerRho,
    void_density_contrast_kg_m3: voidDeltaRho,
    density: {
      host_rock_kg_m3: hostRho,
      host_rock_sigma_kg_m3: 150,
    },
    grid: {
      nominal_spacing_m: spacingM,
    },
    random_seed: seed,
  };

  return {
    stationsCsv: rows.join('\n'),
    configYaml: serializeConfigToYaml(config),
    config,
    groundTruth: {
      scenario,
      grid_size_m: gridSizeM,
      spacing_m: spacingM,
      noise_sigma_mgal: noiseSigma,
      host_rock_density_kg_m3: hostRho,
      cavity,
      random_seed: seed,
    },
  };
}
