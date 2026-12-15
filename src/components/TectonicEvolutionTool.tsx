import { ownerFetch } from '../firebase';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertCircle,
  Clock,
  Compass,
  Layers,
  Loader2,
  Mountain,
  Navigation,
  Pause,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { parseCoordinatePair, parseSingleCoordinate } from '../utils/coords';
import type {
  GeoCoordinates,
  GeologicalEraId,
  GeologicalEraSpec,
  TectonicEvolutionSiteData,
  TectonicFaultStyle,
} from '../types/geo';

interface TectonicEvolutionToolProps {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  onSelectCoordinates: (coords: GeoCoordinates) => void;
  onOpenInsar?: () => void;
}

interface ComputedEraLayer {
  era: GeologicalEraSpec;
  isDepositedAtCurrentTime: boolean;
  fractionDeposited: number;
  initialThicknessM: number;
  compactedThicknessM: number;
  erodedThicknessM: number;
  netThicknessM: number;
  compactionLossPct: number;
  depthTopM: number;
  depthBottomM: number;
  midBurialKm: number;
  presentPorosityPct: number;
}

const FAULT_STYLE_LABELS: Record<TectonicFaultStyle, string> = {
  transform: 'فالق تحويلي (إزاحة جانبية ورفع)',
  normal: 'فالق عادي (شدّ وتباعد قاري)',
  thrust: 'فالق دسر/عكسي (تصادم وانضغاط)',
  stable: 'رصيف مستقر (طيّات خفيفة)',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function TectonicEvolutionTool({
  coordinates,
  radiusMeters,
  onSelectCoordinates,
  onOpenInsar,
}: TectonicEvolutionToolProps) {
  const [latInput, setLatInput] = useState(String(coordinates.lat));
  const [lngInput, setLngInput] = useState(String(coordinates.lng));
  const [localError, setLocalError] = useState<string | null>(null);

  const [siteData, setSiteData] = useState<TectonicEvolutionSiteData | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Interactive geological & tectonic calculator parameters
  const [selectedEraId, setSelectedEraId] = useState<GeologicalEraId>('quaternary');
  const [currentMa, setCurrentMa] = useState<number>(0); // 0 = Present Day, up to 260 Ma
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const [upliftMmYr, setUpliftMmYr] = useState<number>(0.4);
  const [sedMultiplier, setSedMultiplier] = useState<number>(1.1);
  const [erosionMmKyr, setErosionMmKyr] = useState<number>(25);
  const [strainPct, setStrainPct] = useState<number>(48);
  const [faultStyle, setFaultStyle] = useState<TectonicFaultStyle>('transform');
  const [applyCompaction, setApplyCompaction] = useState<boolean>(true);

  useEffect(() => {
    setLatInput(String(coordinates.lat));
    setLngInput(String(coordinates.lng));
  }, [coordinates.lat, coordinates.lng]);

  const loadTectonicData = async (coords: GeoCoordinates) => {
    setLoading(true);
    setFetchError(null);
    setIsPlaying(false);
    try {
      const res = await ownerFetch('/api/tectonic-evolution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: coords.lat,
          lng: coords.lng,
          radiusMeters,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'تعذر تحميل بيانات التطور الجيولوجي التكتوني.');
      }
      const data = json as TectonicEvolutionSiteData;
      setSiteData(data);
      // Calibrate interactive sliders to site's actual tectonic province defaults
      setUpliftMmYr(data.tectonicContext.defaultUpliftMmYr);
      setSedMultiplier(data.tectonicContext.defaultSedRateMultiplier);
      setErosionMmKyr(data.tectonicContext.defaultErosionMmKyr);
      setStrainPct(data.tectonicContext.defaultStrainPct);
      setFaultStyle(data.tectonicContext.faultStyle);
      setSelectedEraId(data.tectonicContext.dominantSurfaceEraId);
      setCurrentMa(0);
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : 'تعذر الاتصال بخدمة حساب التطور التكتوني.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTectonicData(coordinates);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinates.lat, coordinates.lng]);

  // Smooth geological time-travel animation (252 Ma -> 0 Ma)
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentMa((prev) => {
        if (prev <= 0.5) {
          setIsPlaying(false);
          return 0;
        }
        const step = prev > 120 ? 3.5 : prev > 30 ? 2.0 : 0.8;
        return Number(Math.max(0, prev - step).toFixed(1));
      });
    }, 85);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const handleResetDefaults = () => {
    if (!siteData) return;
    setUpliftMmYr(siteData.tectonicContext.defaultUpliftMmYr);
    setSedMultiplier(siteData.tectonicContext.defaultSedRateMultiplier);
    setErosionMmKyr(siteData.tectonicContext.defaultErosionMmKyr);
    setStrainPct(siteData.tectonicContext.defaultStrainPct);
    setFaultStyle(siteData.tectonicContext.faultStyle);
    setApplyCompaction(true);
    setCurrentMa(0);
    setIsPlaying(false);
  };

  const handleSelectEra = (era: GeologicalEraSpec) => {
    setSelectedEraId(era.id);
    setIsPlaying(false);
    setCurrentMa(era.endMa);
  };

  const handleCoordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const pair = parseCoordinatePair(latInput) ?? parseCoordinatePair(lngInput);
    if (pair) {
      onSelectCoordinates(pair);
      return;
    }
    const lat = parseSingleCoordinate(latInput, 'lat');
    const lng = parseSingleCoordinate(lngInput, 'lng');
    if (lat === null || lng === null) {
      setLocalError('يرجى إدخال إحداثيات صالحة (خط العرض بين -85 و 85، وخط الطول بين -180 و 180).');
      return;
    }
    onSelectCoordinates({ lat, lng });
  };

  // Core Physics Calculation: Cumulative Sedimentary Deposition, Athy's Law Compaction, Erosion & Tectonic Evolution
  const computedModel = useMemo(() => {
    if (!siteData) return null;

    // Eras in siteData are ordered youngest (index 0: Quaternary) -> oldest (index 6: Paleozoic)
    const erasYoungestFirst = siteData.eras;
    const activeEraAtTime =
      erasYoungestFirst.find((e) => currentMa >= e.endMa && currentMa <= e.startMa) ??
      erasYoungestFirst[erasYoungestFirst.length - 1];

    // Step 1: Compute initial deposited thickness up to currentMa for each era
    const rawDeposited = erasYoungestFirst.map((era) => {
      if (currentMa >= era.startMa) {
        return { era, isDeposited: false, fraction: 0, initialM: 0 };
      }
      const elapsedMyr = Math.min(era.durationMyr, era.startMa - currentMa);
      const fraction = clamp(elapsedMyr / Math.max(0.01, era.durationMyr), 0, 1);
      // Scale deposition rate by user sediment multiplier & slight tectonic subsidence bonus if uplift < 0
      const subsidenceBonus = upliftMmYr < 0 ? 1 + Math.min(0.45, Math.abs(upliftMmYr) * 0.35) : 1;
      const initialM = Number(
        (era.baseSedRateMPerMyr * elapsedMyr * sedMultiplier * subsidenceBonus).toFixed(1)
      );
      return { era, isDeposited: true, fraction, initialM };
    });

    // Step 2: Top-down burial depth & Athy's Law exponential compaction + surface erosion stripping
    // Erosion acts predominantly on the topmost exposed strata during Neogene/Quaternary continental uplift (when currentMa < 25)
    const continentalErosionMyr = currentMa < 25 ? (25 - currentMa) * 0.22 : 0;
    const upliftErosionFactor = upliftMmYr > 0 ? 1 + upliftMmYr * 0.65 : 0.35;
    let remainingErosionM = Number(
      (erosionMmKyr * continentalErosionMyr * upliftErosionFactor).toFixed(1)
    );

    let runningDepthM = 0;
    const layers: ComputedEraLayer[] = rawDeposited.map((item) => {
      if (!item.isDeposited || item.initialM <= 0) {
        return {
          era: item.era,
          isDepositedAtCurrentTime: false,
          fractionDeposited: 0,
          initialThicknessM: 0,
          compactedThicknessM: 0,
          erodedThicknessM: 0,
          netThicknessM: 0,
          compactionLossPct: 0,
          depthTopM: 0,
          depthBottomM: 0,
          midBurialKm: 0,
          presentPorosityPct: item.era.initialPorosityPct,
        };
      }

      const midBurialKm = (runningDepthM + item.initialM * 0.5) / 1000;
      const phi0 = item.era.initialPorosityPct / 100;
      const phiZ = applyCompaction
        ? phi0 * Math.exp(-item.era.compactionCoeffPerKm * midBurialKm)
        : phi0;
      // Conservation of solid grain volume: H_compacted = H_initial * (1 - phi0) / (1 - phiZ)
      const compactionRatio = applyCompaction ? (1 - phi0) / Math.max(0.2, 1 - phiZ) : 1.0;
      const compactedM = Number((item.initialM * compactionRatio).toFixed(1));
      const compactionLossPct = Number(clamp((1 - compactionRatio) * 100, 0, 45).toFixed(1));

      // Apply erosion from top downward (never strip more than 82% of an active layer unless huge erosion)
      const maxStrippable = Number((compactedM * 0.85).toFixed(1));
      const erodedM = Number(Math.min(remainingErosionM, maxStrippable).toFixed(1));
      remainingErosionM = Math.max(0, Number((remainingErosionM - erodedM).toFixed(1)));

      const netM = Number(Math.max(0, compactedM - erodedM).toFixed(1));
      const depthTopM = Number(runningDepthM.toFixed(1));
      const depthBottomM = Number((runningDepthM + netM).toFixed(1));
      runningDepthM = depthBottomM;

      return {
        era: item.era,
        isDepositedAtCurrentTime: true,
        fractionDeposited: item.fraction,
        initialThicknessM: item.initialM,
        compactedThicknessM: compactedM,
        erodedThicknessM: erodedM,
        netThicknessM: netM,
        compactionLossPct,
        depthTopM,
        depthBottomM,
        midBurialKm: Number(midBurialKm.toFixed(2)),
        presentPorosityPct: Number((phiZ * 100).toFixed(1)),
      };
    });

    const totalInitialM = Number(
      layers.reduce((s, l) => s + l.initialThicknessM, 0).toFixed(1)
    );
    const totalNetM = Number(layers.reduce((s, l) => s + l.netThicknessM, 0).toFixed(1));
    const totalErodedM = Number(layers.reduce((s, l) => s + l.erodedThicknessM, 0).toFixed(1));
    const totalCompactionSavedM = Number(
      Math.max(0, totalInitialM - totalNetM - totalErodedM).toFixed(1)
    );

    // Tectonic displacement & paleoelevation anchored to real present DEM elevation
    const presentElevM = siteData.dem.centerElevation;
    // Most recent alpine/rift tectonic pulse occurred over the last ~23 Ma (Neogene-Quaternary)
    const activePulseMyr = Math.max(0, 23 - Math.min(23, currentMa));
    const cumulativeUpliftSince23MaM = Number((upliftMmYr * activePulseMyr * 1000 * 0.08).toFixed(1)); // realistic regional isostatic net elevation change
    const maxPulseUpliftM = Number((upliftMmYr * 23 * 1000 * 0.08).toFixed(1));

    // Paleoelevation at currentMa: smoothly approaches real DEM elevation at currentMa = 0
    const seaTransgressionDip = activeEraAtTime.seaLevelOffsetM > 60 ? -activeEraAtTime.seaLevelOffsetM * 1.15 : 0;
    const progressToPresent = clamp(1 - currentMa / 252, 0, 1);
    const paleoElevationM =
      currentMa === 0
        ? presentElevM
        : Number(
            (
              presentElevM -
              (maxPulseUpliftM - cumulativeUpliftSince23MaM) +
              seaTransgressionDip * (1 - progressToPresent * 0.65)
            ).toFixed(1)
          );

    const paleoSeaLevelM = activeEraAtTime.seaLevelOffsetM;
    const isSubmergedUnderSea = paleoElevationM < paleoSeaLevelM;
    const waterDepthM = isSubmergedUnderSea
      ? Number((paleoSeaLevelM - paleoElevationM).toFixed(1))
      : 0;

    // Effective strain builds up progressively after Late Cretaceous (~80 Ma -> 0 Ma)
    const tectonicProgress = currentMa > 90 ? 0.15 : clamp(0.15 + ((90 - currentMa) / 90) * 0.85, 0.15, 1.0);
    const effectiveStrainPct = Math.round(strainPct * tectonicProgress);
    const faultThrowM =
      faultStyle === 'stable'
        ? Math.round(effectiveStrainPct * 0.25)
        : Math.round(effectiveStrainPct * 1.65);

    // Build Geohistory time series across the 7 eras (oldest -> youngest) for Recharts
    const erasOldestFirst = [...erasYoungestFirst].reverse();
    let cumThickness = 0;
    const geohistorySeries = erasOldestFirst.map((era) => {
      const layer = layers.find((l) => l.era.id === era.id);
      const eraNet = layer && layer.netThicknessM > 0
        ? layer.netThicknessM
        : Number((era.baseSedRateMPerMyr * era.durationMyr * sedMultiplier * 0.85).toFixed(1));
      cumThickness = Number((cumThickness + eraNet).toFixed(1));

      const eraProg = clamp(1 - era.endMa / 252, 0, 1);
      const eraElev =
        era.endMa === 0
          ? presentElevM
          : Number(
              (
                presentElevM * eraProg -
                (era.seaLevelOffsetM > 60 ? era.seaLevelOffsetM * 0.9 : -35) * (1 - eraProg * 0.5)
              ).toFixed(0)
            );

      return {
        eraName: era.nameAr.replace('العصر ', '').replace('عصر ', '').replace('حقبة ', ''),
        maLabel: `${era.endMa} Ma`,
        cumulativeThicknessM: cumThickness,
        paleoElevationM: eraElev,
        seaLevelM: era.seaLevelOffsetM,
        initialM: layer?.initialThicknessM || Number((era.baseSedRateMPerMyr * era.durationMyr * sedMultiplier).toFixed(1)),
        compactedM: layer?.compactedThicknessM || eraNet,
        erodedM: layer?.erodedThicknessM || 0,
      };
    });

    return {
      activeEraAtTime,
      layers,
      totalInitialM,
      totalNetM,
      totalErodedM,
      totalCompactionSavedM,
      paleoElevationM,
      paleoSeaLevelM,
      isSubmergedUnderSea,
      waterDepthM,
      effectiveStrainPct,
      faultThrowM,
      geohistorySeries,
    };
  }, [
    siteData,
    currentMa,
    upliftMmYr,
    sedMultiplier,
    erosionMmKyr,
    strainPct,
    faultStyle,
    applyCompaction,
  ]);

  const focusedLayer = useMemo(() => {
    if (!computedModel) return null;
    return (
      computedModel.layers.find((l) => l.era.id === selectedEraId) ??
      computedModel.layers.find((l) => l.isDepositedAtCurrentTime) ??
      computedModel.layers[0]
    );
  }, [computedModel, selectedEraId]);

  // SVG Cross-Section Geometry Generator
  const svgCrossSection = useMemo(() => {
    if (!computedModel) return null;

    const W = 760;
    const H = 360;
    const activeLayers = computedModel.layers.filter((l) => l.isDepositedAtCurrentTime && l.netThicknessM > 0);
    const totalVisibleM = Math.max(50, computedModel.totalNetM);

    // Fault geometry (diagonal plane across x=390)
    const faultTopX = faultStyle === 'thrust' ? 430 : faultStyle === 'normal' ? 350 : 390;
    const faultBotX = faultStyle === 'thrust' ? 320 : faultStyle === 'normal' ? 455 : 375;

    // Vertical fault offset (pixels) on right side vs left side
    const maxOffsetPx = faultStyle === 'stable' ? 4 : (computedModel.effectiveStrainPct / 100) * 44;
    const rightBlockOffsetPx =
      faultStyle === 'thrust'
        ? -maxOffsetPx // hanging wall pushed UP
        : faultStyle === 'normal'
          ? maxOffsetPx // hanging wall dropped DOWN
          : -maxOffsetPx * 0.55; // transpressional uplift along transform fault

    // Folding amplitude (pixels)
    const foldAmpPx = (computedModel.effectiveStrainPct / 100) * (faultStyle === 'thrust' ? 24 : 14);
    const baseTopY = computedModel.isSubmergedUnderSea ? 102 : 66;
    const usableDepthPx = H - baseTopY - 46; // leave room for crystalline basement

    const faultXAtY = (y: number) => {
      const t = clamp((y - baseTopY) / Math.max(1, H - baseTopY), 0, 1);
      return faultTopX + (faultBotX - faultTopX) * t;
    };

    const yCurve = (x: number, depthM: number, side: 'left' | 'right') => {
      const normDepth = depthM / totalVisibleM;
      const baseY = baseTopY + normDepth * usableDepthPx;
      const foldWave =
        Math.sin((x / W) * Math.PI * 2.4 + 0.5) * foldAmpPx * (0.65 + normDepth * 0.55);
      const offset = side === 'right' ? rightBlockOffsetPx : 0;
      return clamp(baseY + foldWave + offset, 26, H - 16);
    };

    // Build left-block and right-block SVG polygon paths for each deposited stratum
    const buildBlockPaths = (side: 'left' | 'right') => {
      return activeLayers.map((layer) => {
        const steps = 14;
        const topPts: string[] = [];
        const botPts: string[] = [];

        const topYRef = baseTopY + (layer.depthTopM / totalVisibleM) * usableDepthPx;
        const botYRef = baseTopY + (layer.depthBottomM / totalVisibleM) * usableDepthPx;
        const fxTop = faultXAtY(topYRef);
        const fxBot = faultXAtY(botYRef);

        const xStartTop = side === 'left' ? 0 : fxTop;
        const xEndTop = side === 'left' ? fxTop : W;
        const xStartBot = side === 'left' ? 0 : fxBot;
        const xEndBot = side === 'left' ? fxBot : W;

        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = xStartTop + (xEndTop - xStartTop) * t;
          const y = yCurve(x, layer.depthTopM, side);
          topPts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }
        for (let i = steps; i >= 0; i--) {
          const t = i / steps;
          const x = xStartBot + (xEndBot - xStartBot) * t;
          const y = yCurve(x, layer.depthBottomM, side);
          botPts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }

        const labelX = side === 'left' ? (xStartTop + xEndTop) * 0.45 : (xStartTop + xEndTop) * 0.55;
        const labelY =
          (yCurve(labelX, layer.depthTopM, side) + yCurve(labelX, layer.depthBottomM, side)) * 0.5;
        const pixelThickness = Math.abs(
          yCurve(labelX, layer.depthBottomM, side) - yCurve(labelX, layer.depthTopM, side)
        );

        return {
          layer,
          d: `M ${topPts.join(' L ')} L ${botPts.join(' L ')} Z`,
          labelX,
          labelY,
          pixelThickness,
        };
      });
    };

    const leftPolys = buildBlockPaths('left');
    const rightPolys = buildBlockPaths('right');

    // Sea-level surface Y coordinate when submerged
    const seaSurfaceY = computedModel.isSubmergedUnderSea ? 36 : -10;

    return {
      W,
      H,
      baseTopY,
      faultTopX,
      faultBotX,
      seaSurfaceY,
      leftPolys,
      rightPolys,
    };
  }, [computedModel, faultStyle]);

  return (
    <div className="max-w-7xl mx-auto px-6 py-7 space-y-8">
      {/* Header & Inline Coordinates Jump */}
      <section className="border-b border-[#223044] pb-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
              <span>{siteData?.tectonicContext.plateNameAr || 'النمذجة التكتونية الإقليمية'}</span>
              {siteData?.locationName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-400">{siteData.locationName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-300 tabular-nums" dir="ltr">
                {coordinates.lat.toFixed(5)}°, {coordinates.lng.toFixed(5)}°
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-100 tracking-tight">
              حاسبة التطور الجيولوجي التكتوني والطبقات الرسوبية التراكمية
            </h1>
            <p className="text-xs md:text-sm text-slate-400 max-w-3xl leading-relaxed">
              محاكاة وحساب تراكم الطبقات الرسوبية عبر العصور الجيولوجية (مقياس الزمن الجيولوجي ICS)
              مع احتساب الانضغاط الطبقي (قانون أثي Athy&apos;s Law)، التعرية السطحية، الطيّات والفوالق
              التكتونية معايرةً بالمنسوب الحقيقي للموقع.
            </p>
            {onOpenInsar && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onOpenInsar}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#111D2E] hover:bg-[#192A42] text-sky-300 border border-sky-500/40 rounded transition-colors"
                >
                  <Radar className="w-3.5 h-3.5 text-sky-400" />
                  <span>فتح أداة قياس التداخل الراداري InSAR للتشوهات الحديثة بالمليمتر</span>
                </button>
              </div>
            )}
          </div>

          <form
            onSubmit={handleCoordSubmit}
            className="flex flex-wrap items-end gap-2 bg-[#0F1622] border border-[#223044] rounded-md p-3"
          >
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400">خط العرض</label>
              <input
                type="text"
                dir="ltr"
                value={latInput}
                onChange={(e) => {
                  const p = parseCoordinatePair(e.target.value);
                  if (p) onSelectCoordinates(p);
                  else setLatInput(e.target.value);
                }}
                className="w-28 bg-[#080C12] border border-[#223044] focus:border-amber-500 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400">خط الطول</label>
              <input
                type="text"
                dir="ltr"
                value={lngInput}
                onChange={(e) => {
                  const p = parseCoordinatePair(e.target.value);
                  if (p) onSelectCoordinates(p);
                  else setLngInput(e.target.value);
                }}
                className="w-28 bg-[#080C12] border border-[#223044] focus:border-amber-500 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Navigation className="w-3.5 h-3.5" />
              )}
              <span>حساب للموقع</span>
            </button>
          </form>
        </div>

        {(localError || fetchError) && (
          <div className="bg-rose-950/60 border border-rose-500/40 rounded-md px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{localError || fetchError}</span>
            </div>
            <button
              type="button"
              onClick={() => loadTectonicData(coordinates)}
              className="inline-flex items-center gap-1 underline shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        )}

        {/* Regional Tectonic Plate Context Strip */}
        {siteData && (
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-amber-300 flex items-center gap-2">
                <Compass className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{siteData.tectonicContext.structuralZoneAr}</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-w-4xl">
                {siteData.tectonicContext.summaryAr}
              </p>
            </div>
            <div className="text-xs text-slate-400 shrink-0 space-y-1 border-t md:border-t-0 md:border-r border-[#1E2A3C] pt-2 md:pt-0 md:pr-4">
              <div>
                النظام التكتوني:{' '}
                <strong className="text-slate-200">{siteData.tectonicContext.regimeLabelAr}</strong>
              </div>
              <div>
                منسوب السطح الحالي (DEM):{' '}
                <strong className="font-mono text-sky-300 tabular-nums">
                  +{siteData.dem.centerElevation} م
                </strong>{' '}
                · متوسط الانحدار{' '}
                <strong className="font-mono text-slate-200 tabular-nums">
                  {siteData.dem.averageSlopeDeg}°
                </strong>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Interactive Geological Era Selector & Time-Travel Scrubber */}
      {siteData && computedModel && (
        <section className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400" />
                <span>اختيار العصر الجيولوجي ومحاكاة التطور عبر ملايين السنين (ICS)</span>
              </h2>
              <p className="text-xs text-slate-400">
                اختر عصراً جيولوجياً أو حرّك شريط الزمن لمتابعة تراكم الطبقات الرسوبية وطغيان البحار
                والحركات التكتونية حتى الحاضر.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (currentMa <= 0.5) setCurrentMa(250);
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'إيقاف المحاكاة' : 'تشغيل التطور الزمني'}</span>
              </button>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#162032] hover:bg-[#1E2E47] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>معايرة الموقع</span>
              </button>
            </div>
          </div>

          {/* Clickable ICS Geological Era Ribbon */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {siteData.eras.map((era) => {
              const isSelected = selectedEraId === era.id;
              const isCurrent = computedModel.activeEraAtTime.id === era.id;
              return (
                <button
                  key={era.id}
                  type="button"
                  onClick={() => handleSelectEra(era)}
                  className={`text-right rounded border p-2.5 transition-colors space-y-1 ${
                    isSelected || isCurrent
                      ? 'bg-[#162235] border-amber-400'
                      : 'bg-[#080C12] border-[#1E2A3C] hover:border-[#334866]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-xs shrink-0 border border-black/30"
                      style={{ backgroundColor: era.icsColorHex }}
                    />
                    <span className="text-xs font-bold text-slate-100 truncate">{era.nameAr}</span>
                  </div>
                  <div className="font-mono text-[10px] text-slate-400 tabular-nums" dir="ltr">
                    {era.startMa} – {era.endMa} Ma
                  </div>
                </button>
              );
            })}
          </div>

          {/* Continuous Geological Time Scrubber */}
          <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md px-4 py-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300">
                اللحظة الجيولوجية المحسوبة:{' '}
                <strong className="text-amber-400 font-mono tabular-nums">
                  {currentMa === 0 ? 'الحاضر (0 Ma)' : `قبل ${currentMa} مليون سنة (${currentMa} Ma)`}
                </strong>
              </span>
              <span className="text-slate-400">
                العصر النشط:{' '}
                <strong className="text-slate-100">{computedModel.activeEraAtTime.nameAr}</strong> (
                {computedModel.activeEraAtTime.depositionalEnvAr})
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={252}
              step={0.5}
              value={252 - currentMa}
              onChange={(e) => {
                setIsPlaying(false);
                setCurrentMa(Number((252 - Number(e.target.value)).toFixed(1)));
              }}
              className="w-full accent-amber-500 cursor-pointer"
            />
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums">
              <span>252 Ma (بداية الترياسي)</span>
              <span>145 Ma (بداية الطباشيري)</span>
              <span>66 Ma (بداية الباليوجين)</span>
              <span>23 Ma (النيوجين)</span>
              <span>0 Ma (اليوم)</span>
            </div>
          </div>
        </section>
      )}

      {/* Key Quantitative Outputs Strip */}
      {computedModel && (
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">السمك الرسوبي التراكمي الصافي</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-amber-400 tabular-nums">
                {computedModel.totalNetM}
              </span>
              <span className="text-[11px] font-mono text-slate-400">متر</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              الأصلي: {computedModel.totalInitialM} م
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">فقد السماكة بالانضغاط (Athy)</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-sky-300 tabular-nums">
                -{computedModel.totalCompactionSavedM}
              </span>
              <span className="text-[11px] font-mono text-slate-400">متر</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {applyCompaction ? 'انضغاط مسامي مفعّل' : 'بدون انضغاط'}
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">السمك المُزال بالتعرية</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-rose-400 tabular-nums">
                -{computedModel.totalErodedM}
              </span>
              <span className="text-[11px] font-mono text-slate-400">متر</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              معدل {erosionMmKyr} مم/ألف سنة
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">المنسوب الجيولوجي للموقع</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-slate-100 tabular-nums" dir="ltr">
                {computedModel.paleoElevationM >= 0 ? '+' : ''}
                {computedModel.paleoElevationM}
              </span>
              <span className="text-[11px] font-mono text-slate-400">م</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {computedModel.isSubmergedUnderSea
                ? `مغمور ببحر قديم (${computedModel.waterDepthM}م)`
                : 'مكشوف قارياً فوق البحر'}
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">إزاحة الفالق التكتوني المقدّرة</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-orange-300 tabular-nums">
                {computedModel.faultThrowM}
              </span>
              <span className="text-[11px] font-mono text-slate-400">متر</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              إجهاد فعّال: {computedModel.effectiveStrainPct}%
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">منسوب البحر القديم (التيثس)</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-sky-400 tabular-nums" dir="ltr">
                {computedModel.paleoSeaLevelM >= 0 ? '+' : ''}
                {computedModel.paleoSeaLevelM}
              </span>
              <span className="text-[11px] font-mono text-slate-400">م</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">مقارنة بمستوى اليوم</div>
          </div>
        </section>
      )}

      {/* Main Split Stage: Tectonic Cross-Section Visualization + Interactive Parameter Controls */}
      {computedModel && svgCrossSection && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Animated Tectonic Cross-Section SVG */}
          <div className="lg:col-span-8 bg-[#0F1622] border border-[#223044] rounded-md p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <Mountain className="w-4 h-4 text-amber-400" />
                  <span>المقطع التكتوني والطبقات الرسوبية التراكمية التفاعلي</span>
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  انقر على أي طبقة داخل المقطع لمعاينة تفاصيل عصرها الجيولوجي وسماكتها التراكمية
                </p>
              </div>
              <span className="font-mono text-xs text-amber-300 tabular-nums">
                {FAULT_STYLE_LABELS[faultStyle]}
              </span>
            </div>

            <div className="w-full bg-[#070B11] border border-[#1E2A3C] rounded overflow-hidden">
              <svg
                viewBox={`0 0 ${svgCrossSection.W} ${svgCrossSection.H}`}
                className="w-full h-auto block"
                role="img"
                aria-label="المقطع التكتوني والطبقات الرسوبية التراكمية"
              >
                <defs>
                  {/* Subtle Lithology Patterns */}
                  <pattern id="pat-limestone" width="16" height="10" patternUnits="userSpaceOnUse">
                    <path
                      d="M0 5 H16 M8 0 V5 M0 5 V10 M16 5 V10"
                      stroke="rgba(15,23,42,0.28)"
                      strokeWidth="0.8"
                      fill="none"
                    />
                  </pattern>
                  <pattern id="pat-sandstone" width="10" height="10" patternUnits="userSpaceOnUse">
                    <circle cx="2" cy="3" r="0.8" fill="rgba(15,23,42,0.32)" />
                    <circle cx="7" cy="7" r="0.8" fill="rgba(15,23,42,0.32)" />
                  </pattern>
                  <pattern id="pat-dolomite" width="14" height="10" patternUnits="userSpaceOnUse">
                    <path
                      d="M0 5 H14 M5 0 L3 5 M12 5 L10 10"
                      stroke="rgba(15,23,42,0.28)"
                      strokeWidth="0.8"
                      fill="none"
                    />
                  </pattern>
                  <pattern id="pat-shale" width="14" height="8" patternUnits="userSpaceOnUse">
                    <path
                      d="M1 3 H7 M8 7 H13"
                      stroke="rgba(15,23,42,0.32)"
                      strokeWidth="0.9"
                      fill="none"
                    />
                  </pattern>
                  <pattern id="pat-basement" width="14" height="14" patternUnits="userSpaceOnUse">
                    <path
                      d="M3 3 L7 7 M7 3 L3 7 M10 10 L13 13 M13 10 L10 13"
                      stroke="rgba(148,163,184,0.22)"
                      strokeWidth="0.9"
                    />
                  </pattern>
                </defs>

                {/* Sky / Paleo-Sea Backdrop */}
                <rect x="0" y="0" width={svgCrossSection.W} height={svgCrossSection.H} fill="#09101B" />

                {/* Tethys Paleo-Sea Water Column when submerged */}
                {computedModel.isSubmergedUnderSea && (
                  <g>
                    <rect
                      x="0"
                      y={svgCrossSection.seaSurfaceY}
                      width={svgCrossSection.W}
                      height={svgCrossSection.H - svgCrossSection.seaSurfaceY}
                      fill="rgba(14, 165, 233, 0.24)"
                    />
                    <line
                      x1="0"
                      y1={svgCrossSection.seaSurfaceY}
                      x2={svgCrossSection.W}
                      y2={svgCrossSection.seaSurfaceY}
                      stroke="#38BDF8"
                      strokeWidth="1.5"
                      strokeDasharray="6 4"
                    />
                    <text
                      x="18"
                      y={svgCrossSection.seaSurfaceY - 7}
                      fill="#7DD3FC"
                      fontSize="11"
                      fontFamily="monospace"
                    >
                      منسوب بحر التيثس القديم (+{computedModel.paleoSeaLevelM}m · عمق الماء ~{computedModel.waterDepthM}m)
                    </text>
                  </g>
                )}

                {/* Deep Crystalline Basement (Precambrian) */}
                <rect
                  x="0"
                  y={svgCrossSection.H - 54}
                  width={svgCrossSection.W}
                  height="54"
                  fill="#1E293B"
                />
                <rect
                  x="0"
                  y={svgCrossSection.H - 54}
                  width={svgCrossSection.W}
                  height="54"
                  fill="url(#pat-basement)"
                />
                <text
                  x={svgCrossSection.W / 2}
                  y={svgCrossSection.H - 14}
                  textAnchor="middle"
                  fill="#94A3B8"
                  fontSize="11"
                >
                  صخر الأساس البلوري (ما قبل الكامبري &gt; 541 مليون سنة)
                </text>

                {/* Left Tectonic Block Strata */}
                {svgCrossSection.leftPolys.map(({ layer, d, labelX, labelY, pixelThickness }) => {
                  const isSel = selectedEraId === layer.era.id;
                  const pat =
                    layer.era.lithologyPattern === 'limestone'
                      ? 'url(#pat-limestone)'
                      : layer.era.lithologyPattern === 'dolomite'
                        ? 'url(#pat-dolomite)'
                        : layer.era.lithologyPattern === 'shale' || layer.era.lithologyPattern === 'marl'
                          ? 'url(#pat-shale)'
                          : 'url(#pat-sandstone)';
                  return (
                    <g
                      key={`L-${layer.era.id}`}
                      onClick={() => setSelectedEraId(layer.era.id)}
                      className="cursor-pointer"
                    >
                      <path
                        d={d}
                        fill={layer.era.icsColorHex}
                        fillOpacity={isSel ? 0.95 : 0.78}
                        stroke={isSel ? '#FFFFFF' : '#0F172A'}
                        strokeWidth={isSel ? 2 : 1}
                      />
                      <path d={d} fill={pat} pointerEvents="none" />
                      {pixelThickness >= 18 && (
                        <text
                          x={labelX}
                          y={labelY + 4}
                          textAnchor="middle"
                          fill="#090D16"
                          fontSize="11"
                          fontWeight="700"
                          pointerEvents="none"
                        >
                          {layer.era.nameAr} ({layer.netThicknessM} م)
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Right Tectonic Block Strata (Offset Across Active Fault Plane) */}
                {svgCrossSection.rightPolys.map(({ layer, d, labelX, labelY, pixelThickness }) => {
                  const isSel = selectedEraId === layer.era.id;
                  const pat =
                    layer.era.lithologyPattern === 'limestone'
                      ? 'url(#pat-limestone)'
                      : layer.era.lithologyPattern === 'dolomite'
                        ? 'url(#pat-dolomite)'
                        : layer.era.lithologyPattern === 'shale' || layer.era.lithologyPattern === 'marl'
                          ? 'url(#pat-shale)'
                          : 'url(#pat-sandstone)';
                  return (
                    <g
                      key={`R-${layer.era.id}`}
                      onClick={() => setSelectedEraId(layer.era.id)}
                      className="cursor-pointer"
                    >
                      <path
                        d={d}
                        fill={layer.era.icsColorHex}
                        fillOpacity={isSel ? 0.95 : 0.78}
                        stroke={isSel ? '#FFFFFF' : '#0F172A'}
                        strokeWidth={isSel ? 2 : 1}
                      />
                      <path d={d} fill={pat} pointerEvents="none" />
                      {pixelThickness >= 20 && (
                        <text
                          x={labelX}
                          y={labelY + 4}
                          textAnchor="middle"
                          fill="#090D16"
                          fontSize="10"
                          fontWeight="600"
                          fontFamily="monospace"
                          pointerEvents="none"
                        >
                          {layer.depthTopM}–{layer.depthBottomM}m
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Active Tectonic Fault Plane Line */}
                {faultStyle !== 'stable' && (
                  <g>
                    <line
                      x1={svgCrossSection.faultTopX}
                      y1={24}
                      x2={svgCrossSection.faultBotX}
                      y2={svgCrossSection.H - 12}
                      stroke="#F43F5E"
                      strokeWidth="2.5"
                      strokeDasharray="7 4"
                    />
                    <rect
                      x={svgCrossSection.faultTopX - 66}
                      y={10}
                      width="132"
                      height="18"
                      rx="3"
                      fill="#0F1622"
                      stroke="#F43F5E"
                      strokeWidth="1"
                    />
                    <text
                      x={svgCrossSection.faultTopX}
                      y={22}
                      textAnchor="middle"
                      fill="#FDA4AF"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      فالق تكتوني (إزاحة ~{computedModel.faultThrowM}م)
                    </text>
                  </g>
                )}

                {/* Unconformity / Erosion Indicator Banner */}
                {computedModel.totalErodedM > 5 && (
                  <text
                    x={svgCrossSection.W - 14}
                    y={22}
                    textAnchor="end"
                    fill="#FBBF24"
                    fontSize="10"
                  >
                    سطح تعرية وعدم توافق (-{computedModel.totalErodedM} م مُزالة)
                  </text>
                )}
              </svg>
            </div>

            {/* Selected Era Forensic Breakdown Strip */}
            {focusedLayer && (
              <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3.5 h-3.5 rounded-xs shrink-0"
                      style={{ backgroundColor: focusedLayer.era.icsColorHex }}
                    />
                    <span className="font-bold text-slate-100">
                      {focusedLayer.era.nameAr} ({focusedLayer.era.nameEn})
                    </span>
                    <span className="font-mono text-slate-400" dir="ltr">
                      {focusedLayer.era.startMa} – {focusedLayer.era.endMa} Ma
                    </span>
                  </div>
                  <span className="font-mono font-bold text-amber-400 tabular-nums">
                    السمك الصافي: {focusedLayer.netThicknessM} م (عمق {focusedLayer.depthTopM}–
                    {focusedLayer.depthBottomM} م)
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-slate-300 leading-relaxed pt-1">
                  <div>
                    <strong className="text-slate-100">الصخور السائدة: </strong>
                    {focusedLayer.era.dominantLithologyAr}
                  </div>
                  <div>
                    <strong className="text-amber-300">الحدث التكتوني: </strong>
                    {focusedLayer.era.tectonicEventAr}
                  </div>
                </div>
                <div className="text-[11px] text-slate-400 pt-1 border-t border-[#1A2434]">
                  <strong className="text-sky-300">الموارد والخصائص الجيولوجية: </strong>
                  {focusedLayer.era.fossilAndMineralNote}
                </div>
              </div>
            )}
          </div>

          {/* Interactive Tectonic & Depositional Parameter Calculator Panel */}
          <div className="lg:col-span-4 bg-[#0F1622] border border-[#223044] rounded-md p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-amber-400" />
                <span>معاملات الحساب التكتوني والترسيبي</span>
              </h2>

              {/* Fault / Tectonic Regime Switcher */}
              <div className="space-y-1.5">
                <label className="block text-xs text-slate-400">نمط الحركة التكتونية والفالق</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'transform', label: 'فالق تحويلي' },
                      { id: 'thrust', label: 'دسر / تصادم' },
                      { id: 'normal', label: 'شدّ / تباعد' },
                      { id: 'stable', label: 'رصيف مستقر' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFaultStyle(opt.id)}
                      className={`py-1.5 px-2.5 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                        faultStyle === opt.id
                          ? 'bg-amber-500/15 border-amber-500 text-amber-300 font-semibold'
                          : 'bg-[#080C12] border-[#223044] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Uplift / Subsidence Rate Slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">معدل الرفع / الهبوط التكتوني</span>
                  <span className="font-mono font-semibold text-amber-400 tabular-nums" dir="ltr">
                    {upliftMmYr >= 0 ? '+' : ''}
                    {upliftMmYr.toFixed(2)} mm/yr
                  </span>
                </div>
                <input
                  type="range"
                  min={-1.2}
                  max={2.2}
                  step={0.05}
                  value={upliftMmYr}
                  onChange={(e) => setUpliftMmYr(Number(e.target.value))}
                  className="w-full accent-amber-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>هبوط حوضي (-1.2)</span>
                  <span>استقرار (0)</span>
                  <span>رفع جبلي (+2.2)</span>
                </div>
              </div>

              {/* Sedimentation Multiplier Slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">معامل كثافة الترسيب الرسوبي</span>
                  <span className="font-mono font-semibold text-sky-300 tabular-nums" dir="ltr">
                    {sedMultiplier.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={sedMultiplier}
                  onChange={(e) => setSedMultiplier(Number(e.target.value))}
                  className="w-full accent-sky-400 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>ترسيب قليل (0.4×)</span>
                  <span>قياسي (1.0×)</span>
                  <span>حوض غزير (2.2×)</span>
                </div>
              </div>

              {/* Surface Erosion Slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">معدل التعرية السطحية</span>
                  <span className="font-mono font-semibold text-rose-400 tabular-nums">
                    {erosionMmKyr} مم / ألف سنة
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={2}
                  value={erosionMmKyr}
                  onChange={(e) => setErosionMmKyr(Number(e.target.value))}
                  className="w-full accent-rose-400 cursor-pointer"
                />
              </div>

              {/* Tectonic Folding & Faulting Strain Slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">شدة الإجهاد التكتوني (الطيّ والإزاحة)</span>
                  <span className="font-mono font-semibold text-orange-300 tabular-nums">
                    {strainPct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={2}
                  value={strainPct}
                  onChange={(e) => setStrainPct(Number(e.target.value))}
                  className="w-full accent-orange-400 cursor-pointer"
                />
              </div>

              {/* Athy's Law Compaction Toggle */}
              <label className="flex items-center justify-between gap-3 bg-[#080C12] border border-[#1E2A3C] rounded-md px-3.5 py-2.5 cursor-pointer">
                <div className="space-y-0.5">
                  <div className="text-xs font-medium text-slate-200">
                    حساب انضغاط الرواسب مع العمق (Athy&apos;s Law)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    يقلص المسامية والسماكة تلقائياً تحت ضغط الطبقات الأحدث
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={applyCompaction}
                  onChange={(e) => setApplyCompaction(e.target.checked)}
                  className="w-4 h-4 accent-amber-500 shrink-0"
                />
              </label>
            </div>

            <div className="text-[11px] text-slate-400 border-t border-[#1E2A3C] pt-3 leading-relaxed">
              تُحسب السماكة المضغوطة وفق معادلة حفظ حجم الحبيبات الصلبة وقانون أثي الأسي:{' '}
              <span className="font-mono text-slate-300" dir="ltr">
                φ(z) = φ₀ · e^(-c·z)
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Recharts Geohistory & Compaction/Erosion Comparison Charts */}
      {computedModel && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Chart 1: Geohistory Curve (Cumulative Deposition vs Paleoelevation) */}
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Activity className="w-4 h-4 text-amber-400" />
                <span>منحنى التاريخ الجيولوجي والترسيب التراكمي (Geohistory Curve)</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                مقارنة تراكم السماكة الرسوبية الكلية (م) مقابل تغير المنسوب القديم ومستوى البحر عبر العصور
              </p>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={computedModel.geohistorySeries}
                  margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid stroke="#1E2A3C" strokeDasharray="3 3" />
                  <XAxis dataKey="eraName" tick={{ fill: '#CBD5E1', fontSize: 11 }} />
                  <YAxis
                    yAxisId="thick"
                    orientation="right"
                    tick={{ fill: '#FBBF24', fontSize: 10 }}
                    unit="م"
                  />
                  <YAxis
                    yAxisId="elev"
                    orientation="left"
                    tick={{ fill: '#38BDF8', fontSize: 10 }}
                    unit="م"
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0A0F17',
                      borderColor: '#26364F',
                      borderRadius: 6,
                      fontSize: 11,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <ReferenceLine yAxisId="elev" y={0} stroke="#475569" strokeDasharray="3 3" />
                  <Area
                    yAxisId="thick"
                    type="monotone"
                    dataKey="cumulativeThicknessM"
                    name="السماكة الرسوبية التراكمية (م)"
                    fill="rgba(245, 158, 11, 0.22)"
                    stroke="#F59E0B"
                    strokeWidth={2}
                  />
                  <Line
                    yAxisId="elev"
                    type="monotone"
                    dataKey="paleoElevationM"
                    name="المنسوب التكتوني للموقع (م)"
                    stroke="#38BDF8"
                    strokeWidth={2}
                    dot={{ r: 3.5 }}
                  />
                  <Line
                    yAxisId="elev"
                    type="monotone"
                    dataKey="seaLevelM"
                    name="منسوب البحر القديم (م)"
                    stroke="#34D399"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Initial vs Compacted vs Eroded Thickness per Era */}
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Layers className="w-4 h-4 text-sky-400" />
                <span>السمك الأصلي مقابل السمك المضغوط والتعرية لكل عصر (متر)</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                يوضح أثر الانضغاط الجيولوجي والتعرية السطحية على كل طبقة رسوبية
              </p>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={computedModel.geohistorySeries}
                  margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid stroke="#1E2A3C" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="eraName" tick={{ fill: '#CBD5E1', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94A3B8', fontSize: 10 }} unit="م" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0A0F17',
                      borderColor: '#26364F',
                      borderRadius: 6,
                      fontSize: 11,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="initialM"
                    name="السمك الأصلي عند الترسيب (م)"
                    fill="#475569"
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar
                    dataKey="compactedM"
                    name="السمك بعد الانضغاط (م)"
                    fill="#F59E0B"
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar
                    dataKey="erodedM"
                    name="المُزال بالتعرية (م)"
                    fill="#F43F5E"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      )}

      {/* Detailed Cumulative Sedimentary Column Table */}
      {computedModel && (
        <section className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-100">
              جدول الطبقات الرسوبية التراكمية حسب العصر الجيولوجي
            </h3>
            <span className="font-mono text-xs text-amber-400 tabular-nums">
              إجمالي العمود الرسوبي عند {currentMa} Ma: {computedModel.totalNetM} متر
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#223044] text-slate-400">
                  <th className="py-2.5 pl-3 font-medium">العصر الجيولوجي</th>
                  <th className="py-2.5 px-2 font-medium">المدى الزمني</th>
                  <th className="py-2.5 px-2 font-medium">السمك الأصلي</th>
                  <th className="py-2.5 px-2 font-medium">الانضغاط</th>
                  <th className="py-2.5 px-2 font-medium">التعرية</th>
                  <th className="py-2.5 px-2 font-medium text-amber-400">السمك الصافي</th>
                  <th className="py-2.5 px-2 font-medium">العمق التراكمي</th>
                  <th className="py-2.5 px-2 font-medium">المسامية الحالية</th>
                  <th className="py-2.5 pr-2 font-medium">بيئة الترسيب والصخر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2434]">
                {computedModel.layers.map((layer) => {
                  const isSel = selectedEraId === layer.era.id;
                  return (
                    <tr
                      key={layer.era.id}
                      onClick={() => setSelectedEraId(layer.era.id)}
                      className={`cursor-pointer transition-colors ${
                        !layer.isDepositedAtCurrentTime
                          ? 'opacity-40 hover:opacity-70'
                          : isSel
                            ? 'bg-[#162235]'
                            : 'hover:bg-[#131C2B]'
                      }`}
                    >
                      <td className="py-3 pl-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-xs shrink-0"
                            style={{ backgroundColor: layer.era.icsColorHex }}
                          />
                          <div>
                            <div className="font-semibold text-slate-100">{layer.era.nameAr}</div>
                            <div className="text-[10px] text-slate-500">{layer.era.nameEn}</div>
                          </div>
                        </div>
                      </td>
                      <td
                        className="py-3 px-2 font-mono text-slate-400 whitespace-nowrap tabular-nums"
                        dir="ltr"
                      >
                        {layer.era.startMa}–{layer.era.endMa} Ma
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                        {layer.isDepositedAtCurrentTime ? `${layer.initialThicknessM} م` : 'لم يترسب بعد'}
                      </td>
                      <td className="py-3 px-2 font-mono text-sky-300 whitespace-nowrap tabular-nums">
                        {layer.isDepositedAtCurrentTime ? `-${layer.compactionLossPct}%` : '—'}
                      </td>
                      <td className="py-3 px-2 font-mono text-rose-400 whitespace-nowrap tabular-nums">
                        {layer.erodedThicknessM > 0 ? `-${layer.erodedThicknessM} م` : '0 م'}
                      </td>
                      <td className="py-3 px-2 font-mono font-bold text-amber-300 whitespace-nowrap tabular-nums">
                        {layer.isDepositedAtCurrentTime ? `${layer.netThicknessM} م` : '0 م'}
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-200 whitespace-nowrap tabular-nums">
                        {layer.isDepositedAtCurrentTime
                          ? `${layer.depthTopM} – ${layer.depthBottomM} م`
                          : '—'}
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                        {layer.isDepositedAtCurrentTime ? `${layer.presentPorosityPct}%` : '—'}
                      </td>
                      <td className="py-3 pr-2 text-slate-400 max-w-xs leading-relaxed">
                        {layer.era.dominantLithologyAr}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
