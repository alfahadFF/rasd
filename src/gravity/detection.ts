import {
  buildPolyBasisContext,
  fastSphereVariableProjectionFit,
  type StationObs,
} from './inversion';
import { quantileSorted, SeededRng, wilsonCi95 } from './prng';
import type { GravityPipelineConfig } from './types';

export interface NullCalibrationResult {
  trials: number;
  alpha: number;
  threshold_delta_chi2: number;
  sorted_null_delta_chi2: number[];
  empirical_far_fraction: number;
  empirical_far_ci95: [number, number];
  false_alarm_rate_per_km2: number;
  false_alarm_ci95_per_km2: [number, number];
  null_delta_chi2_p50: number;
  null_delta_chi2_p95: number;
  null_delta_chi2_max: number;
}

/**
 * Calibrates the ΔChi² detection threshold via Monte Carlo cavity-free (null) trials
 * generated on the EXACT same survey station geometry and empirical measurement noise σ (SPEC Section 5.3).
 */
export function calibrateNullThreshold(
  stationCoords: Array<{ x: number; y: number }>,
  sigmaMgal: number,
  config: GravityPipelineConfig,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  surveyAreaKm2: number,
  rng: SeededRng
): NullCalibrationResult {
  const nTrials = Math.max(40, config.detection.null_calibration_trials);
  const alpha = config.detection.target_false_alarm_alpha;

  // Build polynomial basis once for the fixed survey geometry
  const dummyStations: StationObs[] = stationCoords.map((c) => ({ x: c.x, y: c.y, g: 0 }));
  const basePolyCtx = buildPolyBasisContext(dummyStations, config.regional.degree);

  const invBounds = {
    minX: bounds.minX + config.inversion.boundary_margin_m,
    maxX: bounds.maxX - config.inversion.boundary_margin_m,
    minY: bounds.minY + config.inversion.boundary_margin_m,
    maxY: bounds.maxY - config.inversion.boundary_margin_m,
    minZ: config.inversion.min_depth_m,
    maxZ: config.inversion.max_depth_m,
  };
  // Guard if survey is very narrow relative to margin
  if (invBounds.maxX <= invBounds.minX + 1) {
    invBounds.minX = bounds.minX;
    invBounds.maxX = bounds.maxX;
  }
  if (invBounds.maxY <= invBounds.minY + 1) {
    invBounds.minY = bounds.minY;
    invBounds.maxY = bounds.maxY;
  }

  const nullStats: number[] = new Array(nTrials);

  for (let t = 0; t < nTrials; t++) {
    // Pure zero-cavity noise + mild random regional trend (absorbed by Variable Projection)
    const trialStations: StationObs[] = stationCoords.map((c) => ({
      x: c.x,
      y: c.y,
      g: rng.normal(0, sigmaMgal),
    }));
    const trialCtx = buildPolyBasisContext(trialStations, config.regional.degree);
    // Reuse geometry basis scale
    trialCtx.cx = basePolyCtx.cx;
    trialCtx.cy = basePolyCtx.cy;
    trialCtx.scale = basePolyCtx.scale;

    const fit = fastSphereVariableProjectionFit(
      trialStations,
      trialCtx,
      sigmaMgal,
      invBounds,
      true,
      true
    );
    nullStats[t] = fit.delta_chi2;
  }

  nullStats.sort((a, b) => a - b);

  // Empirical (1 - alpha) quantile threshold (e.g., 95th percentile for alpha = 0.05)
  const threshold = quantileSorted(nullStats, 1 - alpha);

  // Count strict exceedances for honest empirical false alarm rate & Wilson 95% CI
  let exceedances = 0;
  for (let i = 0; i < nTrials; i++) {
    if (nullStats[i] > threshold) exceedances++;
  }
  const empFar = exceedances / nTrials;
  const ci95 = wilsonCi95(exceedances, nTrials);

  const areaKm2 = Math.max(1e-7, surveyAreaKm2);
  // Expected false alarms per km^2 = P(false alarm per survey) / survey_area_km2
  // Also cap display stability cleanly when survey area is tiny
  const farPerKm2 = empFar / areaKm2;
  const farCi95PerKm2: [number, number] = [ci95[0] / areaKm2, ci95[1] / areaKm2];

  return {
    trials: nTrials,
    alpha,
    threshold_delta_chi2: threshold,
    sorted_null_delta_chi2: nullStats,
    empirical_far_fraction: empFar,
    empirical_far_ci95: ci95,
    false_alarm_rate_per_km2: farPerKm2,
    false_alarm_ci95_per_km2: farCi95PerKm2,
    null_delta_chi2_p50: quantileSorted(nullStats, 0.5),
    null_delta_chi2_p95: quantileSorted(nullStats, 0.95),
    null_delta_chi2_max: nullStats[nullStats.length - 1] ?? 0,
  };
}

/**
 * Computes empirical p-value from sorted null ΔChi² distribution:
 * p = (count(null >= observed) + 1) / (N + 1)
 */
export function computeEmpiricalPValue(
  observedDeltaChi2: number,
  sortedNull: number[]
): number {
  const n = sortedNull.length;
  if (n === 0) return 1;
  let geCount = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (sortedNull[i] >= observedDeltaChi2) geCount++;
    else break;
  }
  return (geCount + 1) / (n + 1);
}

/**
 * Applies all 4 mandatory SPEC Section 5.3 decision criteria.
 */
export function evaluateDetectionDecision(params: {
  deltaChi2: number;
  threshold: number;
  massKg: number;
  xM: number;
  yM: number;
  depthM: number;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  marginM: number;
  minDepthM: number;
  maxDepthM: number;
}): {
  decision: 'cavity' | 'rejected';
  checks: {
    above_threshold: boolean;
    negative_mass: boolean;
    inside_survey_bounds: boolean;
    within_depth_bounds: boolean;
  };
} {
  const above_threshold = params.deltaChi2 > params.threshold;
  const negative_mass = params.massKg < 0;

  const effMarginX = Math.min(params.marginM, (params.bounds.maxX - params.bounds.minX) * 0.15);
  const effMarginY = Math.min(params.marginM, (params.bounds.maxY - params.bounds.minY) * 0.15);
  const inside_survey_bounds =
    params.xM >= params.bounds.minX + effMarginX * 0.5 &&
    params.xM <= params.bounds.maxX - effMarginX * 0.5 &&
    params.yM >= params.bounds.minY + effMarginY * 0.5 &&
    params.yM <= params.bounds.maxY - effMarginY * 0.5;

  const within_depth_bounds =
    params.depthM >= params.minDepthM && params.depthM <= params.maxDepthM;

  const decision: 'cavity' | 'rejected' =
    above_threshold && negative_mass && inside_survey_bounds && within_depth_bounds
      ? 'cavity'
      : 'rejected';

  return {
    decision,
    checks: {
      above_threshold,
      negative_mass,
      inside_survey_bounds,
      within_depth_bounds,
    },
  };
}
