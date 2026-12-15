export type CavityShape = 'sphere' | 'cylinder' | 'prism';

export type TidalModel = 'longman' | 'none';
export type DriftModel = 'linear' | 'poly2' | 'piecewise';
export type RegionalMethod = 'polynomial' | 'upward_continuation';

export interface RawGravityStation {
  station_id: string;
  easting_m: number;
  northing_m: number;
  elevation_m: number;
  g_reading_mgal: number;
  time_utc: string;
  is_base: boolean;
  repeat_group?: string;
  elevation_sigma_m?: number;
}

export interface DemTerrainPoint {
  easting_m: number;
  northing_m: number;
  elevation_m: number;
  cell_size_m?: number;
}

export interface GravityPipelineConfig {
  survey_id: string;
  instrument: {
    name: string;
    model: string;
    scale_factor: number;
    declared_sigma_mgal: number;
  };
  density: {
    host_rock_kg_m3: number;
    host_rock_sigma_kg_m3: number;
  };
  bouguer_density_kg_m3: number;
  void_density_contrast_kg_m3: number;
  tidal_model: TidalModel;
  drift_model: DriftModel;
  site_location: {
    latitude_deg: number;
    longitude_deg: number;
  };
  grid: {
    nominal_spacing_m: number;
  };
  regional: {
    degree: 2 | 3;
    primary_method: RegionalMethod;
    upward_continuation_height_m: number;
  };
  inversion: {
    shapes: CavityShape[];
    min_depth_m: number;
    max_depth_m: number;
    boundary_margin_m: number;
    multi_start_count: number;
    mcmc_samples: number;
  };
  detection: {
    target_false_alarm_alpha: number;
    null_calibration_trials: number;
    outlier_sigma_threshold: number;
  };
  random_seed: number;
}

export const DEFAULT_GRAVITY_CONFIG: GravityPipelineConfig = {
  survey_id: 'MICROGRAV-SURVEY-001',
  instrument: {
    name: 'Scintrex CG-6 Autograv',
    model: 'CG-6',
    scale_factor: 1.0,
    declared_sigma_mgal: 0.005, // 5 µGal
  },
  density: {
    host_rock_kg_m3: 2300,
    host_rock_sigma_kg_m3: 150,
  },
  bouguer_density_kg_m3: 2670,
  void_density_contrast_kg_m3: -2300, // Air-filled void in 2300 kg/m³ rock
  tidal_model: 'longman',
  drift_model: 'linear',
  site_location: {
    latitude_deg: 32.2808,
    longitude_deg: 35.8914,
  },
  grid: {
    nominal_spacing_m: 2.0,
  },
  regional: {
    degree: 2,
    primary_method: 'polynomial',
    upward_continuation_height_m: 18.0,
  },
  inversion: {
    shapes: ['sphere', 'cylinder', 'prism'],
    min_depth_m: 1.5,
    max_depth_m: 15.0,
    boundary_margin_m: 1.0,
    multi_start_count: 50,
    mcmc_samples: 1200,
  },
  detection: {
    target_false_alarm_alpha: 0.05,
    null_calibration_trials: 120,
    outlier_sigma_threshold: 3.0,
  },
  random_seed: 20260415,
};

export interface QcLogEntry {
  timestamp_utc: string;
  station_id: string;
  repeat_group: string;
  action: 'kept' | 'removed' | 'merged_repeat' | 'warning';
  reason: string;
  observed_mgal: number;
  deviation_mgal?: number;
  threshold_mgal?: number;
}

export interface CorrectedStation {
  station_id: string;
  easting_m: number;
  northing_m: number;
  elevation_m: number;
  elevation_sigma_m: number | null;
  time_utc: string;
  repeat_count: number;
  g_raw_scaled_mgal: number;
  tide_correction_mgal: number;
  drift_correction_mgal: number;
  free_air_correction_mgal: number;
  bouguer_correction_mgal: number;
  terrain_correction_mgal: number;
  bouguer_anomaly_mgal: number;
  regional_poly_mgal: number;
  residual_poly_mgal: number;
  regional_uc_mgal: number;
  residual_uc_mgal: number;
  modeled_cavity_mgal: number;
  misfit_mgal: number;
}

export interface SecondarySolution {
  x_m: number;
  y_m: number;
  depth_m: number;
  mass_kg: number;
  delta_chi2: number;
  distance_from_primary_m: number;
}

export interface GeometryParams {
  // Sphere: radius derived from mass & density contrast
  // Cylinder: horizontal finite cylinder (tunnel)
  azimuth_deg?: number;
  length_m?: number;
  cylinder_radius_m?: number;
  // Prism: rectangular room
  prism_dx_m?: number;
  prism_dy_m?: number;
  prism_dz_m?: number;
}

export interface GravityDetection {
  shape: CavityShape;
  x_m: number;
  y_m: number;
  depth_m: number;
  mass_kg: number;
  equivalent_radius_m: number;
  delta_chi2: number;
  threshold: number;
  p_value_empirical: number;
  ci90: {
    x: [number, number];
    y: [number, number];
    depth: [number, number];
    mass_kg: [number, number];
    equivalent_radius_m: [number, number];
  };
  jacobian_sigma: {
    x_m: number;
    y_m: number;
    depth_m: number;
    mass_kg: number;
  };
  geometry_params?: GeometryParams;
  rms_misfit_mgal: number;
  decision: 'cavity' | 'rejected';
  decision_checks: {
    above_threshold: boolean;
    negative_mass: boolean;
    inside_survey_bounds: boolean;
    within_depth_bounds: boolean;
  };
  secondary_solutions: SecondarySolution[];
}

export interface RegionalSensitivityComparison {
  polynomial_degree: 2 | 3;
  upward_continuation_height_m: number;
  poly_best_x_m: number;
  poly_best_y_m: number;
  poly_best_depth_m: number;
  poly_delta_chi2: number;
  uc_best_x_m: number;
  uc_best_y_m: number;
  uc_best_depth_m: number;
  uc_delta_chi2: number;
  horizontal_shift_m: number;
  depth_shift_m: number;
  sensitivity_assessment: 'stable' | 'moderate_shift' | 'high_sensitivity';
}

export interface ChecklistItemStatus {
  id: string;
  label_ar: string;
  passed: boolean;
  note_ar: string;
}

export interface GravityQcSummary {
  sigma_mgal: number;
  sigma_source: 'repeat_stations' | 'declared_fallback';
  repeat_pairs_used: number;
  drift_residual_rms_mgal: number;
  drift_rate_mgal_per_hr: number;
  tidal_correction_range_mgal: number;
  terrain_correction_applied: boolean;
  terrain_correction_max_mgal: number;
  total_raw_rows: number;
  base_readings_count: number;
  survey_stations_count: number;
  removed_stations: number;
  survey_area_m2: number;
  survey_area_km2: number;
  bounds_m: {
    min_x: number;
    max_x: number;
    min_y: number;
    max_y: number;
    min_elev: number;
    max_elev: number;
  };
  warnings: string[];
}

export interface GravityPipelineOutput {
  survey_id: string;
  pipeline_version: string;
  input_hash: string;
  config: GravityPipelineConfig;
  qc: GravityQcSummary;
  detections: GravityDetection[];
  best_shape: CavityShape;
  false_alarm_rate_per_km2: number;
  false_alarm_ci95_per_km2: [number, number];
  null_calibration: {
    trials: number;
    alpha: number;
    threshold_delta_chi2: number;
    empirical_far_fraction: number;
    empirical_far_ci95: [number, number];
    null_delta_chi2_p50: number;
    null_delta_chi2_p95: number;
    null_delta_chi2_max: number;
  };
  regional_comparison: RegionalSensitivityComparison;
  corrected_stations: CorrectedStation[];
  qc_log: QcLogEntry[];
  limitations: string[];
  legal_safety_notes: string[];
  checklist_status: ChecklistItemStatus[];
}

export interface SyntheticGroundTruthSpec {
  scenario: 'sphere_cavity' | 'horizontal_tunnel' | 'rectangular_room' | 'null_no_cavity';
  grid_size_m: number;
  spacing_m: number;
  noise_sigma_mgal: number;
  host_rock_density_kg_m3: number;
  cavity?: {
    shape: CavityShape;
    x_m: number;
    y_m: number;
    depth_m: number;
    radius_m?: number; // sphere or cylinder
    length_m?: number; // cylinder
    azimuth_deg?: number; // cylinder
    dx_m?: number; // prism
    dy_m?: number; // prism
    dz_m?: number; // prism
    mass_kg: number;
  };
  random_seed: number;
}

export interface BenchmarkRequest {
  depths_m: number[];
  radius_m: number;
  noise_levels_mgal: number[];
  shapes: CavityShape[];
  detection_trials_per_cell: number;
  null_trials_per_noise: number;
  grid_size_m: number;
  spacing_m: number;
  random_seed: number;
}

export interface BenchmarkCellResult {
  shape: CavityShape;
  depth_m: number;
  radius_m: number;
  noise_mgal: number;
  peak_signal_mgal: number;
  snr_peak: number;
  trials: number;
  detected_count: number;
  detection_rate_pct: number;
  empirical_far_pct: number;
  empirical_far_ci95_pct: [number, number];
  false_alarm_rate_per_km2: number;
  median_loc_error_m: number | null;
  p90_loc_error_m: number | null;
  median_depth_error_pct: number | null;
  median_mass_error_pct: number | null;
  meets_spec_criteria: boolean | null; // null if outside primary acceptance window (e.g. z > 8m or noise > 5 uGal)
}

export interface BenchmarkAcceptanceCheck {
  criterion_ar: string;
  target: string;
  observed: string;
  passed: boolean;
}

export interface BenchmarkReport {
  pipeline_version: string;
  random_seed: number;
  elapsed_ms: number;
  config: BenchmarkRequest;
  cells: BenchmarkCellResult[];
  acceptance_checks: BenchmarkAcceptanceCheck[];
  overall_passed: boolean;
  notes: string[];
}
