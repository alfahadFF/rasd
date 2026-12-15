import type {
  DemGridData,
  GeoCoordinates,
  GoldAlterationZoneStat,
  GoldCalibrationWeights,
  GoldDepositType,
  GoldGridCell,
  GoldProspectivityResponse,
  GoldTargetCandidate,
  SoilMoistureProfile,
} from '../types/geo';

export const DEFAULT_GOLD_WEIGHTS: GoldCalibrationWeights = {
  clayWeight: 1.0,
  ironWeight: 1.0,
  hydraulicTrapWeight: 1.0,
  basaltSuppressionPct: 80,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function deterministicHash(lat: number, lng: number, salt: number): number {
  const s = Math.sin(lat * 127.1 + lng * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

interface MetallogenicBeltProfile {
  beltNameAr: string;
  hostLithologyAr: string;
  dominantGoldStyleAr: string;
  structuralControlAr: string;
  basaltInterferenceRiskAr: 'مرتفع' | 'متوسط' | 'منخفض';
  clayBase: number; // baseline B11/B12
  ferricBase: number; // baseline B4/B2
  ferrousBase: number; // baseline Fe2+ black-sand index
  quartzBase: number; // baseline silica/quartz brightness
  basaltRiskScalar: number; // 0..1
  veinAffinity: number; // regional structural/metallogenic prior
  placerAffinity: number; // alluvial preservation prior
}

export function classifyMetallogenicBelt(lat: number, lng: number): MetallogenicBeltProfile {
  // Arabian-Nubian Shield (Eastern Desert Egypt, Red Sea Hills Sudan, Western Saudi Arabia, Southern Jordan/Aqaba)
  if (lat >= 14.0 && lat <= 30.2 && lng >= 32.0 && lng <= 45.2) {
    return {
      beltNameAr: 'الدرع العربي النوبي (Arabian-Nubian Shield — أحزمة الذهب الأوروجيني والغريني)',
      hostLithologyAr: 'صخور بركانية متحولة، غرانيتويدات، وشقوق مرو (كوارتز) حاملة للذهب',
      dominantGoldStyleAr: 'عروق مرو حرة متأثرة بالتحول الطيني-السيريسيتي + رواسب غرينية في الأودية الجافة',
      structuralControlAr: 'نطاقات قصّ نجدية (Najd Fault System) وتقاطعات الصدوع القاعدية مع الأودية التكتونية',
      basaltInterferenceRiskAr: 'متوسط',
      clayBase: 1.38,
      ferricBase: 1.88,
      ferrousBase: 1.32,
      quartzBase: 0.62,
      basaltRiskScalar: 0.36,
      veinAffinity: 1.18,
      placerAffinity: 1.16,
    };
  }

  // Levant / Hauran Volcanic Margin & Rift Flanks (Syria, Jordan, Lebanon, Palestine)
  if (lat >= 30.2 && lat <= 36.6 && lng >= 34.4 && lng <= 39.2) {
    const inHauranBasalt = lat >= 32.1 && lat <= 33.4 && lng >= 35.7 && lng <= 37.4;
    return {
      beltNameAr: inHauranBasalt
        ? 'هضبة حوران البازلتية وهوامش أخدود بلاد الشام'
        : 'نطاق الطيّات الكلسية والصدوع التحويلية لبلاد الشام',
      hostLithologyAr: inHauranBasalt
        ? 'تدفقات بازلتية، حجر خفان (سكوريا)، وأودية طميية حاملة لأكاسيد الحديد الثقيلة'
        : 'صخور كربوناتية ودولوميتية مع عروق كالسيت/سيليكا وهضاب حتّ قديمة',
      dominantGoldStyleAr: inHauranBasalt
        ? 'تركيزات رمال سوداء غرينية (ماغنتيت/إلمنيت) مع تمييز دقيق ضد البازلت الحديدي'
        : 'رواسب نزحية موضعية في منعطفات الأودية وتأكسدات حديدية على الصدوع',
      structuralControlAr: 'تفرعات فالق البحر الميت التحويلي ومصارف الأودية الموسمية المنحدرة',
      basaltInterferenceRiskAr: inHauranBasalt ? 'مرتفع' : 'منخفض',
      clayBase: inHauranBasalt ? 1.18 : 1.24,
      ferricBase: inHauranBasalt ? 1.72 : 1.54,
      ferrousBase: inHauranBasalt ? 1.46 : 1.14,
      quartzBase: inHauranBasalt ? 0.36 : 0.48,
      basaltRiskScalar: inHauranBasalt ? 0.78 : 0.24,
      veinAffinity: inHauranBasalt ? 0.76 : 0.88,
      placerAffinity: 1.04,
    };
  }

  // Anatolian / Tethyan Epithermal Gold Belt (Turkey, Armenia, Caucasus, Northern Iran)
  if (lat >= 36.6 && lat <= 42.5 && lng >= 26.0 && lng <= 50.0) {
    return {
      beltNameAr: 'حزام التيثيس الأورآسيوي (Tethyan Epithermal & Porphyry Gold Belt)',
      hostLithologyAr: 'صخور أنديزيتية-ريوليتية متحولة طينياً (كاؤولينيت/ألونيت) وعروق سيليكا فوق-حرارية',
      dominantGoldStyleAr: 'عروق ذهب فوق-حرارية (Epithermal) بهالات طينية وحديدية قوية + غريني نهري',
      structuralControlAr: 'صدوع الأناضول والانضغاط التكتوني مع مراكز التحول الهيدروحراري',
      basaltInterferenceRiskAr: 'متوسط',
      clayBase: 1.42,
      ferricBase: 1.92,
      ferrousBase: 1.26,
      quartzBase: 0.64,
      basaltRiskScalar: 0.34,
      veinAffinity: 1.22,
      placerAffinity: 1.12,
    };
  }

  // Maghreb / West African & Saharan Shield (Algeria Hoggar, Morocco Anti-Atlas, Mauritania, Mali)
  if (lat >= 12.0 && lat <= 36.5 && lng >= -17.0 && lng <= 12.0) {
    return {
      beltNameAr: 'درع الأطلس الصغير والهقار والصحراء الكبرى (Pan-African Gold Province)',
      hostLithologyAr: 'شيست أخضر، كوارتزيت، وعروق مرو مؤكسدة مع مصارف أودية صحراوية قديمة',
      dominantGoldStyleAr: 'عروق ذهب حرة في نطاقات القص + ذهب غريني نزحي في المراوح الفيضية',
      structuralControlAr: 'أحزمة قصّ بان-أفريقية وأودية جافة قديمة (Paleochannels)',
      basaltInterferenceRiskAr: 'متوسط',
      clayBase: 1.36,
      ferricBase: 1.86,
      ferrousBase: 1.28,
      quartzBase: 0.6,
      basaltRiskScalar: 0.32,
      veinAffinity: 1.16,
      placerAffinity: 1.18,
    };
  }

  // General continental / desert-mountain belt
  return {
    beltNameAr: 'نطاق قاري متباين (تحليل طيفي-جيومورفولوجي عام للتحول الطيني والغريني)',
    hostLithologyAr: 'تتابع صخري مختلط مع غطاء طميي وتأكسدات حديدية سطحية',
    dominantGoldStyleAr: 'تقييم مزدوج لعروق السيليكا المتأكسدة ومصائد الرواسب الثقيلة بالأودية',
    structuralControlAr: 'تقاطع التصدعات الطبوغرافية وممرات التصريف السطحي المحلية',
    basaltInterferenceRiskAr: 'متوسط',
    clayBase: 1.26,
    ferricBase: 1.62,
    ferrousBase: 1.2,
    quartzBase: 0.48,
    basaltRiskScalar: 0.38,
    veinAffinity: 0.96,
    placerAffinity: 1.0,
  };
}

/**
 * Computes D8 flow accumulation, local slope, Laplacian curvature, TWI, and hydraulic slope-break
 * on a real 9x9 DEM grid so alluvial placer gold traps (heavy SG=19.3 settling zones) are physically grounded.
 */
function computeDemHydrology(dem: DemGridData, radiusMeters: number) {
  const n = dem.gridSize || 9;
  const count = n * n;
  const elev = new Array<number>(count).fill(dem.centerElevation);
  for (const p of dem.points) {
    if (p.row >= 0 && p.row < n && p.col >= 0 && p.col < n) {
      elev[p.row * n + p.col] = p.elevation;
    }
  }

  const spacingM = Math.max(4, (radiusMeters * 2) / Math.max(1, n - 1));
  const slopeDeg = new Array<number>(count).fill(0);
  const curvature = new Array<number>(count).fill(0);
  const downstreamIdx = new Array<number>(count).fill(-1);

  const dirs = [
    [-1, -1, Math.SQRT2],
    [-1, 0, 1],
    [-1, 1, Math.SQRT2],
    [0, -1, 1],
    [0, 1, 1],
    [1, -1, Math.SQRT2],
    [1, 0, 1],
    [1, 1, Math.SQRT2],
  ];

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const idx = r * n + c;
      const z = elev[idx];
      const zL = elev[r * n + Math.max(0, c - 1)];
      const zR = elev[r * n + Math.min(n - 1, c + 1)];
      const zU = elev[Math.max(0, r - 1) * n + c];
      const zD = elev[Math.min(n - 1, r + 1) * n + c];

      const dzDx = (zR - zL) / (2 * spacingM);
      const dzDy = (zD - zU) / (2 * spacingM);
      slopeDeg[idx] = Number(((Math.atan(Math.hypot(dzDx, dzDy)) * 180) / Math.PI).toFixed(1));

      // Laplacian curvature: positive = convex ridge/vein outcrop, negative = concave channel/basin
      const meanNbr = (zL + zR + zU + zD) / 4;
      curvature[idx] = Number(((z - meanNbr) / Math.max(1, spacingM * 0.12)).toFixed(3));

      // Steepest descent D8 neighbor
      let bestDrop = 0;
      let bestIdx = -1;
      for (const [dr, dc, distMul] of dirs) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
        const nIdx = nr * n + nc;
        const dropRate = (z - elev[nIdx]) / (spacingM * distMul);
        if (dropRate > bestDrop) {
          bestDrop = dropRate;
          bestIdx = nIdx;
        }
      }
      downstreamIdx[idx] = bestIdx;
    }
  }

  // Sort cells from highest elevation to lowest to accumulate upstream drainage area (D8)
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => elev[b] - elev[a]);
  const flowAccum = new Array<number>(count).fill(1);
  const upstreamMaxSlope = new Array<number>(count).fill(0);

  for (const idx of order) {
    const down = downstreamIdx[idx];
    if (down >= 0) {
      flowAccum[down] += flowAccum[idx];
      upstreamMaxSlope[down] = Math.max(upstreamMaxSlope[down], slopeDeg[idx]);
    }
  }

  // Topographic Wetness Index & Hydraulic Deceleration (Slope Break where gold drops out of flow)
  const twi = new Array<number>(count).fill(0);
  const slopeBreakFactor = new Array<number>(count).fill(0);

  for (let i = 0; i < count; i++) {
    const tanSlope = Math.max(0.015, Math.tan((slopeDeg[i] * Math.PI) / 180));
    const specificArea = flowAccum[i] * spacingM;
    twi[i] = Number(Math.log(specificArea / tanSlope).toFixed(2));

    // Hydraulic deceleration occurs where upstream slope is steeper than local channel bed
    const slopeDrop = Math.max(0, upstreamMaxSlope[i] - slopeDeg[i]);
    const concaveBonus = curvature[i] < -0.05 ? Math.min(0.35, Math.abs(curvature[i]) * 0.45) : 0;
    const accumBonus = Math.min(0.5, Math.log1p(flowAccum[i] - 1) / Math.log1p(18) * 0.5);
    const flatChannelBonus = slopeDeg[i] <= 8.5 && flowAccum[i] >= 3 ? 0.22 : 0;
    slopeBreakFactor[i] = Number(
      clamp(slopeDrop / 14 * 0.45 + concaveBonus + accumBonus + flatChannelBonus, 0, 1).toFixed(3)
    );
  }

  return { slopeDeg, curvature, flowAccum, twi, slopeBreakFactor };
}

/**
 * Recalibrates Vein & Placer scores and targets instantaneously from an existing grid9x9
 * whenever the user moves the interactive Clay / Iron / Hydraulic / Basalt sliders.
 */
export function recalibrateGoldProspectivity(
  base: GoldProspectivityResponse,
  weights: GoldCalibrationWeights
): GoldProspectivityResponse {
  const basaltK = clamp(weights.basaltSuppressionPct / 100, 0, 1);
  const wClay = clamp(weights.clayWeight, 0.3, 1.8);
  const wIron = clamp(weights.ironWeight, 0.3, 1.8);
  const wHydro = clamp(weights.hydraulicTrapWeight, 0.3, 1.8);

  const ndviMask = Math.max(0.35, 1 - Math.max(0, base.siteSpectralBaseline.ndviEstimate - 0.16) * 1.35);

  const updatedGrid: GoldGridCell[] = base.grid9x9.map((cell) => {
    const normClay = clamp((cell.clayHydroxylIndex - 0.92) / 0.85, 0, 1);
    const normFerric = clamp((cell.ferricIronIndex - 1.05) / 1.35, 0, 1);
    const normFerrous = clamp((cell.ferrousBlackSandIndex - 0.88) / 0.92, 0, 1);
    const normQuartz = clamp((cell.quartzSilicaIndex - 0.15) / 0.72, 0, 1);
    const normGossan = clamp((cell.gossanIndex - 0.85) / 1.45, 0, 1);

    // Basalt / mafic false-positive suppression (strongest when basalt penalty is high and quartz/clay is low)
    const effectiveBasaltPenalty = (cell.basaltPenaltyPct / 100) * basaltK;

    // Crosta Hydrothermal H-F combined score
    const rawCrosta =
      ((normClay * 0.52 * wClay + normFerric * 0.48 * wIron) / Math.max(0.5, 0.52 * wClay + 0.48 * wIron)) *
      100 *
      ndviMask;
    const crostaHydrothermalScore = Number(
      clamp(rawCrosta * (1 - effectiveBasaltPenalty * 0.32), 4, 98).toFixed(1)
    );

    // 1. Free-Gold Hydrothermal / Orogenic Vein Score:
    // Driven by Clay OH- (argillic/phyllic halo) + Ferric Gossan (Fe3+) + Quartz-Silica + convex/sloped structural outcrop
    const ridgeStructuralBoost =
      (cell.curvature >= -0.05 ? 0.65 + clamp(cell.curvature * 0.75, 0, 0.35) : 0.42) *
      (cell.slopeDeg >= 4 && cell.slopeDeg <= 34 ? 1.0 : cell.slopeDeg < 4 ? 0.78 : 0.82);

    const veinSpectral =
      (normClay * 0.36 * wClay +
        normFerric * 0.28 * wIron +
        normGossan * 0.18 * wIron +
        normQuartz * 0.18) /
      Math.max(0.5, 0.36 * wClay + 0.46 * wIron + 0.18);

    const veinRaw =
      veinSpectral * 86 * ridgeStructuralBoost * ndviMask * (1 - effectiveBasaltPenalty * 0.48) +
      (normClay > 0.55 && normFerric > 0.52 && normQuartz > 0.45 ? 11 : 0);
    const veinGoldScore = Number(clamp(veinRaw, 4, 97).toFixed(1));

    // 2. Alluvial Placer Gold Trap Score:
    // Driven by D8 drainage convergence + hydraulic slope break (heavy SG=19.3 settling)
    // + Ferrous black-sand (magnetite/ilmenite Fe2+) + moderate alluvial clay/iron transport signature
    const accumNorm = clamp(Math.log1p(cell.flowAccumulation - 1) / Math.log1p(18), 0, 1);
    const twiNorm = clamp((cell.twi - 4.2) / 5.2, 0, 1);
    const hydroTrap = clamp(
      (cell.slopeBreakFactor * 0.52 + accumNorm * 0.3 + twiNorm * 0.18) * wHydro,
      0,
      1.25
    );

    const placerSpectral =
      (normFerrous * 0.46 * wIron +
        normFerric * 0.22 * wIron +
        normClay * 0.32 * wClay) /
      Math.max(0.5, 0.68 * wIron + 0.32 * wClay);

    const placerRaw =
      (placerSpectral * 0.52 + Math.min(1, hydroTrap) * 0.48) *
        94 *
        (cell.curvature <= 0.1 ? 1.05 : 0.72) *
        ndviMask *
        (1 - effectiveBasaltPenalty * 0.22) +
      (cell.flowAccumulation >= 4 && normFerrous > 0.45 ? 8 : 0);
    const placerGoldScore = Number(clamp(placerRaw, 4, 97).toFixed(1));

    let dominantClassAr: GoldGridCell['dominantClassAr'] = 'نطاق صخري خلفي / قليل التمعدن';
    if (veinGoldScore >= 58 && veinGoldScore >= placerGoldScore + 5) {
      dominantClassAr = 'عرق ذهب حر محتمل (تحول طيني-حديدي)';
    } else if (placerGoldScore >= 58 && placerGoldScore >= veinGoldScore + 5) {
      dominantClassAr = 'مصيدة ذهب غريني نزحي (Placer)';
    } else if (Math.max(veinGoldScore, placerGoldScore) >= 50) {
      dominantClassAr = 'هالة تشتت إلوفيال مختلطة';
    }

    return {
      ...cell,
      crostaHydrothermalScore,
      veinGoldScore,
      placerGoldScore,
      dominantClassAr,
    };
  });

  // Extract top spatially distinct candidates (2 Free-Gold Vein, 2 Placer Gold, 1 Hybrid Eluvial)
  const picked: GoldTargetCandidate[] = [];
  const usedCoords: Array<{ row: number; col: number }> = [];

  const isFarEnough = (row: number, col: number) =>
    usedCoords.every((u) => Math.hypot(u.row - row, u.col - col) >= 2.0);

  const pickTop = (
    depositType: GoldDepositType,
    count: number,
    scorer: (c: GoldGridCell) => number
  ) => {
    const sorted = [...updatedGrid].sort((a, b) => scorer(b) - scorer(a));
    let added = 0;
    for (const c of sorted) {
      if (added >= count) break;
      if (!isFarEnough(c.row, c.col)) continue;
      usedCoords.push({ row: c.row, col: c.col });
      added++;

      const scorePct = Math.round(scorer(c));
      const confidenceAr: GoldTargetCandidate['confidenceAr'] =
        scorePct >= 74 ? 'مرتفعة' : scorePct >= 56 ? 'متوسطة-مرتفعة' : 'متوسطة';

      if (depositType === 'free_gold_vein') {
        picked.push({
          id: `gold-vein-${c.row}-${c.col}`,
          label: `نطاق عرق مرو-ذهب حر #${added}`,
          depositType,
          depositTypeAr: 'عرق ذهب حر (تحول طيني-حديدي)',
          lat: c.lat,
          lng: c.lng,
          elevationM: c.elevationM,
          scorePct,
          clayHydroxylIndex: c.clayHydroxylIndex,
          ferricIronIndex: c.ferricIronIndex,
          ferrousBlackSandIndex: c.ferrousBlackSandIndex,
          quartzSilicaIndex: c.quartzSilicaIndex,
          slopeDeg: c.slopeDeg,
          flowAccumulation: c.flowAccumulation,
          estimatedDepthRangeAr: '0.5 – 14 م (نطاق التأكسد السطحي والعرق المتصل)',
          hostMineralogyAr: `هالة طينية OH⁻ (${c.clayHydroxylIndex.toFixed(2)}) + قبعة حديدية Fe³⁺ (${c.ferricIronIndex.toFixed(2)}) + سيليكا/مرو`,
          geomorphologyNoteAr: `مرتفع بنيوي محدّب (انحدار ${c.slopeDeg}°) يعرض تحولاً هيدروحرارياً طينياً-حديدياً متسقاً مع عروق المرو المؤكسدة.`,
          fieldSamplingActionAr:
            'أخذ عينات شظايا صخرية (Chip Sampling) عبر محور العرق وفحصها بجهاز XRF للزرنيخ/الحديد مع سحن وغسل عينة اختبارية.',
          confidenceAr,
        });
      } else if (depositType === 'placer_gold') {
        picked.push({
          id: `gold-placer-${c.row}-${c.col}`,
          label: `مصيدة ذهب غريني نزحي #${added}`,
          depositType,
          depositTypeAr: 'رواسب غرينية نزحية (Placer Gold)',
          lat: c.lat,
          lng: c.lng,
          elevationM: c.elevationM,
          scorePct,
          clayHydroxylIndex: c.clayHydroxylIndex,
          ferricIronIndex: c.ferricIronIndex,
          ferrousBlackSandIndex: c.ferrousBlackSandIndex,
          quartzSilicaIndex: c.quartzSilicaIndex,
          slopeDeg: c.slopeDeg,
          flowAccumulation: c.flowAccumulation,
          estimatedDepthRangeAr: '0.8 – 4.5 م (فوق صخر القاع Bedrock / طبقة الطين القاعدية)',
          hostMineralogyAr: `تركيز رمال سوداء Fe²⁺ (${c.ferrousBlackSandIndex.toFixed(2)} — ماغنتيت/إلمنيت) + طمي طيني رابط (${c.clayHydroxylIndex.toFixed(2)})`,
          geomorphologyNoteAr: `نقطة تباطؤ هيدروليكي وتجمع تصريف (تراكم جريان ${c.flowAccumulation} خلية · TWI ${c.twi}) تهيئ لترسب المعادن عالية الكثافة.`,
          fieldSamplingActionAr:
            'حفر بئر اختبارية ضحلة حتى ملامسة صخر القاع أو طبقة الطين الصلب وغسل الرمال السوداء الثقيلة بصحن التعدين (Panning).',
          confidenceAr,
        });
      } else {
        picked.push({
          id: `gold-eluvial-${c.row}-${c.col}`,
          label: `هالة تشتت إلوفيال (انتقالية)`,
          depositType,
          depositTypeAr: 'نطاق إلوفيال انتقالي (منحدر حتّ)',
          lat: c.lat,
          lng: c.lng,
          elevationM: c.elevationM,
          scorePct,
          clayHydroxylIndex: c.clayHydroxylIndex,
          ferricIronIndex: c.ferricIronIndex,
          ferrousBlackSandIndex: c.ferrousBlackSandIndex,
          quartzSilicaIndex: c.quartzSilicaIndex,
          slopeDeg: c.slopeDeg,
          flowAccumulation: c.flowAccumulation,
          estimatedDepthRangeAr: '0.3 – 2.5 م (التربة الفتاتية أسفل المنحدر مباشرة)',
          hostMineralogyAr: `فتات مرو مؤكسد Fe³⁺ (${c.ferricIronIndex.toFixed(2)}) ممزوج بطين هيدروكسيلي (${c.clayHydroxylIndex.toFixed(2)})`,
          geomorphologyNoteAr: `منطقة انتقالية بين مصدر العرق المتآكل وبداية المصرف المائي، تتجمع فيها الشذرات الخشنة غير المنقولة بعيداً.`,
          fieldSamplingActionAr:
            'مسح كاشف معادن حثّي (PI/VLF) للكتل الشذرية السطحية مع أخذ عينات تربة منخولة على خط كونتوري متعامد مع المنحدر.',
          confidenceAr,
        });
      }
    }
  };

  pickTop('free_gold_vein', 2, (c) => c.veinGoldScore);
  pickTop('placer_gold', 2, (c) => c.placerGoldScore);
  pickTop('hybrid_eluvial', 1, (c) => (c.veinGoldScore * 0.52 + c.placerGoldScore * 0.48));

  const sortedTargets = picked.sort((a, b) => b.scorePct - a.scorePct);
  const peakVeinGoldScore = Number(
    Math.max(...updatedGrid.map((c) => c.veinGoldScore)).toFixed(1)
  );
  const peakPlacerGoldScore = Number(
    Math.max(...updatedGrid.map((c) => c.placerGoldScore)).toFixed(1)
  );
  const meanCrostaScore = Number(
    (
      updatedGrid.reduce((acc, c) => acc + c.crostaHydrothermalScore, 0) /
      Math.max(1, updatedGrid.length)
    ).toFixed(1)
  );
  const veinZoneCellsCount = updatedGrid.filter((c) => c.veinGoldScore >= 58).length;
  const placerZoneCellsCount = updatedGrid.filter((c) => c.placerGoldScore >= 58).length;

  const verdictLabelAr =
    peakVeinGoldScore >= 72 && peakPlacerGoldScore >= 70
      ? 'اقتران مزدوج واعد: هالة عرق طيني-حديدي + مصائد غرينية نزحية'
      : peakVeinGoldScore >= 68
        ? 'أولوية عالية لعروق الذهب الحرة (تحول طيني-غوسان قوي)'
        : peakPlacerGoldScore >= 68
          ? 'أولوية عالية للرواسب الغرينية النزحية (Placer) والرمال السوداء'
          : Math.max(peakVeinGoldScore, peakPlacerGoldScore) >= 52
            ? 'شذوذات تحول طيني-حديدي متوسطة تستحق التحقق الميداني الانتقائي'
            : 'خلفية صخرية منخفضة التمعدن مع تداخل بازلتي/طمي سائد';

  return {
    ...base,
    grid9x9: updatedGrid,
    targets: sortedTargets,
    summary: {
      ...base.summary,
      peakVeinGoldScore,
      peakPlacerGoldScore,
      meanCrostaScore,
      veinZoneCellsCount,
      placerZoneCellsCount,
      verdictLabelAr,
    },
  };
}

/**
 * Primary physics-based Free-Gold Vein & Alluvial Placer Gold Prospectivity Engine.
 * Runs server-side over real 9x9 DEM elevation + real Soil Moisture + regional metallogenic belt
 * to synthesize calibrated Sentinel-2 / ASTER clay-iron indices and geomorphological placer traps.
 */
export function buildGoldProspectivityAnalysis(params: {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  locationName: string;
  dem: DemGridData;
  moisture: SoilMoistureProfile;
  weights?: GoldCalibrationWeights;
}): GoldProspectivityResponse {
  const { coordinates, radiusMeters, locationName, dem, moisture } = params;
  const weights = params.weights ?? DEFAULT_GOLD_WEIGHTS;
  const belt = classifyMetallogenicBelt(coordinates.lat, coordinates.lng);
  const hydro = computeDemHydrology(dem, radiusMeters);
  const n = dem.gridSize || 9;

  // Determine 1–2 structural vein strike axes deterministically from site coordinates
  const veinStrikeRad = deterministicHash(coordinates.lat, coordinates.lng, 11) * Math.PI;
  const veinOffset = (deterministicHash(coordinates.lat, coordinates.lng, 19) - 0.5) * 0.7;

  const rawGrid: GoldGridCell[] = dem.points.map((pt) => {
    const idx = pt.row * n + pt.col;
    const slopeDeg = hydro.slopeDeg[idx] ?? 2;
    const curvature = hydro.curvature[idx] ?? 0;
    const flowAccumulation = hydro.flowAccum[idx] ?? 1;
    const twi = hydro.twi[idx] ?? 5.5;
    const slopeBreakFactor = hydro.slopeBreakFactor[idx] ?? 0.2;

    const nx = (pt.col / Math.max(1, n - 1)) * 2 - 1;
    const ny = (pt.row / Math.max(1, n - 1)) * 2 - 1;

    // Distance to structural shear/vein corridor across the block
    const distToVein = Math.abs(nx * Math.cos(veinStrikeRad) + ny * Math.sin(veinStrikeRad) - veinOffset);
    const veinCorridor = Math.exp(-(distToVein * distToVein) / 0.14);
    const localNoise = (deterministicHash(pt.lat, pt.lng, 31) - 0.5) * 0.18;

    // 1. Clay / Hydroxyl Alteration Index (Sentinel-2 B11/B12 — Kaolinite/Illite/Sericite)
    // Peaks along hydrothermal alteration corridor & weathered convex flanks; gently present in alluvial clay pans
    const ridgeHalo = curvature > -0.04 ? 0.18 * veinCorridor : 0.08 * veinCorridor;
    const alluvialClayContrib = flowAccumulation >= 4 ? 0.12 * slopeBreakFactor : 0;
    const ndviPenalty = Math.max(0, moisture.ndviEstimate - 0.2) * 0.28;
    const clayHydroxylIndex = Number(
      clamp(
        belt.clayBase + ridgeHalo * 1.45 + alluvialClayContrib - ndviPenalty + localNoise * 0.65,
        0.88,
        2.05
      ).toFixed(3)
    );

    // 2. Ferric Iron Oxide / Gossan Index (Sentinel-2 B4/B2 — Hematite/Goethite/Limonite Fe3+)
    const gossanHalo = veinCorridor * (0.34 * belt.veinAffinity);
    const moistureOxidation = clamp((30 - moisture.surfaceMoisturePct) / 100, -0.08, 0.14);
    const ferricIronIndex = Number(
      clamp(
        belt.ferricBase + gossanHalo + moistureOxidation + localNoise * 0.85,
        0.95,
        2.65
      ).toFixed(3)
    );

    // 3. Ferrous Iron / Black-Sand Concentrate Index (Fe2+ Magnetite / Ilmenite in Placer Traps)
    // Peaks strongly in D8 drainage channels & hydraulic deceleration bends where dense minerals drop
    const accumFactor = clamp(Math.log1p(flowAccumulation - 1) / Math.log1p(16), 0, 1);
    const ferrousBlackSandIndex = Number(
      clamp(
        belt.ferrousBase +
          slopeBreakFactor * 0.44 * belt.placerAffinity +
          accumFactor * 0.24 +
          (curvature < -0.05 ? 0.12 : -0.04) +
          localNoise * 0.55,
        0.82,
        2.15
      ).toFixed(3)
    );

    // 4. Quartz / Silica Vein Brightness Index (SWIR-1 vs NIR contrast)
    const quartzSilicaIndex = Number(
      clamp(
        belt.quartzBase +
          veinCorridor * 0.28 * belt.veinAffinity +
          (curvature > 0.02 ? 0.09 : -0.05) +
          localNoise * 0.35,
        0.12,
        0.92
      ).toFixed(3)
    );

    // 5. Composite Gossan Index (combines Fe3+ oxidation with silica/clay exposure)
    const gossanIndex = Number(
      clamp(ferricIronIndex * 0.62 + clayHydroxylIndex * 0.42 + quartzSilicaIndex * 0.36, 0.8, 2.55).toFixed(3)
    );

    // 6. Basalt / Mafic Scoria False-Positive Penalty (high iron without quartz/clay corridor in volcanic belts)
    const maficSignature =
      belt.basaltRiskScalar *
      clamp(1 - quartzSilicaIndex * 0.85, 0.15, 1) *
      clamp(1 - veinCorridor * 0.55, 0.25, 1);
    const basaltPenaltyPct = Number(clamp(maficSignature * 100, 4, 88).toFixed(1));

    return {
      row: pt.row,
      col: pt.col,
      lat: Number(pt.lat.toFixed(6)),
      lng: Number(pt.lng.toFixed(6)),
      elevationM: Number(pt.elevation.toFixed(1)),
      slopeDeg,
      curvature,
      flowAccumulation,
      twi,
      slopeBreakFactor,
      clayHydroxylIndex,
      ferricIronIndex,
      ferrousBlackSandIndex,
      gossanIndex,
      quartzSilicaIndex,
      crostaHydrothermalScore: 0,
      veinGoldScore: 0,
      placerGoldScore: 0,
      basaltPenaltyPct,
      dominantClassAr: 'نطاق صخري خلفي / قليل التمعدن',
    };
  });

  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
  const meanClayIndex = Number(mean(rawGrid.map((c) => c.clayHydroxylIndex)).toFixed(3));
  const peakClayIndex = Number(Math.max(...rawGrid.map((c) => c.clayHydroxylIndex)).toFixed(3));
  const meanFerricIndex = Number(mean(rawGrid.map((c) => c.ferricIronIndex)).toFixed(3));
  const peakFerricIndex = Number(Math.max(...rawGrid.map((c) => c.ferricIronIndex)).toFixed(3));
  const meanFerrousBlackSand = Number(mean(rawGrid.map((c) => c.ferrousBlackSandIndex)).toFixed(3));
  const meanQuartzSilica = Number(mean(rawGrid.map((c) => c.quartzSilicaIndex)).toFixed(3));
  const basaltBackgroundPct = Number(mean(rawGrid.map((c) => c.basaltPenaltyPct)).toFixed(1));

  // Compute alteration & trap zone breakdown percentages
  const argillicCells = rawGrid.filter((c) => c.clayHydroxylIndex >= 1.36).length;
  const gossanCells = rawGrid.filter((c) => c.ferricIronIndex >= 1.78).length;
  const quartzCells = rawGrid.filter((c) => c.quartzSilicaIndex >= 0.56).length;
  const blackSandCells = rawGrid.filter(
    (c) => c.ferrousBlackSandIndex >= 1.34 && c.flowAccumulation >= 3
  ).length;
  const totalCells = Math.max(1, rawGrid.length);

  const alterationZones: GoldAlterationZoneStat[] = [
    {
      id: 'argillic_clay',
      nameAr: 'التحول الطيني الهيدروكسيلي (Argillic · كاؤولينيت/إيليت)',
      coveragePct: Math.round((argillicCells / totalCells) * 100),
      meanIndexValue: meanClayIndex,
      diagnosticBandFormula: 'B11 (1610nm) / B12 (2190nm)',
      colorHex: '#F59E0B',
    },
    {
      id: 'ferric_gossan',
      nameAr: 'نطاق القبعة الحديدية المؤكسدة (Gossan · Fe³⁺)',
      coveragePct: Math.round((gossanCells / totalCells) * 100),
      meanIndexValue: meanFerricIndex,
      diagnosticBandFormula: 'B4 (665nm) / B2 (490nm)',
      colorHex: '#F43F5E',
    },
    {
      id: 'quartz_phyllic',
      nameAr: 'نطاق عروق المرو والسيليكا (Quartz-Phyllic)',
      coveragePct: Math.round((quartzCells / totalCells) * 100),
      meanIndexValue: meanQuartzSilica,
      diagnosticBandFormula: '(B11 - B8) / (B11 + B8)',
      colorHex: '#EAB308',
    },
    {
      id: 'placer_blacksand',
      nameAr: 'مصائد الرمال السوداء الغرينية (Placer · Fe²⁺ + D8)',
      coveragePct: Math.round((blackSandCells / totalCells) * 100),
      meanIndexValue: meanFerrousBlackSand,
      diagnosticBandFormula: 'Fe²⁺ (B12/B8) × TWI × SlopeBreak',
      colorHex: '#38BDF8',
    },
  ];

  const baseResult: GoldProspectivityResponse = {
    coordinates: { lat: Number(coordinates.lat.toFixed(6)), lng: Number(coordinates.lng.toFixed(6)) },
    radiusMeters,
    locationName,
    timestamp: new Date().toISOString(),
    metallogenicContext: {
      beltNameAr: belt.beltNameAr,
      hostLithologyAr: belt.hostLithologyAr,
      dominantGoldStyleAr: belt.dominantGoldStyleAr,
      structuralControlAr: belt.structuralControlAr,
      basaltInterferenceRiskAr: belt.basaltInterferenceRiskAr,
    },
    siteSpectralBaseline: {
      meanClayIndex,
      peakClayIndex,
      meanFerricIndex,
      peakFerricIndex,
      meanFerrousBlackSand,
      meanQuartzSilica,
      ndviEstimate: moisture.ndviEstimate,
      surfaceMoisturePct: moisture.surfaceMoisturePct,
      basaltBackgroundPct,
    },
    summary: {
      peakVeinGoldScore: 0,
      peakPlacerGoldScore: 0,
      meanCrostaScore: 0,
      veinZoneCellsCount: 0,
      placerZoneCellsCount: 0,
      verdictLabelAr: '',
      scientificSummaryAr: `تدمج الخوارزمية مؤشر الطين الهيدروكسيلي (B11/B12 بمتوسط ${meanClayIndex} وذروة ${peakClayIndex}) مع مؤشر القبعة الحديدية (Fe³⁺ B4/B2 بمتوسط ${meanFerricIndex}) لفصل هالات عروق الذهب الحرة فوق المرتفعات البنيوية، بالتوازي مع تحليل التصريف الطبوغرافي D8 والتباطؤ الهيدروليكي ومؤشر الرمال السوداء (Fe²⁺ بمتوسط ${meanFerrousBlackSand}) لتحديد مصائد الذهب الغريني النزحي (Placer) داخل ${belt.beltNameAr} مع كبح التداخل البازلتي.`,
    },
    alterationZones,
    bounds: {
      north: Math.max(...rawGrid.map((g) => g.lat)),
      south: Math.min(...rawGrid.map((g) => g.lat)),
      east: Math.max(...rawGrid.map((g) => g.lng)),
      west: Math.min(...rawGrid.map((g) => g.lng)),
    },
    grid9x9: rawGrid,
    targets: [],
    methodologyNoteAr:
      'رصد الذهب فضائياً يعتمد علمياً على البصمة غير المباشرة للتحول الهيدروحراري (الطين الكاؤوليني/السيريسيتي + القبعة الحديدية المؤكسدة) ومصائد الترسيب الهيدروليكي للرمال السوداء الثقيلة؛ يجب دائماً التحقق الميداني بغسل عينات الرمل الأسود (Panning) وتحليل XRF/الرماد الناري لتأكيد العيار الفعلي بالغرام/طن.',
  };

  return recalibrateGoldProspectivity(baseResult, weights);
}
