/**
 * Automated Verification Suite — SPEC.md Section 6.1
 * Run with: npx tsx scripts/verify-gravity-pipeline.ts
 *
 * Tests:
 * 1. Forward models (Sphere, Finite Horizontal Cylinder, Rectangular Prism Nagy 1966) < 0.1% error vs analytical/quadrature
 * 2. Geophysical corrections (Longman Earth Tide, Drift, Free-Air, Bouguer, Repeat sigma = std(diff)/sqrt(2), Outlier QC log)
 * 3. Known-cavity synthetic recovery (decision === 'cavity', loc error < 0.5m, depth error < 15%) AND null survey rejection
 * 4. Exact seed reproducibility (byte-identical JSON & input_hash)
 */

import {
  applyGravityCorrectionsAndQc,
  BOUGUER_FACTOR_MGAL_PER_M_PER_KG_M3,
  computeLongmanTideMgal,
  FREE_AIR_GRADIENT_MGAL_PER_M,
  GRAVITATIONAL_CONSTANT,
} from '../src/gravity/corrections';
import {
  gravityFiniteHorizontalCylinderMgal,
  gravityInfiniteHorizontalCylinderMgal,
  gravityRectangularPrismMgal,
  gravitySphereMgal,
} from '../src/gravity/forward';
import {
  generateSyntheticSurveyDataset,
  runMicrogravityPipeline,
} from '../src/gravity/pipeline';
import { DEFAULT_GRAVITY_CONFIG, type RawGravityStation } from '../src/gravity/types';

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, label: string, details?: string) {
  if (condition) {
    passedCount++;
    console.log(`  [PASS] ${label}${details ? ` (${details})` : ''}`);
  } else {
    failedCount++;
    console.error(`  [FAIL] ${label}${details ? ` — ${details}` : ''}`);
  }
}

/** 3D Midpoint numerical quadrature of a rectangular prism for independent Nagy verification */
function prismQuadratureReferenceMgal(
  obsX: number,
  obsY: number,
  x1: number,
  x2: number,
  y1: number,
  y2: number,
  z1: number,
  z2: number,
  deltaRho: number,
  nSub = 36
): number {
  const dx = (x2 - x1) / nSub;
  const dy = (y2 - y1) / nSub;
  const dz = (z2 - z1) / nSub;
  const dV = dx * dy * dz;
  let sum = 0;
  for (let i = 0; i < nSub; i++) {
    const x = x1 + (i + 0.5) * dx - obsX;
    for (let j = 0; j < nSub; j++) {
      const y = y1 + (j + 0.5) * dy - obsY;
      for (let k = 0; k < nSub; k++) {
        const z = z1 + (k + 0.5) * dz;
        const r2 = x * x + y * y + z * z;
        sum += z / Math.pow(r2, 1.5);
      }
    }
  }
  return GRAVITATIONAL_CONSTANT * deltaRho * dV * sum * 1e5;
}

/** 3D numerical quadrature of a finite horizontal cylinder along Y-axis for independent verification */
function finiteCylinderQuadratureReferenceMgal(
  obsX: number,
  obsY: number,
  cx: number,
  cy: number,
  depthM: number,
  radiusM: number,
  lengthM: number,
  deltaRho: number
): number {
  const nr = 24;
  const nt = 36;
  const ns = 48;
  const dr = radiusM / nr;
  const dt = (2 * Math.PI) / nt;
  const ds = lengthM / ns;
  let sum = 0;
  for (let is = 0; is < ns; is++) {
    const y = cy - 0.5 * lengthM + (is + 0.5) * ds - obsY;
    for (let ir = 0; ir < nr; ir++) {
      const r = (ir + 0.5) * dr;
      const dV = r * dr * dt * ds;
      for (let it = 0; it < nt; it++) {
        const th = (it + 0.5) * dt;
        const x = cx + r * Math.cos(th) - obsX;
        const z = depthM + r * Math.sin(th);
        const dist2 = x * x + y * y + z * z;
        sum += (z / Math.pow(dist2, 1.5)) * dV;
      }
    }
  }
  return GRAVITATIONAL_CONSTANT * deltaRho * sum * 1e5;
}

console.log('=== 1. Forward Model Verification (< 0.1% Relative Error, SPEC 4 & 6.1) ===');
{
  // 1a. Sphere exact check
  const R = 2.5;
  const z = 6.0;
  const rho = -2300;
  const M = (4 / 3) * Math.PI * R ** 3 * rho;
  const gCenter = gravitySphereMgal(10, 20, 10, 20, z, M);
  const gExpected = (GRAVITATIONAL_CONSTANT * M / (z * z)) * 1e5;
  const relErr = Math.abs(gCenter - gExpected) / Math.abs(gExpected);
  assert(relErr < 1e-9, 'Sphere forward model matches exact G*M/z^2', `relErr=${(relErr * 100).toFixed(8)}%`);

  // 1b. Finite Cylinder (very long L=500m) vs Infinite Analytical Cylinder
  const gInf = gravityInfiniteHorizontalCylinderMgal(13, 20, 10, 20, 6.0, 1.8, 0, -2300);
  const gLong = gravityFiniteHorizontalCylinderMgal(13, 20, 10, 20, 6.0, 1.8, 800, 0, -2300);
  const relLong = Math.abs(gLong - gInf) / Math.abs(gInf);
  assert(
    relLong < 0.001,
    'Finite cylinder (L=800m) converges to exact infinite cylinder (< 0.1%)',
    `relErr=${(relLong * 100).toFixed(5)}%`
  );

  // 1c. Finite Cylinder (short L=10m, near end-cap) vs 3D numerical quadrature
  const gCylModel = gravityFiniteHorizontalCylinderMgal(12.5, 23.0, 10, 20, 5.5, 1.6, 10.0, 0, -2300);
  const gCylQuad = finiteCylinderQuadratureReferenceMgal(12.5, 23.0, 10, 20, 5.5, 1.6, 10.0, -2300);
  const relCyl = Math.abs(gCylModel - gCylQuad) / Math.abs(gCylQuad);
  assert(
    relCyl < 0.001,
    'Finite horizontal cylinder (L=10m) matches 3D quadrature (< 0.1%)',
    `relErr=${(relCyl * 100).toFixed(4)}%`
  );

  // 1d. Rectangular Prism (Nagy 1966 / Plouff 1976) vs 3D numerical quadrature (center & off-center)
  const gPrismCenter = gravityRectangularPrismMgal(10, 20, 7.5, 12.5, 18, 22, 4.5, 7.5, -2300);
  const gQuadCenter = prismQuadratureReferenceMgal(10, 20, 7.5, 12.5, 18, 22, 4.5, 7.5, -2300, 40);
  const relPrism1 = Math.abs(gPrismCenter - gQuadCenter) / Math.abs(gQuadCenter);
  assert(
    relPrism1 < 0.001,
    'Rectangular Prism Nagy formula matches 3D quadrature above center (< 0.1%)',
    `relErr=${(relPrism1 * 100).toFixed(4)}%`
  );

  const gPrismOff = gravityRectangularPrismMgal(14.2, 23.7, 7.5, 12.5, 18, 22, 4.5, 7.5, -2300);
  const gQuadOff = prismQuadratureReferenceMgal(14.2, 23.7, 7.5, 12.5, 18, 22, 4.5, 7.5, -2300, 40);
  const relPrism2 = Math.abs(gPrismOff - gQuadOff) / Math.abs(gQuadOff);
  assert(
    relPrism2 < 0.001,
    'Rectangular Prism Nagy formula matches 3D quadrature off-center (< 0.1%)',
    `relErr=${(relPrism2 * 100).toFixed(4)}%`
  );
}

console.log('\n=== 2. Geophysical Corrections & Repeat QC Verification (SPEC 3 & 6.1) ===');
{
  // 2a. Longman Earth Tide physical envelope across 24 hours
  const tideValues: number[] = [];
  for (let h = 0; h < 24; h++) {
    const iso = `2026-04-15T${String(h).padStart(2, '0')}:00:00Z`;
    tideValues.push(computeLongmanTideMgal(iso, 32.2808, 35.8914, 580));
  }
  const tideSpan = Math.max(...tideValues) - Math.min(...tideValues);
  assert(
    tideSpan > 0.05 && tideSpan < 0.35,
    'Longman (1959) Earth Tide diurnal range is physically accurate (0.05–0.35 mGal)',
    `range=${tideSpan.toFixed(4)} mGal`
  );

  // 2b. Exact Drift + Free-Air + Bouguer + Repeat sigma + Outlier rejection into qc_log
  const driftPerHr = 0.02; // 20 uGal/hr
  const rhoB = 2670;
  const cfg = structuredClone(DEFAULT_GRAVITY_CONFIG);
  cfg.tidal_model = 'none'; // isolate drift + FA + Bouguer + repeats exactly
  cfg.bouguer_density_kg_m3 = rhoB;
  cfg.instrument.declared_sigma_mgal = 0.005;

  const hRef = 100;
  const trueBouguer = 979500.0;
  const makeRaw = (
    id: string,
    x: number,
    y: number,
    elev: number,
    hr: number,
    isBase: boolean,
    extraNoise = 0,
    rep?: string
  ): RawGravityStation => {
    const dh = elev - hRef;
    const fac = FREE_AIR_GRADIENT_MGAL_PER_M * dh;
    const bc = -BOUGUER_FACTOR_MGAL_PER_M_PER_KG_M3 * rhoB * dh;
    const gReading = trueBouguer - fac - bc + driftPerHr * hr + extraNoise;
    const iso = new Date(Date.parse('2026-04-15T06:00:00Z') + hr * 3600000).toISOString();
    return {
      station_id: id,
      easting_m: x,
      northing_m: y,
      elevation_m: elev,
      g_reading_mgal: gReading,
      time_utc: iso,
      is_base: isBase,
      repeat_group: rep,
      elevation_sigma_m: 0.005,
    };
  };

  // Known repeat pair differences: +0.006, -0.006, +0.006, -0.006 mGal -> diff = 0.012? Wait:
  // If pair 1 has (+0.004, -0.004) => diff = 0.008, within-group sumSq = 2*(0.004^2) = 0.000032, df=1 => sigma = sqrt(0.000032) = 0.005657 = 0.008 / sqrt(2)!
  const rawList: RawGravityStation[] = [
    makeRaw('B1', 0, 0, hRef, 0, true),
    makeRaw('B2', 0, 0, hRef, 2, true),
    makeRaw('B3', 0, 0, hRef, 4, true),
    makeRaw('S1', 2, 2, hRef + 3.0, 0.5, false, 0.004, 'R1'),
    makeRaw('S1b', 2, 2, hRef + 3.0, 2.5, false, -0.004, 'R1'),
    makeRaw('S2', 6, 2, hRef - 2.0, 1.0, false, 0.004, 'R2'),
    makeRaw('S2b', 6, 2, hRef - 2.0, 3.0, false, -0.004, 'R2'),
    makeRaw('S3', 10, 2, hRef + 1.5, 1.5, false, 0.004, 'R3'),
    makeRaw('S3b', 10, 2, hRef + 1.5, 3.5, false, -0.004, 'R3'),
    // Bad outlier repeat pair (diff = 0.250 mGal >> 3*sigma) -> must be removed & logged!
    makeRaw('S4', 2, 6, hRef, 1.2, false, 0.0, 'R_BAD'),
    makeRaw('S4b', 2, 6, hRef, 3.2, false, 0.25, 'R_BAD'),
    makeRaw('S5', 6, 6, hRef + 0.5, 1.8, false, 0),
    makeRaw('S6', 10, 6, hRef - 0.5, 2.2, false, 0),
    makeRaw('S7', 6, 10, hRef + 2.0, 2.8, false, 0),
  ];

  const corr = applyGravityCorrectionsAndQc(rawList, cfg);
  assert(
    Math.abs(corr.qc.drift_rate_mgal_per_hr - driftPerHr) < 1e-9 &&
      corr.qc.drift_residual_rms_mgal < 1e-9,
    'Linear drift rate & zero residual recovered exactly',
    `rate=${corr.qc.drift_rate_mgal_per_hr.toFixed(5)} mGal/hr`
  );
  const expectedSigma = 0.008 / Math.SQRT2; // 0.00565685 mGal
  assert(
    corr.qc.sigma_source === 'repeat_stations' &&
      Math.abs(corr.qc.sigma_mgal - expectedSigma) < 1e-9,
    'Empirical sigma equals std(Δg_repeat)/sqrt(2) strictly from cleaned repeats',
    `sigma=${(corr.qc.sigma_mgal * 1000).toFixed(3)} µGal`
  );
  assert(
    corr.qc.removed_stations === 2 &&
      corr.qcLog.some((e) => e.repeat_group === 'R_BAD' && e.action === 'removed'),
    'Inconsistent repeat pair removed and audited in qc_log',
    `removed=${corr.qc.removed_stations}`
  );
  const maxBouguerErr = Math.max(
    ...corr.stations.map((s) => Math.abs(s.bouguer_anomaly_mgal - trueBouguer))
  );
  assert(
    maxBouguerErr < 1e-7,
    'Free-Air + Bouguer reductions cancel elevation differences exactly',
    `maxErr=${maxBouguerErr.toExponential(2)} mGal`
  );
}

console.log('\n=== 3. Known-Cavity Recovery & Null-Survey Rejection (SPEC 5.3 & 6.1) ===');
{
  const synth = generateSyntheticSurveyDataset('sphere_cavity', {
    depth_m: 6.0,
    radius_m: 2.4,
    noise_sigma_mgal: 0.0045,
    random_seed: 20260415,
  });
  const out = runMicrogravityPipeline({
    stationsCsv: synth.stationsCsv,
    configYaml: synth.configYaml,
    config: {
      inversion: {
        ...synth.config.inversion,
        shapes: ['sphere'],
        multi_start_count: 50,
        mcmc_samples: 800,
      },
      detection: {
        ...synth.config.detection,
        null_calibration_trials: 80,
      },
    },
  });

  const det = out.detections[0];
  const gt = synth.groundTruth.cavity!;
  const locErr = Math.hypot(det.x_m - gt.x_m, det.y_m - gt.y_m);
  const depthErrPct = (Math.abs(det.depth_m - gt.depth_m) / gt.depth_m) * 100;

  assert(
    det.decision === 'cavity',
    'Known sphere cavity (R=2.4m, z=6m, σ=4.5µGal) is detected above calibrated threshold',
    `ΔChi²=${det.delta_chi2.toFixed(1)} > T=${det.threshold.toFixed(1)}`
  );
  assert(
    locErr <= 0.5,
    'Recovered horizontal location error ≤ 0.5 m',
    `locErr=${locErr.toFixed(3)} m`
  );
  assert(
    depthErrPct <= 15.0,
    'Recovered depth error ≤ 15%',
    `depth=${det.depth_m.toFixed(2)} m vs true ${gt.depth_m.toFixed(2)} m (${depthErrPct.toFixed(1)}%)`
  );
  assert(
    det.ci90.x[0] <= det.ci90.x[1] && det.ci90.depth[0] <= det.ci90.depth[1],
    'MCMC 90% Credible Intervals computed cleanly',
    `depth CI90=[${det.ci90.depth[0].toFixed(2)}, ${det.ci90.depth[1].toFixed(2)}] m`
  );

  // Null cavity-free survey rejection check
  const synthNull = generateSyntheticSurveyDataset('null_no_cavity', {
    noise_sigma_mgal: 0.005,
    random_seed: 20260499,
  });
  const outNull = runMicrogravityPipeline({
    stationsCsv: synthNull.stationsCsv,
    configYaml: synthNull.configYaml,
    config: {
      inversion: {
        ...synthNull.config.inversion,
        shapes: ['sphere'],
        multi_start_count: 50,
        mcmc_samples: 400,
      },
      detection: {
        ...synthNull.config.detection,
        null_calibration_trials: 80,
      },
    },
  });
  const detNull = outNull.detections[0];
  assert(
    detNull.decision === 'rejected',
    'Null cavity-free survey is correctly rejected below calibrated threshold',
    `ΔChi²=${detNull.delta_chi2.toFixed(1)} vs T=${detNull.threshold.toFixed(1)}`
  );

  console.log('\n=== 4. Exact Seed Reproducibility (SPEC 6.1) ===');
  const outRepeat = runMicrogravityPipeline({
    stationsCsv: synth.stationsCsv,
    configYaml: synth.configYaml,
    config: {
      inversion: {
        ...synth.config.inversion,
        shapes: ['sphere'],
        multi_start_count: 50,
        mcmc_samples: 800,
      },
      detection: {
        ...synth.config.detection,
        null_calibration_trials: 80,
      },
    },
  });
  const identicalJson = JSON.stringify(out) === JSON.stringify(outRepeat);
  assert(
    identicalJson && out.input_hash === outRepeat.input_hash,
    'Identical input + random_seed produces byte-identical JSON & SHA-256 input_hash',
    `hash=${out.input_hash.slice(0, 16)}...`
  );
}

console.log(`\nSummary: ${passedCount} passed, ${failedCount} failed.`);
if (failedCount > 0) {
  process.exit(1);
}
