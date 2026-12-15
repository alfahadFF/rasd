import type {
  DemGridData,
  GeologicalStratum,
  LandOriginAnalysis,
  MetalEntityCategory,
  SiteAnalysisReport,
  SoilMoistureProfile,
  SubsurfaceShapeKind,
  SubsurfaceTarget,
  TargetMetalNature,
} from '../types/geo';
import { resolveTargetMorphology } from './targetShapes';
import {
  evaluateTargetSpectralUnmixing,
  runVolcanicSpectralUnmixing,
  synthesizeSiteBandsFromReport,
  type SpectralBandInput,
  type SpectralUnmixingAnalysis,
} from './spectralUnmixing';

export interface MetalDiscriminationCriterion {
  id: string;
  titleAr: string;
  mineralizationPatternAr: string;
  realMetalPatternAr: string;
  siteReadingAr: string;
  leaning: 'mineralization' | 'real_metal' | 'mixed';
  weightPct: number;
}

export interface ClassifiedMetalTarget {
  target: SubsurfaceTarget;
  nature: TargetMetalNature;
  natureLabelAr: string;
  mineralizationScorePct: number;
  realMetalScorePct: number;
  physicalReasonAr: string;
  recommendedFieldTestAr: string;
  estimatedVolumeM3: number;
  dimensionsLabel: string;
  samRawOreDeg: number;
  samManufacturedDeg: number;
  volcanicRejectionPct: number;
  drudeContinuumPct: number;
  ferricDipPct: number;
}

export interface MetalDiscriminationReport {
  naturalMineralizationPct: number;
  realMetalObjectPct: number;
  verdictLabelAr: string;
  verdictSummaryAr: string;
  oxideMineralSharePct: number;
  siteSpectralBands: SpectralBandInput;
  unmixingSummary: SpectralUnmixingAnalysis;
  criteria: MetalDiscriminationCriterion[];
  classifiedTargets: ClassifiedMetalTarget[];
}

export type LandslideRiskLevel = 'منخفض' | 'متوسط' | 'مرتفع' | 'حرج / شديد الخطورة';

export interface LandslideFactorContribution {
  id: string;
  labelAr: string;
  scorePct: number; // 0-100 contribution severity
  measuredValueAr: string;
  noteAr: string;
}

export interface LandslideStressPoint {
  addedMoisturePct: number;
  label: string;
  effectiveMoisturePct: number;
  factorOfSafety: number;
  riskScore: number;
}

export interface LandslideRiskAnalysis {
  riskScore: number; // 0-100
  riskLevel: LandslideRiskLevel;
  factorOfSafety: number; // Infinite-slope FoS (< 1.0 critical, 1.0-1.35 marginal, > 1.35 stable)
  soilFragilityPct: number; // 0-100
  fragilityClassAr: string;
  maxLocalSlopeDeg: number;
  averageSlopeDeg: number;
  effectiveDeepMoisturePct: number;
  poreWaterPressureKpa: number;
  cohesionKpa: number;
  frictionAngleDeg: number;
  summaryAr: string;
  factors: LandslideFactorContribution[];
  stressCurve: LandslideStressPoint[];
  mitigationStepsAr: string[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Resolves the metal discrimination classification label for a single subsurface target
 * distinguishing Natural Ores (فلزات طبيعية) vs Solid Metal Masses (كتل معدنية مصنّعة).
 */
export function resolveTargetMetalNature(target: SubsurfaceTarget): {
  nature: TargetMetalNature | null;
  metalCategory: MetalEntityCategory | null;
  categoryLabelAr: string;
  oreProbabilityPct: number;
  metalMassProbabilityPct: number;
  recommendedShapeKind: SubsurfaceShapeKind | null;
  badgeAr: string;
  shortHintAr: string;
} {
  if (target.type !== 'metallic' && target.type !== 'mineral_vein') {
    return {
      nature: null,
      metalCategory: null,
      categoryLabelAr: '',
      oreProbabilityPct: 0,
      metalMassProbabilityPct: 0,
      recommendedShapeKind: null,
      badgeAr: '',
      shortHintAr: '',
    };
  }

  const txt = `${target.label} ${target.description} ${target.materialOrSignature}`;
  const hasOreWords = /عرق|تمعدن|أكسيد|هيماتيت|ماغنتيت|بازلت|فواصل|صخر|فلز طبيعي|أملاح|خفان|خام/.test(txt);
  const hasDiscreteWords = /جسم معدني|مدفون|كتلة معدنية|سبيكة|معدني مدمج|معزول|جرة|إناء|صندوق|عملة|حلي|خاتم|يد/.test(txt);
  const hasHandSizeWords = /بحجم اليد|عملة|عملات|حلي|خاتم|سوار|صغير جداً|مقتنيات/.test(txt);
  const hasVesselWords = /جرة|إناء|آنية|وعاء|برونز/.test(txt);

  let nature: TargetMetalNature;
  if (target.metalNature) {
    nature = target.metalNature;
  } else if (target.type === 'mineral_vein') {
    nature = 'natural_mineralization';
  } else if (hasOreWords && !hasDiscreteWords) {
    nature = 'natural_mineralization';
  } else if (target.radiusMeters <= 26 && target.depthMeters <= 12) {
    nature = 'discrete_metal_object';
  } else {
    nature = 'mixed_anomaly';
  }

  if (nature === 'natural_mineralization') {
    const orePct = target.type === 'mineral_vein' ? 84 : 76;
    return {
      nature,
      metalCategory: 'natural_ore',
      categoryLabelAr: 'فلزات طبيعية (عروق وتمعدن صخري)',
      oreProbabilityPct: orePct,
      metalMassProbabilityPct: 100 - orePct,
      recommendedShapeKind: target.type === 'mineral_vein' ? 'ore_vein_network' : 'disseminated_ore_lens',
      badgeAr: 'فلزات طبيعية / تمعدن في الصخر',
      shortHintAr: 'توزيع فلزي جيولوجي متناثر أو عروقي مرتبط بأكاسيد وصخور المنطقة وليس كتلة معدنية مصنّعة',
    };
  }
  if (nature === 'discrete_metal_object') {
    const massPct = hasDiscreteWords ? 74 : 66;
    const recShape: SubsurfaceShapeKind = hasHandSizeWords
      ? 'coin_jewelry_cluster'
      : hasVesselWords
        ? 'metallic_vessel_jar'
        : 'solid_metal_ingot_cache';
    return {
      nature,
      metalCategory: 'solid_metal_mass',
      categoryLabelAr: 'كتلة معدنية مصنّعة / متجمّعة',
      oreProbabilityPct: 100 - massPct,
      metalMassProbabilityPct: massPct,
      recommendedShapeKind: recShape,
      badgeAr: 'كتلة معدنية مصنّعة / مدمجة (مرجّح)',
      shortHintAr: 'تركّز موضعي مدمج بحدود حادة يفصله التردد المكاني عن خلفية الصخور (يُحسم ميدانياً بـ PI/VLF)',
    };
  }
  return {
    nature,
    metalCategory: 'mixed_ore_and_mass',
    categoryLabelAr: 'تداخل (فلزات طبيعية + كتلة موضعية)',
    oreProbabilityPct: 54,
    metalMassProbabilityPct: 46,
    recommendedShapeKind: 'disseminated_ore_lens',
    badgeAr: 'شذوذ مختلط (فلزات طبيعية + كتلة موضعية)',
    shortHintAr: 'تداخل بين تمعدن صخري طبيعي وبؤرة موضعية؛ يتطلب عزلاً بزاوية الطور المغناطيسي ميدانياً',
  };
}

/**
 * Computes a comprehensive physics-grounded discrimination analysis between:
 * - Natural Mineralization / Rock Ores (التمعدن والفلزات الطبيعية)
 * - Discrete Real Metallic Objects (الأجسام المعدنية الحقيقية المدمجة)
 */
export function computeMetalDiscrimination(report: SiteAnalysisReport): MetalDiscriminationReport {
  const { minerals, moisture, terrainChanges, subsurface, detailedMetrics } = report;

  // 1. Estimate share of iron-oxide / metallic-ore-bearing minerals in site lithology
  const oxideRegex =
    /حديد|هيماتيت|ماغنتيت|أكسيد|أكاسيد|نحاس|بازلت|كبريتيد|منغنيز|Fe|Cu|Mn|ألمنيوم|طين|صلصال/i;
  const oxideMineralSharePct = clamp(
    Math.round(
      minerals.components
        .filter((c) => oxideRegex.test(`${c.name} ${c.chemicalFormula} ${c.significance}`))
        .reduce((acc, c) => acc + (Number(c.percentage) || 0), 0)
    ),
    0,
    100
  );

  const metallicTargets = subsurface.targets.filter((t) => t.type === 'metallic');
  const veinTargets = subsurface.targets.filter((t) => t.type === 'mineral_vein');
  const backfillPct =
    terrainChanges.landOrigin?.backfillProbabilityPct ?? terrainChanges.unnaturalPercentage;

  // Compactness factor: smaller localized metallic targets vs broad veins
  const compactMetalCount = metallicTargets.filter((t) => t.radiusMeters <= 28 && t.depthMeters <= 12).length;
  const broadVeinCount = veinTargets.length + metallicTargets.filter((t) => t.radiusMeters > 32).length;

  // Thermal / dielectric contrast proxy
  const moistureGradient = Math.abs(moisture.deepMoisturePct - moisture.surfaceMoisturePct);
  const rockDensity = detailedMetrics?.estimatedRockDensityGcm3 ?? 2.45;

  // Run 6-band OSP + FCLS + SAM spectral unmixing against Basalt & Scoria/Pumice endmembers
  const siteSpectralBands = synthesizeSiteBandsFromReport(report);
  const unmixingSummary = runVolcanicSpectralUnmixing(siteSpectralBands, {
    basaltSuppressionPct: 92,
    scoriaSuppressionPct: 92,
    ferricOxideSuppressionPct: 80,
    spatialCompactnessBoost: compactMetalCount > 0 ? 0.72 : 0.35,
  });

  // Compute balanced natural mineralization vs discrete metal likelihood (honest remote-sensing weighting + OSP/SAM fusion)
  let mineralizationPoints =
    36 +
    oxideMineralSharePct * 0.34 +
    unmixingSummary.discrimination.rawOreSharePct * 0.24 +
    broadVeinCount * 6 +
    (rockDensity >= 2.65 ? 7 : 0) -
    backfillPct * 0.22 -
    compactMetalCount * 8;

  mineralizationPoints = clamp(Math.round(mineralizationPoints), 18, 88);
  const realMetalObjectPct = 100 - mineralizationPoints;

  let verdictLabelAr: string;
  let verdictSummaryAr: string;
  if (mineralizationPoints >= 66) {
    verdictLabelAr = 'تمعدن صخري وفلزات طبيعية غالبة';
    verdictSummaryAr =
      'تشير المؤشرات الطيفية والجيولوجية إلى أن الغالبية العظمى من الاستجابة المعدنية ناتجة عن فلزات وأكاسيد طبيعية منتشرة في الصخر والتربة (مثل أكاسيد الحديد والتمعدن الثانوي على الفواصل)، مع احتمالية منخفضة لوجود جسم معدني مدمج معزول.';
  } else if (realMetalObjectPct >= 52) {
    verdictLabelAr = 'مؤشر تركّز موضعي يميل لاحتمال جسم معدني مدمج';
    verdictSummaryAr =
      'يرصد الموقع شذوذاً موضعياً محدود الأبعاد داخل نطاق متأثر بالنشاط التاريخي أو الردم، ما يرفع احتمالية وجود جسم معدني مدمج مقارنة بخلفية الصخور المحيطة، مع ضرورة الفحص الميداني بالطور المغناطيسي للفصل القاطع.';
  } else {
    verdictLabelAr = 'إشارة مختلطة (تمعدن طبيعي + نقاط تركّز موضعية)';
    verdictSummaryAr =
      'يجمع الموقع بين خلفية تمعدن فلزي طبيعي في الصخور ونقاط تركّز موضعية ضحلة تستحق التمحيص؛ هذا التداخل هو السبب الأكثر شيوعاً للإنذارات الكاذبة دون أجهزة تمييز ميدانية.';
  }

  const criteria: MetalDiscriminationCriterion[] = [
    {
      id: 'spatial-geometry',
      titleAr: 'الانتشار المكاني مقابل التركّز الهندسي',
      mineralizationPatternAr: 'امتداد واسع عشوائي أو خطي طويل (> 25 م) يتبع فواصل الصخور والطبقات',
      realMetalPatternAr: 'بقعة مدمجة محدودة الأبعاد (< 6 م) بحواف حادة وتباين مفاجئ عن المحيط',
      siteReadingAr:
        compactMetalCount > 0
          ? `رُصد ${compactMetalCount} مؤشر موضعي مدمج مقابل ${broadVeinCount} نطاق تمعدن ممتد`
          : `غلبة النطاقات الممتدة (${broadVeinCount} عرق/نطاق صخري دون بؤرة معزولة حادة)`,
      leaning:
        compactMetalCount > broadVeinCount
          ? 'real_metal'
          : compactMetalCount > 0
            ? 'mixed'
            : 'mineralization',
      weightPct: 26,
    },
    {
      id: 'lithology-oxide',
      titleAr: 'نسبة الفلزات وأكاسيد الحديد في صخر الموقع',
      mineralizationPatternAr: 'تطابق طيفي عالٍ مع الهيماتيت/الماغنتيت/البازلت والصلصال المتمعدن (> 20%)',
      realMetalPatternAr: 'شذوذ لا يطابق التركيب المعدني السائد للطبقة الصخرية المحيطة',
      siteReadingAr: `نسبة المعادن الحاملة للفلزات والأكاسيد في الموقع ~${oxideMineralSharePct}% (${minerals.dominantLithology})`,
      leaning:
        oxideMineralSharePct >= 22
          ? 'mineralization'
          : oxideMineralSharePct <= 10
            ? 'real_metal'
            : 'mixed',
      weightPct: 24,
    },
    {
      id: 'thermal-inertia',
      titleAr: 'تباين القصور الحراري (Thermal Inertia ΔTI)',
      mineralizationPatternAr: 'تغير حراري بطيء ومتجانس مع صخور الأساس (كثافة ~' + rockDensity.toFixed(2) + ' g/cm³)',
      realMetalPatternAr: 'موصلية حرارية مرتفعة جداً تسبب تبايناً حرارياً موضعياً سريعاً ليلاً ونهاراً',
      siteReadingAr:
        moistureGradient >= 6
          ? `تباين رطوبي/حراري ملحوظ (${moistureGradient.toFixed(1)}%) بين السطح والعمق قد يعزز الإشارة الموضعية`
          : `تجانس حراري ورطوبي معتدل (${moistureGradient.toFixed(1)}%) أقرب للتمعدن الطبيعي`,
      leaning: moistureGradient >= 8 ? 'mixed' : 'mineralization',
      weightPct: 18,
    },
    {
      id: 'ground-origin',
      titleAr: 'سياق الأرض (بكر طبيعية أم مردومة/أثرية)',
      mineralizationPatternAr: 'أرض طبيعية بكر متصلة الطبقات دون تاريخ ردم أو استيطان معدني',
      realMetalPatternAr: 'أرض مردومة أو موقع تاريخي/أثري يرفع احتمالية دفن أجسام معدنية مصنّعة',
      siteReadingAr: `احتمال الردم/التدخل البشري ${backfillPct}% (${terrainChanges.landOrigin?.disturbanceVerdict ?? terrainChanges.classification})`,
      leaning:
        backfillPct >= 52 ? 'real_metal' : backfillPct <= 30 ? 'mineralization' : 'mixed',
      weightPct: 18,
    },
    {
      id: 'dielectric-swir',
      titleAr: 'الاستجابة الطيفية (SWIR) والعزل الراداري (SAR)',
      mineralizationPatternAr: 'امتصاص SWIR عريض عند 0.85–2.20 µm وتشتت راداري خشن منتشر',
      realMetalPatternAr: 'انعكاس كهرومغناطيسي نقطي (Dipole/Specular) دون بصمة أكاسيد صخرية عريضة',
      siteReadingAr: `رطوبة عميقة ${moisture.deepMoisturePct}% (ترفع الموصلية الكاذبة للتربة الطينية عند تجاوز 28%)`,
      leaning: moisture.deepMoisturePct >= 28 ? 'mineralization' : 'mixed',
      weightPct: 14,
    },
    {
      id: 'osp-volcanic-unmixing',
      titleAr: 'فصل البصمة الطيفية OSP/SAM وعزل خلفية البازلت وحجر الخفان',
      mineralizationPatternAr:
        'حفرة امتصاص Fe³⁺ واضحة عند 842nm + امتصاص OH⁻ عند 2190nm + زاوية SAM أصغر مع الفلز الخام',
      realMetalPatternAr:
        'استمرارية Drude معدنية صاعدة بعد كبت البازلت والخفان (OSP) دون حفرة أكاسيد الحديد 842nm',
      siteReadingAr: `عزل بركاني ${unmixingSummary.filtering.volcanicRejectionPct}% (+${unmixingSummary.filtering.volcanicSuppressionDb} dB) · SAM خام ${unmixingSummary.discrimination.samRawOreDeg}° مقابل مصنّع ${unmixingSummary.discrimination.samManufacturedDeg}° · Drude ${unmixingSummary.discrimination.drudeContinuumScorePct}%`,
      leaning:
        unmixingSummary.discrimination.manufacturedMassSharePct >= 56
          ? 'real_metal'
          : unmixingSummary.discrimination.rawOreSharePct >= 56
            ? 'mineralization'
            : 'mixed',
      weightPct: 22,
    },
  ];

  // Classify each metallic / mineral_vein target individually with 6-band OSP/SAM unmixing
  const relevantTargets = subsurface.targets.filter(
    (t) => t.type === 'metallic' || t.type === 'mineral_vein'
  );

  const classifiedTargets: ClassifiedMetalTarget[] = relevantTargets.map((target) => {
    const morph = resolveTargetMorphology(target);
    const resolved = resolveTargetMetalNature(target);
    const nature: TargetMetalNature = resolved.nature ?? 'mixed_anomaly';
    const targetOsp = evaluateTargetSpectralUnmixing(target, siteSpectralBands, {
      basaltSuppressionPct: 92,
      scoriaSuppressionPct: 92,
      ferricOxideSuppressionPct: 80,
    });

    let minScore = 50;
    if (nature === 'natural_mineralization') {
      minScore = clamp(
        Math.round(targetOsp.rawOreScorePct * 0.55 + (72 + oxideMineralSharePct * 0.25) * 0.45),
        62,
        94
      );
    } else if (nature === 'discrete_metal_object') {
      minScore = clamp(
        Math.round(
          targetOsp.rawOreScorePct * 0.55 +
            (32 + oxideMineralSharePct * 0.22 - backfillPct * 0.12) * 0.45
        ),
        14,
        46
      );
    } else {
      minScore = clamp(
        Math.round(
          targetOsp.rawOreScorePct * 0.55 +
            (52 + oxideMineralSharePct * 0.15 - backfillPct * 0.1) * 0.45
        ),
        36,
        66
      );
    }

    const realScore = 100 - minScore;

    const physicalReasonAr =
      nature === 'natural_mineralization'
        ? `امتداد صخري/عروقي (${morph.dimensionsLabel}) على عمق ~${target.depthMeters} م مع زاوية SAM أقرب للفلز الخام (${targetOsp.samRawOreDeg}°) وحفرة Fe³⁺ (${targetOsp.ferricDipPct}%) داخل خلفية الصخر.`
        : nature === 'discrete_metal_object'
          ? `كتلة مدمجة (~${morph.estimatedVolumeM3} م³، ${morph.dimensionsLabel}) على عمق ~${target.depthMeters} م مع استمرارية Drude (${targetOsp.drudeContinuumPct}%) وزاوية SAM للكتلة المصنّعة (${targetOsp.samManufacturedDeg}°) بعد عزل ${targetOsp.volcanicRejectionPct}% من خلفية البازلت والخفان.`
          : `أبعاد متوسطة (~${morph.estimatedVolumeM3} م³) مع تداخل طيفي بين الفلز الخام (SAM ${targetOsp.samRawOreDeg}°) والكتلة المصنّعة (SAM ${targetOsp.samManufacturedDeg}°).`;

    const recommendedFieldTestAr =
      nature === 'natural_mineralization'
        ? 'تحليل عينة صخرية بـ XRF أو قياس القابلية المغناطيسية (Susceptibility Meter) لتأكيد تركيز الفلز الطبيعي'
        : nature === 'discrete_metal_object'
          ? 'جهاز الحث النبضي بتمييز الطور (PI / VLF Discrimination) + مقياس مغناطيسي (Fluxgate) لرسم ثنائي القطب المعدني'
          : 'مسح مغناطيسي شبكي + رادار أرضي GPR لعزل الصخور المتمعدنة عن الأجسام المصنّعة';

    return {
      target,
      nature,
      natureLabelAr: resolved.badgeAr,
      mineralizationScorePct: minScore,
      realMetalScorePct: realScore,
      physicalReasonAr,
      recommendedFieldTestAr,
      estimatedVolumeM3: morph.estimatedVolumeM3,
      dimensionsLabel: morph.dimensionsLabel,
      samRawOreDeg: targetOsp.samRawOreDeg,
      samManufacturedDeg: targetOsp.samManufacturedDeg,
      volcanicRejectionPct: targetOsp.volcanicRejectionPct,
      drudeContinuumPct: targetOsp.drudeContinuumPct,
      ferricDipPct: targetOsp.ferricDipPct,
    };
  });

  return {
    naturalMineralizationPct: mineralizationPoints,
    realMetalObjectPct,
    verdictLabelAr,
    verdictSummaryAr,
    oxideMineralSharePct,
    siteSpectralBands,
    unmixingSummary,
    criteria,
    classifiedTargets,
  };
}

/**
 * Computes maximum local slope angle directly from the real DEM elevation grid.
 */
function computeMaxLocalSlopeDeg(dem: DemGridData): number {
  if (!dem.points?.length || dem.gridSize < 2) {
    return Number((dem.averageSlopeDeg * 1.45).toFixed(1));
  }

  const byRC = new Map<string, number>();
  for (const pt of dem.points) {
    byRC.set(`${pt.row},${pt.col}`, pt.elevation);
  }

  const cellMeters = Math.max(8, (dem.radiusMeters * 2) / Math.max(1, dem.gridSize - 1));
  let maxSlope = dem.averageSlopeDeg;

  for (const pt of dem.points) {
    const right = byRC.get(`${pt.row},${pt.col + 1}`);
    const down = byRC.get(`${pt.row + 1},${pt.col}`);
    if (right !== undefined) {
      const deg = (Math.atan(Math.abs(right - pt.elevation) / cellMeters) * 180) / Math.PI;
      if (deg > maxSlope) maxSlope = deg;
    }
    if (down !== undefined) {
      const deg = (Math.atan(Math.abs(down - pt.elevation) / cellMeters) * 180) / Math.PI;
      if (deg > maxSlope) maxSlope = deg;
    }
  }

  return Number(clamp(maxSlope, dem.averageSlopeDeg, 65).toFixed(1));
}

/**
 * Estimates effective cohesion (kPa), internal friction angle (deg), and unit weight (kN/m³)
 * from top geological stratum lithology and virgin-vs-backfill disturbance state.
 */
function inferGeomechanicalParams(
  strata: GeologicalStratum[],
  backfillPct: number
): { cohesionKpa: number; frictionAngleDeg: number; unitWeightKnM3: number; lithologyNoteAr: string } {
  const top = strata[0];
  const txt = `${top?.name ?? ''} ${top?.rockType ?? ''} ${top?.notes ?? ''}`;

  let cohesionKpa = 14;
  let frictionAngleDeg = 30;
  let unitWeightKnM3 = 19.2;
  let lithologyNoteAr = 'تربة رسوبية متوسطة التماسك فوق صخر أساس';

  if (/طين|مارل|صلصال|غضار|طمي|سبخ/.test(txt)) {
    cohesionKpa = 10;
    frictionAngleDeg = 22;
    unitWeightKnM3 = 18.6;
    lithologyNoteAr = 'طبقات طينية/مارلية قابلة للتشبع والانزلاق عند ارتفاع الرطوبة العميقة';
  } else if (/رمل|كثبان|مفكك|ردم|حصى|غرين/.test(txt)) {
    cohesionKpa = 5.5;
    frictionAngleDeg = 28;
    unitWeightKnM3 = 17.8;
    lithologyNoteAr = 'رواسب رملية/مفككة ضعيفة التماسك وعرضة للانجراف السطحي';
  } else if (/بازلت|جرانيت|ناري|صلب|دولوميت/.test(txt)) {
    cohesionKpa = 30;
    frictionAngleDeg = 38;
    unitWeightKnM3 = 23.0;
    lithologyNoteAr = 'صخور صلبة عالية التماسك ومقاومة للانزلاق باستثناء نطاقات التشقق';
  } else if (/جيري|كلسي|كربونات/.test(txt)) {
    cohesionKpa = 22;
    frictionAngleDeg = 34;
    unitWeightKnM3 = 21.2;
    lithologyNoteAr = 'حجر جيري متماسك نسبياً مع قابلية لتفكك الكتل عند تشققات الكارست';
  }

  // Disturbed / backfilled ground loses significant natural cementation & cohesion
  const disturbanceFactor = clamp(backfillPct / 100, 0, 1);
  cohesionKpa = Number(Math.max(3.5, cohesionKpa * (1 - disturbanceFactor * 0.45)).toFixed(1));
  frictionAngleDeg = Number(Math.max(17, frictionAngleDeg - disturbanceFactor * 5.5).toFixed(1));

  return { cohesionKpa, frictionAngleDeg, unitWeightKnM3, lithologyNoteAr };
}

/**
 * Evaluates Infinite-Slope Factor of Safety (FoS) & composite Landslide / Fragile Soil Risk Score
 * driven directly by real DEM slope angle, real deep soil moisture, pore-water pressure, and soil fragility.
 */
function evaluateSlopeStabilityAtMoisture(params: {
  slopeDeg: number;
  deepMoisturePct: number;
  surfaceMoisturePct: number;
  backfillPct: number;
  topPorosityPct: number;
  cohesionKpa: number;
  frictionAngleDeg: number;
  unitWeightKnM3: number;
}): { factorOfSafety: number; poreWaterPressureKpa: number; riskScore: number } {
  const betaRad = (Math.max(1.5, params.slopeDeg) * Math.PI) / 180;
  const phiRad = (params.frictionAngleDeg * Math.PI) / 180;
  const z = 3.0; // characteristic failure plane depth (3m shallow-to-moderate translational slide)
  const gammaW = 9.81; // kN/m³

  // Saturation ratio mapped from deep volumetric moisture (typically 5% dry -> 55% fully saturated)
  const satRatio = clamp((params.deepMoisturePct - 6) / 44, 0.05, 1.0);
  const poreWaterPressureKpa = Number((gammaW * z * satRatio * Math.cos(betaRad) ** 2).toFixed(1));

  // Wet cohesion softens when clay/fill approaches high saturation
  const effectiveCohesion = params.cohesionKpa * (1 - satRatio * 0.32);
  const normalStress = params.unitWeightKnM3 * z * Math.cos(betaRad) ** 2;
  const effectiveNormal = Math.max(1.5, normalStress - poreWaterPressureKpa);
  const shearResistance = effectiveCohesion + effectiveNormal * Math.tan(phiRad);
  const drivingStress = Math.max(0.8, params.unitWeightKnM3 * z * Math.sin(betaRad) * Math.cos(betaRad));

  const factorOfSafety = Number(clamp(shearResistance / drivingStress, 0.45, 4.5).toFixed(2));

  // Composite 0–100 landslide & fragile soil risk score combining FoS + slope + deep moisture + fragility
  const fosRisk =
    factorOfSafety <= 1.0
      ? 92
      : factorOfSafety <= 1.35
        ? 62 + ((1.35 - factorOfSafety) / 0.35) * 30
        : factorOfSafety <= 2.0
          ? 28 + ((2.0 - factorOfSafety) / 0.65) * 34
          : clamp(28 - (factorOfSafety - 2.0) * 10, 6, 28);

  const slopeRisk = clamp((params.slopeDeg / 32) * 100, 4, 100);
  const moistureRisk = clamp(((params.deepMoisturePct - 8) / 38) * 100, 5, 100);
  const fragilityRisk = clamp(params.backfillPct * 0.55 + params.topPorosityPct * 1.1, 10, 100);

  const riskScore = clamp(
    Math.round(fosRisk * 0.42 + slopeRisk * 0.24 + moistureRisk * 0.2 + fragilityRisk * 0.14),
    5,
    98
  );

  return { factorOfSafety, poreWaterPressureKpa, riskScore };
}

export function computeLandslideRisk(input: {
  dem: DemGridData;
  moisture: SoilMoistureProfile;
  landOrigin?: LandOriginAnalysis;
  unnaturalPercentage?: number;
  strata?: GeologicalStratum[];
  extraSaturationPct?: number;
}): LandslideRiskAnalysis {
  const {
    dem,
    moisture,
    landOrigin,
    unnaturalPercentage = 30,
    strata = [],
    extraSaturationPct = 0,
  } = input;

  const backfillPct = landOrigin?.backfillProbabilityPct ?? unnaturalPercentage;
  const topPorosityPct = strata[0]?.porosityPct ?? 32;
  const maxLocalSlopeDeg = computeMaxLocalSlopeDeg(dem);
  // Effective design slope blends average slope and steep local flanks from the real DEM grid
  const effectiveSlopeDeg = Number((dem.averageSlopeDeg * 0.55 + maxLocalSlopeDeg * 0.45).toFixed(1));
  const effectiveDeepMoisturePct = Number(
    clamp(moisture.deepMoisturePct + extraSaturationPct, 2, 65).toFixed(1)
  );

  const geo = inferGeomechanicalParams(strata, backfillPct);

  const currentEval = evaluateSlopeStabilityAtMoisture({
    slopeDeg: effectiveSlopeDeg,
    deepMoisturePct: effectiveDeepMoisturePct,
    surfaceMoisturePct: moisture.surfaceMoisturePct,
    backfillPct,
    topPorosityPct,
    cohesionKpa: geo.cohesionKpa,
    frictionAngleDeg: geo.frictionAngleDeg,
    unitWeightKnM3: geo.unitWeightKnM3,
  });

  // Soil fragility index (0-100): high when backfill/disturbed, high porosity, low cohesion, high moisture
  const soilFragilityPct = clamp(
    Math.round(
      backfillPct * 0.36 +
        topPorosityPct * 0.85 +
        clamp((18 - geo.cohesionKpa) * 2.2, 0, 28) +
        clamp((effectiveDeepMoisturePct - 15) * 0.65, 0, 22)
    ),
    8,
    96
  );

  const fragilityClassAr =
    soilFragilityPct >= 70
      ? 'تربة هشة جداً / غير متماسكة (قابلة للهبوط والانجراف)'
      : soilFragilityPct >= 48
        ? 'تربة متوسطة الهشاشة (تتأثر سريعاً بتسرب المياه)'
        : 'تربة متماسكة نسبياً فوق قاعدة صخرية مستقرة';

  let riskLevel: LandslideRiskLevel;
  if (currentEval.riskScore >= 75 || currentEval.factorOfSafety < 1.05) {
    riskLevel = 'حرج / شديد الخطورة';
  } else if (currentEval.riskScore >= 52 || currentEval.factorOfSafety < 1.35) {
    riskLevel = 'مرتفع';
  } else if (currentEval.riskScore >= 30 || currentEval.factorOfSafety < 1.8) {
    riskLevel = 'متوسط';
  } else {
    riskLevel = 'منخفض';
  }

  const slopeFactorPct = clamp(Math.round((effectiveSlopeDeg / 30) * 100), 5, 100);
  const moistureFactorPct = clamp(Math.round(((effectiveDeepMoisturePct - 6) / 38) * 100), 6, 100);
  const lithoWeaknessPct = clamp(Math.round(((32 - geo.cohesionKpa) / 28) * 100), 10, 95);

  const factors: LandslideFactorContribution[] = [
    {
      id: 'slope',
      labelAr: 'زاوية الانحدار الطبوغرافي (DEM)',
      scorePct: slopeFactorPct,
      measuredValueAr: `متوسط ${dem.averageSlopeDeg}° · أقصى ${maxLocalSlopeDeg}°`,
      noteAr:
        maxLocalSlopeDeg >= 18
          ? 'توجد مقاطع حادة الانحدار تزيد إجهاد القص الجاذبي على المنحدر.'
          : maxLocalSlopeDeg >= 9
            ? 'انحدار معتدل يستلزم مراقبة تصريف المياه على الحواف.'
            : 'انحدار لطيف يقلل القوة الدافعة للانزلاق الكتلي.',
    },
    {
      id: 'deep-moisture',
      labelAr: 'ضغط الرطوبة العميقة والمياه المسامية',
      scorePct: moistureFactorPct,
      measuredValueAr: `رطوبة عميقة ${effectiveDeepMoisturePct}% · ضغط مسامي ~${currentEval.poreWaterPressureKpa} kPa`,
      noteAr:
        effectiveDeepMoisturePct >= 28
          ? 'ارتفاع الرطوبة العميقة يقلل الإجهاد الفعّال بين حبيبات التربة ويسرّع حدوث الانزلاق.'
          : 'مستوى رطوبة عميقة معتدل إلى منخفض؛ يزداد الخطر فقط خلال العواصف المطرية الغزيرة.',
    },
    {
      id: 'fragility',
      labelAr: 'هشاشة التربة ونسبة الردم المفكك',
      scorePct: soilFragilityPct,
      measuredValueAr: `هشاشة ${soilFragilityPct}% · ردم ${backfillPct}% · مسامية ${topPorosityPct}%`,
      noteAr: fragilityClassAr,
    },
    {
      id: 'lithology',
      labelAr: 'تماسك الطبقة السطحية والاحتكاك الداخلي',
      scorePct: lithoWeaknessPct,
      measuredValueAr: `تماسك c'≈${geo.cohesionKpa} kPa · زاوية احتكاك φ'≈${geo.frictionAngleDeg}°`,
      noteAr: geo.lithologyNoteAr,
    },
  ];

  // Build 0% -> +40% rain saturation stress curve for Recharts
  const steps = [0, 8, 16, 24, 32, 40];
  const stressCurve: LandslideStressPoint[] = steps.map((added) => {
    const effM = Number(clamp(moisture.deepMoisturePct + added, 2, 65).toFixed(1));
    const ev = evaluateSlopeStabilityAtMoisture({
      slopeDeg: effectiveSlopeDeg,
      deepMoisturePct: effM,
      surfaceMoisturePct: moisture.surfaceMoisturePct,
      backfillPct,
      topPorosityPct,
      cohesionKpa: geo.cohesionKpa,
      frictionAngleDeg: geo.frictionAngleDeg,
      unitWeightKnM3: geo.unitWeightKnM3,
    });
    return {
      addedMoisturePct: added,
      label: added === 0 ? 'الحالي' : `+${added}%`,
      effectiveMoisturePct: effM,
      factorOfSafety: ev.factorOfSafety,
      riskScore: ev.riskScore,
    };
  });

  const summaryAr =
    riskLevel === 'حرج / شديد الخطورة'
      ? `معامل الأمان الجيوتقني للمنحدر منخفض جداً (FoS ≈ ${currentEval.factorOfSafety}) نتيجة تضافر الانحدار الحاد (${maxLocalSlopeDeg}°) مع الرطوبة العميقة (${effectiveDeepMoisturePct}%) وهشاشة التربة (${soilFragilityPct}%)؛ الموقع معرّض بشدة للانزلاق أو الانهيار عند الهطول المطري أو الحفر.`
      : riskLevel === 'مرتفع'
        ? `يرصد النموذج خطورة مرتفعة نسبياً (FoS ≈ ${currentEval.factorOfSafety}) بسبب حساسية التربة (${soilFragilityPct}%) وتأثير الرطوبة العميقة (${effectiveDeepMoisturePct}%) على زاوية الانحدار (${effectiveSlopeDeg}°)؛ يُنصح بعدم إجراء حفريات عميقة دون تدعيم هندسي وتصريف سطحي.`
        : riskLevel === 'متوسط'
          ? `استقرار المنحدر حالياً ضمن النطاق المتوسط (FoS ≈ ${currentEval.factorOfSafety})؛ قد تتحول التربة الهشة إلى غير مستقرة إذا ارتفعت الرطوبة العميقة بمقدار +15% إلى +25% أثناء الأمطار الغزيرة.`
          : `المنحدر مستقر جيوتقنياً في الظروف الراهنة (FoS ≈ ${currentEval.factorOfSafety}) بفضل اعتدال زاوية الانحدار (${dem.averageSlopeDeg}°) ومحدودية ضغط المياه المسامية (${currentEval.poreWaterPressureKpa} kPa).`;

  const mitigationStepsAr: string[] = [];
  if (effectiveSlopeDeg >= 12) {
    mitigationStepsAr.push(
      'تنفيذ مصاطب مدرّجة أو جدران استنادية مع فتحات تصريف (Weep Holes) لتقليل إجهاد القص على المقاطع المائلة.'
    );
  }
  if (effectiveDeepMoisturePct >= 22 || extraSaturationPct > 0) {
    mitigationStepsAr.push(
      'إنشاء قنوات تصريف سطحي وتحت سطحي (French Drains) أعلى المنحدر لمنع ارتفاع ضغط المياه المسامية داخل التربة.'
    );
  }
  if (soilFragilityPct >= 50) {
    mitigationStepsAr.push(
      'إجراء فحص اختراق قياسي (SPT) وقص مباشر مخبري قبل أي أعمال حفر أو تأسيس نظراً لهشاشة الطبقة العليا.'
    );
  }
  if (mitigationStepsAr.length === 0) {
    mitigationStepsAr.push(
      'الحفاظ على الغطاء النباتي الطبيعي وتجنب قطع سفح المنحدر بزاوية رأسية أثناء أي أعمال مسح أو حفر.'
    );
  }

  return {
    riskScore: currentEval.riskScore,
    riskLevel,
    factorOfSafety: currentEval.factorOfSafety,
    soilFragilityPct,
    fragilityClassAr,
    maxLocalSlopeDeg,
    averageSlopeDeg: dem.averageSlopeDeg,
    effectiveDeepMoisturePct,
    poreWaterPressureKpa: currentEval.poreWaterPressureKpa,
    cohesionKpa: geo.cohesionKpa,
    frictionAngleDeg: geo.frictionAngleDeg,
    summaryAr,
    factors,
    stressCurve,
    mitigationStepsAr,
  };
}
