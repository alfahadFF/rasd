import { mean, median, rms } from './prng';
import type {
  CorrectedStation,
  DemTerrainPoint,
  GravityPipelineConfig,
  GravityQcSummary,
  QcLogEntry,
  RawGravityStation,
} from './types';

export const GRAVITATIONAL_CONSTANT = 6.67430e-11; // m^3 / (kg s^2)
export const FREE_AIR_GRADIENT_MGAL_PER_M = 0.3086;
export const BOUGUER_FACTOR_MGAL_PER_M_PER_KG_M3 =
  2 * Math.PI * GRAVITATIONAL_CONSTANT * 1e5; // 4.193586e-5 mGal / (m * kg/m^3)

/**
 * Longman (1959) analytical lunisolar tidal gravity acceleration (JGR 64(12): 2351-2355).
 * Returns the tidal correction in mGal to be ADDED to an observed downward gravity reading
 * to remove Earth-tide variation (includes standard elastic Earth gravimetric factor delta = 1.16).
 */
export function computeLongmanTideMgal(
  timeUtcIso: string,
  latitudeDeg: number,
  longitudeDeg: number,
  elevationM = 0
): number {
  const ms = Date.parse(timeUtcIso);
  if (Number.isNaN(ms)) return 0;

  // Julian Date and Julian centuries since 1899-12-31 12:00 UTC (JD 2415020.0) per Longman (1959)
  const jd = ms / 86400000 + 2440587.5;
  const T = (jd - 2415020.0) / 36525.0;
  const T2 = T * T;
  const T3 = T2 * T;
  const deg2rad = Math.PI / 180;

  const mod2Pi = (rad: number): number => {
    const r = rad % (2 * Math.PI);
    return r < 0 ? r + 2 * Math.PI : r;
  };

  // Mean longitudes (radians)
  const s = mod2Pi((270.43659 + 481267.89057 * T + 0.00198 * T2 + 0.000002 * T3) * deg2rad); // Moon mean longitude
  const p = mod2Pi((334.32956 + 4069.03403 * T - 0.01032 * T2 - 0.000012 * T3) * deg2rad); // Moon perigee
  const h = mod2Pi((279.69668 + 36000.76892 * T + 0.0003 * T2) * deg2rad); // Sun mean longitude
  const N = mod2Pi((259.18328 - 1934.14201 * T + 0.00208 * T2 + 0.000002 * T3) * deg2rad); // Moon ascending node
  const p1 = mod2Pi((281.22083 + 1.719175 * T + 0.000453 * T2 + 0.000003 * T3) * deg2rad); // Sun perigee

  // Obliquity of ecliptic and inclination of Moon's orbit to equator
  const omega = 23.452 * deg2rad;
  const iOrbit = 5.145 * deg2rad;
  const cosI = Math.cos(omega) * Math.cos(iOrbit) - Math.sin(omega) * Math.sin(iOrbit) * Math.cos(N);
  const I = Math.acos(Math.max(-1, Math.min(1, cosI)));
  const sinI = Math.sin(I);

  const nu = Math.asin(Math.max(-1, Math.min(1, (Math.sin(iOrbit) * Math.sin(N)) / Math.max(1e-9, sinI))));

  // Greenwich Mean Sidereal Time + local longitude -> local sidereal angle chi
  const dDays = jd - 2415020.0;
  const hoursUtc = ((dDays - Math.floor(dDays)) * 24 + 12) % 24;
  const tHour = hoursUtc * 15 * deg2rad + longitudeDeg * deg2rad; // local hour angle reference
  const chi = tHour + h - nu;

  // Moon true longitude & distance
  const eMoon = 0.0549;
  const mCorr = 0.074804;
  const lambdaMoon =
    s +
    2 * eMoon * Math.sin(s - p) +
    1.25 * eMoon * eMoon * Math.sin(2 * (s - p)) +
    1.875 * mCorr * eMoon * Math.sin(s - 2 * h + p) +
    (11 / 8) * mCorr * mCorr * Math.sin(2 * (s - h));

  const sinAlpha = (Math.sin(omega) * Math.sin(N)) / Math.max(1e-9, sinI);
  const alpha = Math.asin(Math.max(-1, Math.min(1, sinAlpha)));
  const xi = N - alpha;
  const sigmaMoon = lambdaMoon - xi;

  const aMoon = 3.84402e8; // m
  const invDMoon =
    (1 / (aMoon * (1 - eMoon * eMoon))) *
    (1 +
      eMoon * Math.cos(s - p) +
      eMoon * eMoon * Math.cos(2 * (s - p)) +
      (15 / 8) * mCorr * eMoon * Math.cos(s - 2 * h + p) +
      mCorr * mCorr * Math.cos(2 * (s - h)));
  const dMoon = 1 / invDMoon;

  // Sun true longitude & distance
  const eSun = 0.01675;
  const lambdaSun = h + 2 * eSun * Math.sin(h - p1);
  const aSun = 1.49598e11; // m
  const invDSun = (1 / (aSun * (1 - eSun * eSun))) * (1 + eSun * Math.cos(h - p1));
  const dSun = 1 / invDSun;

  // Geocentric latitude & radius
  const phi = latitudeDeg * deg2rad;
  const rEarth = 6378137.0 * (1 - 0.00335281 * Math.sin(phi) * Math.sin(phi)) + elevationM;

  // Cosine of zenith angle of Moon (cos theta_m)
  const cosThetaM =
    Math.sin(phi) * sinI * Math.sin(sigmaMoon) +
    Math.cos(phi) *
      (Math.pow(Math.cos(I / 2), 2) * Math.cos(sigmaMoon - chi) +
        Math.pow(Math.sin(I / 2), 2) * Math.cos(sigmaMoon + chi));

  // Cosine of zenith angle of Sun (cos theta_s)
  const chiSun = tHour + h;
  const cosThetaS =
    Math.sin(phi) * Math.sin(omega) * Math.sin(lambdaSun) +
    Math.cos(phi) *
      (Math.pow(Math.cos(omega / 2), 2) * Math.cos(lambdaSun - chiSun) +
        Math.pow(Math.sin(omega / 2), 2) * Math.cos(lambdaSun + chiSun));

  // Upward tidal gravity acceleration (m/s^2)
  const GM_MOON = 4.902800066e12; // m^3 / s^2
  const GM_SUN = 1.32712440018e20; // m^3 / s^2

  const gMoonUp =
    (GM_MOON * rEarth / Math.pow(dMoon, 3)) * (3 * cosThetaM * cosThetaM - 1) +
    (1.5 * GM_MOON * rEarth * rEarth / Math.pow(dMoon, 4)) *
      (5 * Math.pow(cosThetaM, 3) - 3 * cosThetaM);

  const gSunUp =
    (GM_SUN * rEarth / Math.pow(dSun, 3)) * (3 * cosThetaS * cosThetaS - 1);

  // Gravimetric factor delta = 1.16 for elastic Earth; convert m/s^2 -> mGal (1e5)
  // An upward tidal pull reduces downward observed gravity, so adding +delta*(g_up) restores tide-free gravity.
  const GRAVIMETRIC_FACTOR = 1.16;
  return GRAVIMETRIC_FACTOR * (gMoonUp + gSunUp) * 1e5;
}

/**
 * Simple linear system solver (Gaussian elimination with partial pivoting).
 */
export function solveLinearSystem(A: number[][], b: number[], ridge = 1e-12): number[] {
  const n = b.length;
  const M: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    M[i] = new Array(n + 1);
    for (let j = 0; j < n; j++) {
      M[i][j] = A[i][j] + (i === j ? ridge : 0);
    }
    M[i][n] = b[i];
  }

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-18) continue;

    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      M[r][col] = 0;
      for (let c = col + 1; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let c = r + 1; c < n; c++) {
      sum -= M[r][c] * x[c];
    }
    const diag = M[r][r];
    x[r] = Math.abs(diag) > 1e-18 ? sum / diag : 0;
  }
  return x;
}

/**
 * Invert an n x n symmetric positive-definite matrix using Gauss-Jordan elimination.
 */
export function invertMatrix(A: number[][], ridge = 1e-12): number[][] {
  const n = A.length;
  const aug: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    aug[i] = new Array(2 * n).fill(0);
    for (let j = 0; j < n; j++) {
      aug[i][j] = A[i][j] + (i === j ? ridge : 0);
    }
    aug[i][n + i] = 1;
  }

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(aug[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
    const pivot = aug[col][col];
    if (Math.abs(pivot) < 1e-18) continue;
    for (let c = 0; c < 2 * n; c++) aug[col][c] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let c = 0; c < 2 * n; c++) aug[r][c] -= factor * aug[col][c];
    }
  }

  return aug.map((row) => row.slice(n));
}

/**
 * Least-squares solve min ||X beta - y||_2
 */
export function solveLeastSquares(X: number[][], y: number[], ridge = 1e-11): number[] {
  const m = X.length;
  const p = X[0].length;
  const XtX: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const Xty = new Array<number>(p).fill(0);

  for (let i = 0; i < m; i++) {
    const row = X[i];
    const yi = y[i];
    for (let j = 0; j < p; j++) {
      const xij = row[j];
      Xty[j] += xij * yi;
      for (let k = j; k < p; k++) {
        XtX[j][k] += xij * row[k];
      }
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) {
      XtX[j][k] = XtX[k][j];
    }
  }
  return solveLinearSystem(XtX, Xty, ridge);
}

/**
 * Compute normalized 2D polynomial basis row (degree 2 -> 6 terms, degree 3 -> 10 terms).
 */
export function buildPolyRow(
  x: number,
  y: number,
  cx: number,
  cy: number,
  scale: number,
  degree: 2 | 3
): number[] {
  const u = (x - cx) / scale;
  const v = (y - cy) / scale;
  if (degree === 2) {
    return [1, u, v, u * u, u * v, v * v];
  }
  return [1, u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v];
}

/**
 * Upward continuation of scattered gravity stations to height zUp > 0 via
 * equivalent-source radial kernel (exact harmonic Green's function for z=0 -> z=zUp).
 * Returns the smooth regional field evaluated at every station coordinate.
 */
export function computeUpwardContinuationRegional(
  xs: number[],
  ys: number[],
  values: number[],
  heightM: number
): number[] {
  const n = xs.length;
  if (n === 0) return [];
  const z = Math.max(2.0, heightM);
  const meanVal = mean(values);
  const centered = values.map((v) => v - meanVal);

  // Equivalent point-mass layer at depth z_eq = 0.5 * z_uc
  const zEq = Math.max(2.5, z * 0.6);
  const K: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const dx = xs[i] - xs[j];
      const dy = ys[i] - ys[j];
      const r2 = dx * dx + dy * dy + zEq * zEq;
      K[i][j] = zEq / Math.pow(r2, 1.5);
    }
  }
  // Regularized equivalent source weights so short-wavelength noise is suppressed
  const ridge = (1 / (zEq * zEq)) * 0.08;
  const weights = solveLinearSystem(K, centered, ridge);

  // Evaluate harmonic field upward-continued by height z (effective distance zEq + z)
  const zTotal = zEq + z;
  const regional = new Array<number>(n).fill(meanVal);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let j = 0; j < n; j++) {
      const dx = xs[i] - xs[j];
      const dy = ys[i] - ys[j];
      const r2 = dx * dx + dy * dy + zTotal * zTotal;
      acc += weights[j] * (zTotal / Math.pow(r2, 1.5));
    }
    regional[i] = meanVal + acc;
  }
  return regional;
}

/**
 * DEM Terrain Correction (always >= 0 mGal) using vertical prism columns around each station.
 */
export function computeTerrainCorrectionMgal(
  stationX: number,
  stationY: number,
  stationElev: number,
  demPoints: DemTerrainPoint[],
  densityKgM3: number
): number {
  if (!demPoints || demPoints.length === 0) return 0;

  let tcMgal = 0;
  for (let i = 0; i < demPoints.length; i++) {
    const p = demPoints[i];
    const dx = p.easting_m - stationX;
    const dy = p.northing_m - stationY;
    const r = Math.hypot(dx, dy);
    const cell = p.cell_size_m ?? 10;
    // Skip the cell containing the station itself to avoid singularity
    if (r < cell * 0.45) continue;

    const dh = Math.abs(p.elevation_m - stationElev);
    if (dh < 0.02) continue;

    // Exact vertical attraction of a vertical mass column of cross-sectional area cell^2 and height |dh|
    // Delta g_TC = G * rho * A * (1/r - 1/sqrt(r^2 + dh^2))  (always positive for both hills and valleys)
    const area = cell * cell;
    const term = 1 / r - 1 / Math.sqrt(r * r + dh * dh);
    tcMgal += GRAVITATIONAL_CONSTANT * densityKgM3 * area * term * 1e5;
  }
  return tcMgal;
}

export interface CorrectionsPipelineResult {
  stations: CorrectedStation[];
  qc: GravityQcSummary;
  qcLog: QcLogEntry[];
}

/**
 * Runs Steps 3.1 through 3.6 of SPEC.md:
 * Scale factor -> Longman Tide -> Base Drift -> Repeat QC & empirical sigma -> Free-Air -> Bouguer -> DEM Terrain -> Regional baseline.
 */
export function applyGravityCorrectionsAndQc(
  rawStations: RawGravityStation[],
  config: GravityPipelineConfig,
  demPoints?: DemTerrainPoint[]
): CorrectionsPipelineResult {
  const qcLog: QcLogEntry[] = [];
  const warnings: string[] = [];

  if (rawStations.length < 6) {
    throw new Error('عدد المحطات غير كافٍ للتحليل (مطلوب 6 محطات على الأقل).');
  }

  // Reference time t0 (hours since earliest reading)
  const timesMs = rawStations.map((s) => Date.parse(s.time_utc));
  const t0Ms = Math.min(...timesMs);
  const toHours = (iso: string) => (Date.parse(iso) - t0Ms) / 3600000;

  // Step 1: Scale factor & Longman Earth Tide
  const scaledAndTide = rawStations.map((s) => {
    const gScaled = s.g_reading_mgal * config.instrument.scale_factor;
    const tideCorr =
      config.tidal_model === 'longman'
        ? computeLongmanTideMgal(
            s.time_utc,
            config.site_location.latitude_deg,
            config.site_location.longitude_deg,
            s.elevation_m
          )
        : 0;
    return {
      raw: s,
      tHr: toHours(s.time_utc),
      gScaled,
      tideCorr,
      gTideCorrected: gScaled + tideCorr,
    };
  });

  const tideVals = scaledAndTide.map((s) => s.tideCorr);
  const tidalRangeMgal =
    tideVals.length > 0 ? Math.max(...tideVals) - Math.min(...tideVals) : 0;

  // Step 2: Instrument Drift Correction from base stations (SPEC Section 3.2)
  const baseRows = scaledAndTide
    .filter((s) => s.raw.is_base)
    .sort((a, b) => a.tHr - b.tHr);

  let driftResidualRmsMgal = 0;
  let driftRateMgalPerHr = 0;

  let evaluateDrift: (tHr: number) => number = () => 0;

  if (baseRows.length < 2) {
    warnings.push(
      `عدد قراءات محطة الأساس (${baseRows.length}) أقل من 2 — لا يمكن نمذجة الانجراف الزمني للجهاز بدقة (يُوصى بإعادة زيارة محطة الأساس كل 1–2 ساعة).`
    );
    if (baseRows.length === 1) {
      const b0 = baseRows[0].gTideCorrected;
      evaluateDrift = () => b0 - baseRows[0].gTideCorrected; // 0
    }
  } else {
    const baseT = baseRows.map((b) => b.tHr);
    const baseG = baseRows.map((b) => b.gTideCorrected);
    const gBase0 = baseG[0];
    const relG = baseG.map((g) => g - gBase0);

    // Check max time gap between consecutive base visits
    let maxBaseGapHr = 0;
    for (let i = 1; i < baseT.length; i++) {
      maxBaseGapHr = Math.max(maxBaseGapHr, baseT[i] - baseT[i - 1]);
    }
    if (maxBaseGapHr > 2.5) {
      warnings.push(
        `أكبر فاصل زمني بين قراءات محطة الأساس هو ${maxBaseGapHr.toFixed(1)} ساعة (الموصى به في المواصفة 1–2 ساعة).`
      );
    }

    if (config.drift_model === 'piecewise') {
      evaluateDrift = (tHr: number): number => {
        if (tHr <= baseT[0]) {
          const dt = baseT[1] - baseT[0];
          const slope = dt > 1e-6 ? (relG[1] - relG[0]) / dt : 0;
          return relG[0] + slope * (tHr - baseT[0]);
        }
        for (let i = 0; i < baseT.length - 1; i++) {
          if (tHr <= baseT[i + 1]) {
            const dt = baseT[i + 1] - baseT[i];
            const frac = dt > 1e-6 ? (tHr - baseT[i]) / dt : 0;
            return relG[i] + frac * (relG[i + 1] - relG[i]);
          }
        }
        const n = baseT.length;
        const dt = baseT[n - 1] - baseT[n - 2];
        const slope = dt > 1e-6 ? (relG[n - 1] - relG[n - 2]) / dt : 0;
        return relG[n - 1] + slope * (tHr - baseT[n - 1]);
      };
      // Check linear residual RMS for QC verification
      const Xlin = baseT.map((t) => [1, t]);
      const betaLin = solveLeastSquares(Xlin, relG);
      driftRateMgalPerHr = betaLin[1];
      driftResidualRmsMgal = rms(baseT.map((t, i) => relG[i] - (betaLin[0] + betaLin[1] * t)));
    } else if (config.drift_model === 'poly2' && baseRows.length >= 3) {
      const X = baseT.map((t) => [1, t, t * t]);
      const beta = solveLeastSquares(X, relG);
      driftRateMgalPerHr = beta[1];
      evaluateDrift = (tHr: number) => beta[0] + beta[1] * tHr + beta[2] * tHr * tHr;
      driftResidualRmsMgal = rms(baseT.map((t, i) => relG[i] - evaluateDrift(t)));
    } else {
      const X = baseT.map((t) => [1, t]);
      const beta = solveLeastSquares(X, relG);
      driftRateMgalPerHr = beta[1];
      evaluateDrift = (tHr: number) => beta[0] + beta[1] * tHr;
      driftResidualRmsMgal = rms(baseT.map((t, i) => relG[i] - evaluateDrift(t)));
    }

    if (driftResidualRmsMgal > config.instrument.declared_sigma_mgal * 1.5) {
      warnings.push(
        `بقايا الانجراف عند محطة الأساس (${(driftResidualRmsMgal * 1000).toFixed(2)} µGal) تتجاوز ضجيج الجهاز المعلن (${(config.instrument.declared_sigma_mgal * 1000).toFixed(1)} µGal) — يُنصح بمراجعة سجل القراءات أو استخدام انجراف متعدد القطع.`
      );
    }
  }

  // Apply drift correction to every non-base station
  const surveyReadings = scaledAndTide
    .filter((s) => !s.raw.is_base)
    .map((s) => {
      const driftVal = evaluateDrift(s.tHr);
      const driftCorr = -driftVal;
      return {
        ...s,
        driftCorr,
        gDriftTideCorrected: s.gTideCorrected + driftCorr,
      };
    });

  if (surveyReadings.length < 6) {
    throw new Error('عدد محطات المسح (غير الأساس) أقل من 6 محطات.');
  }

  // Check elevation_sigma_m warnings (SPEC 3.4: 1 cm ~ 3 uGal)
  const poorElevStations = surveyReadings.filter(
    (s) => s.raw.elevation_sigma_m !== undefined && s.raw.elevation_sigma_m > 0.015
  );
  if (poorElevStations.length > 0) {
    const worstCm = Math.max(...poorElevStations.map((s) => (s.raw.elevation_sigma_m ?? 0) * 100));
    warnings.push(
      `تحذير دقة الارتفاع: ${poorElevStations.length} محطة تزيد دقة ارتفاعها عن 1.5 سم (الأسوأ ${worstCm.toFixed(1)} سم ≈ ${(worstCm * 3.086).toFixed(1)} µGal). الخطأ الرأسي يضعف كشف التجاويف.`
    );
  }

  // Step 3: Repeat-station QC outlier rejection & empirical noise sigma (SPEC 3.1 & 3.5)
  const repeatGroups = new Map<string, typeof surveyReadings>();
  const singleReadings: typeof surveyReadings = [];

  for (const r of surveyReadings) {
    if (r.raw.repeat_group && r.raw.repeat_group.trim().length > 0) {
      const key = r.raw.repeat_group.trim();
      const arr = repeatGroups.get(key) ?? [];
      arr.push(r);
      repeatGroups.set(key, arr);
    } else {
      singleReadings.push(r);
    }
  }

  // Initial robust noise estimate from all raw repeat diffs (MAD / 0.6745 / sqrt(2))
  const rawPairDiffs: number[] = [];
  for (const [, grp] of repeatGroups) {
    if (grp.length >= 2) {
      for (let i = 1; i < grp.length; i++) {
        rawPairDiffs.push(Math.abs(grp[i].gDriftTideCorrected - grp[0].gDriftTideCorrected));
      }
    }
  }

  const madDiff = rawPairDiffs.length > 0 ? median(rawPairDiffs) : 0;
  const robustSigmaInit = Math.max(
    config.instrument.declared_sigma_mgal,
    (madDiff / 0.67448975) / Math.SQRT2
  );
  // Pair difference sigma is sqrt(2) * sigma; threshold for a pair difference or deviation from median
  const outlierThreshMgal =
    config.detection.outlier_sigma_threshold * robustSigmaInit * Math.SQRT2;

  let removedStationsCount = 0;
  const cleanedSurveyUnits: Array<{
    station_id: string;
    easting_m: number;
    northing_m: number;
    elevation_m: number;
    elevation_sigma_m: number | null;
    time_utc: string;
    repeat_count: number;
    gScaled: number;
    tideCorr: number;
    driftCorr: number;
    gDriftTideCorrected: number;
  }> = [];

  // Pool cleaned within-group variance for empirical sigma = sqrt(SS_within / df)
  // Note: for pairs (k=2), sqrt(sum((d_i)^2 / 2) / N_pairs) === RMS(diff) / sqrt(2)
  let withinGroupSumSq = 0;
  let withinGroupDf = 0;
  let repeatPairsUsed = 0;

  for (const s of singleReadings) {
    cleanedSurveyUnits.push({
      station_id: s.raw.station_id,
      easting_m: s.raw.easting_m,
      northing_m: s.raw.northing_m,
      elevation_m: s.raw.elevation_m,
      elevation_sigma_m: s.raw.elevation_sigma_m ?? null,
      time_utc: s.raw.time_utc,
      repeat_count: 1,
      gScaled: s.gScaled,
      tideCorr: s.tideCorr,
      driftCorr: s.driftCorr,
      gDriftTideCorrected: s.gDriftTideCorrected,
    });
  }

  for (const [groupKey, grp] of repeatGroups) {
    if (grp.length === 1) {
      const s = grp[0];
      cleanedSurveyUnits.push({
        station_id: s.raw.station_id,
        easting_m: s.raw.easting_m,
        northing_m: s.raw.northing_m,
        elevation_m: s.raw.elevation_m,
        elevation_sigma_m: s.raw.elevation_sigma_m ?? null,
        time_utc: s.raw.time_utc,
        repeat_count: 1,
        gScaled: s.gScaled,
        tideCorr: s.tideCorr,
        driftCorr: s.driftCorr,
        gDriftTideCorrected: s.gDriftTideCorrected,
      });
      continue;
    }

    // Check spatial consistency within repeat group
    const medG = median(grp.map((x) => x.gDriftTideCorrected));
    const kept: typeof grp = [];

    if (grp.length === 2) {
      const diff = Math.abs(grp[1].gDriftTideCorrected - grp[0].gDriftTideCorrected);
      if (diff > outlierThreshMgal) {
        // Inconsistent repeat pair: remove both from inversion & log in qc_log per SPEC 3.1
        removedStationsCount += 2;
        for (const item of grp) {
          qcLog.push({
            timestamp_utc: item.raw.time_utc,
            station_id: item.raw.station_id,
            repeat_group: groupKey,
            action: 'removed',
            reason: `فرق قراءة مكررة غير متسقة (${(diff * 1000).toFixed(1)} µGal > حد ${(outlierThreshMgal * 1000).toFixed(1)} µGal)`,
            observed_mgal: item.gDriftTideCorrected,
            deviation_mgal: diff,
            threshold_mgal: outlierThreshMgal,
          });
        }
        continue;
      } else {
        kept.push(grp[0], grp[1]);
      }
    } else {
      for (const item of grp) {
        const dev = Math.abs(item.gDriftTideCorrected - medG);
        if (dev > outlierThreshMgal) {
          removedStationsCount += 1;
          qcLog.push({
            timestamp_utc: item.raw.time_utc,
            station_id: item.raw.station_id,
            repeat_group: groupKey,
            action: 'removed',
            reason: `قراءة شاذة داخل مجموعة المكررات (انحراف ${(dev * 1000).toFixed(1)} µGal > ${(outlierThreshMgal * 1000).toFixed(1)} µGal)`,
            observed_mgal: item.gDriftTideCorrected,
            deviation_mgal: dev,
            threshold_mgal: outlierThreshMgal,
          });
        } else {
          kept.push(item);
        }
      }
    }

    if (kept.length === 0) continue;

    if (kept.length >= 2) {
      const gMean = mean(kept.map((k) => k.gDriftTideCorrected));
      for (const k of kept) {
        const d = k.gDriftTideCorrected - gMean;
        withinGroupSumSq += d * d;
      }
      withinGroupDf += kept.length - 1;
      repeatPairsUsed += kept.length - 1;

      qcLog.push({
        timestamp_utc: kept[0].raw.time_utc,
        station_id: kept.map((k) => k.raw.station_id).join('+'),
        repeat_group: groupKey,
        action: 'merged_repeat',
        reason: `دمج ${kept.length} قراءات مكررة متسقة (حساب متوسط المحطة وتقدير σ التجريبي)`,
        observed_mgal: gMean,
        deviation_mgal:
          Math.max(...kept.map((k) => k.gDriftTideCorrected)) -
          Math.min(...kept.map((k) => k.gDriftTideCorrected)),
        threshold_mgal: outlierThreshMgal,
      });
    }

    cleanedSurveyUnits.push({
      station_id: kept[0].raw.station_id,
      easting_m: mean(kept.map((k) => k.raw.easting_m)),
      northing_m: mean(kept.map((k) => k.raw.northing_m)),
      elevation_m: mean(kept.map((k) => k.raw.elevation_m)),
      elevation_sigma_m:
        kept.some((k) => k.raw.elevation_sigma_m !== undefined)
          ? mean(kept.map((k) => k.raw.elevation_sigma_m ?? 0))
          : null,
      time_utc: kept[0].raw.time_utc,
      repeat_count: kept.length,
      gScaled: mean(kept.map((k) => k.gScaled)),
      tideCorr: mean(kept.map((k) => k.tideCorr)),
      driftCorr: mean(kept.map((k) => k.driftCorr)),
      gDriftTideCorrected: mean(kept.map((k) => k.gDriftTideCorrected)),
    });
  }

  // Empirical sigma from repeat stations (SPEC 3.5)
  let sigmaMgal: number;
  let sigmaSource: 'repeat_stations' | 'declared_fallback';
  if (withinGroupDf >= 2) {
    sigmaMgal = Math.sqrt(withinGroupSumSq / withinGroupDf);
    sigmaSource = 'repeat_stations';
    // Guard against exact numerical zero if synthetic zero-noise repeats
    if (sigmaMgal < 1e-6) {
      sigmaMgal = config.instrument.declared_sigma_mgal;
      warnings.push(
        'الفروق بين القراءات المكررة تساوي صفراً تماماً — تم اعتماد ضجيج الجهاز المعلن كحد أدنى رقمي.'
      );
    }
  } else {
    sigmaMgal = config.instrument.declared_sigma_mgal;
    sigmaSource = 'declared_fallback';
    warnings.push(
      'تحذير حرج (البند 3.5 و 15): لا توجد محطات مكررة كافية (أقل من زوجين متسقين) لتقدير الضجيج التجريبي σ — تم استخدام ضجيج الجهاز المعلن مؤقتاً. يجب إعادة المسح بـ 5%–10% محطات مكررة.'
    );
  }

  const repeatPct = (repeatPairsUsed / Math.max(1, cleanedSurveyUnits.length)) * 100;
  if (repeatPairsUsed >= 2 && repeatPct < 5) {
    warnings.push(
      `نسبة المحطات المكررة (${repeatPct.toFixed(1)}%) أقل من النطاق الموصى به في المواصفة (5% إلى 10%).`
    );
  }

  // Step 4: Free-Air, Bouguer, and Optional DEM Terrain Corrections (SPEC 3.4)
  // Reference elevation datum to base station elevation when present so Bouguer anomaly is invariant to QC removal
  const elevs = cleanedSurveyUnits.map((s) => s.elevation_m);
  const hRef = baseRows.length > 0 ? baseRows[0].raw.elevation_m : mean(elevs);
  const terrainApplied = Boolean(demPoints && demPoints.length > 0);
  let maxTerrainCorr = 0;

  const bouguerList = cleanedSurveyUnits.map((s) => {
    const dh = s.elevation_m - hRef;
    const freeAirCorr = FREE_AIR_GRADIENT_MGAL_PER_M * dh;
    const bouguerCorr =
      -BOUGUER_FACTOR_MGAL_PER_M_PER_KG_M3 * config.bouguer_density_kg_m3 * dh;
    const terrainCorr = terrainApplied
      ? computeTerrainCorrectionMgal(
          s.easting_m,
          s.northing_m,
          s.elevation_m,
          demPoints!,
          config.bouguer_density_kg_m3
        )
      : 0;
    if (terrainCorr > maxTerrainCorr) maxTerrainCorr = terrainCorr;

    const bouguerAnomaly = s.gDriftTideCorrected + freeAirCorr + bouguerCorr + terrainCorr;
    return {
      ...s,
      freeAirCorr,
      bouguerCorr,
      terrainCorr,
      bouguerAnomaly,
    };
  });

  const minX = Math.min(...bouguerList.map((s) => s.easting_m));
  const maxX = Math.max(...bouguerList.map((s) => s.easting_m));
  const minY = Math.min(...bouguerList.map((s) => s.northing_m));
  const maxY = Math.max(...bouguerList.map((s) => s.northing_m));
  const minElev = Math.min(...elevs);
  const maxElev = Math.max(...elevs);
  const elevRange = maxElev - minElev;

  if (!terrainApplied && elevRange > 2.0) {
    warnings.push(
      `فرق التضاريس داخل منطقة المسح يبلغ ${elevRange.toFixed(1)} م ولم يُرفق نموذج DEM للتصحيح الطبوغرافي — قد يؤثر ذلك على الدقة.`
    );
  }

  // Step 5: Baseline Regional Separation (Degree 2/3 Polynomial AND Upward Continuation — SPEC 3.6)
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const scale = Math.max(1.0, 0.5 * Math.max(maxX - minX, maxY - minY));

  const Xpoly = bouguerList.map((s) =>
    buildPolyRow(s.easting_m, s.northing_m, cx, cy, scale, config.regional.degree)
  );
  const yBouguer = bouguerList.map((s) => s.bouguerAnomaly);
  const polyBeta = solveLeastSquares(Xpoly, yBouguer);

  const regionalPoly = Xpoly.map((row) =>
    row.reduce((acc, v, j) => acc + v * polyBeta[j], 0)
  );
  const regionalUc = computeUpwardContinuationRegional(
    bouguerList.map((s) => s.easting_m),
    bouguerList.map((s) => s.northing_m),
    yBouguer,
    config.regional.upward_continuation_height_m
  );

  const stations: CorrectedStation[] = bouguerList.map((s, idx) => ({
    station_id: s.station_id,
    easting_m: s.easting_m,
    northing_m: s.northing_m,
    elevation_m: s.elevation_m,
    elevation_sigma_m: s.elevation_sigma_m,
    time_utc: s.time_utc,
    repeat_count: s.repeat_count,
    g_raw_scaled_mgal: s.gScaled,
    tide_correction_mgal: s.tideCorr,
    drift_correction_mgal: s.driftCorr,
    free_air_correction_mgal: s.freeAirCorr,
    bouguer_correction_mgal: s.bouguerCorr,
    terrain_correction_mgal: s.terrainCorr,
    bouguer_anomaly_mgal: s.bouguerAnomaly,
    regional_poly_mgal: regionalPoly[idx],
    residual_poly_mgal: s.bouguerAnomaly - regionalPoly[idx],
    regional_uc_mgal: regionalUc[idx],
    residual_uc_mgal: s.bouguerAnomaly - regionalUc[idx],
    modeled_cavity_mgal: 0,
    misfit_mgal: s.bouguerAnomaly - regionalPoly[idx],
  }));

  const surveyAreaM2 = Math.max(1, (maxX - minX) * (maxY - minY));

  const qc: GravityQcSummary = {
    sigma_mgal: sigmaMgal,
    sigma_source: sigmaSource,
    repeat_pairs_used: repeatPairsUsed,
    drift_residual_rms_mgal: driftResidualRmsMgal,
    drift_rate_mgal_per_hr: driftRateMgalPerHr,
    tidal_correction_range_mgal: tidalRangeMgal,
    terrain_correction_applied: terrainApplied,
    terrain_correction_max_mgal: maxTerrainCorr,
    total_raw_rows: rawStations.length,
    base_readings_count: baseRows.length,
    survey_stations_count: stations.length,
    removed_stations: removedStationsCount,
    survey_area_m2: surveyAreaM2,
    survey_area_km2: surveyAreaM2 / 1e6,
    bounds_m: {
      min_x: minX,
      max_x: maxX,
      min_y: minY,
      max_y: maxY,
      min_elev: minElev,
      max_elev: maxElev,
    },
    warnings,
  };

  return { stations, qc, qcLog };
}
