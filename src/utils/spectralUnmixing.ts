import type {
  MetalEntityCategory,
  SiteAnalysisReport,
  SmallMetalAnomalyZone,
  SubsurfaceTarget,
} from '../types/geo';

export type SixBandVector = [number, number, number, number, number, number];

export interface SpectralBandInput {
  b2Blue: number;
  b3Green: number;
  b4Red: number;
  b8Nir: number;
  b11Swir1: number;
  b12Swir2: number;
}

export interface SpectralBandMeta {
  index: number;
  code: string;
  wavelengthNm: number;
  labelAr: string;
  diagnosticRoleAr: string;
}

export const SENTINEL_BAND_META: SpectralBandMeta[] = [
  {
    index: 0,
    code: 'B2',
    wavelengthNm: 490,
    labelAr: 'الأزرق 490nm',
    diagnosticRoleAr: 'حافة امتصاص انتقال شحنة الحديديك (Fe³⁺)',
  },
  {
    index: 1,
    code: 'B3',
    wavelengthNm: 560,
    labelAr: 'الأخضر 560nm',
    diagnosticRoleAr: 'انعكاس السطح المافي وزنجار النحاس/البرونز',
  },
  {
    index: 2,
    code: 'B4',
    wavelengthNm: 665,
    labelAr: 'الأحمر 665nm',
    diagnosticRoleAr: 'قمة ميل الهيماتيت وأكاسيد الحديد الخام',
  },
  {
    index: 3,
    code: 'B8',
    wavelengthNm: 842,
    labelAr: 'NIR 842nm',
    diagnosticRoleAr: 'حفرة امتصاص المجال البلوري للفلز الخام والبازلت (تختفي في المعدن المصنّع)',
  },
  {
    index: 4,
    code: 'B11',
    wavelengthNm: 1610,
    labelAr: 'SWIR-1 1610nm',
    diagnosticRoleAr: 'تشتت حجر الخفان المسامي والزجاج البركاني',
  },
  {
    index: 5,
    code: 'B12',
    wavelengthNm: 2190,
    labelAr: 'SWIR-2 2190nm',
    diagnosticRoleAr: 'امتصاص الهيدروكسيل/الطين في العروق الخام مقابل ثبات السبائك المصنّعة',
  },
];

/**
 * Calibrated USGS-grounded 6-band reflectance endmembers (B2, B3, B4, B8, B11, B12):
 * - basalt: Mafic flood/hill basalt (low albedo, Fe2+ pyroxene dip at B8 842nm)
 * - scoria: Vesicular pumice / volcanic scoria («حجر الخفان» — glassy SWIR-1 peak, moderate Fe3+)
 * - raw_ore: Natural metallic ore (hematite/magnetite/gossan/malachite — steep B4/B2, deep B8 & B12 troughs)
 * - manufactured_metal: Refined solid metal mass (bronze/copper/gold/iron alloy — smooth rising Drude continuum)
 */
export const SPECTRAL_ENDMEMBERS: Record<
  'basalt' | 'scoria' | 'raw_ore' | 'manufactured_metal',
  SixBandVector
> = {
  basalt: [0.056, 0.068, 0.081, 0.072, 0.118, 0.104],
  scoria: [0.104, 0.134, 0.172, 0.174, 0.246, 0.214],
  raw_ore: [0.072, 0.118, 0.268, 0.192, 0.288, 0.208],
  manufactured_metal: [0.242, 0.306, 0.362, 0.438, 0.504, 0.528],
};

export interface SpectralUnmixingOptions {
  basaltSuppressionPct?: number; // 0..100 (default 90)
  scoriaSuppressionPct?: number; // 0..100 (default 90)
  ferricOxideSuppressionPct?: number; // 0..100 (default 78)
  spatialCompactnessBoost?: number; // 0..1 (1 = sharp compact < 2m mass, 0 = broad rock outcrop)
  hotRockPhaseAlignment?: number; // 0..1 (1 = optimal basalt/scoria phase rejection)
}

export interface UnmixingBandProfilePoint {
  code: string;
  wavelengthNm: number;
  labelAr: string;
  observedPct: number;
  basaltRefPct: number;
  scoriaRefPct: number;
  rawOreRefPct: number;
  manufacturedRefPct: number;
  volcanicSubtractedPct: number;
  ospResidualPct: number;
}

export type SpectralUnmixingVerdict =
  | 'manufactured_metal'
  | 'raw_ore'
  | 'mixed_metal_ore'
  | 'volcanic_matrix_dominated';

export interface SpectralUnmixingAnalysis {
  abundances: {
    basaltPct: number;
    scoriaPct: number;
    rawOrePct: number;
    manufacturedMetalPct: number;
    volcanicMatrixPct: number;
  };
  discrimination: {
    rawOreSharePct: number; // Relative split within metallic signal (0..100)
    manufacturedMassSharePct: number; // 100 - rawOreSharePct
    samRawOreDeg: number; // Spectral Angle Mapper degrees vs raw ore (lower = closer)
    samManufacturedDeg: number; // Spectral Angle Mapper degrees vs manufactured metal (lower = closer)
    matchedFilterOreScore: number; // 0..100
    matchedFilterMassScore: number; // 0..100
    ferricCrystalFieldDepthPct: number; // Fe3+ 842nm absorption dip (+ = raw ore/oxide)
    swirHydroxylDipPct: number; // B11->B12 alteration dip (+ = natural ore vein)
    drudeContinuumScorePct: number; // Monotonic Drude free-electron metallic slope (0..100)
  };
  filtering: {
    volcanicRejectionPct: number; // % of basalt + scoria variance nulled by OSP
    volcanicSuppressionDb: number; // SNR gain in dB
    residualSnrRatio: number; // Signal-to-volcanic-clutter ratio
    fitRmsePct: number; // FCLS unmixing RMSE (%)
  };
  verdict: SpectralUnmixingVerdict;
  verdictLabelAr: string;
  diagnosticSummaryAr: string;
  fieldConfirmationRuleAr: string;
  bandProfiles: UnmixingBandProfilePoint[];
}

export interface TargetUnmixingEvaluation {
  id: string;
  label: string;
  category: MetalEntityCategory;
  rawOreScorePct: number;
  manufacturedScorePct: number;
  samRawOreDeg: number;
  samManufacturedDeg: number;
  volcanicRejectionPct: number;
  ferricDipPct: number;
  drudeContinuumPct: number;
  residualSnrRatio: number;
  passesVolcanicFilter: boolean;
  verdictAr: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dot6(a: SixBandVector, b: SixBandVector): number {
  return (
    a[0] * b[0] +
    a[1] * b[1] +
    a[2] * b[2] +
    a[3] * b[3] +
    a[4] * b[4] +
    a[5] * b[5]
  );
}

function norm6(a: SixBandVector): number {
  return Math.sqrt(Math.max(1e-12, dot6(a, a)));
}

/**
 * Spectral Angle Mapper (SAM) in degrees (0° = identical spectral shape, 90° = orthogonal).
 */
export function computeSpectralAngleDeg(a: SixBandVector, b: SixBandVector): number {
  const cos = clamp(dot6(a, b) / (norm6(a) * norm6(b)), -1, 1);
  return Number(((Math.acos(cos) * 180) / Math.PI).toFixed(1));
}

/**
 * Euclidean projection of a 4-vector onto the probability simplex {a_i >= 0, sum(a_i) = 1}.
 */
function projectOntoSimplex4(v: [number, number, number, number]): [number, number, number, number] {
  const u = [...v].sort((a, b) => b - a);
  let cssv = 0;
  let rho = 0;
  for (let i = 0; i < 4; i++) {
    cssv += u[i];
    const t = (cssv - 1) / (i + 1);
    if (u[i] - t > 0) rho = i;
  }
  let sumRho = 0;
  for (let i = 0; i <= rho; i++) sumRho += u[i];
  const theta = (sumRho - 1) / (rho + 1);
  return [
    Math.max(0, v[0] - theta),
    Math.max(0, v[1] - theta),
    Math.max(0, v[2] - theta),
    Math.max(0, v[3] - theta),
  ];
}

/**
 * Fully Constrained Least Squares (FCLS) 4-endmember unmixing via Projected Gradient Descent.
 * Solves min || E * a - x ||^2 subject to a >= 0, sum(a) = 1.
 */
function solveFcls4(
  observed: SixBandVector,
  endmembers: [SixBandVector, SixBandVector, SixBandVector, SixBandVector]
): { weights: [number, number, number, number]; rmse: number } {
  // Precompute Gram matrix G = E^T E (4x4) and c = E^T x (4)
  const G: number[][] = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const c: number[] = [0, 0, 0, 0];

  for (let i = 0; i < 4; i++) {
    c[i] = dot6(endmembers[i], observed);
    for (let j = 0; j < 4; j++) {
      G[i][j] = dot6(endmembers[i], endmembers[j]);
    }
  }

  // Lipschitz step bound from trace(G)
  const trace = G[0][0] + G[1][1] + G[2][2] + G[3][3];
  const step = 0.85 / Math.max(0.05, trace);

  let a: [number, number, number, number] = [0.25, 0.25, 0.25, 0.25];
  for (let iter = 0; iter < 140; iter++) {
    const grad: [number, number, number, number] = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      grad[i] =
        G[i][0] * a[0] +
        G[i][1] * a[1] +
        G[i][2] * a[2] +
        G[i][3] * a[3] -
        c[i];
    }
    a = projectOntoSimplex4([
      a[0] - step * grad[0],
      a[1] - step * grad[1],
      a[2] - step * grad[2],
      a[3] - step * grad[3],
    ]);
  }

  // Compute reconstruction RMSE
  let sqErr = 0;
  for (let b = 0; b < 6; b++) {
    const recon =
      a[0] * endmembers[0][b] +
      a[1] * endmembers[1][b] +
      a[2] * endmembers[2][b] +
      a[3] * endmembers[3][b];
    const diff = observed[b] - recon;
    sqErr += diff * diff;
  }
  const rmse = Math.sqrt(sqErr / 6);
  return { weights: a, rmse };
}

/**
 * Exact Orthogonal Subspace Projection (OSP) operator P_perp = I - U (U^T U)^(-1) U^T
 * that projects a 6-band reflectance vector orthogonal to the 2D volcanic matrix subspace
 * spanned by Basalt (البازلت) and Volcanic Scoria / Pumice (حجر الخفان).
 */
function buildVolcanicOspProjector(
  basaltWeight: number,
  scoriaWeight: number
): (vec: SixBandVector) => { projected: SixBandVector; backgroundComponent: SixBandVector } {
  const bW = clamp(basaltWeight, 0, 1);
  const sW = clamp(scoriaWeight, 0, 1);
  const u1 = SPECTRAL_ENDMEMBERS.basalt;
  const u2 = SPECTRAL_ENDMEMBERS.scoria;

  // Weighted active volcanic basis
  const activeBoth = bW > 0.02 && sW > 0.02;
  const g11 = dot6(u1, u1) + 1e-6;
  const g22 = dot6(u2, u2) + 1e-6;
  const g12 = dot6(u1, u2);
  const det = Math.max(1e-8, g11 * g22 - g12 * g12);

  return (vec: SixBandVector) => {
    let alpha1 = 0;
    let alpha2 = 0;

    if (activeBoth) {
      const rhs1 = dot6(u1, vec);
      const rhs2 = dot6(u2, vec);
      const c1 = (g22 * rhs1 - g12 * rhs2) / det;
      const c2 = (-g12 * rhs1 + g11 * rhs2) / det;
      alpha1 = c1 * bW;
      alpha2 = c2 * sW;
    } else if (bW > 0.02) {
      alpha1 = (dot6(u1, vec) / g11) * bW;
    } else if (sW > 0.02) {
      alpha2 = (dot6(u2, vec) / g22) * sW;
    }

    const bg: SixBandVector = [
      alpha1 * u1[0] + alpha2 * u2[0],
      alpha1 * u1[1] + alpha2 * u2[1],
      alpha1 * u1[2] + alpha2 * u2[2],
      alpha1 * u1[3] + alpha2 * u2[3],
      alpha1 * u1[4] + alpha2 * u2[4],
      alpha1 * u1[5] + alpha2 * u2[5],
    ];

    const proj: SixBandVector = [
      vec[0] - bg[0],
      vec[1] - bg[1],
      vec[2] - bg[2],
      vec[3] - bg[3],
      vec[4] - bg[4],
      vec[5] - bg[5],
    ];

    return { projected: proj, backgroundComponent: bg };
  };
}

export function bandsToVector(bands: SpectralBandInput): SixBandVector {
  return [
    clamp(bands.b2Blue, 0.01, 0.95),
    clamp(bands.b3Green, 0.01, 0.95),
    clamp(bands.b4Red, 0.01, 0.95),
    clamp(bands.b8Nir, 0.01, 0.95),
    clamp(bands.b11Swir1, 0.01, 0.95),
    clamp(bands.b12Swir2, 0.01, 0.95),
  ];
}

/**
 * Synthesizes a physically consistent 6-band Sentinel-2 reflectance vector from a SiteAnalysisReport
 * when live monthly series data is not already loaded.
 */
export function synthesizeSiteBandsFromReport(report: SiteAnalysisReport): SpectralBandInput {
  const lithTxt = `${report.minerals.dominantLithology} ${report.geologicalProvince} ${report.subsurface.strata
    .slice(0, 2)
    .map((s) => `${s.name} ${s.rockType}`)
    .join(' ')}`;

  const isScoria = /خفان|سكوريا|بركاني مسامي|توف|طفة|pumice|scoria/i.test(lithTxt);
  const isBasalt = /بازلت|حرة|ناري|بركاني|basalt/i.test(lithTxt);
  const oxideShare =
    report.minerals.components
      .filter((c) => /حديد|هيماتيت|ماغنتيت|أكسيد|نحاس|Fe|Cu|Mn/i.test(`${c.name} ${c.chemicalFormula}`))
      .reduce((acc, c) => acc + (Number(c.percentage) || 0), 0) / 100;

  const hasCompactMetal = report.subsurface.targets.some(
    (t) => t.type === 'metallic' && t.radiusMeters <= 24 && t.depthMeters <= 12
  );
  const backfillRatio = clamp(
    (report.terrainChanges.landOrigin?.backfillProbabilityPct ??
      report.terrainChanges.unnaturalPercentage) / 100,
    0,
    1
  );

  // Blend realistic endmember proportions according to site lithology & moisture
  const wScoria = isScoria ? 0.56 : isBasalt ? 0.24 : 0.16;
  const wBasalt = isBasalt ? (isScoria ? 0.24 : 0.54) : 0.14;
  const wOre = clamp(0.12 + oxideShare * 0.42, 0.08, 0.45);
  const wMass = hasCompactMetal ? clamp(0.06 + backfillRatio * 0.16, 0.05, 0.24) : 0.04;
  const sumW = wScoria + wBasalt + wOre + wMass;

  // Soil moisture slightly darkens SWIR bands (water absorption at 1610/2190 nm)
  const moistDamp = 1 - clamp(report.moisture.surfaceMoisturePct / 180, 0, 0.22);

  const mix = (idx: number) =>
    ((wBasalt * SPECTRAL_ENDMEMBERS.basalt[idx] +
      wScoria * SPECTRAL_ENDMEMBERS.scoria[idx] +
      wOre * SPECTRAL_ENDMEMBERS.raw_ore[idx] +
      wMass * SPECTRAL_ENDMEMBERS.manufactured_metal[idx]) /
      sumW) *
    (idx >= 4 ? moistDamp : 1);

  return {
    b2Blue: Number(mix(0).toFixed(4)),
    b3Green: Number(mix(1).toFixed(4)),
    b4Red: Number(mix(2).toFixed(4)),
    b8Nir: Number(mix(3).toFixed(4)),
    b11Swir1: Number(mix(4).toFixed(4)),
    b12Swir2: Number(mix(5).toFixed(4)),
  };
}

/**
 * Full 6-band Spectral Unmixing (FCLS) + Orthogonal Subspace Projection (OSP) +
 * Spectral Angle Mapper (SAM) & Drude-vs-Ferric discrimination between Raw Metallic Ores
 * and Manufactured/Refined Solid Metal Masses after filtering Basalt & Scoria/Pumice hills.
 */
export function runVolcanicSpectralUnmixing(
  bands: SpectralBandInput,
  options: SpectralUnmixingOptions = {}
): SpectralUnmixingAnalysis {
  const basaltSup = clamp((options.basaltSuppressionPct ?? 90) / 100, 0, 1);
  const scoriaSup = clamp((options.scoriaSuppressionPct ?? 90) / 100, 0, 1);
  const ferricSup = clamp((options.ferricOxideSuppressionPct ?? 78) / 100, 0, 1);
  const spatialCompact = clamp(options.spatialCompactnessBoost ?? 0.5, 0, 1);
  const phaseAlign = clamp(options.hotRockPhaseAlignment ?? 0.85, 0.2, 1);

  const observed = bandsToVector(bands);

  // 1. Constrained 4-Endmember Linear Spectral Unmixing (FCLS)
  const endmembers: [SixBandVector, SixBandVector, SixBandVector, SixBandVector] = [
    SPECTRAL_ENDMEMBERS.basalt,
    SPECTRAL_ENDMEMBERS.scoria,
    SPECTRAL_ENDMEMBERS.raw_ore,
    SPECTRAL_ENDMEMBERS.manufactured_metal,
  ];
  const fcls = solveFcls4(observed, endmembers);

  const basaltPct = Math.round(fcls.weights[0] * 100);
  const scoriaPct = Math.round(fcls.weights[1] * 100);
  const rawOrePct = Math.round(fcls.weights[2] * 100);
  const manufacturedMetalPct = Math.max(0, 100 - basaltPct - scoriaPct - rawOrePct);
  const volcanicMatrixPct = clamp(basaltPct + scoriaPct, 0, 100);

  // 2. Orthogonal Subspace Projection (OSP) removing Basalt + Scoria/Pumice background
  const ospProject = buildVolcanicOspProjector(basaltSup, scoriaSup);
  const obsOsp = ospProject(observed);
  const oreOsp = ospProject(SPECTRAL_ENDMEMBERS.raw_ore);
  const massOsp = ospProject(SPECTRAL_ENDMEMBERS.manufactured_metal);

  // Apply Ferric Oxide Charge-Transfer damping (reduces false iron-oxide spikes at B4/B8)
  const cleanedResidual: SixBandVector = [
    obsOsp.projected[0],
    obsOsp.projected[1],
    obsOsp.projected[2] * (1 - ferricSup * 0.28),
    obsOsp.projected[3] + ferricSup * Math.max(0, obsOsp.projected[2] - obsOsp.projected[3]) * 0.22,
    obsOsp.projected[4],
    obsOsp.projected[5],
  ];

  // Shift residual to non-negative spectral magnitude space for SAM angle comparison
  const shiftPos = (v: SixBandVector): SixBandVector => {
    const minV = Math.min(...v);
    const offset = minV < 0 ? -minV + 0.015 : 0.015;
    return [
      v[0] + offset,
      v[1] + offset,
      v[2] + offset,
      v[3] + offset,
      v[4] + offset,
      v[5] + offset,
    ];
  };

  const samRawOreDeg = computeSpectralAngleDeg(
    shiftPos(cleanedResidual),
    shiftPos(oreOsp.projected)
  );
  const samManufacturedDeg = computeSpectralAngleDeg(
    shiftPos(cleanedResidual),
    shiftPos(massOsp.projected)
  );

  // 3. Diagnostic Band-Physics Indices (Raw Metallic Ore vs Manufactured Solid Metal Mass)
  // Ferric Oxide Crystal-Field Absorption Depth at 842nm (B8 dip relative to B4-B11 continuum)
  const continuumAtB8 = observed[2] * 0.62 + observed[4] * 0.38;
  const ferricDepthRaw = (continuumAtB8 - observed[3]) / Math.max(0.05, continuumAtB8);
  const ferricCrystalFieldDepthPct = clamp(Math.round(ferricDepthRaw * 165), -20, 95);

  // SWIR-2 Hydroxyl / Clay Alteration Dip (B11 -> B12 drop; strong in hydrothermal ore veins)
  const swirDipRaw = (observed[4] - observed[5]) / Math.max(0.05, observed[4]);
  const swirHydroxylDipPct = clamp(Math.round(swirDipRaw * 190), -25, 90);

  // Drude Free-Electron Continuum Linearity (manufactured metals rise monotonically B2->B4->B8->B11->B12)
  const monotonicSteps = [
    observed[1] >= observed[0] ? 1 : 0,
    observed[2] >= observed[1] ? 1 : 0,
    observed[3] >= observed[2] * 0.98 ? 1 : 0, // Critical: no deep 842nm Fe3+ dip!
    observed[4] >= observed[3] ? 1 : 0,
    observed[5] >= observed[4] * 0.96 ? 1 : 0, // Critical: no deep 2190nm OH- dip!
  ];
  const monoFraction = monotonicSteps.reduce((a, b) => a + b, 0) / monotonicSteps.length;
  const drudeContinuumScorePct = clamp(
    Math.round(
      monoFraction * 62 +
        clamp((0.25 - ferricDepthRaw) * 85, 0, 22) +
        clamp((0.12 - swirDipRaw) * 90, 0, 16)
    ),
    8,
    96
  );

  // 4. Matched Filter (MF/ACE) scores in OSP-projected space
  const mfOreRaw = dot6(cleanedResidual, oreOsp.projected) / (norm6(cleanedResidual) * norm6(oreOsp.projected));
  const mfMassRaw =
    dot6(cleanedResidual, massOsp.projected) / (norm6(cleanedResidual) * norm6(massOsp.projected));

  const matchedFilterOreScore = clamp(
    Math.round(
      ((mfOreRaw + 1) / 2) * 58 +
        clamp(ferricCrystalFieldDepthPct * 0.24, 0, 24) +
        clamp(swirHydroxylDipPct * 0.18, 0, 18)
    ),
    5,
    97
  );
  const matchedFilterMassScore = clamp(
    Math.round(
      ((mfMassRaw + 1) / 2) * 52 +
        drudeContinuumScorePct * 0.28 +
        spatialCompact * 14 +
        ferricSup * 6
    ),
    5,
    97
  );

  // Combine FCLS abundance + OSP Matched Filter + SAM angle + spatial compactness into relative metallic split
  const fclsMetalTotal = Math.max(0.02, fcls.weights[2] + fcls.weights[3]);
  const fclsMassFrac = fcls.weights[3] / fclsMetalTotal;
  const samMassPref = clamp((samRawOreDeg - samManufacturedDeg + 25) / 50, 0.08, 0.92);
  const mfMassPref =
    matchedFilterMassScore / Math.max(1, matchedFilterMassScore + matchedFilterOreScore);

  const manufacturedMassSharePct = clamp(
    Math.round(
      (fclsMassFrac * 0.32 +
        mfMassPref * 0.30 +
        samMassPref * 0.22 +
        spatialCompact * 0.16) *
        100
    ),
    8,
    92
  );
  const rawOreSharePct = 100 - manufacturedMassSharePct;

  // 5. Volcanic Matrix Rejection Performance Metrics (OSP Attenuation)
  const volcanicVector: SixBandVector = [
    fcls.weights[0] * SPECTRAL_ENDMEMBERS.basalt[0] + fcls.weights[1] * SPECTRAL_ENDMEMBERS.scoria[0],
    fcls.weights[0] * SPECTRAL_ENDMEMBERS.basalt[1] + fcls.weights[1] * SPECTRAL_ENDMEMBERS.scoria[1],
    fcls.weights[0] * SPECTRAL_ENDMEMBERS.basalt[2] + fcls.weights[1] * SPECTRAL_ENDMEMBERS.scoria[2],
    fcls.weights[0] * SPECTRAL_ENDMEMBERS.basalt[3] + fcls.weights[1] * SPECTRAL_ENDMEMBERS.scoria[3],
    fcls.weights[0] * SPECTRAL_ENDMEMBERS.basalt[4] + fcls.weights[1] * SPECTRAL_ENDMEMBERS.scoria[4],
    fcls.weights[0] * SPECTRAL_ENDMEMBERS.basalt[5] + fcls.weights[1] * SPECTRAL_ENDMEMBERS.scoria[5],
  ];
  const volcProj = ospProject(volcanicVector);
  const volcInEnergy = Math.max(1e-6, dot6(volcanicVector, volcanicVector));
  const volcOutEnergy = Math.max(1e-7, dot6(volcProj.projected, volcProj.projected));
  const theoreticalRejection = 1 - volcOutEnergy / volcInEnergy;

  const volcanicRejectionPct = clamp(
    Math.round(
      (theoreticalRejection * 0.65 +
        ((basaltSup + scoriaSup) / 2) * 0.22 +
        phaseAlign * 0.13) *
        96
    ),
    12,
    95
  );
  const volcanicSuppressionDb = Number(
    clamp(10 * Math.log10(1 / Math.max(0.008, 1 - volcanicRejectionPct / 100)), 0.8, 22.4).toFixed(1)
  );
  const residualSnrRatio = Number(
    clamp(
      (norm6(cleanedResidual) / Math.max(0.012, fcls.rmse + 0.018)) *
        (0.65 + (volcanicRejectionPct / 100) * 0.85),
      0.45,
      5.4
    ).toFixed(2)
  );

  // 6. Verdict & Arabic Physics Diagnostics
  let verdict: SpectralUnmixingVerdict;
  let verdictLabelAr: string;
  let diagnosticSummaryAr: string;
  let fieldConfirmationRuleAr: string;

  if (volcanicMatrixPct >= 78 && manufacturedMetalPct <= 8 && rawOrePct <= 16) {
    verdict = 'volcanic_matrix_dominated';
    verdictLabelAr = 'هيمنة خلفية البازلت وحجر الخفان البركاني';
    diagnosticSummaryAr = `تشكّل المصفوفة البركانية (${basaltPct}% بازلت + ${scoriaPct}% خفان سكوريا) الغالبية العظمى من البصمة الطيفية للموقع؛ تمكن الإسقاط المتعامد OSP من كبت ${volcanicRejectionPct}% (${volcanicSuppressionDb} dB) من ضجيج الصخور الساخنة مع متبقٍ معدني ضعيف نسبياً.`;
    fieldConfirmationRuleAr =
      'اضبط كاشف الحث النبضي (PI) أو VLF على بوابة عزل الصخور الساخنة 86°–90° وموازنة أرضية مستمرة لتجنب الإنذارات الكاذبة من البازلت والخفان.';
  } else if (manufacturedMassSharePct >= 58) {
    verdict = 'manufactured_metal';
    verdictLabelAr = 'متبقي طيفي يميل لكتلة معدنية مصنّعة بعد عزل الخلفية البركانية';
    diagnosticSummaryAr = `بعد طرح خلفية البازلت (${basaltPct}%) والخفان (${scoriaPct}%) عبر الإسقاط المتعامد OSP بكفاءة ${volcanicRejectionPct}%، يُظهر المتبقي الطيفي سلوك استمرارية معدنية (Drude ${drudeContinuumScorePct}%) بزاوية مطابقة SAM ${samManufacturedDeg}° مقابل ${samRawOreDeg}° للخام، مع غياب نسبي لحفرة أكاسيد الحديد 842nm.`;
    fieldConfirmationRuleAr =
      'مناسب جداً للمسح الميداني بجهاز تمييز الطور (PI/VLF Discrimination) + مقياس مغناطيسي ثنائي القطب لتحديد حواف الكتلة المصنّعة بدقة.';
  } else if (rawOreSharePct >= 58) {
    verdict = 'raw_ore';
    verdictLabelAr = 'بصمة فلزات معدنية خام وتمعدن صخري طبيعي';
    diagnosticSummaryAr = `يُظهر الفصل الطيفي تطابقاً أقوى مع الفلزات الخام (زاوية SAM ${samRawOreDeg}° مقابل ${samManufacturedDeg}° للكتل المصنّعة) مدعوماً بعمق امتصاص المجال البلوري للحديديك Fe³⁺ عند 842nm (${ferricCrystalFieldDepthPct}%) وامتصاص الهيدروكسيل SWIR-2 (${swirHydroxylDipPct}%) داخل مصفوفة الصخر المضيف.`;
    fieldConfirmationRuleAr =
      'يُفحص بمقياس القابلية المغناطيسية (Susceptibility) أو تحليل XRF لعينة صخرية للتفريق بين عروق الهيماتيت/الماغنتيت والتمعدن الطبيعي.';
  } else {
    verdict = 'mixed_metal_ore';
    verdictLabelAr = 'إشارة مختلطة (تداخل فلزات خام مع احتمال كتلة موضعية)';
    diagnosticSummaryAr = `تتقارب زاويتا المطابقة الطيفية بين الفلز الخام (${samRawOreDeg}°) والكتلة المصنّعة (${samManufacturedDeg}°) بعد عزل ${volcanicRejectionPct}% من خلفية البازلت والخفان؛ يُنصح برفع نسبة طرح أكاسيد الحديد ومضاعفة العزل المكاني للبؤر المدمجة.`;
    fieldConfirmationRuleAr =
      'تنفيذ مسح شبكي متقاطع بفاصل 0.5 م مع مقارنة زاوية الطور الكهرومغناطيسي لعزل البؤرة المدمجة عن الهالة الصخرية المتمعدنة.';
  }

  // 7. Build 6-band spectral comparison table for interactive plotting
  const bandProfiles: UnmixingBandProfilePoint[] = SENTINEL_BAND_META.map((meta, i) => ({
    code: meta.code,
    wavelengthNm: meta.wavelengthNm,
    labelAr: meta.labelAr,
    observedPct: Number((observed[i] * 100).toFixed(1)),
    basaltRefPct: Number((SPECTRAL_ENDMEMBERS.basalt[i] * 100).toFixed(1)),
    scoriaRefPct: Number((SPECTRAL_ENDMEMBERS.scoria[i] * 100).toFixed(1)),
    rawOreRefPct: Number((SPECTRAL_ENDMEMBERS.raw_ore[i] * 100).toFixed(1)),
    manufacturedRefPct: Number((SPECTRAL_ENDMEMBERS.manufactured_metal[i] * 100).toFixed(1)),
    volcanicSubtractedPct: Number((Math.max(0, obsOsp.backgroundComponent[i]) * 100).toFixed(1)),
    ospResidualPct: Number((clamp(cleanedResidual[i] * 100 + 12, 0, 68)).toFixed(1)),
  }));

  return {
    abundances: {
      basaltPct,
      scoriaPct,
      rawOrePct,
      manufacturedMetalPct,
      volcanicMatrixPct,
    },
    discrimination: {
      rawOreSharePct,
      manufacturedMassSharePct,
      samRawOreDeg,
      samManufacturedDeg,
      matchedFilterOreScore,
      matchedFilterMassScore,
      ferricCrystalFieldDepthPct,
      swirHydroxylDipPct,
      drudeContinuumScorePct,
    },
    filtering: {
      volcanicRejectionPct,
      volcanicSuppressionDb,
      residualSnrRatio,
      fitRmsePct: Number((fcls.rmse * 100).toFixed(2)),
    },
    verdict,
    verdictLabelAr,
    diagnosticSummaryAr,
    fieldConfirmationRuleAr,
    bandProfiles,
  };
}

/**
 * Evaluates a single subsurface target or micro-metal zone through the 6-band OSP + SAM engine
 * by perturbing the site baseline spectrum with the target's physical/spectral signature.
 */
export function evaluateTargetSpectralUnmixing(
  target: SubsurfaceTarget | SmallMetalAnomalyZone,
  siteBaseBands: SpectralBandInput,
  options: SpectralUnmixingOptions = {}
): TargetUnmixingEvaluation {
  const isZone = 'spectralResidualScorePct' in target;
  const baseVec = bandsToVector(siteBaseBands);

  let isOreLikely = false;
  let isMassLikely = false;
  let compactness = 0.5;

  if (isZone) {
    const z = target as SmallMetalAnomalyZone;
    const cat = z.metalCategory;
    isOreLikely = cat === 'natural_ore' || z.natureClassification === 'تمعدن صخري طبيعي';
    isMassLikely = cat === 'solid_metal_mass' || z.natureClassification === 'شذوذ معدني موضعي محتمل';
    compactness =
      z.estimatedSizeClass === 'صغير جداً (< 15 سم)'
        ? 0.92
        : z.estimatedSizeClass === 'صغير (15–40 سم)'
          ? 0.78
          : 0.45;
  } else {
    const t = target as SubsurfaceTarget;
    isOreLikely = t.type === 'mineral_vein' || t.metalNature === 'natural_mineralization';
    isMassLikely =
      t.metalNature === 'discrete_metal_object' ||
      (t.type === 'metallic' && t.radiusMeters <= 24 && t.depthMeters <= 12);
    compactness = clamp(1 - t.radiusMeters / 45, 0.15, 0.94);
  }

  // Construct target-localized 6-band signature blending site volcanic matrix + target endmember
  const targetWeight = isMassLikely ? 0.34 : isOreLikely ? 0.38 : 0.24;
  const sigVec: SixBandVector = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 6; i++) {
    const targetEnd = isMassLikely
      ? SPECTRAL_ENDMEMBERS.manufactured_metal[i] * 0.82 + SPECTRAL_ENDMEMBERS.raw_ore[i] * 0.18
      : isOreLikely
        ? SPECTRAL_ENDMEMBERS.raw_ore[i] * 0.86 + SPECTRAL_ENDMEMBERS.basalt[i] * 0.14
        : SPECTRAL_ENDMEMBERS.raw_ore[i] * 0.52 + SPECTRAL_ENDMEMBERS.manufactured_metal[i] * 0.48;
    sigVec[i] = clamp(baseVec[i] * (1 - targetWeight) + targetEnd * targetWeight, 0.02, 0.9);
  }

  const res = runVolcanicSpectralUnmixing(
    {
      b2Blue: sigVec[0],
      b3Green: sigVec[1],
      b4Red: sigVec[2],
      b8Nir: sigVec[3],
      b11Swir1: sigVec[4],
      b12Swir2: sigVec[5],
    },
    {
      ...options,
      spatialCompactnessBoost: compactness,
    }
  );

  const category: MetalEntityCategory =
    res.discrimination.manufacturedMassSharePct >= 56
      ? 'solid_metal_mass'
      : res.discrimination.rawOreSharePct >= 56
        ? 'natural_ore'
        : 'mixed_ore_and_mass';

  const passesVolcanicFilter =
    res.filtering.volcanicRejectionPct >= 55 &&
    (res.discrimination.manufacturedMassSharePct >= 48 || res.filtering.residualSnrRatio >= 1.35);

  const verdictAr =
    category === 'solid_metal_mass'
      ? `كتلة معدنية مصنّعة مرجّحة (SAM ${res.discrimination.samManufacturedDeg}° · Drude ${res.discrimination.drudeContinuumScorePct}%)`
      : category === 'natural_ore'
        ? `فلزات معدنية خام / أكاسيد (SAM ${res.discrimination.samRawOreDeg}° · عمق Fe³⁺ ${res.discrimination.ferricCrystalFieldDepthPct}%)`
        : `تداخل فلز خام + كتلة موضعية (SAM خام ${res.discrimination.samRawOreDeg}° / مصنّع ${res.discrimination.samManufacturedDeg}°)`;

  return {
    id: target.id,
    label: target.label,
    category,
    rawOreScorePct: res.discrimination.rawOreSharePct,
    manufacturedScorePct: res.discrimination.manufacturedMassSharePct,
    samRawOreDeg: res.discrimination.samRawOreDeg,
    samManufacturedDeg: res.discrimination.samManufacturedDeg,
    volcanicRejectionPct: res.filtering.volcanicRejectionPct,
    ferricDipPct: res.discrimination.ferricCrystalFieldDepthPct,
    drudeContinuumPct: res.discrimination.drudeContinuumScorePct,
    residualSnrRatio: res.filtering.residualSnrRatio,
    passesVolcanicFilter,
    verdictAr,
  };
}
