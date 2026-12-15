import { ownerFetch } from '../firebase';
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  Crosshair,
  Droplets,
  Eye,
  Flame,
  Layers,
  Loader2,
  Navigation,
  Palette,
  Radar,
  RefreshCw,
  Ruler,
  ShieldAlert,
  Sprout,
} from 'lucide-react';
import { parseCoordinatePair, parseSingleCoordinate } from '../utils/coords';
import type {
  GeoCoordinates,
  MultiSensorGridCell,
  MultiSensorSiteData,
  SatelliteSensorMode,
  SiteAnalysisReport,
  TrueStratumThicknessRow,
} from '../types/geo';

interface MultiSensorSatelliteViewProps {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  report: SiteAnalysisReport | null;
  onSelectCoordinates: (coords: GeoCoordinates) => void;
}

interface ProbeReading {
  lat: number;
  lng: number;
  elevationM: number;
  slopeDeg: number;
  sarDb: number;
  thermalC: number;
  nirIndex: number;
  sampledHex: string;
  bandTitle: string;
  bandMeaning: string;
}

const SENSOR_TABS: {
  id: SatelliteSensorMode;
  label: string;
  shortSpec: string;
  icon: typeof Radar;
}[] = [
  { id: 'sar', label: 'الرادار SAR', shortSpec: 'C/L-Band 5.4 GHz', icon: Radar },
  { id: 'thermal', label: 'التصوير الحراري', shortSpec: 'Thermal IR 10–12 µm', icon: Flame },
  { id: 'nir', label: 'الأشعة تحت الحمراء NIR', shortSpec: 'Band 8 · 0.84 µm', icon: Sprout },
  { id: 'optical', label: 'بصري طبيعي RGB', shortSpec: 'Esri Imagery', icon: Eye },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function interpolateStops(
  t: number,
  stops: { pos: number; rgb: [number, number, number] }[]
): [number, number, number] {
  const ct = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (ct >= a.pos && ct <= b.pos) {
      const localT = (ct - a.pos) / Math.max(1e-6, b.pos - a.pos);
      return [
        lerp(a.rgb[0], b.rgb[0], localT),
        lerp(a.rgb[1], b.rgb[1], localT),
        lerp(a.rgb[2], b.rgb[2], localT),
      ];
    }
  }
  return stops[stops.length - 1].rgb;
}

function sampleSensorRgb(
  mode: SatelliteSensorMode,
  cell: { sarDb: number; thermalC: number; nirIndex: number },
  thermalBounds: { min: number; max: number }
): [number, number, number] {
  if (mode === 'sar') {
    const t = (cell.sarDb - -18.5) / (-3.0 - -18.5);
    return interpolateStops(t, [
      { pos: 0.0, rgb: [15, 23, 42] },
      { pos: 0.38, rgb: [71, 85, 105] },
      { pos: 0.72, rgb: [56, 189, 248] },
      { pos: 1.0, rgb: [248, 250, 252] },
    ]);
  }
  if (mode === 'thermal') {
    const span = Math.max(1.2, thermalBounds.max - thermalBounds.min);
    const t = (cell.thermalC - thermalBounds.min) / span;
    return interpolateStops(t, [
      { pos: 0.0, rgb: [29, 78, 216] },
      { pos: 0.35, rgb: [168, 85, 247] },
      { pos: 0.68, rgb: [249, 115, 22] },
      { pos: 1.0, rgb: [250, 204, 21] },
    ]);
  }
  if (mode === 'nir') {
    const t = (cell.nirIndex - -0.2) / (0.68 - -0.2);
    return interpolateStops(t, [
      { pos: 0.0, rgb: [30, 58, 138] },
      { pos: 0.34, rgb: [103, 232, 249] },
      { pos: 0.64, rgb: [251, 113, 133] },
      { pos: 1.0, rgb: [220, 38, 38] },
    ]);
  }
  // Optical subtle terrain-shaded overlay
  return [214, 184, 141];
}

function bilinearSampleGrid(
  grid: MultiSensorGridCell[],
  gridSize: number,
  u: number,
  v: number
): { elevationM: number; slopeDeg: number; sarDb: number; thermalC: number; nirIndex: number } {
  const gx = Math.max(0, Math.min(gridSize - 1, u * (gridSize - 1)));
  const gy = Math.max(0, Math.min(gridSize - 1, v * (gridSize - 1)));
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gy);
  const c1 = Math.min(gridSize - 1, c0 + 1);
  const r1 = Math.min(gridSize - 1, r0 + 1);
  const tx = gx - c0;
  const ty = gy - r0;

  const p00 = grid[r0 * gridSize + c0];
  const p10 = grid[r0 * gridSize + c1];
  const p01 = grid[r1 * gridSize + c0];
  const p11 = grid[r1 * gridSize + c1];

  const bilerp = (key: 'elevationM' | 'slopeDeg' | 'sarDb' | 'thermalC' | 'nirIndex') => {
    const top = lerp(p00[key], p10[key], tx);
    const bot = lerp(p01[key], p11[key], tx);
    return lerp(top, bot, ty);
  };

  return {
    elevationM: bilerp('elevationM'),
    slopeDeg: bilerp('slopeDeg'),
    sarDb: bilerp('sarDb'),
    thermalC: bilerp('thermalC'),
    nirIndex: bilerp('nirIndex'),
  };
}

function buildRadiometricOverlayDataUrl(
  data: MultiSensorSiteData,
  mode: SatelliteSensorMode,
  thermalBounds: { min: number; max: number }
): string {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(size, size);
  const gridSize = data.dem.gridSize || 9;

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1); // 0 = North, 1 = South
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1); // 0 = West, 1 = East
      const dx = (u - 0.5) * 2;
      const dy = (v - 0.5) * 2;
      const radial = Math.sqrt(dx * dx + dy * dy);
      const offset = (y * size + x) * 4;

      // Soft circular mask aligned with scan radius
      if (radial > 1.0) {
        img.data[offset + 3] = 0;
        continue;
      }

      const sample = bilinearSampleGrid(data.grid9x9, gridSize, u, v);
      let [r, g, b] = sampleSensorRgb(mode, sample, thermalBounds);

      // Subtle deterministic radar speckle for authentic SAR visual legibility
      if (mode === 'sar') {
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const grain = (hash - Math.floor(hash) - 0.5) * 26;
        r = Math.max(0, Math.min(255, r + grain));
        g = Math.max(0, Math.min(255, g + grain));
        b = Math.max(0, Math.min(255, b + grain));
      }

      // Subtle contour elevation lines every 5m for topographic precision
      const elevMod = Math.abs(((sample.elevationM % 5) + 5) % 5);
      if (elevMod < 0.16 && mode !== 'optical') {
        r = lerp(r, 255, 0.25);
        g = lerp(g, 255, 0.25);
        b = lerp(b, 255, 0.25);
      }

      const edgeFeather = radial > 0.92 ? Math.max(0, (1.0 - radial) / 0.08) : 1.0;
      img.data[offset] = Math.round(r);
      img.data[offset + 1] = Math.round(g);
      img.data[offset + 2] = Math.round(b);
      img.data[offset + 3] = Math.round(235 * edgeFeather);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export function MultiSensorSatelliteView({
  coordinates,
  radiusMeters,
  report,
  onSelectCoordinates,
}: MultiSensorSatelliteViewProps) {
  const [sensorMode, setSensorMode] = useState<SatelliteSensorMode>('sar');
  const [overlayOpacity, setOverlayOpacity] = useState(0.76);
  const [useNasaGibsBackdrop, setUseNasaGibsBackdrop] = useState(false);

  const [latInput, setLatInput] = useState(String(coordinates.lat));
  const [lngInput, setLngInput] = useState(String(coordinates.lng));
  const [localError, setLocalError] = useState<string | null>(null);

  const [data, setData] = useState<MultiSensorSiteData | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [probe, setProbe] = useState<ProbeReading | null>(null);
  const [selectedBandId, setSelectedBandId] = useState<string | null>(null);
  const [selectedStratumIdx, setSelectedStratumIdx] = useState<number>(0);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseTileRef = useRef<L.TileLayer | null>(null);
  const gibsTileRef = useRef<L.TileLayer | null>(null);
  const sensorOverlayRef = useRef<L.ImageOverlay | null>(null);
  const vectorGroupRef = useRef<L.LayerGroup | null>(null);
  const probeMarkerRef = useRef<L.CircleMarker | null>(null);

  // Sync external coordinate changes
  useEffect(() => {
    setLatInput(String(coordinates.lat));
    setLngInput(String(coordinates.lng));
  }, [coordinates.lat, coordinates.lng]);

  // Fetch free multi-sensor telemetry whenever coordinates or radius change
  const loadMultiSensorData = async (targetCoords: GeoCoordinates, targetRadius: number) => {
    setLoading(true);
    setFetchError(null);
    setProbe(null);
    try {
      const res = await ownerFetch('/api/multisensor-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: targetCoords.lat,
          lng: targetCoords.lng,
          radiusMeters: targetRadius,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'تعذر تحميل بيانات طبقات الأقمار الصناعية.');
      }
      setData(json as MultiSensorSiteData);
      setSelectedStratumIdx(0);
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : 'تعذر الاتصال بخدمة تحليل طبقات الأقمار الصناعية.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMultiSensorData(coordinates, radiusMeters);
  }, [coordinates.lat, coordinates.lng, radiusMeters]);

  const thermalBounds = useMemo(() => {
    if (!data?.grid9x9?.length) return { min: 15, max: 35 };
    const vals = data.grid9x9.map((g) => g.thermalC);
    return { min: Math.min(...vals), max: Math.max(...vals) };
  }, [data]);

  const activeColorAnalysis = data?.colorAnalysis[sensorMode] ?? null;

  // Merge report strata if the user ran a full geological scan for this exact location
  const mergedStrata: TrueStratumThicknessRow[] = useMemo(() => {
    if (!data) return [];
    const surfElev = data.trueDepthProfile.surfaceElevationM;
    const sameReportLocation =
      report &&
      Math.abs(report.coordinates.lat - data.coordinates.lat) < 0.01 &&
      Math.abs(report.coordinates.lng - data.coordinates.lng) < 0.01 &&
      report.subsurface.strata.length > 0;

    if (sameReportLocation && report) {
      return report.subsurface.strata.map((st, idx) => {
        const fromM = Number(st.depthFromM);
        const toM = Number(st.depthToM);
        const thicknessM = Number(Math.max(0.1, toM - fromM).toFixed(1));
        return {
          index: idx + 1,
          name: st.name,
          rockType: st.rockType,
          depthFromM: fromM,
          depthToM: toM,
          thicknessM,
          elevationTopM: Number((surfElev - fromM).toFixed(1)),
          elevationBottomM: Number((surfElev - toM).toFixed(1)),
          porosityPct: st.porosityPct,
          moisturePct: st.waterBearing
            ? Math.min(68, Math.round(data.moisture.deepMoisturePct + 24))
            : idx === 0
              ? data.moisture.surfaceMoisturePct
              : data.moisture.deepMoisturePct,
          densityGcm3: Number((1.75 + Math.min(1.05, fromM / 75)).toFixed(2)),
          waterBearing: st.waterBearing,
          colorHex: st.colorHex || '#64748B',
          sensorSignatureNote: st.notes,
          dataOrigin: 'تقدير طبقي من التقرير الجيولوجي الشامل معاير بـ DEM',
        };
      });
    }

    return data.trueDepthProfile.strata;
  }, [data, report]);

  const totalStrataDepthM = useMemo(() => {
    if (!mergedStrata.length) return 120;
    return Math.max(...mergedStrata.map((s) => s.depthToM), 1);
  }, [mergedStrata]);

  const selectedStratum = mergedStrata[selectedStratumIdx] ?? mergedStrata[0] ?? null;

  // Initialize Leaflet map once
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [coordinates.lat, coordinates.lng],
      zoom: 15,
      maxZoom: 21,
      zoomControl: false,
      attributionControl: true,
    });
    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    const base = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 21,
        maxNativeZoom: 17,
        attribution: 'صور فضائية: Esri World Imagery · Open-Meteo DEM',
      }
    ).addTo(map);
    baseTileRef.current = base;
    vectorGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    let resizeRaf = 0;
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        map.invalidateSize({ animate: false });
      });
    });
    resizeObserver.observe(el);

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      baseTileRef.current = null;
      gibsTileRef.current = null;
      sensorOverlayRef.current = null;
      vectorGroupRef.current = null;
      probeMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Optional NASA GIBS live free satellite layer backdrop (MODIS Terra 7-2-1 NIR False Color / True Color)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (gibsTileRef.current) {
      map.removeLayer(gibsTileRef.current);
      gibsTileRef.current = null;
    }

    if (useNasaGibsBackdrop) {
      const layerName =
        sensorMode === 'nir'
          ? 'MODIS_Terra_CorrectedReflectance_Bands721'
          : sensorMode === 'thermal'
            ? 'MODIS_Terra_Land_Surface_Temp_Day'
            : 'MODIS_Terra_CorrectedReflectance_TrueColor';

      // Use a stable recent date (3 days ago) so NASA GIBS imagery is always populated globally
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - 4);
      const isoDate = d.toISOString().slice(0, 10);

      const gibs = L.tileLayer(
        `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layerName}/default/${isoDate}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
        {
          maxZoom: 21,
          maxNativeZoom: sensorMode === 'thermal' ? 7 : 9,
          opacity: 0.72,
          attribution: 'NASA GIBS MODIS',
        }
      ).addTo(map);
      gibsTileRef.current = gibs;
    }
  }, [useNasaGibsBackdrop, sensorMode]);

  // Update map center, survey circle, radiometric canvas overlay, and interactive pixel probe handler
  useEffect(() => {
    const map = mapRef.current;
    const vectorGroup = vectorGroupRef.current;
    if (!map || !vectorGroup || !data) return;

    const targetZoom = data.radiusMeters >= 1200 ? 14 : data.radiusMeters >= 600 ? 15 : 16;
    map.stop();
    map.invalidateSize({ animate: false });
    map.setView([data.coordinates.lat, data.coordinates.lng], targetZoom, { animate: false });

    vectorGroup.clearLayers();
    if (sensorOverlayRef.current) {
      map.removeLayer(sensorOverlayRef.current);
      sensorOverlayRef.current = null;
    }
    if (probeMarkerRef.current) {
      map.removeLayer(probeMarkerRef.current);
      probeMarkerRef.current = null;
    }

    // Bounding box of 9x9 real DEM grid
    const lats = data.grid9x9.map((g) => g.lat);
    const lngs = data.grid9x9.map((g) => g.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const bounds = L.latLngBounds([minLat, minLng], [maxLat, maxLng]);

    if (sensorMode !== 'optical') {
      const dataUrl = buildRadiometricOverlayDataUrl(data, sensorMode, thermalBounds);
      if (dataUrl) {
        const overlay = L.imageOverlay(dataUrl, bounds, {
          opacity: overlayOpacity,
          interactive: false,
        }).addTo(map);
        sensorOverlayRef.current = overlay;
      }
    }

    // Survey boundary circle & center crosshair
    L.circle([data.coordinates.lat, data.coordinates.lng], {
      radius: data.radiusMeters,
      color: '#F59E0B',
      weight: 1.5,
      dashArray: '5 4',
      fillOpacity: 0,
      interactive: false,
    }).addTo(vectorGroup);

    L.circleMarker([data.coordinates.lat, data.coordinates.lng], {
      radius: 4.5,
      color: '#080C12',
      weight: 2,
      fillColor: '#F59E0B',
      fillOpacity: 1,
      interactive: false,
    }).addTo(vectorGroup);

    // Click handler to probe any pixel inside the scan area
    const handleMapClick = (e: L.LeafletMouseEvent) => {
      const clickLat = e.latlng.lat;
      const clickLng = e.latlng.lng;
      const u = (clickLng - minLng) / Math.max(1e-6, maxLng - minLng);
      const v = (maxLat - clickLat) / Math.max(1e-6, maxLat - minLat);

      if (u < 0 || u > 1 || v < 0 || v > 1) return;

      const sample = bilinearSampleGrid(data.grid9x9, data.dem.gridSize || 9, u, v);
      const rgb = sampleSensorRgb(sensorMode, sample, thermalBounds);
      const sampledHex = rgbToHex(rgb[0], rgb[1], rgb[2]);

      const modeAnalysis = data.colorAnalysis[sensorMode];
      let matchedBand = modeAnalysis.bands[0];
      if (sensorMode === 'sar') {
        matchedBand =
          sample.sarDb >= -8
            ? modeAnalysis.bands[0]
            : sample.sarDb >= -11.5
              ? modeAnalysis.bands[1]
              : sample.sarDb >= -15
                ? modeAnalysis.bands[2]
                : modeAnalysis.bands[3];
      } else if (sensorMode === 'thermal') {
        const span = Math.max(1.2, thermalBounds.max - thermalBounds.min);
        const norm = (sample.thermalC - thermalBounds.min) / span;
        matchedBand =
          norm >= 0.72
            ? modeAnalysis.bands[0]
            : norm >= 0.45
              ? modeAnalysis.bands[1]
              : norm >= 0.22
                ? modeAnalysis.bands[2]
                : modeAnalysis.bands[3];
      } else if (sensorMode === 'nir') {
        matchedBand =
          sample.nirIndex >= 0.35
            ? modeAnalysis.bands[0]
            : sample.nirIndex >= 0.16
              ? modeAnalysis.bands[1]
              : sample.nirIndex >= 0.02
                ? modeAnalysis.bands[2]
                : modeAnalysis.bands[3];
      }

      setProbe({
        lat: Number(clickLat.toFixed(6)),
        lng: Number(clickLng.toFixed(6)),
        elevationM: Number(sample.elevationM.toFixed(1)),
        slopeDeg: Number(sample.slopeDeg.toFixed(1)),
        sarDb: Number(sample.sarDb.toFixed(1)),
        thermalC: Number(sample.thermalC.toFixed(1)),
        nirIndex: Number(sample.nirIndex.toFixed(2)),
        sampledHex,
        bandTitle: matchedBand.colorNameAr,
        bandMeaning: matchedBand.geologicalMeaning,
      });

      if (probeMarkerRef.current) {
        map.removeLayer(probeMarkerRef.current);
      }
      probeMarkerRef.current = L.circleMarker([clickLat, clickLng], {
        radius: 6,
        color: '#FFFFFF',
        weight: 2,
        fillColor: sampledHex,
        fillOpacity: 1,
      }).addTo(map);
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [data, sensorMode, thermalBounds, overlayOpacity]);

  // Adjust opacity smoothly without rebuilding canvas
  useEffect(() => {
    if (sensorOverlayRef.current) {
      sensorOverlayRef.current.setOpacity(overlayOpacity);
    }
  }, [overlayOpacity]);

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

  const thicknessChartData = useMemo(
    () =>
      mergedStrata.map((s) => ({
        name: `طبقة ${s.index}`,
        fullName: s.name,
        thicknessM: s.thicknessM,
        porosityPct: s.porosityPct,
        colorHex: s.colorHex,
      })),
    [mergedStrata]
  );

  return (
    <div className="max-w-7xl mx-auto px-6 py-7 space-y-8">
      {/* Header & Inline Coordinate + Sensor Selector Bar */}
      <section className="border-b border-[#223044] pb-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
              <span>{data?.countryName || 'مسح متعدد المستشعرات'}</span>
              {data?.regionName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{data.regionName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono text-amber-400 tabular-nums" dir="ltr">
                {coordinates.lat.toFixed(5)}°, {coordinates.lng.toFixed(5)}° · R={radiusMeters}m
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-100 tracking-tight">
              طبقات الأقمار الصناعية المتعددة والأعماق الحقيقية
              {data?.locationName ? ` — ${data.locationName}` : ''}
            </h1>
            <p className="text-xs md:text-sm text-slate-400 max-w-3xl leading-relaxed">
              تبديل فوري بين الرادار (SAR)، التصوير الحراري (Thermal IR)، والأشعة تحت الحمراء القريبة
              (NIR) مع تحليل دلالات الألوان الفضائية، الأعماق الحقيقية فوق سطح البحر، وسماكة كل طبقة
              جيولوجية مجاناً دون استهلاك حصة AI.
            </p>
          </div>

          {/* Quick Coordinate Jump Form */}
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
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
              <span>تحديث الموقع</span>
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
              onClick={() => loadMultiSensorData(coordinates, radiusMeters)}
              className="inline-flex items-center gap-1 text-rose-200 hover:text-white underline shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        )}

        {/* Primary Multi-Sensor Layer Switcher + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1.5 bg-[#0F1622] border border-[#223044] p-1 rounded-md">
            {SENSOR_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = sensorMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSensorMode(tab.id);
                    setSelectedBandId(null);
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white hover:bg-[#162032]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[10px] hidden sm:inline ${
                      active ? 'text-slate-900/80' : 'text-slate-500'
                    }`}
                    dir="ltr"
                  >
                    {tab.shortSpec}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            {sensorMode !== 'optical' && (
              <label className="flex items-center gap-2.5 text-slate-300">
                <span className="whitespace-nowrap">شفافية الطبقة:</span>
                <input
                  type="range"
                  min={15}
                  max={100}
                  value={Math.round(overlayOpacity * 100)}
                  onChange={(e) => setOverlayOpacity(Number(e.target.value) / 100)}
                  className="w-24 accent-amber-500 cursor-pointer"
                />
                <span className="font-mono text-amber-400 tabular-nums w-9 text-left">
                  {Math.round(overlayOpacity * 100)}%
                </span>
              </label>
            )}

            <button
              type="button"
              onClick={() => setUseNasaGibsBackdrop((v) => !v)}
              className={`px-3 py-1.5 rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                useNasaGibsBackdrop
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300'
                  : 'bg-[#0F1622] border-[#223044] text-slate-400 hover:text-slate-200'
              }`}
            >
              طبقة NASA GIBS الإقليمية {useNasaGibsBackdrop ? '(مفعّلة)' : '(إيقاف)'}
            </button>
          </div>
        </div>
      </section>

      {/* Real-Time Sensor Telemetry KPI Strip */}
      {data && (
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">منسوب سطح الأرض الحقيقي</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-slate-100 tabular-nums">
                +{data.trueDepthProfile.surfaceElevationM}
              </span>
              <span className="text-[11px] font-mono text-slate-400">م</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">فوق سطح البحر (DEM)</div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">ارتداد الرادار SAR (σ⁰)</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-sky-300 tabular-nums" dir="ltr">
                {data.radiometry.sarBackscatterDb}
              </span>
              <span className="text-[11px] font-mono text-slate-400">dB</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              اختراق سطحي ~{data.radiometry.sarPenetrationDepthM} م
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">حرارة السطح / عمق 54 سم</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-amber-400 tabular-nums" dir="ltr">
                {data.radiometry.surfaceTempC}°
              </span>
              <span className="text-xs font-mono text-slate-400" dir="ltr">
                / {data.radiometry.deepSoilTemp54cmC}°C
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              فارق 24س: {data.radiometry.thermalDelta24hC}°C
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">القصور الحراري للصخر</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-orange-300 tabular-nums">
                {data.radiometry.thermalInertiaIndex}
              </span>
              <span className="text-[11px] font-mono text-slate-400">/100</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              إشعاع {data.radiometry.shortwaveRadiationWm2} W/m²
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">انعكاس NIR / مؤشر NDVI</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-rose-400 tabular-nums">
                {data.radiometry.nirReflectancePct}%
              </span>
              <span className="text-[11px] font-mono text-slate-400" dir="ltr">
                ({data.radiometry.ndviValue})
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              NDMI: {data.radiometry.ndmiValue}
            </div>
          </div>

          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4">
            <div className="text-[11px] text-slate-400">منسوب المياه الجوفية التقديري</div>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-xl font-mono font-bold text-sky-400 tabular-nums">
                -{data.trueDepthProfile.estimatedWaterTableDepthM}
              </span>
              <span className="text-[11px] font-mono text-slate-400">م</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
              منسوب +{data.trueDepthProfile.estimatedWaterTableElevationM} م
            </div>
          </div>
        </section>
      )}

      {/* Main Split Stage: Interactive Multi-Sensor Map + Imaging Color Forensics */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Interactive Multi-Sensor Satellite Map */}
        <div className="lg:col-span-7 bg-[#0F1622] border border-[#223044] rounded-md overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#223044] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {activeColorAnalysis?.sensorTitle || 'خريطة طبقات الأقمار الصناعية'}
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {activeColorAnalysis?.wavelengthSpec || 'انقر داخل دائرة المسح لفحص لون البكسل وقراءته الفيزيائية'}
              </p>
            </div>
            {loading && <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />}
          </div>

          <div className="relative flex-1 min-h-[430px] bg-[#080C12]">
            <div ref={mapContainerRef} className="w-full h-full min-h-[430px] cursor-crosshair z-0" />

            {/* Live Click Pixel Probe Readout */}
            {probe && (
              <div className="absolute top-3 right-3 z-[400] max-w-xs bg-[#080C12]/95 border border-[#2A3B55] rounded-md p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-[#1E2A3C] pb-1.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-4 h-4 rounded-xs border border-white/40 shrink-0"
                      style={{ backgroundColor: probe.sampledHex }}
                    />
                    <span className="font-semibold text-slate-100">{probe.bandTitle}</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400" dir="ltr">
                    {probe.sampledHex}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
                  <div className="text-slate-400">
                    المنسوب: <span className="text-slate-100">+{probe.elevationM} م</span>
                  </div>
                  <div className="text-slate-400">
                    الميل: <span className="text-slate-100">{probe.slopeDeg}°</span>
                  </div>
                  <div className="text-slate-400">
                    SAR: <span className="text-sky-300" dir="ltr">{probe.sarDb} dB</span>
                  </div>
                  <div className="text-slate-400">
                    حراري: <span className="text-amber-300" dir="ltr">{probe.thermalC}°C</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">{probe.bandMeaning}</p>
              </div>
            )}

            {/* Calibrated Color Scale Bar */}
            {activeColorAnalysis && (
              <div className="absolute bottom-3 right-3 left-14 z-[400] bg-[#080C12]/92 border border-[#223044] rounded-md px-3.5 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                    <span>انقر داخل الدائرة لفحص لون وقيمة أي نقطة</span>
                  </span>
                  <span className="font-mono text-slate-400">مقياس ألوان الطيف</span>
                </div>
                <div
                  className="h-2.5 w-full rounded-xs border border-white/15"
                  style={{ background: activeColorAnalysis.legendGradientCss }}
                />
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-300 tabular-nums">
                  <span>{activeColorAnalysis.maxLabel}</span>
                  <span>{activeColorAnalysis.midLabel}</span>
                  <span>{activeColorAnalysis.minLabel}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Imaging Color Analysis Panel (تحليل الألوان المرتبطة بالتصوير) */}
        <div className="lg:col-span-5 bg-[#0F1622] border border-[#223044] rounded-md p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Palette className="w-4 h-4 text-amber-400" />
                <span>تحليل الألوان المرتبطة بالتصوير</span>
              </h2>
              <span className="text-[11px] font-mono text-slate-400">
                {SENSOR_TABS.find((t) => t.id === sensorMode)?.shortSpec}
              </span>
            </div>

            {activeColorAnalysis && (
              <>
                {/* Dominant Color Forensic Banner */}
                <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3.5 space-y-2">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-8 h-8 rounded border border-white/25 shrink-0"
                      style={{ backgroundColor: activeColorAnalysis.dominantColorHex }}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-400">اللون السائد في تصوير الموقع</div>
                      <div className="text-sm font-bold text-slate-100 truncate">
                        {activeColorAnalysis.dominantColorName}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {activeColorAnalysis.dominantInterpretation}
                  </p>
                </div>

                {/* Area Share Horizontal Bar Chart */}
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-300">
                    نسبة انتشار كل نطاق لوني في صورة الموقع (%)
                  </div>
                  <div className="h-40 w-full bg-[#080C12] border border-[#1E2A3C] rounded-md p-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={activeColorAnalysis.bands}
                        layout="vertical"
                        margin={{ top: 4, right: 14, left: 6, bottom: 4 }}
                      >
                        <CartesianGrid stroke="#1E2A3C" strokeDasharray="3 3" horizontal={false} />
                        <XAxis
                          type="number"
                          domain={[0, 100]}
                          tick={{ fill: '#94A3B8', fontSize: 10 }}
                          unit="%"
                        />
                        <YAxis
                          type="category"
                          dataKey="colorNameAr"
                          width={126}
                          tick={{ fill: '#CBD5E1', fontSize: 10 }}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0A0F17',
                            borderColor: '#26364F',
                            borderRadius: 6,
                            fontSize: 11,
                          }}
                          formatter={(val: unknown) => [`${val}%`, 'نسبة التغطية']}
                        />
                        <Bar dataKey="areaSharePct" radius={[0, 3, 3, 0]} barSize={14}>
                          {activeColorAnalysis.bands.map((b) => (
                            <Cell
                              key={b.id}
                              fill={b.colorHex === '#0F172A' ? '#334155' : b.colorHex}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Color-to-Geology Meaning Dictionary */}
                <div className="space-y-2 max-h-[270px] overflow-y-auto pl-1">
                  {activeColorAnalysis.bands.map((band) => {
                    const isSelected = selectedBandId === band.id;
                    return (
                      <button
                        key={band.id}
                        type="button"
                        onClick={() => setSelectedBandId(isSelected ? null : band.id)}
                        className={`w-full text-right p-3 rounded border transition-colors space-y-1.5 ${
                          isSelected
                            ? 'bg-[#152033] border-amber-500/70'
                            : 'bg-[#080C12] border-[#1E2A3C] hover:border-[#2E415E]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3.5 h-3.5 rounded-xs border border-white/30 shrink-0"
                              style={{ backgroundColor: band.colorHex }}
                            />
                            <span className="text-xs font-semibold text-slate-100 truncate">
                              {band.colorNameAr}
                            </span>
                          </div>
                          <span className="font-mono text-xs font-semibold text-amber-400 tabular-nums shrink-0">
                            {band.areaSharePct}%
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-2">
                          <span dir="ltr">{band.valueRangeLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-400 font-sans">{band.depthSensitivityLabel}</span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          {band.geologicalMeaning}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Real Measured Shallow Depths (0 - 81 cm from Open-Meteo) */}
      {data && (
        <section className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <Droplets className="w-4 h-4 text-sky-400" />
                <span>الطبقات السطحية المقاسة فعلياً (عمق 0 – 81 سم) وسماكة كل طبقة</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                قياسات حقيقية مباشرة من مستشعرات الرطوبة والحرارة التحت-سطحية في Open-Meteo لموقعك مع
                إظهار السماكة الدقيقة لكل نطاق بالسنتيمتر.
              </p>
            </div>
            <span className="font-mono text-xs text-sky-300 tabular-nums">
              إجمالي العمق المقاس مباشرة: 81 سم (0.81 م)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {data.trueDepthProfile.shallowMeasuredLayers.map((sl, idx) => (
              <div
                key={idx}
                className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-slate-200">
                    {sl.depthFromCm}–{sl.depthToCm} سم
                  </span>
                  <span className="font-mono text-[11px] font-bold text-amber-400 tabular-nums">
                    سماكة {sl.thicknessCm} سم
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 line-clamp-1">{sl.label}</div>
                <div className="pt-1 border-t border-[#1A2434] flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="text-sky-400">{sl.moisturePct}% رطوبة</span>
                  <span className="text-orange-300" dir="ltr">
                    {sl.temperatureC}°C
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section 3: True Depths & Individual Layer Thicknesses Stratigraphic Borehole (0 - 120 m) */}
      {data && mergedStrata.length > 0 && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                <Layers className="w-5 h-5 text-amber-400" />
                <span>الأعماق الحقيقية وسماكة كل طبقة جيولوجية (0 – {totalStrataDepthM} متر)</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                عمود طبقي نسبي يربط العمق تحت السطح بالمنسوب الحقيقي فوق سطح البحر (
                <span className="font-mono text-slate-200">
                  +{data.trueDepthProfile.surfaceElevationM} م
                </span>
                ) ويعرض سماكة كل طبقة بدقة بالمتر. انقر على أي طبقة لفحص خصائصها الفيزيائية.
              </p>
            </div>
            <div className="font-mono text-xs text-slate-400 tabular-nums">
              عدد الطبقات: {mergedStrata.length} · السماكة الكلية: {totalStrataDepthM} م
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Proportional Visual Borehole Ruler */}
            <div className="lg:col-span-7 bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 border-b border-[#1E2A3C] pb-2">
                <span>العمق تحت السطح (م)</span>
                <span>القطاع الطبقي النسبي وسماكة كل طبقة</span>
                <span>المنسوب الحقيقي فوق البحر</span>
              </div>

              <div className="space-y-1.5">
                {mergedStrata.map((layer, idx) => {
                  const pctHeight = Math.max(11, Math.round((layer.thicknessM / totalStrataDepthM) * 100));
                  const minH = Math.max(58, Math.round(pctHeight * 3.1));
                  const isActive = idx === selectedStratumIdx;
                  return (
                    <button
                      key={layer.index}
                      type="button"
                      onClick={() => setSelectedStratumIdx(idx)}
                      style={{ minHeight: `${minH}px` }}
                      className={`w-full text-right rounded border transition-colors flex items-stretch overflow-hidden ${
                        isActive
                          ? 'border-amber-400 bg-[#152033]'
                          : 'border-[#223044] bg-[#080C12] hover:border-[#374C6B]'
                      }`}
                    >
                      {/* Depth Scale Cell */}
                      <div className="w-20 sm:w-24 px-2.5 py-2 border-l border-[#1E2A3C] flex flex-col justify-between text-[11px] font-mono text-slate-300 tabular-nums shrink-0 bg-[#0A0F17]">
                        <span>-{layer.depthFromM} م</span>
                        <span className="text-[10px] text-amber-400 font-bold">
                          ↕ {layer.thicknessM} م
                        </span>
                        <span className="text-slate-500">-{layer.depthToM} م</span>
                      </div>

                      {/* Lithology Color & Strata Body */}
                      <div
                        className="w-3.5 shrink-0"
                        style={{ backgroundColor: layer.colorHex }}
                      />
                      <div className="flex-1 px-3.5 py-2 flex flex-col justify-center min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                            {layer.index}. {layer.name}
                          </span>
                          <span className="font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
                            سماكة الطبقة: {layer.thicknessM} م
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                          <span>{layer.rockType}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">مسامية {layer.porosityPct}%</span>
                          {layer.waterBearing && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-sky-400 font-semibold">حامل للمياه الجوفية</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* True Elevation Above Sea Level Cell */}
                      <div
                        className="w-24 sm:w-28 px-2.5 py-2 border-r border-[#1E2A3C] hidden sm:flex flex-col justify-between text-[11px] font-mono text-slate-300 tabular-nums shrink-0 bg-[#0A0F17] text-left"
                        dir="ltr"
                      >
                        <span>
                          {layer.elevationTopM >= 0 ? '+' : ''}
                          {layer.elevationTopM} m
                        </span>
                        <span className="text-[10px] text-slate-500">ASL</span>
                        <span className="text-slate-500">
                          {layer.elevationBottomM >= 0 ? '+' : ''}
                          {layer.elevationBottomM} m
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Stratum Detail Inspector + Thickness Comparison Chart */}
            <div className="lg:col-span-5 space-y-5">
              {selectedStratum && (
                <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-[#1E2A3C] pb-3">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-4 h-10 rounded-xs shrink-0"
                        style={{ backgroundColor: selectedStratum.colorHex }}
                      />
                      <div>
                        <div className="text-[11px] text-amber-400 font-medium">
                          تفاصيل الطبقة رقم {selectedStratum.index}
                        </div>
                        <h3 className="text-sm font-bold text-slate-100">{selectedStratum.name}</h3>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                      <div className="text-[11px] text-slate-400">سماكة الطبقة الدقيقة</div>
                      <div className="text-lg font-mono font-bold text-amber-400 mt-0.5 tabular-nums">
                        {selectedStratum.thicknessM} متر
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                      <div className="text-[11px] text-slate-400">العمق تحت السطح</div>
                      <div className="text-lg font-mono font-bold text-slate-100 mt-0.5 tabular-nums">
                        {selectedStratum.depthFromM} – {selectedStratum.depthToM} م
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                      <div className="text-[11px] text-slate-400">المنسوب الحقيقي (فوق البحر)</div>
                      <div className="text-sm font-mono font-semibold text-sky-300 mt-1 tabular-nums" dir="ltr">
                        +{selectedStratum.elevationTopM}m → +{selectedStratum.elevationBottomM}m
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3">
                      <div className="text-[11px] text-slate-400">الكثافة / المسامية</div>
                      <div className="text-sm font-mono font-semibold text-slate-200 mt-1 tabular-nums">
                        {selectedStratum.densityGcm3} g/cm³ · {selectedStratum.porosityPct}%
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="text-slate-300 leading-relaxed">
                      <strong className="text-slate-100">التكوين الصخري: </strong>
                      {selectedStratum.rockType}
                    </div>
                    <div className="text-slate-300 leading-relaxed">
                      <strong className="text-amber-300">البصمة في التصوير الفضائي: </strong>
                      {selectedStratum.sensorSignatureNote}
                    </div>
                    <div className="text-[11px] text-slate-500 pt-1 border-t border-[#1A2434]">
                      مصدر التقدير: {selectedStratum.dataOrigin}
                    </div>
                  </div>
                </div>
              )}

              {/* Thickness Comparison Bar Chart */}
              <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Ruler className="w-4 h-4 text-amber-400" />
                  <span>مقارنة سماكة كل طبقة بالمتر</span>
                </h3>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={thicknessChartData}
                      margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid stroke="#1E2A3C" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: '#CBD5E1', fontSize: 11 }} />
                      <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} unit=" م" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0A0F17',
                          borderColor: '#26364F',
                          borderRadius: 6,
                          fontSize: 11,
                        }}
                        formatter={(val: unknown) => [`${val} متر`, 'سماكة الطبقة']}
                      />
                      <Bar dataKey="thicknessM" radius={[4, 4, 0, 0]} maxBarSize={38}>
                        {thicknessChartData.map((entry, index) => (
                          <Cell key={index} fill={entry.colorHex} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>

          {/* Complete Engineering Stratigraphic Table */}
          <div className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">
              الجدول التفصيلي للأعماق الحقيقية وسماكة كل طبقة
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#223044] text-slate-400">
                    <th className="py-2.5 pl-3 font-medium">الطبقة</th>
                    <th className="py-2.5 px-2 font-medium">من عمق</th>
                    <th className="py-2.5 px-2 font-medium">إلى عمق</th>
                    <th className="py-2.5 px-2 font-medium text-amber-400">سماكة الطبقة</th>
                    <th className="py-2.5 px-2 font-medium">المنسوب الحقيقي (فوق البحر)</th>
                    <th className="py-2.5 px-2 font-medium">المسامية</th>
                    <th className="py-2.5 pr-2 font-medium">الأثر في التصوير الفضائي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2434]">
                  {mergedStrata.map((layer, idx) => (
                    <tr
                      key={layer.index}
                      onClick={() => setSelectedStratumIdx(idx)}
                      className={`cursor-pointer transition-colors ${
                        idx === selectedStratumIdx ? 'bg-[#162032]' : 'hover:bg-[#131C2B]'
                      }`}
                    >
                      <td className="py-3 pl-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: layer.colorHex }}
                          />
                          <div>
                            <div className="font-semibold text-slate-100">{layer.name}</div>
                            <div className="text-[11px] text-slate-400">{layer.rockType}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                        {layer.depthFromM} م
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                        {layer.depthToM} م
                      </td>
                      <td className="py-3 px-2 font-mono font-bold text-amber-300 whitespace-nowrap tabular-nums">
                        {layer.thicknessM} م
                      </td>
                      <td
                        className="py-3 px-2 font-mono text-sky-300 whitespace-nowrap tabular-nums"
                        dir="ltr"
                      >
                        +{layer.elevationTopM}m → +{layer.elevationBottomM}m
                      </td>
                      <td className="py-3 px-2 font-mono text-slate-300 tabular-nums">
                        {layer.porosityPct}%
                      </td>
                      <td className="py-3 pr-2 text-slate-400 max-w-xs leading-relaxed">
                        {layer.sensorSignatureNote}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Scientific Honesty & Methodology Note */}
      <section className="bg-[#0C121C] border border-[#223044] rounded-md p-4 flex items-start gap-3 text-xs text-slate-400">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-slate-200">توضيح علمي حول دقة الأعماق والألوان: </strong>
          يتم حساب المنسوب الحقيقي فوق سطح البحر من شبكة ارتفاعات فضائية فعلية (Open-Meteo DEM 9×9)،
          كما تُقاس سماكات ورطوبة وحرارة الطبقات الخمس الأولى (0–81 سم) مباشرة من نماذج الأرصاد
          الفضائية، في حين تمثل الطبقات العميقة (حتى 120 م) وسماكاتها وخرائط SAR والحراري وNIR نمذجة
          استشعارية هيدروجيولوجية معايرة بالبيانات الحقيقية للموقع وتحتاج لحفر اختباري أو مسح جيوفيزيائي
          ميداني (GPR/ERT) للتحقق القطعي.
        </p>
      </section>
    </div>
  );
}
