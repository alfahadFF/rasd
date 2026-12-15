import { ownerFetch } from '../firebase';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Box,
  Download,
  Droplets,
  Layers,
  Loader2,
  MoveDiagonal,
  PenTool,
  Ruler,
} from 'lucide-react';
import { DepthRangeFilterBar } from './DepthRangeFilterBar';
import {
  DEFAULT_DEPTH_FILTER,
  matchesDepthFilter,
  type DepthRangeFilter,
} from '../utils/depthFilter';
import type {
  GeoCoordinates,
  GeologicalStratum,
  SiteAnalysisReport,
  SubsurfaceTarget,
  SubsurfaceTargetType,
} from '../types/geo';

interface CrossSectionProfileToolProps {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  report: SiteAnalysisReport | null;
  onInspectTargetIn3D?: (target: SubsurfaceTarget) => void;
  depthFilter?: DepthRangeFilter;
  onChangeDepthFilter?: (filter: DepthRangeFilter) => void;
}

type TransectPreset = 'cross_we' | 'longitudinal_sn' | 'diagonal_nwse' | 'custom';

interface ProfileSample {
  distanceM: number;
  t: number;
  lat: number;
  lng: number;
  elevation: number;
  slopeDeg: number;
}

interface ProjectedTarget {
  target: SubsurfaceTarget;
  distanceM: number;
  t: number;
  lateralOffsetM: number;
  surfaceElevation: number;
  targetElevation: number;
}

const TARGET_COLOR: Record<SubsurfaceTargetType, string> = {
  groundwater: '#0EA5E9',
  void: '#F59E0B',
  metallic: '#FACC15',
  non_metallic: '#CBD5E1',
  mineral_vein: '#10B981',
  archaeological: '#F97316',
};

const TARGET_LABEL_AR: Record<SubsurfaceTargetType, string> = {
  groundwater: 'مياه جوفية',
  void: 'فراغ / تجويف',
  metallic: 'مؤشر معدني',
  non_metallic: 'جسم غير معدني',
  mineral_vein: 'عرق معدني',
  archaeological: 'شاهد أثري',
};

const DEFAULT_STRATA: GeologicalStratum[] = [
  {
    name: 'التربة السطحية والرسوبيات',
    rockType: 'طمي ورمال مفككة',
    depthFromM: 0,
    depthToM: 8,
    porosityPct: 35,
    waterBearing: false,
    colorHex: '#8C6E4F',
    notes: 'الطبقة السطحية',
  },
  {
    name: 'صخور جيرية متشققة',
    rockType: 'حجر جيري كريتاسي',
    depthFromM: 8,
    depthToM: 32,
    porosityPct: 22,
    waterBearing: false,
    colorHex: '#9C8D74',
    notes: 'نطاق التجاويف المحتملة',
  },
  {
    name: 'طبقة مارل طينية فاصلة',
    rockType: 'طين صخري كتيم جزئياً',
    depthFromM: 32,
    depthToM: 48,
    porosityPct: 11,
    waterBearing: false,
    colorHex: '#576670',
    notes: 'غطاء فاصل',
  },
  {
    name: 'النطاق الحامل للمياه الجوفية',
    rockType: 'حجر رملي مسامي / دولوميت',
    depthFromM: 48,
    depthToM: 86,
    porosityPct: 30,
    waterBearing: true,
    colorHex: '#1B5E7A',
    notes: 'الخزان الجوفي',
  },
  {
    name: 'صخر الأساس العميق',
    rockType: 'صخور قاعية متماسكة',
    depthFromM: 86,
    depthToM: 120,
    porosityPct: 6,
    waterBearing: false,
    colorHex: '#2B3544',
    notes: 'القاعدة الصخرية',
  },
];

function metersToLatLngOffsets(lat: number, radiusM: number) {
  const dLat = radiusM / 111320;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLng = radiusM / (111320 * cosLat);
  return { dLat, dLng };
}

function buildPresetEndpoints(
  center: GeoCoordinates,
  radiusMeters: number,
  preset: Exclude<TransectPreset, 'custom'>
): { pointA: GeoCoordinates; pointB: GeoCoordinates } {
  const { dLat, dLng } = metersToLatLngOffsets(center.lat, radiusMeters * 0.92);
  if (preset === 'cross_we') {
    return {
      pointA: { lat: center.lat, lng: center.lng - dLng },
      pointB: { lat: center.lat, lng: center.lng + dLng },
    };
  }
  if (preset === 'longitudinal_sn') {
    return {
      pointA: { lat: center.lat - dLat, lng: center.lng },
      pointB: { lat: center.lat + dLat, lng: center.lng },
    };
  }
  return {
    pointA: { lat: center.lat + dLat * 0.72, lng: center.lng - dLng * 0.72 },
    pointB: { lat: center.lat - dLat * 0.72, lng: center.lng + dLng * 0.72 },
  };
}

function haversineMeters(a: GeoCoordinates, b: GeoCoordinates): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

function interpolateReportDem(
  report: SiteAnalysisReport,
  lat: number,
  lng: number
): number {
  const { gridSize, points, radiusMeters } = report.dem;
  const { dLat, dLng } = metersToLatLngOffsets(report.coordinates.lat, radiusMeters);
  const normX = (lng - report.coordinates.lng) / dLng; // -1..1
  const normZ = (lat - report.coordinates.lat) / dLat; // 1 (N) .. -1 (S)
  const u = Math.max(0, Math.min(1, (normX + 1) / 2));
  const v = Math.max(0, Math.min(1, (1 - normZ) / 2));

  const gx = u * (gridSize - 1);
  const gz = v * (gridSize - 1);
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const x1 = Math.min(gridSize - 1, x0 + 1);
  const z1 = Math.min(gridSize - 1, z0 + 1);
  const fx = gx - x0;
  const fz = gz - z0;

  const e00 = points[z0 * gridSize + x0]?.elevation ?? report.dem.centerElevation;
  const e10 = points[z0 * gridSize + x1]?.elevation ?? report.dem.centerElevation;
  const e01 = points[z1 * gridSize + x0]?.elevation ?? report.dem.centerElevation;
  const e11 = points[z1 * gridSize + x1]?.elevation ?? report.dem.centerElevation;

  return (e00 * (1 - fx) + e10 * fx) * (1 - fz) + (e01 * (1 - fx) + e11 * fx) * fz;
}

function attachSlopes(
  raw: { distanceM: number; t: number; lat: number; lng: number; elevation: number }[]
): ProfileSample[] {
  return raw.map((pt, i) => {
    const prev = raw[Math.max(0, i - 1)];
    const next = raw[Math.min(raw.length - 1, i + 1)];
    const dx = Math.max(1, next.distanceM - prev.distanceM);
    const dy = next.elevation - prev.elevation;
    const slopeDeg = Number(((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1));
    return { ...pt, slopeDeg };
  });
}

export function CrossSectionProfileTool({
  coordinates,
  radiusMeters,
  report,
  onInspectTargetIn3D,
  depthFilter: controlledDepthFilter,
  onChangeDepthFilter,
}: CrossSectionProfileToolProps) {
  const [preset, setPreset] = useState<TransectPreset>('cross_we');
  const [internalDepthFilter, setInternalDepthFilter] =
    useState<DepthRangeFilter>(DEFAULT_DEPTH_FILTER);
  const depthFilter = controlledDepthFilter ?? internalDepthFilter;
  const handleChangeDepthFilter = (next: DepthRangeFilter) => {
    if (onChangeDepthFilter) onChangeDepthFilter(next);
    else setInternalDepthFilter(next);
  };
  const initialEnds = useMemo(
    () => buildPresetEndpoints(coordinates, radiusMeters, 'cross_we'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [pointA, setPointA] = useState<GeoCoordinates>(initialEnds.pointA);
  const [pointB, setPointB] = useState<GeoCoordinates>(initialEnds.pointB);
  const [drawStep, setDrawStep] = useState<'idle' | 'pickA' | 'pickB'>('idle');

  const [samples, setSamples] = useState<ProfileSample[]>([]);
  const [totalDistanceM, setTotalDistanceM] = useState(0);
  const [loadingLine, setLoadingLine] = useState(false);

  // Subsurface display parameters
  const [maxDepthM, setMaxDepthM] = useState<40 | 80 | 120>(120);
  const [showStrata, setShowStrata] = useState(true);
  const [showWaterTable, setShowWaterTable] = useState(true);
  const [showTargets, setShowTargets] = useState(true);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [selectedProjectedId, setSelectedProjectedId] = useState<string | null>(null);

  // Refs for Leaflet transect mini-map and SVG export
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const cursorDotRef = useRef<L.CircleMarker | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drawStepRef = useRef(drawStep);
  drawStepRef.current = drawStep;

  // Reset preset endpoints when site coordinates or radius change
  useEffect(() => {
    const activePreset = preset === 'custom' ? 'cross_we' : preset;
    const next = buildPresetEndpoints(coordinates, radiusMeters, activePreset);
    setPointA(next.pointA);
    setPointB(next.pointB);
    setPreset(activePreset);
    setDrawStep('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinates.lat, coordinates.lng, radiusMeters]);

  const applyPreset = (nextPreset: Exclude<TransectPreset, 'custom'>) => {
    const ends = buildPresetEndpoints(coordinates, radiusMeters, nextPreset);
    setPreset(nextPreset);
    setPointA(ends.pointA);
    setPointB(ends.pointB);
    setDrawStep('idle');
  };

  // Fetch real 36-point SRTM/Copernicus DEM profile along A -> B (with instant local interpolation first)
  useEffect(() => {
    const dist = haversineMeters(pointA, pointB);
    setTotalDistanceM(Number(dist.toFixed(1)));

    // Immediate smooth preview from report.dem if available
    if (report) {
      const count = 36;
      const previewRaw = Array.from({ length: count }, (_, i) => {
        const t = i / (count - 1);
        const lat = pointA.lat + (pointB.lat - pointA.lat) * t;
        const lng = pointA.lng + (pointB.lng - pointA.lng) * t;
        return {
          distanceM: Number((dist * t).toFixed(1)),
          t,
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          elevation: Number(interpolateReportDem(report, lat, lng).toFixed(2)),
        };
      });
      setSamples(attachSlopes(previewRaw));
    }

    const controller = new AbortController();
    setLoadingLine(true);

    ownerFetch('/api/elevation-line', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        latA: pointA.lat,
        lngA: pointA.lng,
        latB: pointB.lat,
        lngB: pointB.lng,
        samples: 36,
      }),
    })
      .then((r) => r.json())
      .then((data: { totalDistanceM?: number; points?: Omit<ProfileSample, 'slopeDeg'>[] }) => {
        if (Array.isArray(data.points) && data.points.length >= 2) {
          setTotalDistanceM(data.totalDistanceM ?? Number(dist.toFixed(1)));
          setSamples(attachSlopes(data.points));
        }
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          console.warn('Elevation line fallback retained:', err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingLine(false);
      });

    return () => controller.abort();
  }, [pointA, pointB, report]);

  // Initialize Leaflet map for drawing/dragging A & B endpoints
  useEffect(() => {
    const el = mapElRef.current;
    if (!el || mapRef.current) return;

    const zoom = radiusMeters >= 1200 ? 14 : radiusMeters >= 600 ? 15 : 16;
    const map = L.map(el, {
      center: [coordinates.lat, coordinates.lng],
      zoom,
      maxZoom: 21,
      zoomControl: false,
      attributionControl: true,
    });
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 21,
        maxNativeZoom: 17,
        attribution: 'Esri World Imagery',
      }
    ).addTo(map);

    overlayRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on('click', (e: L.LeafletMouseEvent) => {
      const clicked = {
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      };
      if (drawStepRef.current === 'pickA') {
        setPointA(clicked);
        setPreset('custom');
        setDrawStep('pickB');
      } else if (drawStepRef.current === 'pickB') {
        setPointB(clicked);
        setPreset('custom');
        setDrawStep('idle');
      }
    });

    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        map.invalidateSize({ animate: false });
      });
    });
    ro.observe(el);

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      cursorDotRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recenter mini-map when main coordinates change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const zoom = radiusMeters >= 1200 ? 14 : radiusMeters >= 600 ? 15 : 16;
    map.setView([coordinates.lat, coordinates.lng], zoom, { animate: false });
  }, [coordinates.lat, coordinates.lng, radiusMeters]);

  // Render A->B polyline, draggable A/B markers, scan circle, and subsurface target pins
  useEffect(() => {
    const group = overlayRef.current;
    if (!group) return;
    group.clearLayers();
    cursorDotRef.current = null;

    // Scan perimeter circle
    L.circle([coordinates.lat, coordinates.lng], {
      radius: radiusMeters,
      color: '#64748B',
      weight: 1,
      dashArray: '4 4',
      fillOpacity: 0.03,
      interactive: false,
    }).addTo(group);

    // Transect line A -> B
    L.polyline(
      [
        [pointA.lat, pointA.lng],
        [pointB.lat, pointB.lng],
      ],
      {
        color: '#D99B26',
        weight: 3,
        opacity: 0.95,
      }
    ).addTo(group);

    // Subsurface targets lightly plotted on map (filtered by active depth range)
    if (report?.subsurface?.targets?.length) {
      const { dLat, dLng } = metersToLatLngOffsets(report.coordinates.lat, report.radiusMeters);
      for (const t of report.subsurface.targets) {
        if (!matchesDepthFilter(t.depthMeters, depthFilter)) continue;
        const tLat = report.coordinates.lat + t.offsetZ * dLat;
        const tLng = report.coordinates.lng + t.offsetX * dLng;
        L.circleMarker([tLat, tLng], {
          radius: 4.5,
          color: '#080C12',
          weight: 1.5,
          fillColor: TARGET_COLOR[t.type],
          fillOpacity: 0.9,
        })
          .bindTooltip(`${t.label} (-${t.depthMeters}م)`, { direction: 'top' })
          .addTo(group);
      }
    }

    const makePinIcon = (letter: string, bg: string) =>
      L.divIcon({
        className: 'transect-pin',
        html: `<div style="width:26px;height:26px;border-radius:9999px;background:${bg};color:#080C12;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #080C12;box-shadow:0 2px 8px rgba(0,0,0,0.6);transform:translate(-13px,-13px);font-family:'JetBrains Mono',monospace;">${letter}</div>`,
        iconSize: [0, 0],
      });

    const markerA = L.marker([pointA.lat, pointA.lng], {
      icon: makePinIcon('A', '#F59E0B'),
      draggable: true,
    }).addTo(group);
    markerA.on('dragend', () => {
      const ll = markerA.getLatLng();
      setPreset('custom');
      setPointA({ lat: Number(ll.lat.toFixed(6)), lng: Number(ll.lng.toFixed(6)) });
    });

    const markerB = L.marker([pointB.lat, pointB.lng], {
      icon: makePinIcon('B', '#38BDF8'),
      draggable: true,
    }).addTo(group);
    markerB.on('dragend', () => {
      const ll = markerB.getLatLng();
      setPreset('custom');
      setPointB({ lat: Number(ll.lat.toFixed(6)), lng: Number(ll.lng.toFixed(6)) });
    });

    // Live synced cursor dot on the map
    const dot = L.circleMarker([pointA.lat, pointA.lng], {
      radius: 6,
      color: '#FFFFFF',
      weight: 2,
      fillColor: '#F43F5E',
      fillOpacity: 0,
      opacity: 0,
      interactive: false,
    }).addTo(group);
    cursorDotRef.current = dot;
  }, [coordinates, radiusMeters, pointA, pointB, report, depthFilter]);

  // Sync hovered profile cursor dot back onto Leaflet map
  useEffect(() => {
    const dot = cursorDotRef.current;
    if (!dot) return;
    if (hoverIndex !== null && samples[hoverIndex]) {
      const s = samples[hoverIndex];
      dot.setLatLng([s.lat, s.lng]);
      dot.setStyle({ opacity: 1, fillOpacity: 0.95 });
    } else {
      dot.setStyle({ opacity: 0, fillOpacity: 0 });
    }
  }, [hoverIndex, samples]);

  // Project subsurface targets onto the A -> B cross-section plane
  const projectedTargets = useMemo<ProjectedTarget[]>(() => {
    if (!report?.subsurface?.targets?.length || samples.length < 2 || totalDistanceM < 1) return [];
    const { dLat, dLng } = metersToLatLngOffsets(report.coordinates.lat, report.radiusMeters);

    const cosLat = Math.max(0.15, Math.cos((pointA.lat * Math.PI) / 180));
    const toLocalMeters = (p: GeoCoordinates) => ({
      x: (p.lng - pointA.lng) * 111320 * cosLat,
      y: (p.lat - pointA.lat) * 111320,
    });

    const bM = toLocalMeters(pointB);
    const lenSq = Math.max(1, bM.x * bM.x + bM.y * bM.y);
    const len = Math.sqrt(lenSq);

    const list: ProjectedTarget[] = [];
    for (const target of report.subsurface.targets) {
      if (target.depthMeters > maxDepthM) continue;
      if (!matchesDepthFilter(target.depthMeters, depthFilter)) continue;
      const tLat = report.coordinates.lat + target.offsetZ * dLat;
      const tLng = report.coordinates.lng + target.offsetX * dLng;
      const pM = toLocalMeters({ lat: tLat, lng: tLng });

      const tProj = (pM.x * bM.x + pM.y * bM.y) / lenSq;
      if (tProj < -0.05 || tProj > 1.05) continue;

      const clampedT = Math.max(0, Math.min(1, tProj));
      const projX = clampedT * bM.x;
      const projY = clampedT * bM.y;
      const lateralOffsetM = Math.hypot(pM.x - projX, pM.y - projY);

      const sampleIdx = Math.min(
        samples.length - 1,
        Math.max(0, Math.round(clampedT * (samples.length - 1)))
      );
      const surfaceElevation = samples[sampleIdx].elevation;

      list.push({
        target,
        distanceM: Number((clampedT * len).toFixed(1)),
        t: clampedT,
        lateralOffsetM: Number(lateralOffsetM.toFixed(0)),
        surfaceElevation,
        targetElevation: Number((surfaceElevation - target.depthMeters).toFixed(1)),
      });
    }
    return list;
  }, [report, samples, totalDistanceM, pointA, pointB, maxDepthM, depthFilter]);

  // Compute summary stats for the transect
  const stats = useMemo(() => {
    if (samples.length < 2) {
      return {
        minElev: 0,
        maxElev: 0,
        gainM: 0,
        lossM: 0,
        maxSlopeDeg: 0,
      };
    }
    let minElev = Infinity;
    let maxElev = -Infinity;
    let gainM = 0;
    let lossM = 0;
    let maxSlopeDeg = 0;

    for (let i = 0; i < samples.length; i++) {
      const e = samples[i].elevation;
      if (e < minElev) minElev = e;
      if (e > maxElev) maxElev = e;
      if (Math.abs(samples[i].slopeDeg) > maxSlopeDeg) {
        maxSlopeDeg = Math.abs(samples[i].slopeDeg);
      }
      if (i > 0) {
        const diff = e - samples[i - 1].elevation;
        if (diff > 0) gainM += diff;
        else lossM += Math.abs(diff);
      }
    }
    return {
      minElev: Number(minElev.toFixed(1)),
      maxElev: Number(maxElev.toFixed(1)),
      gainM: Number(gainM.toFixed(1)),
      lossM: Number(lossM.toFixed(1)),
      maxSlopeDeg: Number(maxSlopeDeg.toFixed(1)),
    };
  }, [samples]);

  // SVG Cross-Section geometry calculations
  const svgW = 960;
  const svgH = 420;
  const padL = 62;
  const padR = 26;
  const padT = 28;
  const padB = 42;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const strata = report?.subsurface?.strata?.length ? report.subsurface.strata : DEFAULT_STRATA;
  const waterTableDepth = report?.subsurface?.estimatedWaterTableDepthM ?? 48;

  const topElevCeil = stats.maxElev + Math.max(12, (stats.maxElev - stats.minElev) * 0.28);
  const bottomElevFloor = stats.minElev - maxDepthM;
  const elevSpan = Math.max(10, topElevCeil - bottomElevFloor);

  const mapX = useCallback(
    (t: number) => padL + t * plotW,
    [plotW]
  );

  const mapY = useCallback(
    (elevM: number) => padT + ((topElevCeil - elevM) / elevSpan) * plotH,
    [topElevCeil, elevSpan, plotH]
  );

  // Build SVG polygon paths for each geological stratum conforming to surface elevation
  const stratumPolygons = useMemo(() => {
    if (samples.length < 2) return [];
    return strata
      .filter((s) => s.depthFromM < maxDepthM)
      .map((s) => {
        const dTop = Math.min(s.depthFromM, maxDepthM);
        const dBot = Math.min(s.depthToM, maxDepthM);
        const topPts = samples.map((pt) => {
          // Subtle natural geological dip ripple so layers look authentically sedimentary
          const dip = Math.sin(pt.t * Math.PI * 2.2) * (dTop > 0 ? 1.8 : 0);
          return `${mapX(pt.t).toFixed(1)},${mapY(pt.elevation - dTop + dip).toFixed(1)}`;
        });
        const botPts = [...samples].reverse().map((pt) => {
          const dip = Math.sin(pt.t * Math.PI * 2.2) * 1.8;
          return `${mapX(pt.t).toFixed(1)},${mapY(pt.elevation - dBot + dip).toFixed(1)}`;
        });
        return {
          stratum: s,
          points: [...topPts, ...botPts].join(' '),
        };
      });
  }, [samples, strata, maxDepthM, mapX, mapY]);

  const surfacePolyline = useMemo(() => {
    if (samples.length < 2) return '';
    return samples
      .map((pt) => `${mapX(pt.t).toFixed(1)},${mapY(pt.elevation).toFixed(1)}`)
      .join(' ');
  }, [samples, mapX, mapY]);

  const waterTablePolyline = useMemo(() => {
    if (samples.length < 2 || waterTableDepth > maxDepthM) return '';
    return samples
      .map((pt) => `${mapX(pt.t).toFixed(1)},${mapY(pt.elevation - waterTableDepth).toFixed(1)}`)
      .join(' ');
  }, [samples, waterTableDepth, maxDepthM, mapX, mapY]);

  // Y-axis ticks (Elevation meters above sea level)
  const yTicks = useMemo(() => {
    const count = 6;
    return Array.from({ length: count }, (_, i) => {
      const frac = i / (count - 1);
      const elev = topElevCeil - frac * elevSpan;
      return { elev: Math.round(elev), y: mapY(elev) };
    });
  }, [topElevCeil, elevSpan, mapY]);

  // X-axis ticks (Distance along transect in meters)
  const xTicks = useMemo(() => {
    const count = 6;
    return Array.from({ length: count }, (_, i) => {
      const t = i / (count - 1);
      return { distM: Math.round(t * totalDistanceM), x: mapX(t) };
    });
  }, [totalDistanceM, mapX]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (samples.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * svgW;
    const t = Math.max(0, Math.min(1, (relX - padL) / plotW));
    const idx = Math.round(t * (samples.length - 1));
    setHoverIndex(idx);
  };

  const handleExportSvg = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svgEl);
    const blob = new Blob([raw], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cross-section-${pointA.lat.toFixed(4)}-${pointA.lng.toFixed(4)}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    if (!samples.length) return;
    const header = 'distance_m,lat,lng,elevation_m_asl,slope_deg\n';
    const rows = samples
      .map((s) => `${s.distanceM},${s.lat},${s.lng},${s.elevation},${s.slopeDeg}`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `elevation-profile-${pointA.lat.toFixed(4)}-${pointA.lng.toFixed(4)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hoveredSample = hoverIndex !== null ? samples[hoverIndex] : null;
  const selectedProjected =
    projectedTargets.find((p) => p.target.id === selectedProjectedId) ?? null;

  return (
    <div className="w-full h-full bg-[#080C12] overflow-y-auto p-4 md:p-5 space-y-5">
      {/* Top Action & Axis Preset Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0F1622] border border-[#223044] rounded-md px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-slate-200 ml-2 flex items-center gap-1.5">
            <Ruler className="w-4 h-4 text-amber-400" />
            <span>محور المقطع:</span>
          </span>

          <button
            type="button"
            onClick={() => applyPreset('cross_we')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              preset === 'cross_we'
                ? 'bg-amber-500 text-slate-950 border-amber-500'
                : 'bg-[#080C12] text-slate-300 border-[#223044] hover:text-white'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>عرضي (غرب–شرق)</span>
          </button>

          <button
            type="button"
            onClick={() => applyPreset('longitudinal_sn')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              preset === 'longitudinal_sn'
                ? 'bg-amber-500 text-slate-950 border-amber-500'
                : 'bg-[#080C12] text-slate-300 border-[#223044] hover:text-white'
            }`}
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>طولي (جنوب–شمال)</span>
          </button>

          <button
            type="button"
            onClick={() => applyPreset('diagonal_nwse')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              preset === 'diagonal_nwse'
                ? 'bg-amber-500 text-slate-950 border-amber-500'
                : 'bg-[#080C12] text-slate-300 border-[#223044] hover:text-white'
            }`}
          >
            <MoveDiagonal className="w-3.5 h-3.5" />
            <span>قطري</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawStep(drawStep === 'idle' ? 'pickA' : 'idle')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              drawStep !== 'idle' || preset === 'custom'
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/70'
                : 'bg-[#080C12] text-slate-300 border-[#223044] hover:text-white'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>
              {drawStep === 'pickA'
                ? 'انقر النقطة A على الخريطة...'
                : drawStep === 'pickB'
                  ? 'انقر النقطة B لإغلاق المقطع...'
                  : 'رسم مقطع حر A ← B'}
            </span>
          </button>
        </div>

        {/* Export Controls */}
        <div className="flex items-center gap-2">
          {loadingLine && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>تحديث الارتفاعات الحقيقية...</span>
            </span>
          )}
          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#162032] hover:bg-[#1E2C44] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>تصدير SVG</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#162032] hover:bg-[#1E2C44] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>تصدير CSV</span>
          </button>
        </div>
      </div>

      {/* Synchronized Subsurface Depth-Range Filter Bar */}
      {report && report.subsurface.targets.length > 0 && (
        <div className="bg-[#0F1622] border border-[#223044] rounded-md px-3.5 py-2.5">
          <DepthRangeFilterBar
            variant="compact"
            targets={report.subsurface.targets}
            filter={depthFilter}
            onChange={handleChangeDepthFilter}
          />
        </div>
      )}

      {/* Main Split: Top Satellite Line Selector + Quantitative Profile Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Interactive Satellite Line Map */}
        <div className="lg:col-span-8 bg-[#0F1622] border border-[#223044] rounded-md overflow-hidden relative min-h-[240px]">
          <div ref={mapElRef} className="w-full h-[250px] z-0" />
          <div className="absolute top-2.5 right-2.5 z-[400] bg-[#0F1622]/95 border border-[#223044] rounded px-3 py-1.5 text-[11px] text-slate-300 pointer-events-none">
            {drawStep === 'pickA'
              ? 'الخطوة 1: انقر على الخريطة لتحديد بداية المقطع (A)'
              : drawStep === 'pickB'
                ? 'الخطوة 2: انقر لتحديد نهاية المقطع (B)'
                : 'اسحب العلامتين A و B مباشرة لتعديل مسار المقطع'}
          </div>
        </div>

        {/* Transect Quantitative Telemetry */}
        <div className="lg:col-span-4 bg-[#0F1622] border border-[#223044] rounded-md p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-100">قياسات خط المقطع (A ← B)</h2>
            <div className="text-[11px] font-mono text-slate-400 space-y-0.5 tabular-nums" dir="ltr">
              <div>
                A: {pointA.lat.toFixed(5)}°, {pointA.lng.toFixed(5)}°
              </div>
              <div>
                B: {pointB.lat.toFixed(5)}°, {pointB.lng.toFixed(5)}°
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
              <div className="text-[11px] text-slate-400">طول المقطع</div>
              <div className="font-mono text-base font-semibold text-amber-300 tabular-nums">
                {totalDistanceM} م
              </div>
            </div>
            <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
              <div className="text-[11px] text-slate-400">أقصى ميل طبوغرافي</div>
              <div className="font-mono text-base font-semibold text-slate-100 tabular-nums">
                {stats.maxSlopeDeg}°
              </div>
            </div>
            <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
              <div className="text-[11px] text-slate-400">الارتفاع (أدنى / أعلى)</div>
              <div className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {stats.minElev}–{stats.maxElev} م
              </div>
            </div>
            <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-2.5">
              <div className="text-[11px] text-slate-400">الصعود / الهبوط التراكمي</div>
              <div className="font-mono text-sm font-semibold tabular-nums" dir="ltr">
                <span className="text-emerald-400">+{stats.gainM}m</span> /{' '}
                <span className="text-rose-400">-{stats.lossM}m</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Precision Geological Cross-Section & Subsurface Depth SVG Diagram */}
      <div className="bg-[#0F1622] border border-[#223044] rounded-md p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              المقطع الجيولوجي والارتفاعي (السطح + الطبقات والأهداف تحت السطح)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              حرّك المؤشر فوق المقطع لقراءة الارتفاع والميل والعمق ومطابقة الموقع لحظياً على الخريطة
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Depth Zoom Selector */}
            <div className="flex items-center bg-[#080C12] border border-[#223044] rounded p-0.5">
              <span className="text-[11px] text-slate-400 px-2">العمق الأقصى:</span>
              {([40, 80, 120] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setMaxDepthM(d)}
                  className={`px-2 py-1 font-mono text-[11px] rounded transition-colors tabular-nums ${
                    maxDepthM === d
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  -{d}م
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowStrata((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-[11px] transition-colors ${
                showStrata
                  ? 'bg-[#162032] border-amber-500/60 text-amber-300'
                  : 'bg-[#080C12] border-[#223044] text-slate-400'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>الطبقات</span>
            </button>

            <button
              type="button"
              onClick={() => setShowWaterTable((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-[11px] transition-colors ${
                showWaterTable
                  ? 'bg-[#162032] border-sky-500/60 text-sky-300'
                  : 'bg-[#080C12] border-[#223044] text-slate-400'
              }`}
            >
              <Droplets className="w-3.5 h-3.5" />
              <span>منسوب المياه</span>
            </button>

            {report && (
              <button
                type="button"
                onClick={() => setShowTargets((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-[11px] transition-colors ${
                  showTargets
                    ? 'bg-[#162032] border-emerald-500/60 text-emerald-300'
                    : 'bg-[#080C12] border-[#223044] text-slate-400'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>الأهداف المرصودة ({projectedTargets.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Live Cursor Readout Strip */}
        <div className="min-h-[34px] bg-[#080C12] border border-[#1E2A3C] rounded px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          {hoveredSample ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-rose-400 font-semibold">نقطة القياس الحية:</span>
              <span className="font-mono text-slate-200 tabular-nums">
                المسافة: {hoveredSample.distanceM} م
              </span>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-amber-300 tabular-nums">
                ارتفاع السطح: {hoveredSample.elevation} م
              </span>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-slate-300 tabular-nums">
                الميل: {hoveredSample.slopeDeg}°
              </span>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-sky-400 tabular-nums">
                منسوب المياه التقديري: {(hoveredSample.elevation - waterTableDepth).toFixed(1)} م
                (عمق -{waterTableDepth} م)
              </span>
            </div>
          ) : (
            <span className="text-slate-500">
              مرّر المؤشر فوق الرسم أدناه لفحص الارتفاع الدقيق والميل والعمق في أي نقطة على طول المقطع
            </span>
          )}

          {hoveredSample && (
            <span className="font-mono text-[11px] text-slate-400 tabular-nums" dir="ltr">
              {hoveredSample.lat.toFixed(5)}°, {hoveredSample.lng.toFixed(5)}°
            </span>
          )}
        </div>

        {/* Precision SVG Cross-Section Canvas */}
        <div className="w-full overflow-x-auto" dir="ltr">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full min-w-[680px] h-auto bg-[#080C12] border border-[#1E2A3C] rounded cursor-crosshair select-none"
            onPointerMove={handleSvgPointerMove}
            onPointerLeave={() => setHoverIndex(null)}
          >
            <defs>
              {/* Subtle geological lithology hatch patterns */}
              <pattern
                id="strataHatch"
                width="10"
                height="10"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(35)"
              >
                <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
              </pattern>
              <pattern id="waterHatch" width="16" height="8" patternUnits="userSpaceOnUse">
                <path
                  d="M0 4 Q4 1 8 4 T16 4"
                  fill="none"
                  stroke="rgba(56,189,248,0.28)"
                  strokeWidth="1"
                />
              </pattern>
              <linearGradient id="skyBackdrop" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0D1522" />
                <stop offset="100%" stopColor="#080C12" />
              </linearGradient>
              <clipPath id="plotClip">
                <rect x={padL} y={padT} width={plotW} height={plotH} />
              </clipPath>
            </defs>

            {/* Plot Background */}
            <rect x={padL} y={padT} width={plotW} height={plotH} fill="url(#skyBackdrop)" />

            {/* Horizontal Elevation Gridlines & Y-Axis Labels */}
            {yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={padL}
                  y1={tick.y}
                  x2={padL + plotW}
                  y2={tick.y}
                  stroke="#1C283B"
                  strokeDasharray="3 4"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={tick.y + 4}
                  textAnchor="end"
                  fill="#94A3B8"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tick.elev}m
                </text>
              </g>
            ))}

            {/* Vertical Distance Gridlines & X-Axis Labels */}
            {xTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={tick.x}
                  y1={padT}
                  x2={tick.x}
                  y2={padT + plotH}
                  stroke="#182233"
                  strokeWidth="1"
                />
                <text
                  x={tick.x}
                  y={padT + plotH + 18}
                  textAnchor="middle"
                  fill="#94A3B8"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tick.distM}m
                </text>
              </g>
            ))}

            {/* Clipped Geological Strata + Surface + Targets */}
            <g clipPath="url(#plotClip)">
              {/* Stratified Subsurface Polygons */}
              {showStrata &&
                stratumPolygons.map(({ stratum, points }, idx) => (
                  <g key={idx}>
                    <polygon
                      points={points}
                      fill={stratum.colorHex || '#475569'}
                      fillOpacity={stratum.waterBearing ? 0.58 : 0.45}
                      stroke="rgba(15,23,42,0.75)"
                      strokeWidth="1"
                    />
                    <polygon
                      points={points}
                      fill={stratum.waterBearing ? 'url(#waterHatch)' : 'url(#strataHatch)'}
                    />
                  </g>
                ))}

              {/* Simple Subsurface Fill when Strata toggled off */}
              {!showStrata && samples.length >= 2 && (
                <polygon
                  points={`${surfacePolyline} ${mapX(1).toFixed(1)},${(padT + plotH).toFixed(1)} ${mapX(0).toFixed(1)},${(padT + plotH).toFixed(1)}`}
                  fill="#162133"
                  fillOpacity="0.8"
                />
              )}

              {/* Estimated Groundwater Table Line */}
              {showWaterTable && waterTablePolyline && (
                <polyline
                  points={waterTablePolyline}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2"
                  strokeDasharray="6 4"
                />
              )}

              {/* Primary Terrain Elevation Surface Contour Line */}
              {surfacePolyline && (
                <polyline
                  points={surfacePolyline}
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                />
              )}

              {/* Projected Subsurface Targets onto the Cross-Section Cut Plane */}
              {showTargets &&
                projectedTargets.map((proj) => {
                  const cx = mapX(proj.t);
                  const surfY = mapY(proj.surfaceElevation);
                  const cy = mapY(proj.targetElevation);
                  const color = TARGET_COLOR[proj.target.type];
                  const isSel = proj.target.id === selectedProjectedId;
                  const rx = Math.max(
                    8,
                    Math.min(44, (proj.target.radiusMeters / Math.max(100, totalDistanceM)) * plotW)
                  );
                  const ry = Math.max(
                    6,
                    Math.min(22, (proj.target.heightMeters / elevSpan) * plotH)
                  );

                  return (
                    <g
                      key={proj.target.id}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedProjectedId(proj.target.id);
                      }}
                    >
                      {/* Vertical depth drop line from surface to target */}
                      <line
                        x1={cx}
                        y1={surfY}
                        x2={cx}
                        y2={cy}
                        stroke={color}
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                        opacity="0.85"
                      />
                      {/* Target cross-section anomaly body */}
                      <ellipse
                        cx={cx}
                        cy={cy}
                        rx={rx}
                        ry={ry}
                        fill={color}
                        fillOpacity={isSel ? 0.45 : 0.25}
                        stroke={color}
                        strokeWidth={isSel ? 2.5 : 1.5}
                      />
                      <circle cx={cx} cy={cy} r={3.5} fill={color} />
                      <text
                        x={cx}
                        y={cy - ry - 5}
                        textAnchor="middle"
                        fill="#F8FAFC"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        -{proj.target.depthMeters}m
                      </text>
                    </g>
                  );
                })}

              {/* Interactive Hover Borehole Vertical Crosshair */}
              {hoveredSample && (
                <g pointerEvents="none">
                  <line
                    x1={mapX(hoveredSample.t)}
                    y1={padT}
                    x2={mapX(hoveredSample.t)}
                    y2={padT + plotH}
                    stroke="#F43F5E"
                    strokeWidth="1.4"
                    strokeDasharray="4 3"
                  />
                  <circle
                    cx={mapX(hoveredSample.t)}
                    cy={mapY(hoveredSample.elevation)}
                    r="5"
                    fill="#F43F5E"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                </g>
              )}
            </g>

            {/* Endpoint Markers A and B */}
            <text
              x={padL + 6}
              y={padT + 16}
              fill="#F59E0B"
              fontSize="12"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              A (0m)
            </text>
            <text
              x={padL + plotW - 6}
              y={padT + 16}
              textAnchor="end"
              fill="#38BDF8"
              fontSize="12"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              B ({totalDistanceM}m)
            </text>

            {/* Axis Titles */}
            <text
              x={padL + plotW / 2}
              y={svgH - 6}
              textAnchor="middle"
              fill="#64748B"
              fontSize="11"
              fontFamily="IBM Plex Sans Arabic, sans-serif"
            >
              المسافة الأفقية على طول المقطع (متر)
            </text>
          </svg>
        </div>

        {/* Selected Projected Target Detail Strip */}
        {selectedProjected && (
          <div className="bg-[#121C2B] border border-amber-500/50 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: TARGET_COLOR[selectedProjected.target.type] }}
                />
                <strong className="text-slate-100">{selectedProjected.target.label}</strong>
                <span className="text-slate-600">·</span>
                <span className="text-amber-300">
                  {TARGET_LABEL_AR[selectedProjected.target.type]}
                </span>
                <span className="text-slate-600">·</span>
                <span className="font-mono text-slate-300 tabular-nums">
                  عند المسافة {selectedProjected.distanceM} م · العمق -{selectedProjected.target.depthMeters} م
                  (منسوب {selectedProjected.targetElevation} م فوق البحر)
                </span>
              </div>
              <p className="text-slate-400">{selectedProjected.target.description}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onInspectTargetIn3D && (
                <button
                  type="button"
                  onClick={() => onInspectTargetIn3D(selectedProjected.target)}
                  className="px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors"
                >
                  فحص الهدف في 3D
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedProjectedId(null)}
                className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-white"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}

        {/* Strata Legend Strip */}
        {showStrata && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 border-t border-[#1D2A3D] text-[11px] text-slate-300">
            {strata.map((s, idx) => (
              <div key={idx} className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-3 rounded-xs shrink-0 border border-slate-700"
                  style={{ backgroundColor: s.colorHex || '#64748B' }}
                />
                <span>{s.name}</span>
                <span className="font-mono text-slate-500 tabular-nums">
                  ({s.depthFromM}–{s.depthToM}م)
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
