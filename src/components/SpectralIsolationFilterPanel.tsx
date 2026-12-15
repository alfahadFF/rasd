import { useMemo, useState } from 'react';
import {
  Crosshair,
  Filter,
  Layers,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { buildMiniShapeSvg } from '../utils/targetShapes';
import {
  evaluateTargetSpectralUnmixing,
  runVolcanicSpectralUnmixing,
  SPECTRAL_ENDMEMBERS,
  type SpectralBandInput,
} from '../utils/spectralUnmixing';
import type {
  MetalEntityCategory,
  SmallMetalAnomalyZone,
  SpectralMicroMetalSeparation,
  SubsurfaceShapeKind,
} from '../types/geo';

interface SpectralIsolationFilterPanelProps {
  separation: SpectralMicroMetalSeparation;
  zones: SmallMetalAnomalyZone[];
  onFocusZone: (lat: number, lng: number) => void;
  onProjectZone: (
    zone: SmallMetalAnomalyZone,
    selectedShapeKind: SubsurfaceShapeKind
  ) => void;
}

type HostRockPresetId = 'scoria' | 'basalt' | 'mixed_volcanic' | 'sedimentary';
type SizeBandFilter = 'all' | 'tiny_5cm' | 'hand_5_15cm' | 'tool_15_22cm';
type CategoryFilter = 'all' | 'solid_metal_mass' | 'natural_ore';

const HOST_PRESETS: Record<
  HostRockPresetId,
  {
    labelAr: string;
    clutterBias: number;
    oxideBaselinePct: number;
    defaultPhaseGateDeg: number;
  }
> = {
  scoria: {
    labelAr: 'خفان بركاني مسامي (سكوريا)',
    clutterBias: 1.04,
    oxideBaselinePct: 68,
    defaultPhaseGateDeg: 86,
  },
  basalt: {
    labelAr: 'بازلت صلب عالي التمعدن',
    clutterBias: 1.18,
    oxideBaselinePct: 82,
    defaultPhaseGateDeg: 88,
  },
  mixed_volcanic: {
    labelAr: 'مختلط (بازلت/خفان فوق رسوبي)',
    clutterBias: 0.94,
    oxideBaselinePct: 58,
    defaultPhaseGateDeg: 84,
  },
  sedimentary: {
    labelAr: 'جيري / رسوبي منخفض التمعدن',
    clutterBias: 0.56,
    oxideBaselinePct: 28,
    defaultPhaseGateDeg: 79,
  },
};

const REALISTIC_METAL_SHAPE_OPTIONS: {
  kind: SubsurfaceShapeKind;
  labelAr: string;
  groupAr: string;
  accentHex: string;
}[] = [
  {
    kind: 'coin_jewelry_cluster',
    labelAr: 'قطع بحجم اليد أو أقل (عملات/حلي ≤ 18 سم)',
    groupAr: 'كتلة معدنية مصنّعة',
    accentHex: '#FACC15',
  },
  {
    kind: 'metallic_vessel_jar',
    labelAr: 'إناء / جرة معدنية مدفونة (برونز/نحاس)',
    groupAr: 'كتلة معدنية مصنّعة',
    accentHex: '#F59E0B',
  },
  {
    kind: 'solid_metal_ingot_cache',
    labelAr: 'كتلة معدنية مصمتة / سبائك أو صندوق',
    groupAr: 'كتلة معدنية مصنّعة',
    accentHex: '#FBBF24',
  },
  {
    kind: 'ore_vein_network',
    labelAr: 'عروق فلزات طبيعية متفرعة في الصخر',
    groupAr: 'فلزات طبيعية',
    accentHex: '#10B981',
  },
  {
    kind: 'disseminated_ore_lens',
    labelAr: 'عدسة فلزات / أكاسيد حديد متناثرة',
    groupAr: 'فلزات طبيعية',
    accentHex: '#34D399',
  },
];

function inferPresetFromLithology(
  lith: SpectralMicroMetalSeparation['hostLithologyClass']
): HostRockPresetId {
  if (lith.includes('خفان')) return 'scoria';
  if (lith.includes('بازلت صلب')) return 'basalt';
  if (lith.includes('مختلط')) return 'mixed_volcanic';
  return 'sedimentary';
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function categoryBadgeMeta(cat: MetalEntityCategory | undefined): {
  labelAr: string;
  textClass: string;
  borderClass: string;
  bgClass: string;
} {
  if (cat === 'solid_metal_mass') {
    return {
      labelAr: 'كتلة معدنية مصنّعة / مدمجة',
      textClass: 'text-amber-300',
      borderClass: 'border-amber-500/45',
      bgClass: 'bg-amber-500/10',
    };
  }
  if (cat === 'natural_ore') {
    return {
      labelAr: 'فلزات طبيعية / تمعدن صخري',
      textClass: 'text-emerald-300',
      borderClass: 'border-emerald-500/45',
      bgClass: 'bg-emerald-500/10',
    };
  }
  return {
    labelAr: 'إشارة مختلطة (فلزات + كتلة موضعية)',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/45',
    bgClass: 'bg-sky-500/10',
  };
}

export function SpectralIsolationFilterPanel({
  separation,
  zones,
  onFocusZone,
  onProjectZone,
}: SpectralIsolationFilterPanelProps) {
  const defaultPreset = inferPresetFromLithology(separation.hostLithologyClass);
  const [hostPreset, setHostPreset] = useState<HostRockPresetId>(defaultPreset);
  const [basaltOspPct, setBasaltOspPct] = useState<number>(
    defaultPreset === 'basalt' ? 96 : defaultPreset === 'sedimentary' ? 48 : 86
  );
  const [scoriaOspPct, setScoriaOspPct] = useState<number>(
    defaultPreset === 'scoria' ? 96 : defaultPreset === 'sedimentary' ? 46 : 88
  );
  const [ironOxideSubPct, setIronOxideSubPct] = useState<number>(80);
  const [highPassCutoffM, setHighPassCutoffM] = useState<number>(2.0);
  const [hotRockPhaseGateDeg, setHotRockPhaseGateDeg] = useState<number>(
    HOST_PRESETS[defaultPreset].defaultPhaseGateDeg
  );
  const [sizeBand, setSizeBand] = useState<SizeBandFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [zoneShapeOverrides, setZoneShapeOverrides] = useState<
    Record<string, SubsurfaceShapeKind>
  >({});

  const resetFilter = () => {
    setHostPreset(defaultPreset);
    setBasaltOspPct(defaultPreset === 'basalt' ? 96 : defaultPreset === 'sedimentary' ? 48 : 86);
    setScoriaOspPct(defaultPreset === 'scoria' ? 96 : defaultPreset === 'sedimentary' ? 46 : 88);
    setIronOxideSubPct(80);
    setHighPassCutoffM(2.0);
    setHotRockPhaseGateDeg(HOST_PRESETS[defaultPreset].defaultPhaseGateDeg);
    setSizeBand('all');
    setCategoryFilter('all');
  };

  // Real-time DSP spectral isolation calculation for oscilloscope & per-zone re-scoring
  const dspResult = useMemo(() => {
    const preset = HOST_PRESETS[hostPreset];
    const baseClutter = clamp(
      separation.basaltScoriaClutterIndexPct * preset.clutterBias,
      18,
      96
    );
    const oxideFactor = ironOxideSubPct / 100;
    // Narrower spatial cutoff (< 3m) rejects broad basalt/scoria host body more strongly
    const spatialSelectivity = clamp((8.2 - highPassCutoffM) / 7.5, 0.15, 1.0);
    // Hot-rock phase gate centered around 84–89 deg rejects volcanic ground phase
    const phaseEffectiveness = clamp(
      1 - Math.abs(hotRockPhaseGateDeg - preset.defaultPhaseGateDeg) / 22,
      0.32,
      1.0
    );

    // Construct host-rock 6-band reference baseline for true OSP/SAM unmixing
    const wB = hostPreset === 'basalt' ? 0.68 : hostPreset === 'scoria' ? 0.22 : hostPreset === 'mixed_volcanic' ? 0.44 : 0.14;
    const wS = hostPreset === 'scoria' ? 0.64 : hostPreset === 'basalt' ? 0.2 : hostPreset === 'mixed_volcanic' ? 0.42 : 0.14;
    const wO = clamp(separation.naturalIronOxideBackgroundPct / 180, 0.1, 0.45);
    const wSum = wB + wS + wO;
    const mixBand = (idx: number) =>
      (wB * SPECTRAL_ENDMEMBERS.basalt[idx] +
        wS * SPECTRAL_ENDMEMBERS.scoria[idx] +
        wO * SPECTRAL_ENDMEMBERS.raw_ore[idx]) /
      wSum;

    const hostBaseBands: SpectralBandInput = {
      b2Blue: mixBand(0),
      b3Green: mixBand(1),
      b4Red: mixBand(2),
      b8Nir: mixBand(3),
      b11Swir1: mixBand(4),
      b12Swir2: mixBand(5),
    };

    const siteOsp = runVolcanicSpectralUnmixing(hostBaseBands, {
      basaltSuppressionPct: basaltOspPct,
      scoriaSuppressionPct: scoriaOspPct,
      ferricOxideSuppressionPct: ironOxideSubPct,
      spatialCompactnessBoost: spatialSelectivity,
      hotRockPhaseAlignment: phaseEffectiveness,
    });

    const clutterSuppressionPct = clamp(
      Math.round(
        siteOsp.filtering.volcanicRejectionPct * 0.52 +
          (oxideFactor * 0.22 + spatialSelectivity * 0.16 + phaseEffectiveness * 0.1) * 96
      ),
      18,
      95
    );

    const effectiveNoiseFloorPct = clamp(
      Math.round(baseClutter * (1 - clutterSuppressionPct / 100) + 3),
      4,
      68
    );

    const effectiveScr = Number(
      clamp(
        separation.signalToClutterRatio *
          (0.65 + (clutterSuppressionPct / 100) * 0.98) *
          (hostPreset === 'sedimentary' ? 1.25 : 1.0),
        0.55,
        5.2
      ).toFixed(2)
    );

    // Evaluate each zone under current 6-band OSP + SAM + spatial high-pass filter parameters
    const evaluatedZones = zones.map((z, idx) => {
      const zoneOsp = evaluateTargetSpectralUnmixing(z, hostBaseBands, {
        basaltSuppressionPct: basaltOspPct,
        scoriaSuppressionPct: scoriaOspPct,
        ferricOxideSuppressionPct: ironOxideSubPct,
        hotRockPhaseAlignment: phaseEffectiveness,
      });

      const cat: MetalEntityCategory = zoneOsp.category;

      const baseMassPct = clamp(
        Math.round(
          zoneOsp.manufacturedScorePct * 0.65 +
            (z.metalMassProbabilityPct ?? zoneOsp.manufacturedScorePct) * 0.35
        ),
        6,
        94
      );
      const baseOrePct = 100 - baseMassPct;

      // Natural ore broad clutter gets attenuated by strict spatial high-pass & OSP basalt/scoria subtraction;
      // compact manufactured solid metal masses gain relative SNR contrast.
      const baseResidual = z.spectralResidualScorePct ?? 45;
      const filteredResidualPct = clamp(
        Math.round(
          cat === 'solid_metal_mass'
            ? baseResidual * (0.72 + spatialSelectivity * 0.34 + (clutterSuppressionPct / 100) * 0.22)
            : cat === 'natural_ore'
              ? baseResidual * (1.08 - oxideFactor * 0.46 - spatialSelectivity * 0.28)
              : baseResidual * (0.85 + phaseEffectiveness * 0.18 - oxideFactor * 0.12)
        ),
        8,
        95
      );

      const postFilterClutterPct = clamp(
        Math.round(
          (z.hostRockClutterScorePct ?? baseClutter) * (1 - clutterSuppressionPct / 112)
        ),
        5,
        85
      );

      const passesIsolation =
        filteredResidualPct >= Math.max(25, effectiveNoiseFloorPct + 8) &&
        (zoneOsp.passesVolcanicFilter || filteredResidualPct >= 46);

      const matchesSizeBand =
        sizeBand === 'all'
          ? true
          : sizeBand === 'tiny_5cm'
            ? z.estimatedSizeClass === 'صغير جداً (< 15 سم)'
            : sizeBand === 'hand_5_15cm'
              ? z.estimatedSizeClass === 'صغير جداً (< 15 سم)' ||
                z.estimatedSizeClass === 'صغير (15–40 سم)'
              : z.estimatedSizeClass === 'صغير (15–40 سم)' ||
                z.estimatedSizeClass === 'متوسط (40–100 سم)';

      const matchesCategory =
        categoryFilter === 'all'
          ? true
          : categoryFilter === 'solid_metal_mass'
            ? cat === 'solid_metal_mass' || cat === 'mixed_ore_and_mass'
            : cat === 'natural_ore';

      const defaultShape: SubsurfaceShapeKind =
        z.expectedRealShapeKind ??
        (cat === 'natural_ore'
          ? 'ore_vein_network'
          : z.estimatedSizeClass === 'صغير جداً (< 15 سم)'
            ? 'coin_jewelry_cluster'
            : 'solid_metal_ingot_cache');

      const activeShape: SubsurfaceShapeKind = zoneShapeOverrides[z.id] ?? defaultShape;

      // Peak position along 96-sample oscilloscope trace
      const peakIndex = Math.round(((idx + 1) / (zones.length + 1)) * 78) + 9;

      return {
        zone: z,
        metalCategory: cat,
        oreProbabilityPct: baseOrePct,
        metalMassProbabilityPct: baseMassPct,
        filteredResidualPct,
        postFilterClutterPct,
        passesIsolation,
        matchesSizeBand,
        matchesCategory,
        activeShape,
        peakIndex,
        samRawOreDeg: zoneOsp.samRawOreDeg,
        samManufacturedDeg: zoneOsp.samManufacturedDeg,
        drudeContinuumPct: zoneOsp.drudeContinuumPct,
        ferricDipPct: zoneOsp.ferricDipPct,
      };
    });

    // Generate 96-sample deterministic spectral/spatial oscilloscope traces
    const N = 96;
    const rawTrace: number[] = [];
    const backgroundTrace: number[] = [];
    const isolatedTrace: number[] = [];

    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      // Broad volcanic basalt/scoria topographic + Fe2O3/Fe3O4 background drift
      const broadBasalt =
        (baseClutter * 0.56) *
        (0.55 +
          0.25 * Math.sin(t * Math.PI * 2.3 + 0.6) +
          0.2 * Math.cos(t * Math.PI * 4.1));
      // Volcanic hot-rock local boulders (medium width clutter)
      const hotRockSpike =
        (baseClutter * 0.24) *
        (Math.exp(-Math.pow((i - 22) / 4.2, 2)) +
          0.85 * Math.exp(-Math.pow((i - 64) / 4.8, 2)));

      let microMetalImpulse = 0;
      let isolatedPeakContribution = 0;
      for (const ez of evaluatedZones) {
        const width = ez.metalCategory === 'natural_ore' ? 5.2 : 1.75;
        const g = Math.exp(-Math.pow((i - ez.peakIndex) / width, 2));
        const rawAmp =
          ez.metalCategory === 'solid_metal_mass'
            ? (ez.zone.spectralResidualScorePct ?? 48) * 0.62
            : (ez.zone.spectralResidualScorePct ?? 30) * 0.44;
        microMetalImpulse += rawAmp * g;

        const filtAmp = ez.filteredResidualPct * (ez.passesIsolation ? 0.88 : 0.42);
        isolatedPeakContribution += filtAmp * Math.exp(-Math.pow((i - ez.peakIndex) / 1.55, 2));
      }

      const rawVal = clamp(broadBasalt + hotRockSpike + microMetalImpulse, 6, 98);
      // Estimated background subtracted by our filter
      const estBg = clamp(
        broadBasalt * (0.35 + oxideFactor * 0.62) +
          hotRockSpike * (0.25 + phaseEffectiveness * 0.68),
        4,
        90
      );
      const residualFloor = clamp(
        (broadBasalt + hotRockSpike - estBg) * (1 - spatialSelectivity * 0.58) +
          Math.sin(i * 1.7) * 1.8,
        2,
        42
      );
      const isoVal = clamp(residualFloor + isolatedPeakContribution, 2, 96);

      rawTrace.push(rawVal);
      backgroundTrace.push(estBg);
      isolatedTrace.push(isoVal);
    }

    const visibleZones = evaluatedZones.filter(
      (ez) => ez.matchesSizeBand && ez.matchesCategory
    );
    const passedCount = evaluatedZones.filter((ez) => ez.passesIsolation).length;

    return {
      clutterSuppressionPct,
      volcanicSuppressionDb: siteOsp.filtering.volcanicSuppressionDb,
      effectiveNoiseFloorPct,
      effectiveScr,
      rawTrace,
      backgroundTrace,
      isolatedTrace,
      evaluatedZones,
      visibleZones,
      passedCount,
    };
  }, [
    hostPreset,
    basaltOspPct,
    scoriaOspPct,
    ironOxideSubPct,
    highPassCutoffM,
    hotRockPhaseGateDeg,
    sizeBand,
    categoryFilter,
    zoneShapeOverrides,
    separation,
    zones,
  ]);

  // Build SVG polyline coordinate strings
  const svgW = 680;
  const svgH = 200;
  const padL = 34;
  const padR = 14;
  const padT = 16;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const toPoints = (arr: number[]) =>
    arr
      .map((val, idx) => {
        const x = padL + (idx / Math.max(1, arr.length - 1)) * plotW;
        const y = padT + plotH - (val / 100) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const thresholdY =
    padT + plotH - (Math.max(26, dspResult.effectiveNoiseFloorPct + 8) / 100) * plotH;

  return (
    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-3.5 space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#1E2A3C]">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-emerald-400 shrink-0" />
          <div>
            <h4 className="text-xs font-bold text-slate-100">
              مصفاة العزل الطيفي المتقدمة (فصل القطع المعدنية ≤ 22 سم عن البازلت وحجر الخفان + تمييز الفلزات عن الكتل)
            </h4>
            <p className="text-[10.5px] text-slate-400 mt-0.5">
              تطرح هذه المصفاة التفاعلية خلفية أكاسيد الحديد والتمعدن البركاني العريض وتفصل الكتل المعدنية المدمجة عن عروق الفلزات الطبيعية مع إمكانية تشكيل الشكل المتوقع لكل بؤرة.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={resetFilter}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#24344B] bg-[#080C12] hover:border-amber-500/60 text-[11px] text-slate-300 hover:text-amber-300 transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span>معايرة افتراضية</span>
        </button>
      </div>

      {/* Live Telemetry KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
        <div className="bg-[#080C12] border border-[#1E2A3C] rounded px-2.5 py-2">
          <div className="text-slate-400 text-[10px]">عزل البازلت والخفان (OSP)</div>
          <div className="flex items-baseline gap-1.5 font-mono font-bold text-emerald-300 text-base tabular-nums">
            <span>{dspResult.clutterSuppressionPct}%</span>
            <span className="text-[10.5px] text-emerald-400/90" dir="ltr">
              +{dspResult.volcanicSuppressionDb} dB
            </span>
          </div>
        </div>
        <div className="bg-[#080C12] border border-[#1E2A3C] rounded px-2.5 py-2">
          <div className="text-slate-400 text-[10px]">قاع الضجيج بعد المصفاة</div>
          <div className="font-mono font-bold text-sky-300 text-base tabular-nums">
            {dspResult.effectiveNoiseFloorPct}%
          </div>
        </div>
        <div className="bg-[#080C12] border border-[#1E2A3C] rounded px-2.5 py-2">
          <div className="text-slate-400 text-[10px]">نسبة الإشارة إلى الضجيج (SCR)</div>
          <div className="font-mono font-bold text-amber-300 text-base tabular-nums" dir="ltr">
            {dspResult.effectiveScr.toFixed(2)}×
          </div>
        </div>
        <div className="bg-[#080C12] border border-[#1E2A3C] rounded px-2.5 py-2">
          <div className="text-slate-400 text-[10px]">البؤر المجتازة لعتبة العزل</div>
          <div className="font-mono font-bold text-slate-100 text-base tabular-nums">
            {dspResult.passedCount} / {zones.length}
          </div>
        </div>
      </div>

      {/* Filter Calibration Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 bg-[#080C12] border border-[#1E2A3C] rounded p-3">
        {/* Host Rock Preset + Category & Size Filters */}
        <div className="lg:col-span-5 space-y-2.5">
          <div>
            <div className="text-[10.5px] font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>مرجع الصخر المضيف للخلفية البركانية</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(HOST_PRESETS) as HostRockPresetId[]).map((pid) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => {
                    setHostPreset(pid);
                    setHotRockPhaseGateDeg(HOST_PRESETS[pid].defaultPhaseGateDeg);
                    setBasaltOspPct(pid === 'basalt' ? 96 : pid === 'sedimentary' ? 46 : 86);
                    setScoriaOspPct(pid === 'scoria' ? 96 : pid === 'sedimentary' ? 46 : 88);
                  }}
                  className={`px-2 py-1.5 rounded border text-[10.5px] text-right transition-colors ${
                    hostPreset === pid
                      ? 'bg-amber-500/15 border-amber-400 text-amber-200 font-semibold'
                      : 'bg-[#0C121C] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {HOST_PRESETS[pid].labelAr}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">
                فرز: فلزات أم كتل معدنية
              </label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
                className="w-full bg-[#0C121C] border border-[#24344B] rounded px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-amber-400"
              >
                <option value="all">الكل (فلزات + كتل معدنية)</option>
                <option value="solid_metal_mass">كتل معدنية مصنّعة وموضعية فقط</option>
                <option value="natural_ore">فلزات طبيعية وتمعدن صخري فقط</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">
                نطاق الحجم المستهدف
              </label>
              <select
                value={sizeBand}
                onChange={(e) => setSizeBand(e.target.value as SizeBandFilter)}
                className="w-full bg-[#0C121C] border border-[#24344B] rounded px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-amber-400"
              >
                <option value="all">كل الأحجام (≤ 22 سم فأقل)</option>
                <option value="tiny_5cm">دقيق جداً (≤ 15 سم · عملات/حلي)</option>
                <option value="hand_5_15cm">بحجم كف اليد (5–22 سم)</option>
                <option value="tool_15_22cm">كتل وأواني صغيرة (15–40 سم)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Continuous OSP + DSP Sliders */}
        <div className="lg:col-span-7 space-y-2 border-t lg:border-t-0 lg:border-r border-[#1E2A3C] pt-2.5 lg:pt-0 lg:pr-3">
          <div className="text-[10.5px] font-semibold text-emerald-300 flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>معاملات الإسقاط المتعامد OSP وفصل الإشارات الطيفية (Basalt/Scoria Matrix Filter)</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-300">عزل البازلت الصلب (OSP Basalt)</span>
                <span className="font-mono font-bold text-rose-300 tabular-nums">{basaltOspPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={basaltOspPct}
                onChange={(e) => setBasaltOspPct(Number(e.target.value))}
                className="w-full accent-rose-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-300">عزل حجر الخفان (OSP Scoria)</span>
                <span className="font-mono font-bold text-orange-300 tabular-nums">{scoriaOspPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={scoriaOspPct}
                onChange={(e) => setScoriaOspPct(Number(e.target.value))}
                className="w-full accent-orange-400 cursor-pointer"
              />
            </label>
          </div>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[10px]">
              <span className="text-slate-300">طرح خلفية أكاسيد الحديد (Fe₂O₃ / Fe₃O₄ — SWIR/Ferric)</span>
              <span className="font-mono font-bold text-amber-300 tabular-nums">
                {ironOxideSubPct}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={2}
              value={ironOxideSubPct}
              onChange={(e) => setIronOxideSubPct(Number(e.target.value))}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-300">عتبة التردد المكاني العالي</span>
                <span className="font-mono font-bold text-emerald-300 tabular-nums">
                  {highPassCutoffM.toFixed(1)} م
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={8.0}
                step={0.1}
                value={highPassCutoffM}
                onChange={(e) => setHighPassCutoffM(Number(e.target.value))}
                className="w-full accent-emerald-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-300">بوابة طور الصخور الساخنة</span>
                <span className="font-mono font-bold text-sky-300 tabular-nums">
                  {hotRockPhaseGateDeg}°
                </span>
              </div>
              <input
                type="range"
                min={70}
                max={90}
                step={1}
                value={hotRockPhaseGateDeg}
                onChange={(e) => setHotRockPhaseGateDeg(Number(e.target.value))}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Dual-Trace Spectral Deconvolution Oscilloscope */}
      <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <span className="font-semibold text-slate-200">
            منحنى العزل الطيفي المباشر (الإشارة الخام للبازلت/الخفان مقابل القمم المعزولة للقطع الصغيرة)
          </span>
          <div className="flex flex-wrap items-center gap-3 text-[10px]">
            <span className="inline-flex items-center gap-1 text-rose-300">
              <span className="w-2.5 h-0.5 bg-rose-400 inline-block" />
              إشارة خام مركّبة
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <span className="w-2.5 h-0.5 border-b border-dashed border-amber-400 inline-block" />
              خلفية البازلت/الخفان المطروحة
            </span>
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <span className="w-2.5 h-0.5 bg-emerald-400 inline-block" />
              المتبقي المعزول (معادن موضعية)
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-44 bg-[#06090F] border border-[#172130] rounded"
          role="img"
          aria-label="منحنى مصفاة العزل الطيفي"
        >
          {/* Horizontal grid lines */}
          {[20, 40, 60, 80].map((v) => {
            const y = padT + plotH - (v / 100) * plotH;
            return (
              <g key={v}>
                <line
                  x1={padL}
                  y1={y}
                  x2={svgW - padR}
                  y2={y}
                  stroke="#182233"
                  strokeWidth="1"
                />
                <text
                  x={padL - 5}
                  y={y + 3}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  {v}%
                </text>
              </g>
            );
          })}

          {/* Detection threshold line */}
          <line
            x1={padL}
            y1={thresholdY}
            x2={svgW - padR}
            y2={thresholdY}
            stroke="#38BDF8"
            strokeWidth="1"
            strokeDasharray="4 3"
            opacity="0.7"
          />
          <text
            x={svgW - padR - 4}
            y={thresholdY - 4}
            textAnchor="end"
            fill="#38BDF8"
            fontSize="9"
            fontFamily="monospace"
          >
            عتبة العزل ({Math.max(26, dspResult.effectiveNoiseFloorPct + 8)}%)
          </text>

          {/* Raw composite trace */}
          <polyline
            fill="none"
            stroke="#FB7185"
            strokeWidth="1.4"
            opacity="0.65"
            points={toPoints(dspResult.rawTrace)}
          />

          {/* Estimated volcanic background envelope */}
          <polyline
            fill="none"
            stroke="#F59E0B"
            strokeWidth="1.3"
            strokeDasharray="4 3"
            opacity="0.8"
            points={toPoints(dspResult.backgroundTrace)}
          />

          {/* Isolated micro-metal residual trace */}
          <polyline
            fill="none"
            stroke="#34D399"
            strokeWidth="2.1"
            points={toPoints(dspResult.isolatedTrace)}
          />

          {/* Zone peak markers */}
          {dspResult.evaluatedZones.map((ez, idx) => {
            const x = padL + (ez.peakIndex / 95) * plotW;
            const yVal = dspResult.isolatedTrace[ez.peakIndex] ?? 20;
            const y = padT + plotH - (yVal / 100) * plotH;
            const color =
              ez.metalCategory === 'solid_metal_mass'
                ? '#FACC15'
                : ez.metalCategory === 'natural_ore'
                  ? '#10B981'
                  : '#38BDF8';
            return (
              <g key={ez.zone.id}>
                <line
                  x1={x}
                  y1={y}
                  x2={x}
                  y2={padT + plotH}
                  stroke={color}
                  strokeWidth="1"
                  strokeDasharray="2 2"
                  opacity="0.55"
                />
                <circle
                  cx={x}
                  cy={y}
                  r={ez.passesIsolation ? 4.5 : 3}
                  fill={color}
                  stroke="#080C12"
                  strokeWidth="1.5"
                />
                <text
                  x={x}
                  y={Math.max(12, y - 7)}
                  textAnchor="middle"
                  fill={color}
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="monospace"
                >
                  #{idx + 1}
                </text>
              </g>
            );
          })}

          <text
            x={padL + plotW / 2}
            y={svgH - 6}
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="9.5"
          >
            المقطع المكاني / الطيفي عبر نطاق الفحص (SWIR-Ferric + High-Pass Spatial Residual)
          </text>
        </svg>
      </div>

      {/* Filtered Zones Grid with Ore vs Metal Mass Split + Realistic Shape Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-slate-300">
          <span className="font-semibold">
            نتائج البؤر بعد مصفاة العزل وتصنيف (فلزات طبيعية أم كتل معدنية) ({dspResult.visibleZones.length})
          </span>
          <span className="text-[10px] text-slate-400">
            اختر الشكل الحقيقي المتوقع لكل بؤرة ثم أسقطها مباشرة على الخريطة
          </span>
        </div>

        {dspResult.visibleZones.length === 0 ? (
          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-4 text-center text-xs text-slate-400">
            لا توجد بؤر مطابقة لمرشّح التصنيف أو الحجم المختار حالياً — عدّل الفلاتر أعلاه لعرض كافة البؤر.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {dspResult.visibleZones.map((ez, idx) => {
              const catMeta = categoryBadgeMeta(ez.metalCategory);
              const shapeColor =
                ez.metalCategory === 'natural_ore' ? '#10B981' : '#FACC15';
              const miniSvg = buildMiniShapeSvg(ez.activeShape, shapeColor);
              return (
                <div
                  key={ez.zone.id}
                  className="bg-[#080C12] border border-[#1E2A3C] hover:border-[#2E4260] rounded p-3 space-y-2.5 transition-colors"
                >
                  {/* Top Title & Filter Verdict */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-slate-100">
                        #{idx + 1} · {ez.zone.label}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-400 tabular-nums" dir="ltr">
                        {ez.zone.lat.toFixed(6)}, {ez.zone.lng.toFixed(6)} · عمق ~{ez.zone.approxDepthM} م
                      </div>
                    </div>
                    <div
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${
                        ez.passesIsolation
                          ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                          : 'bg-slate-800/80 border-slate-700 text-slate-400'
                      }`}
                    >
                      {ez.passesIsolation ? 'اجتاز مصفاة العزل' : 'أقرب لتشوه صخري'}
                    </div>
                  </div>

                  {/* Ore vs Solid Metal Mass Discrimination Bar */}
                  <div className={`rounded border p-2 space-y-1.5 ${catMeta.bgClass} ${catMeta.borderClass}`}>
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className={`font-bold ${catMeta.textClass}`}>
                        {catMeta.labelAr}
                      </span>
                      <span className="font-mono text-slate-200 tabular-nums text-[10px]">
                        فلزات طبيعية {ez.oreProbabilityPct}% · كتلة معدنية {ez.metalMassProbabilityPct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#152033] rounded-sm overflow-hidden flex">
                      <div
                        className="bg-emerald-500 h-full"
                        style={{ width: `${ez.oreProbabilityPct}%` }}
                      />
                      <div
                        className="bg-amber-400 h-full"
                        style={{ width: `${ez.metalMassProbabilityPct}%` }}
                      />
                    </div>
                    {ez.zone.oreVsMassDiagnosticAr && (
                      <p className="text-[10.5px] text-slate-300 leading-relaxed">
                        {ez.zone.oreVsMassDiagnosticAr}
                      </p>
                    )}
                  </div>

                  {/* Post-Filter Metrics Row (OSP Residual + SAM Angles + Drude/Fe3+ Physics) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums">
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-slate-400 font-sans">المتبقي المعزول</div>
                      <div className="text-emerald-300 font-bold">{ez.filteredResidualPct}%</div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-slate-400 font-sans">زاوية SAM (خام/مصنّع)</div>
                      <div className="text-amber-300 font-bold" dir="ltr">
                        {ez.samRawOreDeg}° / {ez.samManufacturedDeg}°
                      </div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-slate-400 font-sans">Drude / Fe³⁺</div>
                      <div className="text-sky-300 font-bold" dir="ltr">
                        {ez.drudeContinuumPct}% · {ez.ferricDipPct}%
                      </div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2 py-1">
                      <div className="text-slate-400 font-sans">تشوه الصخر المتبقي</div>
                      <div className="text-rose-300 font-bold">{ez.postFilterClutterPct}%</div>
                    </div>
                  </div>

                  {/* Realistic / Expected Shape Formation Selector + Live SVG Preview */}
                  <div className="bg-[#0C121C] border border-[#1E2A3C] rounded p-2 flex items-center gap-2.5">
                    <div
                      className="shrink-0 bg-[#06090F] border border-[#223044] rounded p-1.5"
                      dangerouslySetInnerHTML={{ __html: miniSvg }}
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <label className="block text-[10px] text-slate-400">
                        تشكيل الشكل الحقيقي أو المتوقع للهدف:
                      </label>
                      <select
                        value={ez.activeShape}
                        onChange={(e) =>
                          setZoneShapeOverrides((prev) => ({
                            ...prev,
                            [ez.zone.id]: e.target.value as SubsurfaceShapeKind,
                          }))
                        }
                        className="w-full bg-[#080C12] border border-[#24344B] focus:border-amber-400 rounded px-2 py-1 text-[10.5px] text-slate-100 focus:outline-none"
                      >
                        {REALISTIC_METAL_SHAPE_OPTIONS.map((opt) => (
                          <option key={opt.kind} value={opt.kind}>
                            [{opt.groupAr}] {opt.labelAr}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Field Calibration & Actions */}
                  <div className="text-[10.5px] text-slate-400 leading-relaxed">
                    <span className="text-slate-300 font-semibold">عزل الصخور الساخنة: </span>
                    {ez.zone.hotRockRejectionRuleAr || ez.zone.recommendedDetectorMode}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onFocusZone(ez.zone.lat, ez.zone.lng)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-[#0F1622] hover:bg-[#172235] border border-[#24344B] text-[11px] text-slate-200 transition-colors"
                    >
                      <Crosshair className="w-3.5 h-3.5 text-sky-400" />
                      <span>تركيز على الخريطة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onProjectZone(ez.zone, ez.activeShape)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-rose-500/15 hover:bg-rose-500 text-rose-200 hover:text-slate-950 border border-rose-500/50 text-[11px] font-semibold transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>إسقاط بالشكل المتوقع 2D</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
