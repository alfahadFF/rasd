import type {
  GeoCoordinates,
  SubsurfaceShapeKind,
  SubsurfaceTarget,
} from '../types/geo';
import { wgs84MetersPerDegLat, wgs84MetersPerDegLng } from './geodesy';

export interface BodyVsHaloAnalysis {
  /** True physical core dimensions (m) */
  coreLengthM: number;
  coreWidthM: number;
  coreHeightM: number;
  /** True physical core volume (m³) — matches estimatedVolumeM3 exactly */
  coreVolumeM3: number;
  /** Radial thickness of the surrounding physical/EM/thermal/oxide halo shell (m) */
  haloThicknessM: number;
  /** Apparent total footprint dimensions including the halo shell on both sides (L + 2t, W + 2t, H + 2t) */
  haloTotalLengthM: number;
  haloTotalWidthM: number;
  haloTotalHeightM: number;
  /** Total apparent encompassing volume (Core + Halo) using the exact same geometric formula (m³) */
  totalEncompassingVolumeM3: number;
  /** Pure surrounding halo shell volume = totalEncompassingVolumeM3 − coreVolumeM3 (m³) */
  pureHaloVolumeM3: number;
  /** Percentage of total detected signature occupied by the true physical body */
  coreSharePct: number;
  /** Percentage of total detected signature occupied by the surrounding halo */
  haloSharePct: number;
  /** Apparent volume inflation multiplier caused by the halo (V_total / V_core) */
  haloExpansionRatio: number;
  /** Physical classification of the halo mechanism */
  haloKindAr: string;
  /** Transparent calculator-verifiable Arabic subtraction formula */
  subtractionFormulaAr: string;
  /** Practical field pinpointing guidance to distinguish true core from wide halo */
  fieldPinpointAdviceAr: string;
}

export interface EnrichedTargetMorphology {
  shapeKind: SubsurfaceShapeKind;
  estimatedShapeAr: string;
  /** Exact length (major horizontal axis) in meters */
  lengthM: number;
  /** Exact width (minor horizontal axis) in meters */
  widthM: number;
  /** Exact vertical height / thickness in meters */
  heightM: number;
  /** Exact gross bounding-box volume = lengthM × widthM × heightM (m³) */
  boundingBoxVolumeM3: number;
  /** Exact geometric volume (m³) matching the stated formula (cuboid, ellipsoid π/6, vault π/4, cylinder πr²h) */
  estimatedVolumeM3: number;
  /** Human-readable transparent Arabic formula proving how the volume was calculated from the displayed dimensions */
  volumeFormulaAr: string;
  /** Optional secondary structural volume (e.g., masonry walls only for building foundations, or water pore volume for aquifers) */
  secondaryVolumeNoteAr?: string;
  dimensionsLabel: string;
  orientationDeg: number;
  /** Exact separation between true physical core body volume and surrounding halo volume */
  bodyVsHalo: BodyVsHaloAnalysis;
}

function roundDim(val: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function roundVol(val: number): number {
  if (val >= 100) return Number(val.toFixed(1));
  if (val >= 10) return Number(val.toFixed(2));
  if (val >= 1) return Number(val.toFixed(2));
  if (val >= 0.05) return Number(val.toFixed(3));
  return Number(val.toFixed(4));
}

export function formatVolDisplay(volM3: number): string {
  if (volM3 >= 1000) return `${Math.round(volM3).toLocaleString('en-US')} م³`;
  if (volM3 >= 100) return `${volM3.toFixed(1)} م³`;
  if (volM3 >= 1) return `${volM3.toFixed(2)} م³`;
  if (volM3 >= 0.01) {
    const liters = Math.round(volM3 * 1000);
    return `${volM3.toFixed(3)} م³ (${liters} لتر)`;
  }
  const liters = Number((volM3 * 1000).toFixed(1));
  return `${volM3.toFixed(4)} م³ (${liters} لتر)`;
}

/**
 * Deterministic 0..1 hash from target identity + coordinates so distinct targets
 * never collapse into identical uniform dimensions.
 */
function targetHash01(target: SubsurfaceTarget, salt: number): number {
  const key = `${target.id}|${target.label}|${target.offsetX.toFixed(4)}|${target.offsetZ.toFixed(4)}|${target.depthMeters.toFixed(2)}|${target.radiusMeters.toFixed(2)}|${salt}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/**
 * Resolves exact, mathematically verifiable dimensions (L, W, H), geometric volume (m³),
 * explicit formula, and orientation for any subsurface target so 2D Map footprints,
 * popups, and 3D Models match 1:1 with zero hidden discrepancies.
 */
export function resolveTargetMorphology(target: SubsurfaceTarget): EnrichedTargetMorphology {
  const txt = `${target.label} ${target.description} ${target.materialOrSignature}`;
  const isTunnelHint = /نفق|سرداب|ممر|قناة|خندق|طريق/.test(txt);
  const isBunkerHint = /ملجأ|دشمة|تحصين|عسكري|مخبأ/.test(txt);
  const isGraveHint = /قبر|مقبرة|مدفن|دفن|بئر دفن|لحد|ناووس/.test(txt);
  const isHandMetalHint = /بحجم اليد|مقتنيات|حلي|عملات|عملة|خنجر|سوار|خاتم/.test(txt);
  const isVesselHint = /جرة|إناء|آنية|وعاء|برونز|نحاس/.test(txt);
  const isIngotCacheHint = /صندوق|سبيكة|سبائك|كتلة معدنية|مدفون|كنز/.test(txt);
  const isDisseminatedOreHint = /متناثر|ترسب|عدسة فلز|أكاسيد|خفان|بازلت|تمعدن/.test(txt);
  const isBuildingHint = /بناء|أساس|جدار|غرفة|قلعة|معبد|حوض|صهريج|أثري|مبنى/.test(txt);

  let shapeKind: SubsurfaceShapeKind = target.shapeKind ?? 'vault_chamber';
  if (!target.shapeKind) {
    if (target.type === 'metallic') {
      if (isHandMetalHint) shapeKind = 'coin_jewelry_cluster';
      else if (isVesselHint) shapeKind = 'metallic_vessel_jar';
      else if (isIngotCacheHint) shapeKind = 'solid_metal_ingot_cache';
      else if (isDisseminatedOreHint) shapeKind = 'disseminated_ore_lens';
      else shapeKind = 'metallic_cluster';
    } else if (target.type === 'mineral_vein') {
      shapeKind = isDisseminatedOreHint ? 'disseminated_ore_lens' : 'ore_vein_network';
    } else if (target.type === 'groundwater') shapeKind = 'aquifer_lens';
    else if (target.type === 'non_metallic') shapeKind = 'stone_monolith';
    else if (target.type === 'archaeological') {
      if (isGraveHint) shapeKind = 'shaft_grave';
      else if (isBunkerHint) shapeKind = 'bunker_shelter';
      else shapeKind = isTunnelHint ? 'tunnel_corridor' : 'building_foundation';
    } else if (target.type === 'void') {
      if (isGraveHint) shapeKind = 'shaft_grave';
      else if (isBunkerHint) shapeKind = 'bunker_shelter';
      else shapeKind = isTunnelHint ? 'tunnel_corridor' : 'vault_chamber';
    }
  }

  // Deterministic unique variations per target (prevents identical uniform boxes across distinct targets)
  const hAspect = targetHash01(target, 11);
  const hScale = targetHash01(target, 23);
  const hVert = targetHash01(target, 37);
  const hAz = targetHash01(target, 53);

  const orientationDeg =
    typeof target.orientationDeg === 'number' && Number.isFinite(target.orientationDeg)
      ? Math.round(((target.orientationDeg % 180) + 180) % 180)
      : Math.round(hAz * 179);

  // Use real target radius (half-span) & height with no artificial floor clamping all targets to one value
  const r = Math.max(0.25, Number.isFinite(target.radiusMeters) ? target.radiusMeters : 2.0);
  const h = Math.max(0.15, Number.isFinite(target.heightMeters) ? target.heightMeters : 1.0);

  let lengthM = 1;
  let widthM = 1;
  let heightM = 1;
  let estimatedVolumeM3 = 0;
  let boundingBoxVolumeM3 = 0;
  let volumeFormulaAr = '';
  let secondaryVolumeNoteAr: string | undefined;
  let dimensionsLabel = '';
  let estimatedShapeAr = target.estimatedShapeAr ?? '';

  if (shapeKind === 'hand_metal_artifact' || shapeKind === 'coin_jewelry_cluster') {
    // Exact small object / coin cache dimensions in meters (12cm–36cm) -> exact ellipsoid/cuboid math
    lengthM = roundDim(0.14 + hScale * 0.22, 2);
    widthM = roundDim(lengthM * (0.62 + hAspect * 0.28), 2);
    heightM = roundDim(0.05 + hVert * 0.11, 2);
    boundingBoxVolumeM3 = roundVol(lengthM * widthM * heightM);
    estimatedVolumeM3 = boundingBoxVolumeM3;
    const cmL = Math.round(lengthM * 100);
    const cmW = Math.round(widthM * 100);
    const cmH = Math.round(heightM * 100);
    dimensionsLabel = `${cmL} سم × ${cmW} سم × ${cmH} سم (${lengthM} × ${widthM} × ${heightM} م)`;
    volumeFormulaAr = `متوازي مستطيلات: ${lengthM} × ${widthM} × ${heightM} = ${formatVolDisplay(estimatedVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr =
        shapeKind === 'coin_jewelry_cluster'
          ? 'تجمّع قطع معدنية دقيقة بحجم اليد أو أقل (عملات / حلي / خواتم)'
          : 'مقتنيات معدنية صغيرة بحجم اليد (داخل سياق قبر/فراغ)';
    }
  } else if (shapeKind === 'metallic_vessel_jar') {
    // Exact cylindrical vessel volume V = π × (D/2)² × H
    const diameterM = roundDim(0.22 + hScale * 0.26, 2);
    heightM = roundDim(0.28 + hVert * 0.34, 2);
    lengthM = diameterM;
    widthM = diameterM;
    const cylVol = Math.PI * Math.pow(diameterM / 2, 2) * heightM;
    boundingBoxVolumeM3 = roundVol(diameterM * diameterM * heightM);
    estimatedVolumeM3 = roundVol(cylVol);
    dimensionsLabel = `قطر ${diameterM} م (${Math.round(diameterM * 100)} سم) × ارتفاع ${heightM} م (${Math.round(heightM * 100)} سم)`;
    volumeFormulaAr = `أسطواني (π × نق² × ع): π × ${(diameterM / 2).toFixed(2)}² × ${heightM} = ${formatVolDisplay(estimatedVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'إناء أو جرة معدنية مدفونة (برونز / نحاس / معدن مصنّع)';
    }
  } else if (shapeKind === 'solid_metal_ingot_cache') {
    // Exact rectangular box / chest / ingot stack: V = L × W × H
    lengthM = roundDim(Math.min(2.2, Math.max(0.32, r * (0.32 + hScale * 0.24))), 2);
    widthM = roundDim(Math.max(0.22, lengthM * (0.56 + hAspect * 0.26)), 2);
    heightM = roundDim(Math.min(1.2, Math.max(0.18, h * (0.38 + hVert * 0.28))), 2);
    boundingBoxVolumeM3 = roundVol(lengthM * widthM * heightM);
    estimatedVolumeM3 = boundingBoxVolumeM3;
    dimensionsLabel = `${lengthM} م × ${widthM} م × ارتفاع ${heightM} م`;
    volumeFormulaAr = `حجم مصمت (طول × عرض × ارتفاع): ${lengthM} × ${widthM} × ${heightM} = ${formatVolDisplay(estimatedVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'كتلة معدنية مصمتة / صندوق أو سبائك مصنّعة متجمّعة';
    }
  } else if (shapeKind === 'metallic_cluster') {
    // Distinct per-target compact metallic cluster: exact 3D ellipsoid V = (π/6) × L × W × H
    // Scales directly with target radius & height (never trapped on a 0.8×0.6×0.4 floor!)
    lengthM = roundDim(Math.min(4.8, Math.max(0.45, r * (0.48 + hScale * 0.34))), 2);
    widthM = roundDim(Math.max(0.32, lengthM * (0.58 + hAspect * 0.30)), 2);
    heightM = roundDim(Math.min(2.4, Math.max(0.24, h * (0.46 + hVert * 0.36))), 2);
    const boxVol = lengthM * widthM * heightM;
    const ellipVol = (Math.PI / 6) * boxVol;
    boundingBoxVolumeM3 = roundVol(boxVol);
    estimatedVolumeM3 = roundVol(ellipVol);
    dimensionsLabel = `${lengthM} م × ${widthM} م × سماكة ${heightM} م`;
    volumeFormulaAr = `حجم شبه بيضاوي (π/6 × ${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    secondaryVolumeNoteAr = `حجم الصندوق المحيط (${lengthM}×${widthM}×${heightM}) = ${formatVolDisplay(boundingBoxVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'كتلة معدنية مدمجة متعددة الأوجه / تجمّع شبه بيضاوي';
    }
  } else if (shapeKind === 'building_foundation') {
    // Architectural rectangle: show EXACT gross enclosed volume L × W × H AND transparent wall-masonry volume!
    lengthM = roundDim(Math.min(34, Math.max(4.2, r * (0.95 + hScale * 0.55))), 1);
    widthM = roundDim(Math.min(24, Math.max(3.1, lengthM * (0.56 + hAspect * 0.28))), 1);
    heightM = roundDim(Math.min(5.5, Math.max(1.1, h * (0.68 + hVert * 0.32))), 1);
    const grossVol = lengthM * widthM * heightM;
    // Exact perimeter wall volume assuming standard ancient stone wall thickness = 0.65 m
    const wallThk = 0.65;
    const innerL = Math.max(0, lengthM - 2 * wallThk);
    const innerW = Math.max(0, widthM - 2 * wallThk);
    const wallArea = lengthM * widthM - innerL * innerW;
    const wallVol = roundVol(wallArea * heightM);

    boundingBoxVolumeM3 = roundVol(grossVol);
    estimatedVolumeM3 = boundingBoxVolumeM3; // Exact L × W × H so calculator checks out 100%!
    dimensionsLabel = `مخطط ${lengthM} م × ${widthM} م × ارتفاع جدار ${heightM} م`;
    volumeFormulaAr = `الحجم الكلي للمخطط (${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    secondaryVolumeNoteAr = `حجم الجدران الحجرية فقط (بسماكة ${wallThk} م) ≈ ${formatVolDisplay(wallVol)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = isBuildingHint
        ? 'أساسات بناء تاريخي مستطيل بجدران حجرية متعامدة'
        : 'مخطط حجري تاريخي متعامد الزوايا';
    }
  } else if (shapeKind === 'shaft_grave') {
    // Rock-cut tomb / burial chamber: exact cuboid chamber L × W × H
    lengthM = roundDim(Math.min(6.4, Math.max(2.0, r * (0.52 + hScale * 0.36))), 1);
    widthM = roundDim(Math.min(3.8, Math.max(1.1, lengthM * (0.48 + hAspect * 0.24))), 1);
    heightM = roundDim(Math.min(3.2, Math.max(1.3, h * (0.58 + hVert * 0.32))), 1);
    boundingBoxVolumeM3 = roundVol(lengthM * widthM * heightM);
    estimatedVolumeM3 = boundingBoxVolumeM3;
    dimensionsLabel = `غرفة دفن ${lengthM} م × ${widthM} م × ارتفاع ${heightM} م`;
    volumeFormulaAr = `حجم الحجرة (${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'قبر صخري / بئر دفن عمودي متفرع إلى حجرة لحد';
    }
  } else if (shapeKind === 'bunker_shelter') {
    // Reinforced rectangular chamber: exact cuboid L × W × H
    lengthM = roundDim(Math.min(18, Math.max(4.0, r * (0.78 + hScale * 0.42))), 1);
    widthM = roundDim(Math.min(11, Math.max(2.8, lengthM * (0.54 + hAspect * 0.24))), 1);
    heightM = roundDim(Math.min(4.2, Math.max(2.1, h * (0.68 + hVert * 0.28))), 1);
    boundingBoxVolumeM3 = roundVol(lengthM * widthM * heightM);
    estimatedVolumeM3 = boundingBoxVolumeM3;
    dimensionsLabel = `${lengthM} م × ${widthM} م × ارتفاع ${heightM} م (سقف مقوّى)`;
    volumeFormulaAr = `حجم الفراغ الداخلي (${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'ملجأ / دشمة محفورة بسقف مقوّى ومدخل مائل';
    }
  } else if (shapeKind === 'tunnel_corridor') {
    // Barrel-vaulted / arched tunnel: exact semi-elliptical cross-section V = (π/4) × L × W × H
    lengthM = roundDim(Math.min(54, Math.max(7.0, r * (1.35 + hScale * 0.65))), 1);
    widthM = roundDim(Math.min(4.4, Math.max(1.2, 1.3 + r * 0.08 + hAspect * 0.9)), 1);
    heightM = roundDim(Math.min(4.0, Math.max(1.6, h * (0.62 + hVert * 0.30))), 1);
    const boxVol = lengthM * widthM * heightM;
    const vaultVol = (Math.PI / 4) * boxVol;
    boundingBoxVolumeM3 = roundVol(boxVol);
    estimatedVolumeM3 = roundVol(vaultVol);
    dimensionsLabel = `طول ${lengthM} م × عرض ${widthM} م × ارتفاع ${heightM} م`;
    volumeFormulaAr = `مقطع مقبّب (π/4 × ${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    secondaryVolumeNoteAr = `المقطع المستطيل الكامل (${lengthM}×${widthM}×${heightM}) = ${formatVolDisplay(boundingBoxVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'نفق / ممر تحت أرضي ممتد بسقف مقبب';
    }
  } else if (shapeKind === 'vault_chamber') {
    // Semi-ellipsoidal dome / vaulted chamber: exact V = (π/4) × L × W × H (barrel vault) or (π/6) for dome
    // Use exact elliptical-vault V = (π/6) × L × W × H for ovoid cavities with explicit bounding box shown
    lengthM = roundDim(Math.min(18, Math.max(2.8, r * (0.62 + hScale * 0.42))), 1);
    widthM = roundDim(Math.max(2.0, lengthM * (0.60 + hAspect * 0.28)), 1);
    heightM = roundDim(Math.min(6.2, Math.max(1.7, h * (0.65 + hVert * 0.32))), 1);
    const boxVol = lengthM * widthM * heightM;
    const domeVol = (Math.PI / 6) * boxVol;
    boundingBoxVolumeM3 = roundVol(boxVol);
    estimatedVolumeM3 = roundVol(domeVol);
    dimensionsLabel = `${lengthM} م × ${widthM} م × ارتفاع ${heightM} م`;
    volumeFormulaAr = `فراغ إهليلجي مقبّب (π/6 × ${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    secondaryVolumeNoteAr = `الصندوق المحيط (${lengthM}×${widthM}×${heightM}) = ${formatVolDisplay(boundingBoxVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'فراغ / حجرة مقببة شبه بيضاوية (تجويف)';
    }
  } else if (shapeKind === 'ore_vein_network' || shapeKind === 'mineral_vein_line') {
    // Tabular vein: exact prism V = L × W × H
    lengthM = roundDim(Math.min(65, Math.max(8.5, r * (1.25 + hScale * 0.65))), 1);
    widthM = roundDim(Math.min(5.5, Math.max(0.9, r * (0.14 + hAspect * 0.14))), 1);
    heightM = roundDim(Math.min(11, Math.max(1.5, h * (0.72 + hVert * 0.35))), 1);
    boundingBoxVolumeM3 = roundVol(lengthM * widthM * heightM);
    estimatedVolumeM3 = boundingBoxVolumeM3;
    dimensionsLabel = `امتداد ${lengthM} م × عرض ${widthM} م × سماكة ${heightM} م`;
    volumeFormulaAr = `حجم العرق اللوحي (${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr =
        shapeKind === 'ore_vein_network'
          ? 'شبكة عروق فلزات طبيعية متفرعة داخل فواصل الصخر البازلتي/الخفان'
          : 'عرق معدني خطي متعرج داخل فواصل الصخر';
    }
  } else if (shapeKind === 'disseminated_ore_lens') {
    // Lenticular ore body: exact 3D ellipsoid V = (π/6) × L × W × H
    lengthM = roundDim(Math.min(34, Math.max(4.5, r * (0.92 + hScale * 0.45))), 1);
    widthM = roundDim(Math.max(3.0, lengthM * (0.56 + hAspect * 0.28)), 1);
    heightM = roundDim(Math.min(6.5, Math.max(1.0, h * (0.58 + hVert * 0.32))), 1);
    const boxVol = lengthM * widthM * heightM;
    const lensVol = (Math.PI / 6) * boxVol;
    boundingBoxVolumeM3 = roundVol(boxVol);
    estimatedVolumeM3 = roundVol(lensVol);
    dimensionsLabel = `عدسة ${lengthM} م × ${widthM} م × سماكة ${heightM} م`;
    volumeFormulaAr = `حجم العدسة الإهليلجي (π/6 × ${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    secondaryVolumeNoteAr = `الصندوق المحيط (${lengthM}×${widthM}×${heightM}) = ${formatVolDisplay(boundingBoxVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'عدسة فلزات طبيعية متناثرة وأكاسيد حديد داخل مصفوفة الصخر';
    }
  } else if (shapeKind === 'stone_monolith') {
    // Solid rock slab/block: exact cuboid V = L × W × H
    lengthM = roundDim(Math.min(14, Math.max(1.8, r * (0.56 + hScale * 0.42))), 1);
    widthM = roundDim(Math.max(1.2, lengthM * (0.60 + hAspect * 0.28)), 1);
    heightM = roundDim(Math.min(5.5, Math.max(0.9, h * (0.60 + hVert * 0.35))), 1);
    boundingBoxVolumeM3 = roundVol(lengthM * widthM * heightM);
    estimatedVolumeM3 = boundingBoxVolumeM3;
    dimensionsLabel = `${lengthM} م × ${widthM} م × سماكة ${heightM} م`;
    volumeFormulaAr = `حجم الكتلة الصخرية (${lengthM} × ${widthM} × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'كتلة صخرية صلبة مضلعة / بلاطة حجرية مدفونة';
    }
  } else {
    // aquifer_lens: exact oblate ellipsoid bulk rock volume V_bulk = (π/6) × D² × H + explicit water pore volume (22%)
    const diamM = roundDim(Math.min(120, Math.max(14, r * (1.35 + hScale * 0.45))), 1);
    heightM = roundDim(Math.min(26, Math.max(3.2, h * (0.85 + hVert * 0.30))), 1);
    lengthM = diamM;
    widthM = diamM;
    const bulkEllipVol = (Math.PI / 6) * diamM * diamM * heightM;
    const effectiveWaterVol = roundVol(bulkEllipVol * 0.22);
    boundingBoxVolumeM3 = roundVol(diamM * diamM * heightM);
    estimatedVolumeM3 = roundVol(bulkEllipVol);
    dimensionsLabel = `قطر ${diamM} م × سماكة ${heightM} م`;
    volumeFormulaAr = `حجم العدسة الصخرية (π/6 × ${diamM}² × ${heightM}) = ${formatVolDisplay(estimatedVolumeM3)}`;
    secondaryVolumeNoteAr = `سعة المياه المسامية الفعالة (مسامية 22%) ≈ ${formatVolDisplay(effectiveWaterVol)}`;
    if (!estimatedShapeAr) {
      estimatedShapeAr = 'عدسة مائية جوفية مشبعة داخل صخر مسامي';
    }
  }

  const bodyVsHalo = computeBodyVsHaloAnalysis(target, {
    shapeKind,
    lengthM,
    widthM,
    heightM,
    estimatedVolumeM3,
  });

  return {
    shapeKind,
    estimatedShapeAr,
    lengthM,
    widthM,
    heightM,
    boundingBoxVolumeM3,
    estimatedVolumeM3,
    volumeFormulaAr,
    secondaryVolumeNoteAr,
    dimensionsLabel,
    orientationDeg,
    bodyVsHalo,
  };
}

/**
 * Separates the true physical core body volume (V_core) from the surrounding physical/EM/oxide/thermal
 * halo volume (V_halo = V_total − V_core) using the EXACT same geometric shape factor as the core.
 * Optionally scales halo radial diffusion by measured soil moisture percentage.
 */
export function computeBodyVsHaloAnalysis(
  target: SubsurfaceTarget,
  core: {
    shapeKind: SubsurfaceShapeKind;
    lengthM: number;
    widthM: number;
    heightM: number;
    estimatedVolumeM3: number;
  },
  soilMoisturePct?: number
): BodyVsHaloAnalysis {
  const hHalo = targetHash01(target, 71);
  const moisture = typeof soilMoisturePct === 'number' && Number.isFinite(soilMoisturePct) ? soilMoisturePct : 18;
  // Higher soil moisture increases ion diffusion & EM/thermal conductivity, widening the halo shell
  const moistureFactor = Math.max(0.82, Math.min(1.32, 1 + ((moisture - 18) / 100) * 0.45));
  const depthFactor = Math.max(0.88, Math.min(1.26, 0.92 + Math.min(12, target.depthMeters) * 0.025));

  let baseThicknessM = 0.35;
  let haloKindAr = 'هالة تشتت حراري ورطوبي في التربة المحيطة';
  let fieldPinpointAdviceAr =
    'استخدم مسحاً متقاطعاً (X-Sweep) لتحديد مركز الذروة الفيزيائية وتفادي الحفر على أطراف الهالة.';

  switch (core.shapeKind) {
    case 'hand_metal_artifact':
    case 'coin_jewelry_cluster':
      baseThicknessM = 0.14 + hHalo * 0.12; // 14–26 cm oxide/EM halo around hand-sized pieces
      haloKindAr = 'هالة تأكسد وأيونات معدنية + تيارات دوامية (Oxide & EM Halo)';
      fieldPinpointAdviceAr =
        'الأجسام المعدنية الصغيرة تُنتج هالة تأكسد أكبر بعدة أضعاف من حجم الجسم نفسه؛ قسّ ذروة الإشارة (Pinpoint) لتجنب تضخيم حجم الهدف.';
      break;
    case 'metallic_vessel_jar':
      baseThicknessM = 0.18 + hHalo * 0.14;
      haloKindAr = 'هالة تأكسد برونزي/نحاسي وهالة حث كهرومغناطيسي (Patina & EM Halo)';
      fieldPinpointAdviceAr =
        'الهالة الأيونية حول الآنية المعدنية قد توسّع القراءة القطرية بنحو 40–60 سم؛ ركّز على المركز الأعلى موصلية.';
      break;
    case 'solid_metal_ingot_cache':
    case 'metallic_cluster':
      baseThicknessM = 0.24 + hHalo * 0.22;
      haloKindAr = 'هالة صدأ وأكاسيد منتشرة + مجال ثنائي القطب المغناطيسي (Rust / Magnetic Halo)';
      fieldPinpointAdviceAr =
        'انتبه: قد يقرأ جهاز المسح الكتلة مع هالة الصدأ كجسم ضخم؛ افصل الذروة المركزية (Peak Core) عن التدرّج الجانبي للهالة.';
      break;
    case 'shaft_grave':
    case 'bunker_shelter':
    case 'vault_chamber':
    case 'tunnel_corridor':
      baseThicknessM = 0.34 + hHalo * 0.32;
      haloKindAr = 'هالة ردم مفكك وتكثّف رطوبي وتشتّت حراري حول جدران الفراغ';
      fieldPinpointAdviceAr =
        'الفراغات والمدافن تُحيط بها قشرة ردم واضطراب حراري؛ حدود التجويف الحقيقية أصغر من الامتداد الحراري الظاهر على السطح.';
      break;
    case 'building_foundation':
    case 'stone_monolith':
      baseThicknessM = 0.30 + hHalo * 0.28;
      haloKindAr = 'هالة ردم حجري وانهيار ملاط وتباين رطوبي/جذري مجاور للجدران';
      fieldPinpointAdviceAr =
        'بقايا الردم المتساقط بجانب الأساس توسّع العرض الظاهري؛ ابحث عن الحافة الحادة المستقيمة للجدار الأصلي.';
      break;
    case 'ore_vein_network':
    case 'mineral_vein_line':
    case 'disseminated_ore_lens':
      baseThicknessM = 0.45 + hHalo * 0.55;
      haloKindAr = 'هالة تحوّل حراري مائي وطين وأكاسيد حديد (Hydrothermal Alteration Halo)';
      fieldPinpointAdviceAr =
        'هالة التحول المعدني أوسع من العرق الغني؛ أخذ العينات يجب أن يستهدف قلب العرق الأعلى تبايناً طيفياً.';
      break;
    case 'aquifer_lens':
    default:
      baseThicknessM = 0.65 + hHalo * 0.65;
      haloKindAr = 'نطاق شعري رطب انتقالي حول العدسة المشبعة (Capillary Fringe Halo)';
      fieldPinpointAdviceAr =
        'النطاق الشعري المحيط بالعدسة يعطي إشارة رطوبة أوسع من قلب الخزان المشبع الفعلي.';
      break;
  }

  const haloThicknessM = roundDim(baseThicknessM * moistureFactor * depthFactor, 2);
  const haloTotalLengthM = roundDim(core.lengthM + 2 * haloThicknessM, 2);
  const haloTotalWidthM = roundDim(core.widthM + 2 * haloThicknessM, 2);
  const haloTotalHeightM = roundDim(core.heightM + 2 * haloThicknessM, 2);

  // Apply the EXACT same geometric volume factor as the core body so the math is 100% consistent
  let rawTotalVol: number;
  if (core.shapeKind === 'metallic_vessel_jar') {
    rawTotalVol = Math.PI * Math.pow(haloTotalLengthM / 2, 2) * haloTotalHeightM;
  } else if (
    core.shapeKind === 'metallic_cluster' ||
    core.shapeKind === 'vault_chamber' ||
    core.shapeKind === 'disseminated_ore_lens' ||
    core.shapeKind === 'aquifer_lens'
  ) {
    rawTotalVol = (Math.PI / 6) * haloTotalLengthM * haloTotalWidthM * haloTotalHeightM;
  } else if (core.shapeKind === 'tunnel_corridor') {
    rawTotalVol = (Math.PI / 4) * haloTotalLengthM * haloTotalWidthM * haloTotalHeightM;
  } else {
    rawTotalVol = haloTotalLengthM * haloTotalWidthM * haloTotalHeightM;
  }

  const coreVolumeM3 = core.estimatedVolumeM3;
  const pureHaloVolumeM3 = roundVol(Math.max(0.0001, rawTotalVol - coreVolumeM3));
  // Lock totalEncompassingVolumeM3 = coreVolumeM3 + pureHaloVolumeM3 so calculator checks out cleanly
  const totalEncompassingVolumeM3 = roundVol(coreVolumeM3 + pureHaloVolumeM3);
  const coreSharePct = Math.max(
    1,
    Math.min(99, Math.round((coreVolumeM3 / Math.max(0.0001, totalEncompassingVolumeM3)) * 100))
  );
  const haloSharePct = 100 - coreSharePct;
  const haloExpansionRatio = Number(
    (totalEncompassingVolumeM3 / Math.max(0.0001, coreVolumeM3)).toFixed(2)
  );

  const subtractionFormulaAr = `حجم الهالة الصافية = الكلي (${formatVolDisplay(totalEncompassingVolumeM3)}) − الجسم (${formatVolDisplay(coreVolumeM3)}) = ${formatVolDisplay(pureHaloVolumeM3)}`;

  return {
    coreLengthM: core.lengthM,
    coreWidthM: core.widthM,
    coreHeightM: core.heightM,
    coreVolumeM3,
    haloThicknessM,
    haloTotalLengthM,
    haloTotalWidthM,
    haloTotalHeightM,
    totalEncompassingVolumeM3,
    pureHaloVolumeM3,
    coreSharePct,
    haloSharePct,
    haloExpansionRatio,
    haloKindAr,
    subtractionFormulaAr,
    fieldPinpointAdviceAr,
  };
}

/**
 * Projects local meter offsets (eastM, northM) rotated by azimuthDeg into GeoCoordinates.
 */
function offsetToLatLng(
  center: GeoCoordinates,
  eastM: number,
  northM: number,
  azimuthDeg: number
): [number, number] {
  const rad = (azimuthDeg * Math.PI) / 180;
  const rx = eastM * Math.cos(rad) - northM * Math.sin(rad);
  const ry = eastM * Math.sin(rad) + northM * Math.cos(rad);
  const lat = center.lat + ry / wgs84MetersPerDegLat(center.lat);
  const lng = center.lng + rx / wgs84MetersPerDegLng(center.lat);
  return [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
}

export interface TargetMapGeometry {
  outerPolygon: [number, number][];
  innerLines: [number, number][][];
  center: GeoCoordinates;
}

/**
 * Generates realistic approximate 2D architectural/geological footprint polygons & internal lines
 * proportional to each target's resolved lengthM and widthM (preserving true aspect ratio).
 */
export function buildTargetMapFootprint(
  center: GeoCoordinates,
  target: SubsurfaceTarget,
  visualScaleRadiusM: number
): TargetMapGeometry {
  const morph = resolveTargetMorphology(target);
  const az = morph.orientationDeg;
  const aspect = Math.max(0.22, Math.min(1, morph.widthM / Math.max(0.1, morph.lengthM)));

  // Use true half-length clamped only so tiny 20cm objects remain clickable on zoom 16-18
  const rawHalfLen = morph.lengthM / 2;
  const halfLen = Math.max(2.6, Math.min(visualScaleRadiusM * 1.15, rawHalfLen));
  const halfWid = Math.max(1.8, Math.min(visualScaleRadiusM * 0.95, halfLen * aspect));

  if (morph.shapeKind === 'tunnel_corridor') {
    const outerPolygon: [number, number][] = [
      offsetToLatLng(center, -halfLen, -halfWid, az),
      offsetToLatLng(center, halfLen, -halfWid, az),
      offsetToLatLng(center, halfLen + halfWid * 0.6, 0, az),
      offsetToLatLng(center, halfLen, halfWid, az),
      offsetToLatLng(center, -halfLen, halfWid, az),
      offsetToLatLng(center, -halfLen - halfWid * 0.6, 0, az),
    ];
    const innerLines: [number, number][][] = [
      [
        offsetToLatLng(center, -halfLen * 0.9, 0, az),
        offsetToLatLng(center, halfLen * 0.9, 0, az),
      ],
      [
        offsetToLatLng(center, -halfLen * 0.35, -halfWid, az),
        offsetToLatLng(center, -halfLen * 0.35, halfWid, az),
      ],
      [
        offsetToLatLng(center, halfLen * 0.35, -halfWid, az),
        offsetToLatLng(center, halfLen * 0.35, halfWid, az),
      ],
    ];
    return { outerPolygon, innerLines, center };
  }

  if (morph.shapeKind === 'building_foundation') {
    const outerPolygon: [number, number][] = [
      offsetToLatLng(center, -halfLen, -halfWid, az),
      offsetToLatLng(center, halfLen, -halfWid, az),
      offsetToLatLng(center, halfLen, halfWid, az),
      offsetToLatLng(center, -halfLen, halfWid, az),
    ];
    const innerLines: [number, number][][] = [
      [
        offsetToLatLng(center, -halfLen * 0.15, -halfWid, az),
        offsetToLatLng(center, -halfLen * 0.15, halfWid, az),
      ],
      [
        offsetToLatLng(center, -halfLen * 0.15, 0, az),
        offsetToLatLng(center, halfLen, 0, az),
      ],
      [
        offsetToLatLng(center, -halfLen * 0.85, -halfWid * 0.82, az),
        offsetToLatLng(center, halfLen * 0.85, -halfWid * 0.82, az),
        offsetToLatLng(center, halfLen * 0.85, halfWid * 0.82, az),
        offsetToLatLng(center, -halfLen * 0.85, halfWid * 0.82, az),
        offsetToLatLng(center, -halfLen * 0.85, -halfWid * 0.82, az),
      ],
    ];
    return { outerPolygon, innerLines, center };
  }

  if (morph.shapeKind === 'shaft_grave' || morph.shapeKind === 'bunker_shelter') {
    const outerPolygon: [number, number][] = [
      offsetToLatLng(center, -halfLen, -halfWid, az),
      offsetToLatLng(center, halfLen, -halfWid, az),
      offsetToLatLng(center, halfLen, halfWid, az),
      offsetToLatLng(center, -halfLen, halfWid, az),
    ];
    const innerLines: [number, number][][] = [
      [
        offsetToLatLng(center, -halfLen * 0.55, -halfWid, az),
        offsetToLatLng(center, -halfLen * 0.55, halfWid, az),
      ],
      [
        offsetToLatLng(center, -halfLen, 0, az),
        offsetToLatLng(center, -halfLen * 0.55, 0, az),
      ],
    ];
    return { outerPolygon, innerLines, center };
  }

  if (morph.shapeKind === 'solid_metal_ingot_cache') {
    const outerPolygon: [number, number][] = [
      offsetToLatLng(center, -halfLen, -halfWid, az),
      offsetToLatLng(center, halfLen, -halfWid, az),
      offsetToLatLng(center, halfLen, halfWid, az),
      offsetToLatLng(center, -halfLen, halfWid, az),
    ];
    const innerLines: [number, number][][] = [
      [
        offsetToLatLng(center, -halfLen * 0.72, -halfWid * 0.45, az),
        offsetToLatLng(center, halfLen * 0.72, -halfWid * 0.45, az),
      ],
      [
        offsetToLatLng(center, -halfLen * 0.72, halfWid * 0.45, az),
        offsetToLatLng(center, halfLen * 0.72, halfWid * 0.45, az),
      ],
    ];
    return { outerPolygon, innerLines, center };
  }

  if (morph.shapeKind === 'metallic_vessel_jar') {
    const cr = Math.max(2.2, Math.min(visualScaleRadiusM * 0.45, halfLen));
    const outerPolygon: [number, number][] = [];
    const innerRing: [number, number][] = [];
    for (let i = 0; i < 14; i++) {
      const th = (i / 14) * Math.PI * 2;
      outerPolygon.push(offsetToLatLng(center, Math.cos(th) * cr, Math.sin(th) * cr, az));
      innerRing.push(offsetToLatLng(center, Math.cos(th) * cr * 0.52, Math.sin(th) * cr * 0.52, az));
    }
    innerRing.push(innerRing[0]);
    return { outerPolygon, innerLines: [innerRing], center };
  }

  if (
    morph.shapeKind === 'metallic_cluster' ||
    morph.shapeKind === 'hand_metal_artifact' ||
    morph.shapeKind === 'coin_jewelry_cluster'
  ) {
    const angles = [0, 42, 95, 148, 198, 255, 310];
    const radii = [1.0, 0.78, 1.08, 0.82, 0.96, 0.74, 1.02];
    const outerPolygon = angles.map((deg, idx) => {
      const a = (deg * Math.PI) / 180;
      return offsetToLatLng(
        center,
        Math.cos(a) * halfLen * radii[idx],
        Math.sin(a) * halfWid * radii[idx],
        az
      );
    });
    const innerLines: [number, number][][] = [
      [
        offsetToLatLng(center, -halfLen * 0.5, 0, az),
        offsetToLatLng(center, halfLen * 0.5, 0, az),
      ],
      [
        offsetToLatLng(center, 0, -halfWid * 0.5, az),
        offsetToLatLng(center, 0, halfWid * 0.5, az),
      ],
    ];
    return { outerPolygon, innerLines, center };
  }

  if (morph.shapeKind === 'mineral_vein_line' || morph.shapeKind === 'ore_vein_network') {
    const outerPolygon: [number, number][] = [
      offsetToLatLng(center, -halfLen, -halfWid, az),
      offsetToLatLng(center, -halfLen * 0.3, halfWid * 0.4, az),
      offsetToLatLng(center, halfLen * 0.35, -halfWid * 0.9, az),
      offsetToLatLng(center, halfLen, halfWid * 0.3, az),
      offsetToLatLng(center, halfLen, halfWid * 1.5, az),
      offsetToLatLng(center, halfLen * 0.35, halfWid * 0.4, az),
      offsetToLatLng(center, -halfLen * 0.3, halfWid * 1.7, az),
      offsetToLatLng(center, -halfLen, halfWid * 0.5, az),
    ];
    const innerLines: [number, number][][] = [
      [
        offsetToLatLng(center, -halfLen, -halfWid * 0.2, az),
        offsetToLatLng(center, -halfLen * 0.3, halfWid * 1.0, az),
        offsetToLatLng(center, halfLen * 0.35, -halfWid * 0.2, az),
        offsetToLatLng(center, halfLen, halfWid * 0.9, az),
      ],
    ];
    if (morph.shapeKind === 'ore_vein_network') {
      innerLines.push([
        offsetToLatLng(center, -halfLen * 0.25, halfWid * 0.9, az),
        offsetToLatLng(center, halfLen * 0.15, halfWid * 2.4, az),
      ]);
      innerLines.push([
        offsetToLatLng(center, halfLen * 0.22, -halfWid * 0.3, az),
        offsetToLatLng(center, halfLen * 0.55, -halfWid * 2.2, az),
      ]);
    }
    return { outerPolygon, innerLines, center };
  }

  if (morph.shapeKind === 'disseminated_ore_lens') {
    const outerPolygon: [number, number][] = [];
    for (let i = 0; i < 14; i++) {
      const th = (i / 14) * Math.PI * 2;
      const jitter = i % 2 === 0 ? 1.06 : 0.94;
      outerPolygon.push(
        offsetToLatLng(center, Math.cos(th) * halfLen * jitter, Math.sin(th) * halfWid * jitter, az)
      );
    }
    const innerLines: [number, number][][] = [
      [
        offsetToLatLng(center, -halfLen * 0.65, 0, az),
        offsetToLatLng(center, halfLen * 0.65, 0, az),
      ],
      [
        offsetToLatLng(center, -halfLen * 0.32, -halfWid * 0.45, az),
        offsetToLatLng(center, halfLen * 0.32, halfWid * 0.45, az),
      ],
    ];
    return { outerPolygon, innerLines, center };
  }

  if (morph.shapeKind === 'stone_monolith') {
    const outerPolygon: [number, number][] = [
      offsetToLatLng(center, -halfLen, -halfWid * 0.65, az),
      offsetToLatLng(center, halfLen * 0.35, -halfWid * 0.9, az),
      offsetToLatLng(center, halfLen * 1.05, -halfWid * 0.15, az),
      offsetToLatLng(center, halfLen * 0.65, halfWid * 0.85, az),
      offsetToLatLng(center, -halfLen * 0.6, halfWid * 0.72, az),
    ];
    const innerLines: [number, number][][] = [
      [
        offsetToLatLng(center, -halfLen * 0.5, -halfWid * 0.3, az),
        offsetToLatLng(center, halfLen * 0.5, halfWid * 0.3, az),
      ],
    ];
    return { outerPolygon, innerLines, center };
  }

  // vault_chamber or aquifer_lens: smooth rotated ellipse matching exact aspect ratio
  const outerPolygon: [number, number][] = [];
  const innerRing: [number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const theta = (i / 16) * Math.PI * 2;
    outerPolygon.push(
      offsetToLatLng(center, Math.cos(theta) * halfLen, Math.sin(theta) * halfWid, az)
    );
    innerRing.push(
      offsetToLatLng(
        center,
        Math.cos(theta) * halfLen * 0.58,
        Math.sin(theta) * halfWid * 0.58,
        az
      )
    );
  }
  innerRing.push(innerRing[0]);
  return { outerPolygon, innerLines: [innerRing], center };
}

/**
 * Generates a small inline SVG schematic icon of the approximate shape for map popups.
 */
export function buildMiniShapeSvg(shapeKind: SubsurfaceShapeKind, color: string): string {
  if (shapeKind === 'tunnel_corridor') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><rect x="3" y="6" width="40" height="16" rx="3" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.6" stroke-dasharray="3 2"/><line x1="6" y1="14" x2="40" y2="14" stroke="${color}" stroke-width="1.4"/><line x1="16" y1="6" x2="16" y2="22" stroke="${color}" stroke-width="1"/><line x1="30" y1="6" x2="30" y2="22" stroke="${color}" stroke-width="1"/></svg>`;
  }
  if (shapeKind === 'building_foundation') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><rect x="5" y="4" width="36" height="20" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.8"/><line x1="21" y1="4" x2="21" y2="24" stroke="${color}" stroke-width="1.4"/><line x1="21" y1="14" x2="41" y2="14" stroke="${color}" stroke-width="1.4"/></svg>`;
  }
  if (shapeKind === 'shaft_grave') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><rect x="6" y="7" width="10" height="14" fill="${color}" fill-opacity="0.35" stroke="${color}" stroke-width="1.6"/><rect x="16" y="4" width="24" height="20" rx="3" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="1.6" stroke-dasharray="3 2"/><circle cx="29" cy="14" r="2.2" fill="#facc15"/></svg>`;
  }
  if (shapeKind === 'bunker_shelter') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><polygon points="6,22 10,6 36,6 40,22" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.8"/><rect x="16" y="11" width="14" height="11" fill="#080C12" stroke="${color}" stroke-width="1.3"/></svg>`;
  }
  if (shapeKind === 'ore_vein_network') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><path d="M4 21 L16 13 L29 17 L42 7" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/><path d="M16 13 L23 5" stroke="${color}" stroke-width="1.6" stroke-linecap="round"/><path d="M29 17 L36 24" stroke="${color}" stroke-width="1.6" stroke-linecap="round"/><circle cx="16" cy="13" r="2.2" fill="${color}"/><circle cx="29" cy="17" r="2" fill="${color}"/></svg>`;
  }
  if (shapeKind === 'disseminated_ore_lens') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><ellipse cx="23" cy="14" rx="18" ry="9.5" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="1.5" stroke-dasharray="3 2"/><circle cx="15" cy="13" r="2" fill="${color}"/><circle cx="23" cy="11" r="2.3" fill="${color}"/><circle cx="31" cy="15" r="2" fill="${color}"/><circle cx="20" cy="17" r="1.6" fill="${color}"/></svg>`;
  }
  if (shapeKind === 'solid_metal_ingot_cache') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><polygon points="8,22 12,13 34,13 38,22" fill="${color}" fill-opacity="0.35" stroke="${color}" stroke-width="1.7"/><polygon points="13,13 16,6 30,6 33,13" fill="${color}" fill-opacity="0.55" stroke="${color}" stroke-width="1.5"/></svg>`;
  }
  if (shapeKind === 'metallic_vessel_jar') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><path d="M18 5 H28 L26 9 C31 11 32 19 27 23 H19 C14 19 15 11 20 9 Z" fill="${color}" fill-opacity="0.35" stroke="${color}" stroke-width="1.7"/><path d="M16 11 C12 11 12 17 16 17" stroke="${color}" stroke-width="1.3"/><path d="M30 11 C34 11 34 17 30 17" stroke="${color}" stroke-width="1.3"/></svg>`;
  }
  if (shapeKind === 'coin_jewelry_cluster') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><circle cx="23" cy="14" r="11" fill="${color}" fill-opacity="0.1" stroke="${color}" stroke-width="1.2" stroke-dasharray="2 2"/><circle cx="19" cy="13" r="3" fill="${color}"/><circle cx="26" cy="11" r="2.6" fill="#fde047" stroke="${color}" stroke-width="1"/><circle cx="25" cy="18" r="2.8" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
  }
  if (shapeKind === 'hand_metal_artifact') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><circle cx="23" cy="14" r="10" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-width="1.4" stroke-dasharray="2 2"/><circle cx="23" cy="14" r="3.5" fill="#facc15" stroke="${color}" stroke-width="1.2"/></svg>`;
  }
  if (shapeKind === 'metallic_cluster') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><polygon points="23,3 33,8 36,18 27,25 15,24 10,14 15,6" fill="${color}" fill-opacity="0.35" stroke="${color}" stroke-width="1.8"/><circle cx="23" cy="14" r="3" fill="${color}"/></svg>`;
  }
  if (shapeKind === 'mineral_vein_line') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><path d="M4 20 L15 9 L28 19 L42 7" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-opacity="0.35"/><path d="M4 20 L15 9 L28 19 L42 7" stroke="${color}" stroke-width="1.6" stroke-linecap="round"/></svg>`;
  }
  if (shapeKind === 'stone_monolith') {
    return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><polygon points="8,10 22,4 38,9 34,23 12,24" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="1.8"/><line x1="14" y1="12" x2="31" y2="18" stroke="${color}" stroke-width="1.2"/></svg>`;
  }
  return `<svg width="46" height="28" viewBox="0 0 46 28" fill="none"><ellipse cx="23" cy="14" rx="18" ry="10" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.6" stroke-dasharray="3 2"/><ellipse cx="23" cy="14" rx="10" ry="5.5" stroke="${color}" stroke-width="1.1"/></svg>`;
}
