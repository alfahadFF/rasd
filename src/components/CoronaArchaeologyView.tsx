import { ownerFetch } from '../firebase';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Columns2,
  Compass,
  Crosshair,
  Download,
  Eye,
  Film,
  Layers,
  Loader2,
  Magnet,
  MapPin,
  Radio,
  RefreshCw,
  Satellite,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Target,
} from 'lucide-react';
import { wgs84MetersPerDegLat, wgs84MetersPerDegLng } from '../utils/geodesy';
import { SpectralIsolationFilterPanel } from './SpectralIsolationFilterPanel';
import type {
  AncientTombCandidate,
  ArchaeologySuiteReport,
  CoronaScenesResponse,
  GeoCoordinates,
  LootingTargetAssessment,
  ProjectedMapPoint,
  SiteAnalysisReport,
  SmallMetalAnomalyZone,
  SubsurfaceShapeKind,
} from '../types/geo';

interface CoronaArchaeologyViewProps {
  coordinates: GeoCoordinates;
  radiusMeters: number;
  polygonVertices?: GeoCoordinates[];
  report: SiteAnalysisReport | null;
  onProjectPointToMap?: (pt: ProjectedMapPoint) => void;
}

type ArchSubTab = 'strata' | 'multi_angle' | 'tombs' | 'mineral_looting' | 'small_metal' | 'satellites';
type CompareMode = 'blend' | 'split';

interface LayerOption {
  id: string;
  label: string;
  shortLabel: string;
  kind: 'corona_wms' | 'sentinel2_xyz' | 'esri_modern';
  url: string;
  wmsLayerName?: string;
  maxNativeZoom: number;
  year: number;
}

const ESRI_MODERN_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildFieldMicroGridKml(
  center: GeoCoordinates,
  locationName: string,
  smallMetalZones: SmallMetalAnomalyZone[],
  tombs: AncientTombCandidate[],
  lootingZones: LootingTargetAssessment[]
): string {
  const halfSpanM = 20; // 40m x 40m high-precision walking grid
  const stepM = 2; // 2m lane spacing for VLF / PI / GPR field verification
  const metersPerDegLat = wgs84MetersPerDegLat(center.lat);
  const metersPerDegLng = Math.max(wgs84MetersPerDegLng(center.lat), 1000);

  const linesXml: string[] = [];
  for (let offset = -halfSpanM; offset <= halfSpanM; offset += stepM) {
    // North-South line
    const lngLine = center.lng + offset / metersPerDegLng;
    const latSouth = center.lat - halfSpanM / metersPerDegLat;
    const latNorth = center.lat + halfSpanM / metersPerDegLat;
    linesXml.push(
      `<Placemark><name>NS ${offset}m</name><styleUrl>#gridLine</styleUrl><LineString><tessellate>1</tessellate><coordinates>${lngLine.toFixed(6)},${latSouth.toFixed(6)},0 ${lngLine.toFixed(6)},${latNorth.toFixed(6)},0</coordinates></LineString></Placemark>`
    );
    // East-West line
    const latLine = center.lat + offset / metersPerDegLat;
    const lngWest = center.lng - halfSpanM / metersPerDegLng;
    const lngEast = center.lng + halfSpanM / metersPerDegLng;
    linesXml.push(
      `<Placemark><name>EW ${offset}m</name><styleUrl>#gridLine</styleUrl><LineString><tessellate>1</tessellate><coordinates>${lngWest.toFixed(6)},${latLine.toFixed(6)},0 ${lngEast.toFixed(6)},${latLine.toFixed(6)},0</coordinates></LineString></Placemark>`
    );
  }

  const metalXml = smallMetalZones
    .map(
      (z) =>
        `<Placemark><name>${escapeXml(z.label)}</name><description>${escapeXml(
          `${z.natureClassification} | عمق ~${z.approxDepthM}م | تمعدن متداخل ${z.mineralizationInterferencePct}% | الجهاز المقترح: ${z.recommendedDetectorMode}`
        )}</description><styleUrl>#metalPin</styleUrl><Point><coordinates>${z.lng.toFixed(6)},${z.lat.toFixed(6)},0</coordinates></Point></Placemark>`
    )
    .join('\n');

  const tombXml = tombs
    .map(
      (t) =>
        `<Placemark><name>${escapeXml(t.title)}</name><description>${escapeXml(
          `${t.tombType} (${t.eraHint}) | عمق ~${t.approxDepthM}م | الحالة: ${t.lootingStatus}`
        )}</description><styleUrl>#tombPin</styleUrl><Point><coordinates>${t.lng.toFixed(6)},${t.lat.toFixed(6)},0</coordinates></Point></Placemark>`
    )
    .join('\n');

  const lootingXml = lootingZones
    .map(
      (l) =>
        `<Placemark><name>${escapeXml(l.zoneName)}</name><description>${escapeXml(
          `${l.status} | اضطراب ${l.disturbancePct}% | ${l.coronaVsModernNote}`
        )}</description><styleUrl>#lootingPin</styleUrl><Point><coordinates>${l.lng.toFixed(6)},${l.lat.toFixed(6)},0</coordinates></Point></Placemark>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(`شبكة المسح الميداني 2م×2م — ${locationName}`)}</name>
    <Style id="gridLine"><LineStyle><color>9900c8ff</color><width>1</width></LineStyle></Style>
    <Style id="metalPin"><IconStyle><color>ff00e5ff</color><scale>1.0</scale></IconStyle></Style>
    <Style id="tombPin"><IconStyle><color>ff24bffb</color><scale>1.1</scale></IconStyle></Style>
    <Style id="lootingPin"><IconStyle><color>ff5e3ff4</color><scale>1.0</scale></IconStyle></Style>
    <Folder>
      <name>شبكة المشي الميداني 2م × 2م (40م × 40م)</name>
      ${linesXml.join('\n')}
    </Folder>
    <Folder>
      <name>نطاقات الشذوذ المعدني والتمعدن</name>
      ${metalXml}
    </Folder>
    <Folder>
      <name>مؤشرات المقابر والفراغات</name>
      ${tombXml}
    </Folder>
    <Folder>
      <name>تقييم الحفظ والنبش</name>
      ${lootingXml}
    </Folder>
  </Document>
</kml>`;
}

function createTileLayerForOption(opt: LayerOption, paneName?: string): L.Layer {
  const baseOpts = paneName ? { pane: paneName } : {};
  if (opt.kind === 'corona_wms' && opt.wmsLayerName) {
    return L.tileLayer.wms(opt.url, {
      ...baseOpts,
      layers: opt.wmsLayerName,
      format: 'image/png',
      transparent: true,
      version: '1.1.1',
      maxZoom: 21,
      maxNativeZoom: opt.maxNativeZoom,
      attribution: 'CAST CORONA Atlas (1960–1972)',
    });
  }
  return L.tileLayer(opt.url, {
    ...baseOpts,
    maxZoom: 21,
    maxNativeZoom: opt.maxNativeZoom,
    attribution: opt.kind === 'sentinel2_xyz' ? 'EOX Sentinel-2 Cloudless' : 'Esri World Imagery',
  });
}

function disturbanceToneClass(status: string): string {
  if (status.includes('سليم')) return 'text-emerald-400';
  if (status.includes('مسروق') || status.includes('نبش') || status.includes('قطع')) return 'text-rose-400';
  return 'text-amber-300';
}

export function CoronaArchaeologyView({
  coordinates,
  radiusMeters,
  polygonVertices,
  report,
  onProjectPointToMap,
}: CoronaArchaeologyViewProps) {
  const [coronaData, setCoronaData] = useState<CoronaScenesResponse | null>(null);
  const [coronaLoading, setCoronaLoading] = useState(false);
  const [coronaError, setCoronaError] = useState<string | null>(null);

  const [suite, setSuite] = useState<ArchaeologySuiteReport | null>(null);
  const [suiteLoading, setSuiteLoading] = useState(false);
  const [suiteError, setSuiteError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ArchSubTab>('strata');
  const [simOffNadirDeg, setSimOffNadirDeg] = useState<number>(16.5);
  const [selectedStratumCode, setSelectedStratumCode] = useState<string | null>(null);

  // Comparison map controls
  const [compareMode, setCompareMode] = useState<CompareMode>('blend');
  const [historicalLayerId, setHistoricalLayerId] = useState<string>('');
  const [modernLayerId, setModernLayerId] = useState<string>('esri_2026');
  const [blendOpacity, setBlendOpacity] = useState<number>(82);
  const [filmContrast, setFilmContrast] = useState<number>(118);
  const [filmBrightness, setFilmBrightness] = useState<number>(102);
  const [showOverlayPins, setShowOverlayPins] = useState<boolean>(true);
  const [projectedNotice, setProjectedNotice] = useState<string | null>(null);

  // Leaflet refs
  const primaryMapElRef = useRef<HTMLDivElement | null>(null);
  const secondaryMapElRef = useRef<HTMLDivElement | null>(null);
  const primaryMapRef = useRef<L.Map | null>(null);
  const secondaryMapRef = useRef<L.Map | null>(null);
  const primaryBaseLayerRef = useRef<L.Layer | null>(null);
  const primaryHistLayerRef = useRef<L.Layer | null>(null);
  const secondaryLayerRef = useRef<L.Layer | null>(null);
  const primaryOverlaysRef = useRef<L.LayerGroup | null>(null);
  const secondaryOverlaysRef = useRef<L.LayerGroup | null>(null);
  const syncingRef = useRef(false);

  const fetchAllData = useCallback(
    async (forceRefresh = false) => {
      setCoronaLoading(true);
      setSuiteLoading(true);
      setCoronaError(null);
      setSuiteError(null);

      const coronaPromise = ownerFetch('/api/corona-scenes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: coordinates.lat, lng: coordinates.lng }),
      })
        .then(async (res) => {
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || 'تعذر جلب مشاهد كورونا والأقمار السنوية.');
          setCoronaData(json as CoronaScenesResponse);
        })
        .catch((err) => {
          setCoronaError(err instanceof Error ? err.message : 'تعذر تحميل مشاهد كورونا.');
        })
        .finally(() => setCoronaLoading(false));

      const suitePromise = ownerFetch('/api/archaeology-suite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: coordinates.lat,
          lng: coordinates.lng,
          radiusMeters,
          forceRefresh,
        }),
      })
        .then(async (res) => {
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || 'تعذر إجراء التحليل الطبقي الأثري الشامل.');
          const parsed = json as ArchaeologySuiteReport;
          setSuite(parsed);
          if (parsed.archaeologicalStrata.length > 0) {
            setSelectedStratumCode(parsed.archaeologicalStrata[0].levelCode);
          }
        })
        .catch((err) => {
          setSuiteError(err instanceof Error ? err.message : 'تعذر تحميل التقرير الأثري الشامل.');
        })
        .finally(() => setSuiteLoading(false));

      await Promise.all([coronaPromise, suitePromise]);
    },
    [coordinates.lat, coordinates.lng, radiusMeters]
  );

  useEffect(() => {
    void fetchAllData(false);
  }, [fetchAllData]);

  // Build available satellite layers list (CORONA 1960–1972 + Sentinel-2 2017–2024 + Modern Esri 2026)
  const layerOptions = useMemo<LayerOption[]>(() => {
    const opts: LayerOption[] = [];
    if (coronaData?.coronaScenes?.length) {
      for (const s of coronaData.coronaScenes) {
        opts.push({
          id: `corona_${s.id}`,
          label: `CORONA ${s.year} · ${s.dateLabel}${s.lookAngleLabel ? ` · ${s.lookAngleLabel}` : ''} (${s.cameraType})`,
          shortLabel: `كورونا ${s.year}${
            s.lookAngleLabel?.includes('Fore')
              ? ' أمامي'
              : s.lookAngleLabel?.includes('Aft')
                ? ' خلفي'
                : ''
          }`,
          kind: 'corona_wms',
          url: s.wmsUrl,
          wmsLayerName: s.layerName,
          maxNativeZoom: 17,
          year: s.year,
        });
      }
    }
    const sentinelList = coronaData?.sentinelAnnualLayers ?? [
      2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024,
    ].map((year) => ({
      year,
      source: 'sentinel2_eox' as const,
      label: `Sentinel-2 (${year})`,
      tileUrl: `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${year}_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg`,
      maxNativeZoom: 14,
    }));

    for (const s2 of sentinelList) {
      opts.push({
        id: `s2_${s2.year}`,
        label: `Sentinel-2 Cloudless · عام ${s2.year}`,
        shortLabel: `سنتينل ${s2.year}`,
        kind: 'sentinel2_xyz',
        url: s2.tileUrl,
        maxNativeZoom: s2.maxNativeZoom || 14,
        year: s2.year,
      });
    }

    opts.push({
      id: 'esri_2026',
      label: 'صورة فضائية حديثة عالية الدقة (Esri 2026)',
      shortLabel: 'حديث 2026',
      kind: 'esri_modern',
      url: ESRI_MODERN_URL,
      maxNativeZoom: 17,
      year: 2026,
    });

    return opts;
  }, [coronaData]);

  // Automatically pick best default historical layer (first real CORONA scene if available, else Sentinel-2 2017)
  useEffect(() => {
    if (layerOptions.length === 0) return;
    const stillValid = layerOptions.some((o) => o.id === historicalLayerId);
    if (!stillValid) {
      const firstCorona = layerOptions.find((o) => o.kind === 'corona_wms');
      const fallbackS2 = layerOptions.find((o) => o.id === 's2_2017') ?? layerOptions[0];
      setHistoricalLayerId((firstCorona ?? fallbackS2).id);
    }
  }, [layerOptions, historicalLayerId]);

  const activeHistoricalLayer = useMemo(
    () => layerOptions.find((o) => o.id === historicalLayerId) ?? layerOptions[0] ?? null,
    [layerOptions, historicalLayerId]
  );

  const activeModernLayer = useMemo(
    () => layerOptions.find((o) => o.id === modernLayerId) ?? layerOptions[layerOptions.length - 1] ?? null,
    [layerOptions, modernLayerId]
  );

  // Initialize Primary Leaflet Map (always mounted)
  useEffect(() => {
    const el = primaryMapElRef.current;
    if (!el || primaryMapRef.current) return;

    const initialZoom = radiusMeters <= 60 ? 17 : radiusMeters <= 200 ? 16 : 15;
    const map = L.map(el, {
      center: [coordinates.lat, coordinates.lng],
      zoom: initialZoom,
      minZoom: 4,
      maxZoom: 21,
      zoomControl: true,
    });

    // Dedicated historical pane so opacity + contrast/brightness filter only affect historical tiles
    const histPane = map.createPane('historicalPane');
    histPane.style.zIndex = '260';

    // Always keep Esri underlay on tilePane so CORONA film edges never expose blank grey canvas
    const underlay = L.tileLayer(ESRI_MODERN_URL, {
      maxZoom: 21,
      maxNativeZoom: 17,
      attribution: 'Esri World Imagery',
    });
    underlay.addTo(map);
    primaryBaseLayerRef.current = underlay;

    primaryOverlaysRef.current = L.layerGroup().addTo(map);
    primaryMapRef.current = map;

    let rafId = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (primaryMapRef.current) {
          primaryMapRef.current.invalidateSize({ animate: false });
        }
      });
    });
    observer.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      map.remove();
      primaryMapRef.current = null;
      primaryBaseLayerRef.current = null;
      primaryHistLayerRef.current = null;
      primaryOverlaysRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize / Tear down Secondary Leaflet Map in Split Mode
  useEffect(() => {
    if (compareMode !== 'split') {
      if (secondaryMapRef.current) {
        secondaryMapRef.current.remove();
        secondaryMapRef.current = null;
        secondaryLayerRef.current = null;
        secondaryOverlaysRef.current = null;
      }
      return;
    }

    const el = secondaryMapElRef.current;
    if (!el || secondaryMapRef.current) return;

    const pMap = primaryMapRef.current;
    const startCenter = pMap ? pMap.getCenter() : L.latLng(coordinates.lat, coordinates.lng);
    const startZoom = pMap ? pMap.getZoom() : 16;

    const sMap = L.map(el, {
      center: startCenter,
      zoom: startZoom,
      minZoom: 4,
      maxZoom: 21,
      zoomControl: false,
    });

    secondaryOverlaysRef.current = L.layerGroup().addTo(sMap);
    secondaryMapRef.current = sMap;

    const syncFromPrimary = () => {
      if (syncingRef.current || !primaryMapRef.current || !secondaryMapRef.current) return;
      syncingRef.current = true;
      secondaryMapRef.current.setView(
        primaryMapRef.current.getCenter(),
        primaryMapRef.current.getZoom(),
        { animate: false }
      );
      syncingRef.current = false;
    };

    const syncFromSecondary = () => {
      if (syncingRef.current || !primaryMapRef.current || !secondaryMapRef.current) return;
      syncingRef.current = true;
      primaryMapRef.current.setView(
        secondaryMapRef.current.getCenter(),
        secondaryMapRef.current.getZoom(),
        { animate: false }
      );
      syncingRef.current = false;
    };

    pMap?.on('move zoom', syncFromPrimary);
    sMap.on('move zoom', syncFromSecondary);

    let rafId = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        secondaryMapRef.current?.invalidateSize({ animate: false });
        primaryMapRef.current?.invalidateSize({ animate: false });
      });
    });
    observer.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      pMap?.off('move zoom', syncFromPrimary);
      sMap.off('move zoom', syncFromSecondary);
      sMap.remove();
      secondaryMapRef.current = null;
      secondaryLayerRef.current = null;
      secondaryOverlaysRef.current = null;
    };
  }, [compareMode, coordinates.lat, coordinates.lng]);

  // Recenter maps when coordinates or radius change
  useEffect(() => {
    const targetZoom = radiusMeters <= 60 ? 17 : radiusMeters <= 200 ? 16 : 15;
    primaryMapRef.current?.setView([coordinates.lat, coordinates.lng], targetZoom, { animate: false });
    secondaryMapRef.current?.setView([coordinates.lat, coordinates.lng], targetZoom, {
      animate: false,
    });
  }, [coordinates.lat, coordinates.lng, radiusMeters]);

  // Swap tile layers whenever active layers or compareMode change
  useEffect(() => {
    const pMap = primaryMapRef.current;
    if (!pMap || !activeHistoricalLayer || !activeModernLayer) return;

    // 1. Update base layer on primary map (Modern layer in Blend mode; Esri fallback in Split mode)
    if (primaryBaseLayerRef.current) {
      pMap.removeLayer(primaryBaseLayerRef.current);
      primaryBaseLayerRef.current = null;
    }
    const baseOpt: LayerOption =
      compareMode === 'blend'
        ? activeModernLayer
        : {
            id: 'esri_underlay',
            label: 'Esri',
            shortLabel: 'Esri',
            kind: 'esri_modern',
            url: ESRI_MODERN_URL,
            maxNativeZoom: 17,
            year: 2026,
          };
    const nextBase = createTileLayerForOption(baseOpt);
    nextBase.addTo(pMap);
    primaryBaseLayerRef.current = nextBase;

    // 2. Update historical layer on primary map's historicalPane
    if (primaryHistLayerRef.current) {
      pMap.removeLayer(primaryHistLayerRef.current);
      primaryHistLayerRef.current = null;
    }
    const nextHist = createTileLayerForOption(activeHistoricalLayer, 'historicalPane');
    nextHist.addTo(pMap);
    primaryHistLayerRef.current = nextHist;

    // 3. Update secondary map layer (Split mode -> Modern/Comparison layer)
    const sMap = secondaryMapRef.current;
    if (compareMode === 'split' && sMap) {
      if (secondaryLayerRef.current) {
        sMap.removeLayer(secondaryLayerRef.current);
        secondaryLayerRef.current = null;
      }
      const nextSec = createTileLayerForOption(activeModernLayer);
      nextSec.addTo(sMap);
      secondaryLayerRef.current = nextSec;
    }
  }, [activeHistoricalLayer, activeModernLayer, compareMode]);

  // Apply live opacity + film contrast/brightness to historicalPane without rebuilding tiles
  useEffect(() => {
    const pMap = primaryMapRef.current;
    if (!pMap) return;
    const histPane = pMap.getPane('historicalPane');
    if (!histPane) return;
    histPane.style.opacity = compareMode === 'blend' ? String(blendOpacity / 100) : '1';
    histPane.style.filter = `contrast(${filmContrast}%) brightness(${filmBrightness}%)`;
  }, [compareMode, blendOpacity, filmContrast, filmBrightness]);

  // Draw study boundary + click-only markers on both maps
  useEffect(() => {
    const drawIntoGroup = (group: L.LayerGroup | null) => {
      if (!group) return;
      group.clearLayers();

      // Study boundary (Polygon AOI or Survey Circle)
      if (polygonVertices && polygonVertices.length >= 3) {
        L.polygon(
          polygonVertices.map((v) => [v.lat, v.lng] as [number, number]),
          {
            color: '#f59e0b',
            weight: 2,
            fillColor: '#f59e0b',
            fillOpacity: 0.06,
            dashArray: '5 4',
          }
        ).addTo(group);
      } else {
        L.circle([coordinates.lat, coordinates.lng], {
          radius: radiusMeters,
          color: '#f59e0b',
          weight: 1.5,
          fillColor: '#f59e0b',
          fillOpacity: 0.04,
          dashArray: '5 5',
        }).addTo(group);
      }

      // Center crosshair marker
      L.circleMarker([coordinates.lat, coordinates.lng], {
        radius: 5,
        color: '#f8fafc',
        weight: 2,
        fillColor: '#f59e0b',
        fillOpacity: 0.95,
      })
        .bindPopup(
          `<div dir="rtl" style="font-family:sans-serif;font-size:12px;color:#e2e8f0;min-width:170px">
            <div style="font-weight:700;color:#fbbf24;margin-bottom:3px">مركز الدراسة</div>
            <div style="font-family:monospace;direction:ltr;text-align:right">${coordinates.lat.toFixed(5)}, ${coordinates.lng.toFixed(5)}</div>
          </div>`,
          { className: 'rasid-dark-popup' }
        )
        .addTo(group);

      if (!showOverlayPins || !suite) return;

      // Tomb candidates (amber diamonds - click-only popup, zero persistent overlapping labels)
      for (const tomb of suite.tombCandidates) {
        const icon = L.divIcon({
          className: 'corona-tomb-pin',
          html: `<div style="width:14px;height:14px;background:#f59e0b;border:2px solid #080C12;transform:rotate(45deg);box-shadow:0 0 0 1px rgba(245,158,11,0.75);"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
        L.marker([tomb.lat, tomb.lng], { icon })
          .bindPopup(
            `<div dir="rtl" style="font-family:sans-serif;font-size:12px;color:#e2e8f0;max-width:250px;line-height:1.5">
              <div style="font-weight:700;color:#fbbf24">${tomb.title}</div>
              <div style="color:#94a3b8;font-size:11px;margin-top:2px">${tomb.tombType} · ${tomb.eraHint}</div>
              <div style="margin-top:4px;font-size:11px">العمق التقريبي: <strong>${tomb.approxDepthM} م</strong> · الأبعاد: <strong>${tomb.approxDimensions}</strong></div>
              <div style="margin-top:3px;font-size:11px;color:#cbd5e1">${tomb.soilAndVoidSignature}</div>
              <div style="margin-top:4px;font-size:11px;color:${
                tomb.lootingStatus.includes('سليم') ? '#34d399' : '#fb7185'
              }">الحالة: ${tomb.lootingStatus} · ثقة ${tomb.confidencePct}%</div>
            </div>`,
            { className: 'rasid-dark-popup' }
          )
          .addTo(group);
      }

      // Small-metal priority zones (cyan circles - click-only popup)
      for (const z of suite.smallMetalZones) {
        L.circleMarker([z.lat, z.lng], {
          radius: 6,
          color: '#22d3ee',
          weight: 2,
          fillColor: '#083344',
          fillOpacity: 0.9,
        })
          .bindPopup(
            `<div dir="rtl" style="font-family:sans-serif;font-size:12px;color:#e2e8f0;max-width:250px;line-height:1.5">
              <div style="font-weight:700;color:#22d3ee">${z.label}</div>
              <div style="font-size:11px;color:#94a3b8;margin-top:2px">${z.natureClassification} · ${z.estimatedSizeClass}</div>
              <div style="margin-top:4px;font-size:11px">عمق مرجّح: <strong>${z.approxDepthM} م</strong> · تداخل التمعدن: <strong>${z.mineralizationInterferencePct}%</strong></div>
              <div style="margin-top:3px;font-size:11px;color:#cbd5e1">${z.recommendedDetectorMode}</div>
            </div>`,
            { className: 'rasid-dark-popup' }
          )
          .addTo(group);
      }

      // Looting / disturbance zones (rose rings - click-only popup)
      for (const l of suite.lootingOverview.assessments) {
        const isIntact = l.status.includes('سليم');
        L.circleMarker([l.lat, l.lng], {
          radius: 7,
          color: isIntact ? '#10b981' : '#f43f5e',
          weight: 2,
          fillColor: isIntact ? '#064e3b' : '#4c0519',
          fillOpacity: 0.72,
        })
          .bindPopup(
            `<div dir="rtl" style="font-family:sans-serif;font-size:12px;color:#e2e8f0;max-width:250px;line-height:1.5">
              <div style="font-weight:700;color:${isIntact ? '#34d399' : '#fb7185'}">${l.zoneName}</div>
              <div style="font-size:11px;margin-top:2px">${l.status} · مؤشر اضطراب <strong>${l.disturbancePct}%</strong></div>
              <div style="margin-top:4px;font-size:11px;color:#cbd5e1">${l.coronaVsModernNote}</div>
            </div>`,
            { className: 'rasid-dark-popup' }
          )
          .addTo(group);
      }
    };

    drawIntoGroup(primaryOverlaysRef.current);
    drawIntoGroup(secondaryOverlaysRef.current);
  }, [coordinates.lat, coordinates.lng, radiusMeters, polygonVertices, showOverlayPins, suite, compareMode]);

  const handleFocusOnMap = (lat: number, lng: number) => {
    primaryMapRef.current?.setView([lat, lng], Math.max(primaryMapRef.current.getZoom(), 18), {
      animate: true,
    });
    secondaryMapRef.current?.setView([lat, lng], Math.max(secondaryMapRef.current.getZoom(), 18), {
      animate: true,
    });
  };

  const handleProjectPoint = (pt: ProjectedMapPoint) => {
    const anchored: ProjectedMapPoint = {
      ...pt,
      originCenter: pt.originCenter ?? coordinates,
    };
    if (onProjectPointToMap) {
      onProjectPointToMap(anchored);
    } else {
      setProjectedNotice(`تم حفظ النقطة «${anchored.label}» (${anchored.lat.toFixed(6)}, ${anchored.lng.toFixed(6)}).`);
      window.setTimeout(() => setProjectedNotice(null), 4000);
    }
  };

  const handleExportMicroGridKml = () => {
    if (!suite) return;
    const kml = buildFieldMicroGridKml(
      coordinates,
      suite.locationName || report?.locationName || 'Rasid-Alpha-Site',
      suite.smallMetalZones,
      suite.tombCandidates,
      suite.lootingOverview.assessments
    );
    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `field-microgrid-2m-${coordinates.lat.toFixed(4)}-${coordinates.lng.toFixed(4)}.kml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedStratum = useMemo(() => {
    if (!suite?.archaeologicalStrata?.length) return null;
    return (
      suite.archaeologicalStrata.find((s) => s.levelCode === selectedStratumCode) ??
      suite.archaeologicalStrata[0]
    );
  }, [suite, selectedStratumCode]);

  const totalArchDepth = useMemo(() => {
    if (!suite?.archaeologicalStrata?.length) return 10;
    return Math.max(
      4,
      ...suite.archaeologicalStrata.map((s) => Number(s.depthToM) || 0)
    );
  }, [suite]);

  const timelineQuickButtons = useMemo(() => {
    const coronaFirst = layerOptions.find((o) => o.kind === 'corona_wms');
    const s2Years = layerOptions.filter((o) => o.kind === 'sentinel2_xyz');
    const items: LayerOption[] = [];
    if (coronaFirst) items.push(coronaFirst);
    items.push(...s2Years);
    return items;
  }, [layerOptions]);

  return (
    <div className="max-w-7xl mx-auto w-full px-5 py-6 space-y-6">
      {/* Header Summary Strip */}
      <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <h1 className="text-lg font-bold text-slate-100 leading-snug">
              أطلس كورونا التاريخي (1960–1972) والتحليل الطبقي الأثري والمقابر والتمعدن
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="text-slate-200 font-medium">
                {suite?.locationName || report?.locationName || 'الموقع المدروس'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-amber-300 tabular-nums" dir="ltr">
                {coordinates.lat.toFixed(5)}°, {coordinates.lng.toFixed(5)}°
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                نطاق {radiusMeters * 2}×{radiusMeters * 2} م
              </span>
              {coronaData && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      coronaData.coronaAvailable ? 'text-emerald-400 font-medium' : 'text-amber-300'
                    }
                  >
                    {coronaData.coronaAvailable
                      ? `${coronaData.coronaScenes.length} مشهد كورونا تاريخي${
                          coronaData.stereoPairAvailable ? ' (زوج ستيريو Fore/Aft متاح)' : ' متاح مباشرة'
                        }`
                      : 'مقارنة عبر Sentinel-2 السنوي (2017–2024)'}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!suite}
              onClick={handleExportMicroGridKml}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#141E2E] hover:bg-[#1B2940] disabled:opacity-50 text-sky-300 border border-sky-500/40 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير شبكة مسح 2م×2م (KML)</span>
            </button>
            <button
              type="button"
              disabled={suiteLoading || coronaLoading}
              onClick={() => void fetchAllData(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#080C12] hover:bg-[#141E2E] disabled:opacity-50 text-slate-200 border border-[#223044] rounded-md transition-colors whitespace-nowrap"
            >
              {suiteLoading || coronaLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>تحديث التحليل</span>
            </button>
          </div>
        </div>

        {/* 4 Key Telemetry KPIs */}
        {suite && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#1A2434]">
            <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
              <div className="text-[11px] text-slate-400">نسبة التمعدن الطبيعي في الصخر</div>
              <div className="text-lg font-mono font-semibold text-amber-300 mt-0.5 tabular-nums">
                {suite.mineralizationBreakdown.naturalMineralizationPct}%
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                شذوذ معدني موضعي:{' '}
                <span className="font-mono text-sky-300 tabular-nums">
                  {suite.mineralizationBreakdown.localizedMetalAnomalyPct}%
                </span>{' '}
                · ضجيج: {suite.mineralizationBreakdown.magneticNoiseLevel}
              </div>
            </div>

            <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
              <div className="text-[11px] text-slate-400">حالة الحفظ مقابل الأهداف المسروقة</div>
              <div className="text-lg font-mono font-semibold text-emerald-400 mt-0.5 tabular-nums">
                {suite.lootingOverview.intactProbabilityPct}%{' '}
                <span className="text-xs font-sans font-normal text-slate-400">سليم مرجّح</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                مؤشر نبش/اضطراب:{' '}
                <span className="font-mono text-rose-400 tabular-nums">
                  {suite.lootingOverview.lootedOrDisturbedPct}%
                </span>
              </div>
            </div>

            <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
              <div className="text-[11px] text-slate-400">مؤشرات المقابر والفراغات الأثرية</div>
              <div className="text-lg font-mono font-semibold text-amber-300 mt-0.5 tabular-nums">
                {suite.tombCandidates.length}{' '}
                <span className="text-xs font-sans font-normal text-slate-400">مواقع مرشحة</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {suite.archaeologicalStrata.length} طبقات أثرية حتى عمق {totalArchDepth}م
              </div>
            </div>

            <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
              <div className="text-[11px] text-slate-400">الأقمار المرجعية المتصلة</div>
              <div className="text-lg font-mono font-semibold text-sky-300 mt-0.5 tabular-nums">
                {suite.referenceSatellites.length}{' '}
                <span className="text-xs font-sans font-normal text-slate-400">منظومات</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                CORONA · Sentinel-2 · Esri · GLO-30 · ERA5 · MODIS
              </div>
            </div>
          </div>
        )}
      </section>

      {projectedNotice && (
        <div className="bg-emerald-950/60 border border-emerald-500/40 rounded-md px-4 py-2.5 text-xs text-emerald-200">
          {projectedNotice}
        </div>
      )}

      {/* SECTION A: Live CORONA (1960–1972) & Annual Sentinel-2 (2017–2024) Comparison Stage */}
      <section className="bg-[#0C121C] border border-[#1E2A3C] rounded-md overflow-hidden">
        {/* Map Control Header */}
        <div className="px-4 py-3 bg-[#0A0F17] border-b border-[#1E2A3C] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Film className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-100">
                مستعرض صور كورونا التاريخية (1960–1972) والمقارنة السنوية للأقمار الصناعية
              </h2>
            </div>

            {/* Mode Switcher + Pin Toggle */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-[#080C12] border border-[#223044] rounded p-0.5">
                <button
                  type="button"
                  onClick={() => setCompareMode('blend')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    compareMode === 'blend'
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>دمج شفافية مباشر</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompareMode('split')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    compareMode === 'split'
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span>مقارنة شطرية متزامنة</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowOverlayPins((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors ${
                  showOverlayPins
                    ? 'bg-[#141E2E] border-amber-500/50 text-amber-300'
                    : 'bg-[#080C12] border-[#223044] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showOverlayPins ? 'إخفاء النقاط الأثرية' : 'إظهار النقاط الأثرية'}</span>
              </button>
            </div>
          </div>

          {/* Layer Selectors & Film Sliders */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4 space-y-1">
              <label className="block text-[11px] text-slate-400">
                الطبقة التاريخية / المقارنة الأولى (CORONA أو Sentinel-2):
              </label>
              <select
                value={historicalLayerId}
                onChange={(e) => setHistoricalLayerId(e.target.value)}
                className="w-full bg-[#080C12] border border-[#223044] focus:border-amber-500 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
              >
                {layerOptions
                  .filter((o) => o.kind !== 'esri_modern')
                  .map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
              </select>
            </div>

            <div className="md:col-span-4 space-y-1">
              <label className="block text-[11px] text-slate-400">
                الطبقة المرجعية الثانية (حديث 2026 أو سنة أخرى):
              </label>
              <select
                value={modernLayerId}
                onChange={(e) => setModernLayerId(e.target.value)}
                className="w-full bg-[#080C12] border border-[#223044] focus:border-amber-500 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
              >
                {layerOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4 grid grid-cols-2 gap-2">
              {compareMode === 'blend' ? (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">شفافية كورونا/القديم</span>
                    <span className="font-mono text-amber-300 tabular-nums">{blendOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={blendOpacity}
                    onChange={(e) => setBlendOpacity(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">سطوع الفيلم</span>
                    <span className="font-mono text-amber-300 tabular-nums">{filmBrightness}%</span>
                  </div>
                  <input
                    type="range"
                    min={75}
                    max={145}
                    value={filmBrightness}
                    onChange={(e) => setFilmBrightness(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
              )}

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">تباين الفيلم</span>
                  <span className="font-mono text-sky-300 tabular-nums">{filmContrast}%</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={190}
                  value={filmContrast}
                  onChange={(e) => setFilmContrast(Number(e.target.value))}
                  className="w-full accent-sky-400"
                />
              </div>
            </div>
          </div>

          {/* Quick Year Timeline Strip */}
          {timelineQuickButtons.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5">
              <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0 ml-1">
                تنقل سريع عبر السنوات:
              </span>
              {timelineQuickButtons.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setHistoricalLayerId(opt.id)}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    historicalLayerId === opt.id
                      ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-semibold'
                      : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Coverage Notice / Error */}
        {coronaError && (
          <div className="px-4 py-2 bg-rose-950/50 border-b border-rose-500/30 text-xs text-rose-200">
            {coronaError}
          </div>
        )}
        {coronaData?.coverageNoteAr && (
          <div className="px-4 py-2 bg-[#080C12] border-b border-[#1A2434] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>{coronaData.coverageNoteAr}</span>
            <span className="text-slate-500">
              انقر على أي علامة داخل الخريطة لعرض تفاصيل المقبرة أو الشذوذ المعدني أو النبش.
            </span>
          </div>
        )}

        {/* Map Viewport (Single Blend or Synchronized Split Side-by-Side) */}
        <div
          className={`grid ${
            compareMode === 'split' ? 'grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#1E2A3C]' : 'grid-cols-1'
          }`}
        >
          {/* Primary Map Pane */}
          <div className="relative h-[440px] bg-[#080C12]">
            <div ref={primaryMapElRef} className="w-full h-full z-0" />
            <div className="absolute top-2.5 right-2.5 z-[400] bg-[#080C12]/90 border border-[#223044] rounded px-2.5 py-1 text-[11px] text-slate-200 pointer-events-none">
              {compareMode === 'blend'
                ? `${activeHistoricalLayer?.shortLabel ?? 'تاريخي'} (${blendOpacity}%) فوق ${activeModernLayer?.shortLabel ?? 'حديث 2026'}`
                : activeHistoricalLayer?.label ?? 'الطبقة التاريخية'}
            </div>
            {coronaLoading && (
              <div className="absolute bottom-2.5 left-2.5 z-[400] bg-[#080C12]/90 border border-amber-500/40 rounded px-2.5 py-1 text-[11px] text-amber-300 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>جارٍ البحث عن مشاهد كورونا الحقيقية...</span>
              </div>
            )}
          </div>

          {/* Secondary Map Pane (Only rendered in Split Mode) */}
          {compareMode === 'split' && (
            <div className="relative h-[440px] bg-[#080C12]">
              <div ref={secondaryMapElRef} className="w-full h-full z-0" />
              <div className="absolute top-2.5 right-2.5 z-[400] bg-[#080C12]/90 border border-[#223044] rounded px-2.5 py-1 text-[11px] text-sky-300 pointer-events-none">
                {activeModernLayer?.label ?? 'صورة فضائية حديثة 2026'}
              </div>
            </div>
          )}
        </div>

        {/* Clean Unboxed Map Legend Strip */}
        <div className="px-4 py-2 bg-[#0A0F17] border-t border-[#1E2A3C] flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-amber-400 rotate-45 inline-block" />
            <span>مقبرة / فراغ أثري مرشح</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-cyan-400 bg-cyan-950 inline-block" />
            <span>نطاق شذوذ معدني / تمعدن</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-emerald-400 bg-emerald-950 inline-block" />
            <span>نطاق سليم غير منبوش</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-rose-500 bg-rose-950 inline-block" />
            <span>مؤشر حفر / نبش محتمل</span>
          </span>
        </div>
      </section>

      {/* SECTION B: Deep Archaeological & Multi-Satellite Analysis Workspace */}
      {suiteLoading && !suite && (
        <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-10 text-center space-y-3">
          <Loader2 className="w-6 h-6 text-amber-400 animate-spin mx-auto" />
          <div className="text-sm font-semibold text-slate-200">
            جارٍ بناء التحليل الطبقي الأثري وتقييم المقابر ونسبة التمعدن والأهداف المسروقة...
          </div>
          <p className="text-xs text-slate-400">
            يتم دمج نموذج الارتفاعات 9×9، رطوبة التربة ERA5، أرشيف كورونا 1960–1972، وبيانات الأقمار المرجعية.
          </p>
        </div>
      )}

      {suiteError && !suite && (
        <div className="bg-rose-950/50 border border-rose-500/40 rounded-md p-5 flex items-center justify-between gap-4 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{suiteError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchAllData(true)}
            className="px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 rounded text-rose-100 shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {suite && (
        <section className="space-y-4">
          {/* Functional Segmented Tab Bar */}
          <div className="flex items-center gap-1 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-1 overflow-x-auto">
            {(
              [
                { id: 'strata', label: 'التحليل الطبقي الأثري', icon: Layers },
                { id: 'multi_angle', label: 'تعدد الزوايا (SAR/Stereo)', icon: Sun },
                {
                  id: 'tombs',
                  label: `المقابر القديمة والفراغات (${suite.tombCandidates.length})`,
                  icon: Compass,
                },
                { id: 'mineral_looting', label: 'التمعدن والأهداف المسروقة', icon: ShieldAlert },
                {
                  id: 'small_metal',
                  label: `معادن القبور والقطع الصغيرة (${suite.smallMetalZones.length})`,
                  icon: Magnet,
                },
                {
                  id: 'satellites',
                  label: `الأقمار المرجعية (${suite.referenceSatellites.length})`,
                  icon: Satellite,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-[#141E2E]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: Archaeological Stratigraphic Analysis */}
          {activeTab === 'strata' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Visual Vertical Stratigraphic Column */}
              <div className="lg:col-span-5 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-100">العمود الطبقي الأثري (Cultural Stratigraphy)</h3>
                  <span className="text-[11px] font-mono text-amber-300 tabular-nums">
                    0.0م → {totalArchDepth}م
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  انقر على أي طبقة تاريخية لعرض تركيب التربة والدلائل الأثرية وحالة السلامة أو القطع.
                </p>

                <div className="space-y-1.5 pt-1">
                  {suite.archaeologicalStrata.map((layer) => {
                    const thickness = Math.max(0.4, layer.depthToM - layer.depthFromM);
                    const minHeightPx = Math.max(52, Math.min(108, Math.round((thickness / totalArchDepth) * 280)));
                    const isSelected = selectedStratum?.levelCode === layer.levelCode;
                    return (
                      <button
                        key={layer.levelCode}
                        type="button"
                        onClick={() => setSelectedStratumCode(layer.levelCode)}
                        style={{ minHeight: `${minHeightPx}px` }}
                        className={`w-full text-right rounded border p-3 transition-colors flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-[#141E2E] border-amber-500'
                            : 'bg-[#080C12] border-[#1E2A3C] hover:border-[#334866]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="w-3 self-stretch rounded-sm shrink-0"
                            style={{ backgroundColor: layer.colorHex || '#8b6f47' }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
                              <span className="font-mono text-amber-400">{layer.levelCode}</span>
                              <span className="truncate">{layer.eraName}</span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                              {layer.approxDateRange} ·{' '}
                              <span className={disturbanceToneClass(layer.disturbanceStatus)}>
                                {layer.disturbanceStatus}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="text-left font-mono text-[11px] text-slate-300 tabular-nums shrink-0" dir="ltr">
                          {layer.depthFromM.toFixed(1)}–{layer.depthToM.toFixed(1)} m
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Stratum Forensic Detail + Full Table */}
              <div className="lg:col-span-7 space-y-4">
                {selectedStratum && (
                  <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#1A2434]">
                      <div>
                        <div className="text-xs font-mono text-amber-400">
                          الطبقة {selectedStratum.levelCode} · {selectedStratum.approxDateRange}
                        </div>
                        <h3 className="text-base font-bold text-slate-100 mt-0.5">
                          {selectedStratum.eraName}
                        </h3>
                      </div>
                      <div className="text-left">
                        <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums" dir="ltr">
                          {selectedStratum.depthFromM.toFixed(1)} m → {selectedStratum.depthToM.toFixed(1)} m
                        </div>
                        <div className={`text-xs font-semibold mt-0.5 ${disturbanceToneClass(selectedStratum.disturbanceStatus)}`}>
                          {selectedStratum.disturbanceStatus}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1">
                        <div className="text-[11px] text-slate-400">مصفوفة التربة والرسوبيات (Soil Matrix)</div>
                        <div className="text-slate-200 leading-relaxed">{selectedStratum.soilMatrixAr}</div>
                      </div>
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1">
                        <div className="text-[11px] text-slate-400">المؤشرات الثقافية والأثرية المتوقعة</div>
                        <div className="text-amber-200 leading-relaxed">
                          {selectedStratum.culturalIndicators.join(' · ')}
                        </div>
                      </div>
                    </div>

                    <div className="text-xs text-slate-300 leading-relaxed bg-[#080C12] border border-[#1A2434] rounded p-3">
                      <span className="text-slate-400 font-semibold">القراءة الطبقية والتنقيبية: </span>
                      {selectedStratum.notes}
                    </div>
                  </div>
                )}

                {/* Compact Stratigraphic Summary Table */}
                <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#0A0F17] border-b border-[#1E2A3C] text-xs font-bold text-slate-200">
                    جدول التتابع الطبقي الأثري الكامل
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-[#080C12] text-slate-400 border-b border-[#1A2434]">
                        <tr>
                          <th className="py-2 px-3 font-medium">الرمز</th>
                          <th className="py-2 px-3 font-medium">الحقبة</th>
                          <th className="py-2 px-3 font-medium">العمق (م)</th>
                          <th className="py-2 px-3 font-medium">حالة الطبقة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1A2434]">
                        {suite.archaeologicalStrata.map((row) => (
                          <tr
                            key={row.levelCode}
                            onClick={() => setSelectedStratumCode(row.levelCode)}
                            className={`cursor-pointer transition-colors ${
                              selectedStratum?.levelCode === row.levelCode
                                ? 'bg-[#141E2E]'
                                : 'hover:bg-[#101826]'
                            }`}
                          >
                            <td className="py-2 px-3 font-mono text-amber-400">{row.levelCode}</td>
                            <td className="py-2 px-3 text-slate-200">{row.eraName}</td>
                            <td className="py-2 px-3 font-mono text-slate-300 tabular-nums" dir="ltr">
                              {row.depthFromM.toFixed(1)}–{row.depthToM.toFixed(1)}
                            </td>
                            <td className={`py-2 px-3 font-medium ${disturbanceToneClass(row.disturbanceStatus)}`}>
                              {row.disturbanceStatus}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1b: Multi-Angle Satellite Exploitation (CORONA Fore/Aft Stereo + Dual-Pass SAR + Raking Light) */}
          {activeTab === 'multi_angle' && suite.multiAngleAnalysis && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* CORONA Stereo & Oblique Raking Light Guidance */}
                <div className="lg:col-span-6 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-100">
                      استغلال زوايا التصوير الفضائية (CORONA Stereo + الظل الشمسي المائل)
                    </h3>
                    <span
                      className={`text-xs font-semibold ${
                        suite.multiAngleAnalysis.coronaStereoAvailable
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                      }`}
                    >
                      {suite.multiAngleAnalysis.coronaStereoAvailable
                        ? 'زوج ستيريو Fore (+15°) / Aft (-15°) متاح'
                        : 'تحليل ميل السطح والظلال المائلة'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed bg-[#080C12] border border-[#1A2434] rounded p-3">
                    {suite.multiAngleAnalysis.coronaStereoSummaryAr}
                  </p>

                  <div className="grid grid-cols-2 gap-3 text-xs bg-[#080C12] border border-[#1A2434] rounded p-3 font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] text-slate-400 font-sans">أفضل زاوية سمت للشمس المائلة</div>
                      <div className="text-base font-bold text-amber-300 mt-0.5">
                        {suite.multiAngleAnalysis.optimalSunAzimuthDeg}°
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400 font-sans">زاوية ارتفاع الشمس المثلى لكشف الظلال</div>
                      <div className="text-base font-bold text-sky-300 mt-0.5">
                        {suite.multiAngleAnalysis.optimalSunElevationDeg}°
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    <span className="text-amber-300 font-semibold">توجيه الظلال المائلة (Raking Light): </span>
                    {suite.multiAngleAnalysis.rakingLightGuidanceAr}
                  </p>
                </div>

                {/* Dual-Pass SAR Ascending vs Descending Radar Shadow Elimination */}
                <div className="lg:col-span-6 bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-100">
                      إلغاء الظل الراداري بدمج المسار الصاعد والهابط (Dual-Pass SAR)
                    </h3>
                    <span className="font-mono text-xs text-sky-300 tabular-nums">
                      {suite.multiAngleAnalysis.sarAscendingLookAzimuthDeg}° ↔{' '}
                      {suite.multiAngleAnalysis.sarDescendingLookAzimuthDeg}°
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">
                          السفوح المكشوفة في المسار الصاعد (Ascending · {suite.multiAngleAnalysis.sarAscendingLookAzimuthDeg}°)
                        </span>
                        <span className="font-mono font-bold text-amber-300 tabular-nums">
                          {suite.multiAngleAnalysis.ascendingClearFlankPct}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#080C12] border border-[#1A2434] rounded overflow-hidden">
                        <div
                          className="h-full bg-amber-500"
                          style={{ width: `${Math.min(100, suite.multiAngleAnalysis.ascendingClearFlankPct)}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">
                          السفوح المكشوفة في المسار الهابط (Descending · {suite.multiAngleAnalysis.sarDescendingLookAzimuthDeg}°)
                        </span>
                        <span className="font-mono font-bold text-sky-300 tabular-nums">
                          {suite.multiAngleAnalysis.descendingClearFlankPct}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#080C12] border border-[#1A2434] rounded overflow-hidden">
                        <div
                          className="h-full bg-sky-400"
                          style={{ width: `${Math.min(100, suite.multiAngleAnalysis.descendingClearFlankPct)}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-200 font-semibold">
                          التغطية الفعّالة المدمجة بعد إلغاء الظل الراداري على السفوح والخنادق
                        </span>
                        <span className="font-mono font-bold text-emerald-400 tabular-nums">
                          {suite.multiAngleAnalysis.dualPassShadowEliminatedPct}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#080C12] border border-[#1A2434] rounded overflow-hidden">
                        <div
                          className="h-full bg-emerald-500"
                          style={{
                            width: `${Math.min(100, suite.multiAngleAnalysis.dualPassShadowEliminatedPct)}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed bg-[#080C12] border border-[#1A2434] rounded p-2.5">
                    تلميح تطبيقي: يمكنك تدوير زاوية الشمس والـ SAR حياً فوق المجسم الجيولوجي ثلاثي الأبعاد عبر شريط «تعدد الزوايا والظل المائل» لرؤية الظلال المائلة على سفوح التل والمداخل المخفية.
                  </p>
                </div>
              </div>

              {/* Off-Nadir Satellite Angle Matching & Basalt Hill-Rim Optical Interference Correction */}
              {suite.multiAngleAnalysis.offNadirRimCorrection && (() => {
                const rim = suite.multiAngleAnalysis.offNadirRimCorrection;
                const simRad = (simOffNadirDeg * Math.PI) / 180;
                const simRawShiftM = Number((rim.hillReliefM * Math.tan(simRad)).toFixed(2));
                const simCorrectedResidualM = Number(
                  Math.max(0.14, simRawShiftM * 0.095 + 0.14).toFixed(2)
                );
                const simInterferencePct = Math.min(
                  96,
                  Math.max(
                    12,
                    Math.round((simOffNadirDeg / 28) * rim.basaltRimInterferencePct * 1.15)
                  )
                );
                return (
                  <div className="bg-[#0C121C] border border-sky-500/40 rounded-md p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Satellite className="w-4 h-4 text-sky-400 shrink-0" />
                          <h3 className="text-sm font-bold text-slate-100">
                            خوارزمية مطابقة زوايا ميل الأقمار (Off-Nadir) وتصحيح التداخل البصري لحواف التلال البازلتية
                          </h3>
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {rim.correctionSummaryAr}
                        </p>
                      </div>
                      <div className="text-left shrink-0 bg-[#080C12] border border-[#1E2A3C] rounded px-3 py-1.5">
                        <div className="text-[10px] text-slate-400">نسبة إزالة التداخل البصري</div>
                        <div className="text-base font-mono font-bold text-emerald-400 tabular-nums">
                          {rim.interferenceReductionPct}%
                        </div>
                      </div>
                    </div>

                    {/* 4-KPI Rim Optical Interference Strip */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
                        <div className="text-[10.5px] text-slate-400">تداخل حافة التل البازلتي/الخفان</div>
                        <div className="font-mono font-bold text-rose-400 text-base mt-0.5 tabular-nums">
                          {rim.basaltRimInterferencePct}%
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          بروز {rim.hillReliefM} م · ميل {rim.rimSlopeDeg}° ({rim.dominantRimAspectAr})
                        </div>
                      </div>
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
                        <div className="text-[10.5px] text-slate-400">أقصى إزاحة قبل التصحيح</div>
                        <div className="font-mono font-bold text-amber-300 text-base mt-0.5 tabular-nums">
                          ±{rim.maxUncorrectedShiftM} م
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          إزاحة تضاريسية Δr = h·tan(θ)
                        </div>
                      </div>
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
                        <div className="text-[10.5px] text-slate-400">المتبقي بعد التقويم الأورثومتري</div>
                        <div className="font-mono font-bold text-emerald-400 text-base mt-0.5 tabular-nums">
                          ±{rim.postCorrectionResidualM} م
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          بعد مطابقة DEM 9×9 وتوحيد الممرات
                        </div>
                      </div>
                      <div className="bg-[#080C12] border border-[#1A2434] rounded p-3">
                        <div className="text-[10.5px] text-slate-400">تقييم تشوه التراكب (Layover)</div>
                        <div className="text-[11px] text-sky-200 font-medium mt-1 leading-snug">
                          {rim.layoverRiskAr}
                        </div>
                      </div>
                    </div>

                    {/* Interactive Off-Nadir Angle Calibration Simulator */}
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-amber-300 inline-flex items-center gap-1.5">
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>محاكي معايرة زاوية ميل القمر (Off-Nadir Angle Simulator)</span>
                        </span>
                        <span className="font-mono text-sky-300 tabular-nums">
                          زاوية الميل المختبرة: {simOffNadirDeg.toFixed(1)}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={35}
                        step={0.5}
                        value={simOffNadirDeg}
                        onChange={(e) => setSimOffNadirDeg(Number(e.target.value))}
                        className="w-full accent-sky-400 cursor-pointer"
                      />
                      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                        <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-400 font-sans">إزاحة الحافة قبل التصحيح</div>
                          <div className="text-rose-300 font-bold">±{simRawShiftM} م</div>
                        </div>
                        <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-400 font-sans">المتبقي بعد تصحيح DEM</div>
                          <div className="text-emerald-400 font-bold">±{simCorrectedResidualM} م</div>
                        </div>
                        <div className="bg-[#0C121C] border border-[#1E2A3C] rounded px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-400 font-sans">تداخل ظل الحافة البازلتية</div>
                          <div className="text-amber-300 font-bold">{simInterferencePct}%</div>
                        </div>
                      </div>
                    </div>

                    {/* Matched Off-Nadir Orbital Passes Table */}
                    <div className="border border-[#1A2434] rounded overflow-hidden">
                      <div className="px-3 py-2 bg-[#080C12] border-b border-[#1A2434] text-xs font-semibold text-slate-200">
                        جدول مطابقة زوايا ميل الممرات الفضائية وتصحيح إزاحة الحافة البازلتية
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px] text-right">
                          <thead className="bg-[#0A0F17] text-slate-400 border-b border-[#1A2434]">
                            <tr>
                              <th className="py-2 px-3 font-medium">القمر / الممر</th>
                              <th className="py-2 px-3 font-medium">زاوية الميل</th>
                              <th className="py-2 px-3 font-medium">سمت الرصد</th>
                              <th className="py-2 px-3 font-medium">إزاحة قبل التصحيح</th>
                              <th className="py-2 px-3 font-medium">بعد التصحيح</th>
                              <th className="py-2 px-3 font-medium">وزن المطابقة</th>
                              <th className="py-2 px-3 font-medium">حالة الحافة البازلتية</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1A2434] bg-[#080C12]">
                            {rim.matchedPasses.map((pass) => (
                              <tr key={pass.id} className="hover:bg-[#0F1622] transition-colors">
                                <td className="py-2 px-3 font-semibold text-slate-100 whitespace-nowrap">
                                  {pass.sensorName}
                                </td>
                                <td className="py-2 px-3 font-mono text-sky-300 tabular-nums">
                                  {pass.offNadirAngleDeg}°
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-300 tabular-nums">
                                  {pass.lookAzimuthDeg}°
                                </td>
                                <td className="py-2 px-3 font-mono text-rose-300 tabular-nums">
                                  ±{pass.uncorrectedRimShiftM} م
                                </td>
                                <td className="py-2 px-3 font-mono text-emerald-400 font-bold tabular-nums">
                                  ±{pass.orthorectifiedResidualM} م
                                </td>
                                <td className="py-2 px-3 font-mono text-amber-300 tabular-nums">
                                  {pass.matchWeightPct}%
                                </td>
                                <td className="py-2 px-3 text-slate-300">
                                  {pass.statusAr}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Numbered Correction Pipeline */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {rim.correctionPipelineStepsAr.map((step, idx) => (
                        <div
                          key={idx}
                          className="bg-[#080C12] border border-[#1A2434] rounded px-3 py-2 text-[11px] text-slate-300 leading-relaxed"
                        >
                          {step}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Multi-Angle Detected Micro-Features */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {suite.multiAngleAnalysis.multiAngleDetections.map((det) => (
                  <article
                    key={det.id}
                    className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold text-amber-400">
                        {det.sensorAngleSource}
                      </div>
                      <h4 className="text-sm font-bold text-slate-100">{det.title}</h4>
                      <div className="text-[11px] font-mono text-sky-300 tabular-nums" dir="ltr">
                        {det.lat.toFixed(5)}, {det.lng.toFixed(5)}
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        <span className="text-slate-400 font-semibold">البصمة الزاويّة السطحية: </span>
                        {det.surfaceSignatureAr}
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        <span className="text-sky-300 font-semibold">الربط التحت-سطحي: </span>
                        {det.subsurfaceLinkAr}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2.5 border-t border-[#1A2434]">
                      <button
                        type="button"
                        onClick={() => handleFocusOnMap(det.lat, det.lng)}
                        className="flex-1 py-1.5 px-2 text-[11px] font-medium bg-[#141E2E] hover:bg-[#1B2940] text-slate-200 border border-[#26364F] rounded transition-colors"
                      >
                        تكبير على الخريطة
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleProjectPoint({
                            id: det.id,
                            label: `${det.title} (${det.sensorAngleSource})`,
                            lat: det.lat,
                            lng: det.lng,
                            elevationM: report?.dem.centerElevation ?? 0,
                            depthMeters: 3.5,
                            kind: 'target',
                          })
                        }
                        className="flex-1 py-1.5 px-2 text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 rounded transition-colors"
                      >
                        إسقاط على 2D
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: Ancient Archaeological Tombs via Voids & Soil Changes */}
          {activeTab === 'tombs' && (
            <div className="space-y-4">
              <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 text-xs text-slate-300 leading-relaxed">
                يعتمد رصد المقابر الأثرية المحتملة هنا على تقاطع <strong className="text-slate-100">الانخفاضات الموضعية الحقيقية في DEM</strong>، وتغير <strong className="text-slate-100">رطوبة التربة التفاضلية (ERA5)</strong> الناتج عن التربة المنخولة أو الفراغات الصخرية المنحوتة، مع السياق الحضاري للمنطقة. جميع الإحداثيات قابلة للإسقاط المباشر على الخريطة الفضائية 2D.
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {suite.tombCandidates.map((tomb) => (
                  <article
                    key={tomb.id}
                    className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[11px] text-amber-400 font-medium">
                            {tomb.tombType} · {tomb.eraHint}
                          </div>
                          <h3 className="text-sm font-bold text-slate-100 mt-0.5">{tomb.title}</h3>
                        </div>
                        <div className="text-left shrink-0">
                          <div className="text-xs font-mono font-semibold text-amber-300 tabular-nums">
                            ثقة {tomb.confidencePct}%
                          </div>
                          <div className={`text-[11px] font-medium mt-0.5 ${disturbanceToneClass(tomb.lootingStatus)}`}>
                            {tomb.lootingStatus}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-xs bg-[#080C12] border border-[#1A2434] rounded p-2.5 font-mono tabular-nums">
                        <div>
                          <div className="text-[10px] text-slate-400 font-sans">العمق التقريبي</div>
                          <div className="text-slate-100 font-semibold mt-0.5">{tomb.approxDepthM} م</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-sans">الأبعاد</div>
                          <div className="text-slate-100 font-semibold mt-0.5">{tomb.approxDimensions}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-sans">الإحداثيات</div>
                          <div className="text-sky-300 text-[11px] mt-0.5" dir="ltr">
                            {tomb.lat.toFixed(5)}, {tomb.lng.toFixed(5)}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div className="text-slate-300 leading-relaxed">
                          <span className="text-slate-400 font-semibold">بصمة الفراغ وتغيّر التربة: </span>
                          {tomb.soilAndVoidSignature}
                        </div>
                        <div className="text-slate-400 leading-relaxed">
                          <span className="text-sky-300 font-semibold">التحقق الميداني المقترح: </span>
                          {tomb.verificationSteps}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#1A2434]">
                      <button
                        type="button"
                        onClick={() => handleFocusOnMap(tomb.lat, tomb.lng)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141E2E] hover:bg-[#1B2940] text-slate-200 border border-[#26364F] rounded transition-colors"
                      >
                        <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                        <span>تكبير على صور كورونا أعلاه</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleProjectPoint({
                            id: tomb.id,
                            label: `${tomb.title} (${tomb.tombType})`,
                            lat: tomb.lat,
                            lng: tomb.lng,
                            elevationM: report?.dem.centerElevation ?? 0,
                            depthMeters: tomb.approxDepthM,
                            stratumName: tomb.eraHint,
                            kind: 'target',
                            dimensionsLabel: tomb.approxDimensions,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 rounded transition-colors"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>إسقاط على الخريطة 2D</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: Mineralization % & Looted / Robbed Targets */}
          {activeTab === 'mineral_looting' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Mineralization Breakdown Card */}
                <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-100">
                      نسبة التمعدن الطبيعي مقابل الشذوذ المعدني الموضعي
                    </h3>
                    <span className="text-xs font-mono text-amber-300">
                      ضجيج مغناطيسي: {suite.mineralizationBreakdown.magneticNoiseLevel}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">نسبة التمعدن الصخري الطبيعي (خلفية جيولوجية)</span>
                        <span className="font-mono font-bold text-amber-300 tabular-nums">
                          {suite.mineralizationBreakdown.naturalMineralizationPct}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#080C12] border border-[#1A2434] rounded overflow-hidden">
                        <div
                          className="h-full bg-amber-500"
                          style={{
                            width: `${Math.min(100, suite.mineralizationBreakdown.naturalMineralizationPct)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">مؤشر الشذوذ المعدني الموضعي المعزول</span>
                        <span className="font-mono font-bold text-sky-300 tabular-nums">
                          {suite.mineralizationBreakdown.localizedMetalAnomalyPct}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#080C12] border border-[#1A2434] rounded overflow-hidden">
                        <div
                          className="h-full bg-sky-400"
                          style={{
                            width: `${Math.min(100, suite.mineralizationBreakdown.localizedMetalAnomalyPct)}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed bg-[#080C12] border border-[#1A2434] rounded p-3">
                    {suite.mineralizationBreakdown.hostRockEffectSummary}
                  </p>
                </div>

                {/* Intact vs Looted Overview Card */}
                <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-100">
                      تقييم الأهداف السليمة مقابل الأهداف المسروقة / المنبوشة
                    </h3>
                    <span className="text-xs font-semibold text-amber-300">
                      {suite.lootingOverview.overallVerdictAr}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">احتمال سلامة الطبقات (سليم غير منبوش)</span>
                        <span className="font-mono font-bold text-emerald-400 tabular-nums">
                          {suite.lootingOverview.intactProbabilityPct}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#080C12] border border-[#1A2434] rounded overflow-hidden">
                        <div
                          className="h-full bg-emerald-500"
                          style={{
                            width: `${Math.min(100, suite.lootingOverview.intactProbabilityPct)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">مؤشر الحفر العشوائي / النبش والسرقة</span>
                        <span className="font-mono font-bold text-rose-400 tabular-nums">
                          {suite.lootingOverview.lootedOrDisturbedPct}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#080C12] border border-[#1A2434] rounded overflow-hidden">
                        <div
                          className="h-full bg-rose-500"
                          style={{
                            width: `${Math.min(100, suite.lootingOverview.lootedOrDisturbedPct)}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed bg-[#080C12] border border-[#1A2434] rounded p-3">
                    {suite.lootingOverview.historicalVsModernSummary}
                  </p>
                </div>
              </div>

              {/* Per-Zone Looting & Integrity Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {suite.lootingOverview.assessments.map((item) => (
                  <article
                    key={item.id}
                    className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-bold text-slate-100">{item.zoneName}</h4>
                        <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0">
                          اضطراب {item.disturbancePct}%
                        </span>
                      </div>
                      <div className={`text-xs font-semibold ${disturbanceToneClass(item.status)}`}>
                        {item.status}
                      </div>
                      <div className="text-[11px] font-mono text-sky-300 tabular-nums" dir="ltr">
                        {item.lat.toFixed(5)}, {item.lng.toFixed(5)}
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        <span className="text-slate-400 font-semibold">مقارنة كورونا بالحديث: </span>
                        {item.coronaVsModernNote}
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        <span className="text-slate-300 font-semibold">بصمة الردم: </span>
                        {item.soilBackfillSignature}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2.5 border-t border-[#1A2434]">
                      <button
                        type="button"
                        onClick={() => handleFocusOnMap(item.lat, item.lng)}
                        className="flex-1 py-1.5 px-2 text-[11px] font-medium bg-[#141E2E] hover:bg-[#1B2940] text-slate-200 border border-[#26364F] rounded transition-colors"
                      >
                        معاينة بالمقارنة
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleProjectPoint({
                            id: item.id,
                            label: `${item.zoneName} (${item.status})`,
                            lat: item.lat,
                            lng: item.lng,
                            elevationM: report?.dem.centerElevation ?? 0,
                            depthMeters: 2.5,
                            kind: 'probe',
                          })
                        }
                        className="flex-1 py-1.5 px-2 text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 rounded transition-colors"
                      >
                        إسقاط على 2D
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: Small Metal Objects + Scientific Honesty + Field Micro-Grid */}
          {activeTab === 'small_metal' && (
            <div className="space-y-4">
              {/* Scientific Honesty & Field Feasibility Banner */}
              <div className="bg-[#0C121C] border border-amber-500/40 rounded-md p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                    <h3 className="text-sm font-bold text-amber-200">
                      شفافية علمية حول رصد القطع المعدنية الصغيرة عبر الأقمار الصناعية
                    </h3>
                  </div>
                  <span className="font-mono text-xs text-sky-300 tabular-nums">
                    ملاءمة المسح الميداني للقطع الصغيرة: {suite.mineralizationBreakdown.smallMetalFeasibilityPct}%
                  </span>
                </div>

                <p className="text-xs text-slate-200 leading-relaxed">
                  {suite.mineralizationBreakdown.smallMetalScientificHonestyNote}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1A2434]">
                  <div className="text-xs text-slate-300 leading-relaxed">
                    <span className="text-amber-300 font-semibold">إعدادات الأجهزة الميدانية الموصى بها لهذا الصخر: </span>
                    {suite.mineralizationBreakdown.recommendedFieldSetup}
                  </div>
                  <button
                    type="button"
                    onClick={handleExportMicroGridKml}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تصدير شبكة مسح 2م×2م (KML)</span>
                  </button>
                </div>
              </div>

              {/* Dedicated Hand-Sized Metal Inside Tombs (5–22 cm) Two-Stage Protocol Card */}
              {suite.handSizedTombMetal && (
                <div className="bg-[#0C121C] border border-sky-500/40 rounded-md p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Target className="w-4 h-4 text-sky-400 shrink-0" />
                        <h3 className="text-sm font-bold text-slate-100">
                          معادن القبور الأثرية بحجم اليد ({suite.handSizedTombMetal.targetSizeRangeAr}) — بروتوكول مرحلتين
                        </h3>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {suite.handSizedTombMetal.directSatelliteDetectabilityAr}
                      </p>
                    </div>
                    <div className="text-left shrink-0 bg-[#080C12] border border-[#1E2A3C] rounded px-3 py-1.5">
                      <div className="text-[10px] text-slate-400">دقة حصر القبر غير المباشر فضائياً</div>
                      <div className="text-base font-mono font-bold text-emerald-400 tabular-nums">
                        {suite.handSizedTombMetal.tombIndirectLocalizationScorePct}%
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-300 bg-[#080C12] border border-[#1A2434] rounded p-3">
                    <span className="text-amber-300 font-semibold">المقتنيات الجنائزية المعدنية المتوقعة: </span>
                    <span>{suite.handSizedTombMetal.expectedMetalTypesAr.join(' · ')}</span>
                  </div>

                  {/* Numbered 2-Stage Protocol */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {suite.handSizedTombMetal.twoStageProtocolAr.map((step, idx) => (
                      <div
                        key={idx}
                        className="bg-[#080C12] border border-[#1A2434] rounded p-3 flex items-start gap-2.5 text-xs text-slate-200 leading-relaxed"
                      >
                        <span className="font-mono font-bold text-amber-400 shrink-0">
                          0{idx + 1}
                        </span>
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>

                  {/* 4-Cell Host-Rock Calibrated Field Detector Matrix */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#1A2434] text-xs">
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1">
                      <div className="text-[11px] text-slate-400">التردد الموصى به (VLF / PI)</div>
                      <div className="font-mono font-semibold text-amber-300 leading-snug">
                        {suite.handSizedTombMetal.detectorCalibration.recommendedFrequencyKhz}
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1">
                      <div className="text-[11px] text-slate-400">حجم الملف المطلوب للقطع بحجم اليد</div>
                      <div className="font-mono font-semibold text-sky-300 leading-snug">
                        {suite.handSizedTombMetal.detectorCalibration.coilSizeCm}
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1">
                      <div className="text-[11px] text-slate-400">استراتيجية الموازنة الأرضية</div>
                      <div className="text-slate-200 leading-relaxed">
                        {suite.handSizedTombMetal.detectorCalibration.groundBalanceStrategyAr}
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-1">
                      <div className="text-[11px] text-slate-400">عزل الحديد والشظايا السطحية</div>
                      <div className="text-slate-200 leading-relaxed">
                        {suite.handSizedTombMetal.detectorCalibration.ironDiscriminationNoteAr}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Spectral Basalt / Scoria Clutter vs Hand-Sized Small Metal Separation Engine */}
              {suite.spectralMicroMetalSeparation && (
                <div className="bg-[#0C121C] border border-emerald-500/40 rounded-md p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Magnet className="w-4 h-4 text-emerald-400 shrink-0" />
                        <h3 className="text-sm font-bold text-slate-100">
                          خوارزمية فصل البصمة الطيفية للمعادن الصغيرة (بحجم اليد أو أقل) عن تشوهات البازلت والخفان
                        </h3>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {suite.spectralMicroMetalSeparation.algorithmVerdictAr}
                      </p>
                    </div>
                    <div className="text-left shrink-0 bg-[#080C12] border border-[#1E2A3C] rounded px-3 py-1.5">
                      <div className="text-[10px] text-slate-400">نسبة الإشارة إلى التشوّه (SCR)</div>
                      <div className="text-base font-mono font-bold text-emerald-400 tabular-nums">
                        {suite.spectralMicroMetalSeparation.signalToClutterRatio.toFixed(2)}×
                      </div>
                    </div>
                  </div>

                  {/* 5-Metric Quantitative Spectral Separation Row */}
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-2.5">
                      <div className="text-[10.5px] text-slate-400">تصنيف الصخر المضيف</div>
                      <div className="font-semibold text-amber-300 mt-0.5 leading-snug">
                        {suite.spectralMicroMetalSeparation.hostLithologyClass}
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-2.5">
                      <div className="text-[10.5px] text-slate-400">تشوّه البازلت / الخفان الطبيعي</div>
                      <div className="font-mono font-bold text-rose-400 mt-0.5 tabular-nums text-sm">
                        {suite.spectralMicroMetalSeparation.basaltScoriaClutterIndexPct}%
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-2.5">
                      <div className="text-[10.5px] text-slate-400">خلفية أكاسيد الحديد</div>
                      <div className="font-mono font-bold text-amber-300 mt-0.5 tabular-nums text-sm">
                        {suite.spectralMicroMetalSeparation.naturalIronOxideBackgroundPct}%
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-2.5">
                      <div className="text-[10.5px] text-slate-400">أرضية الضجيج بعد الطرح</div>
                      <div className="font-mono font-bold text-sky-300 mt-0.5 tabular-nums text-sm">
                        {suite.spectralMicroMetalSeparation.spectralNoiseFloorPct}%
                      </div>
                    </div>
                    <div className="bg-[#080C12] border border-[#1A2434] rounded p-2.5">
                      <div className="text-[10.5px] text-slate-400">مؤشر الشذوذ الموضعي المعزول</div>
                      <div className="font-mono font-bold text-emerald-400 mt-0.5 tabular-nums text-sm">
                        {suite.spectralMicroMetalSeparation.isolatedMicroAnomalyIndexPct}%
                      </div>
                    </div>
                  </div>

                  {/* 4-Stage Spectral Deconvolution Pipeline */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-200">
                      مراحل خوارزمية التفكيك الطيفي وعزل التشوهات الصخرية (4 مراحل):
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {suite.spectralMicroMetalSeparation.deconvolutionSteps.map((step) => (
                        <div
                          key={step.stageCode}
                          className="bg-[#080C12] border border-[#1A2434] rounded p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[10.5px] font-bold text-emerald-400">
                                  {step.stageCode}
                                </span>
                                <span className="text-xs font-semibold text-slate-100">
                                  {step.stageNameAr}
                                </span>
                              </div>
                              <div className="text-[10.5px] font-mono text-sky-300">
                                {step.bandOrPhysics}
                              </div>
                            </div>
                            <span className="font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
                              عزل {step.clutterSuppressedPct}%
                            </span>
                          </div>
                          <div className="h-1.5 bg-[#0F1622] rounded overflow-hidden">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${Math.min(100, step.clutterSuppressedPct)}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            {step.resultSummaryAr}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Basalt / Scoria vs Hand-Sized Metal Discrimination Matrix */}
                  <div className="border border-[#1A2434] rounded overflow-hidden">
                    <div className="px-3 py-2 bg-[#080C12] border-b border-[#1A2434] text-xs font-semibold text-slate-200">
                      مصفوفة الفصل بين التشوّه الطبيعي (بازلت / خفان) وقطعة المعدن الصغيرة (3–22 سم)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-[11px] text-right">
                        <thead className="bg-[#0A0F17] text-slate-400 border-b border-[#1A2434]">
                          <tr>
                            <th className="py-2 px-3 font-medium">المعيار الطيفي / الفيزيائي</th>
                            <th className="py-2 px-3 font-medium">بصمة البازلت / الخفان الطبيعي</th>
                            <th className="py-2 px-3 font-medium">بصمة المعدن الصغير (بحجم اليد أو أقل)</th>
                            <th className="py-2 px-3 font-medium">قاعدة الفصل والعزل</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1A2434] bg-[#080C12]">
                          {suite.spectralMicroMetalSeparation.basaltVsSmallMetalMatrix.map((row, idx) => (
                            <tr key={idx} className="hover:bg-[#0F1622] transition-colors">
                              <td className="py-2.5 px-3 font-semibold text-slate-100 whitespace-nowrap">
                                {row.parameterAr}
                              </td>
                              <td className="py-2.5 px-3 text-rose-300/90 leading-relaxed">
                                {row.basaltScoriaSignatureAr}
                              </td>
                              <td className="py-2.5 px-3 text-emerald-300 leading-relaxed">
                                {row.handMetalSignatureAr}
                              </td>
                              <td className="py-2.5 px-3 text-sky-200 leading-relaxed">
                                {row.separationMethodAr}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Interactive Spectral Isolation Filter + Ore vs Solid Metal Mass + Realistic Shape Formation */}
              {suite.spectralMicroMetalSeparation ? (
                <SpectralIsolationFilterPanel
                  separation={suite.spectralMicroMetalSeparation}
                  zones={suite.smallMetalZones}
                  onFocusZone={handleFocusOnMap}
                  onProjectZone={(zone, selectedShapeKind: SubsurfaceShapeKind) =>
                    handleProjectPoint({
                      id: zone.id,
                      label: `${zone.label} (${zone.metalCategory === 'natural_ore' ? 'فلزات طبيعية' : zone.metalCategory === 'solid_metal_mass' ? 'كتلة معدنية مصنّعة' : zone.natureClassification})`,
                      lat: zone.lat,
                      lng: zone.lng,
                      elevationM: report?.dem.centerElevation ?? 0,
                      depthMeters: zone.approxDepthM,
                      kind: 'target',
                      shapeKind: selectedShapeKind,
                      metalCategory: zone.metalCategory,
                      dimensionsLabel: zone.targetSizeCmLabel || zone.estimatedSizeClass,
                      originCenter: coordinates,
                    })
                  }
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {suite.smallMetalZones.map((zone) => {
                    const isNatural = zone.natureClassification === 'تمعدن صخري طبيعي';
                    const isLocalized = zone.natureClassification === 'شذوذ معدني موضعي محتمل';
                    return (
                      <article
                        key={zone.id}
                        className="bg-[#0C121C] border border-[#1E2A3C] rounded-md p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm font-bold text-slate-100">{zone.label}</h4>
                            <span className="font-mono text-xs text-sky-300 tabular-nums shrink-0">
                              أولوية {zone.confidencePct}%
                            </span>
                          </div>
                          <div
                            className={`text-xs font-semibold ${
                              isLocalized
                                ? 'text-amber-300'
                                : isNatural
                                  ? 'text-emerald-400'
                                  : 'text-slate-400'
                            }`}
                          >
                            {zone.natureClassification} · {zone.targetSizeCmLabel || zone.estimatedSizeClass}
                          </div>
                          <div className="text-[11px] font-mono text-sky-300 tabular-nums" dir="ltr">
                            {zone.lat.toFixed(6)}, {zone.lng.toFixed(6)}
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed">{zone.rationale}</p>
                        </div>
                        <div className="flex items-center gap-2 pt-2.5 border-t border-[#1A2434]">
                          <button
                            type="button"
                            onClick={() => handleFocusOnMap(zone.lat, zone.lng)}
                            className="flex-1 py-1.5 px-2 text-[11px] font-medium bg-[#141E2E] hover:bg-[#1B2940] text-slate-200 border border-[#26364F] rounded transition-colors"
                          >
                            تركيز على الخريطة
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleProjectPoint({
                                id: zone.id,
                                label: `${zone.label} (${zone.natureClassification})`,
                                lat: zone.lat,
                                lng: zone.lng,
                                elevationM: report?.dem.centerElevation ?? 0,
                                depthMeters: zone.approxDepthM,
                                kind: 'target',
                                shapeKind: zone.expectedRealShapeKind,
                                metalCategory: zone.metalCategory,
                                dimensionsLabel: zone.targetSizeCmLabel || zone.estimatedSizeClass,
                                originCenter: coordinates,
                              })
                            }
                            className="flex-1 py-1.5 px-2 text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 rounded transition-colors"
                          >
                            إسقاط على 2D
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: Comprehensive Reference Satellites Matrix */}
          {activeTab === 'satellites' && (
            <div className="bg-[#0C121C] border border-[#1E2A3C] rounded-md overflow-hidden">
              <div className="px-4 py-3 bg-[#0A0F17] border-b border-[#1E2A3C] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-bold text-slate-100">
                    مصفوفة الأقمار الصناعية المرجعية المتصلة والمُقاسة على الموقع
                  </h3>
                </div>
                <span className="text-xs text-slate-400">
                  جميع المصادر مجانية ومفتوحة وموثقة علمياً
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-[#080C12] text-slate-400 border-b border-[#1A2434]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">القمر / المنظومة</th>
                      <th className="py-2.5 px-3 font-medium">الجهة</th>
                      <th className="py-2.5 px-3 font-medium">المستشعر / الطيف</th>
                      <th className="py-2.5 px-3 font-medium">المدى الزمني</th>
                      <th className="py-2.5 px-3 font-medium">الدقة المكانية</th>
                      <th className="py-2.5 px-3 font-medium">الحالة</th>
                      <th className="py-2.5 px-4 font-medium">القراءة الفعلية على الموقع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2434]">
                    {suite.referenceSatellites.map((sat) => (
                      <tr key={sat.id} className="hover:bg-[#101826] transition-colors">
                        <td className="py-3 px-4 font-semibold text-slate-100 whitespace-nowrap">
                          {sat.satelliteName}
                        </td>
                        <td className="py-3 px-3 text-slate-300 whitespace-nowrap">{sat.agency}</td>
                        <td className="py-3 px-3 text-slate-300">{sat.spectralOrSensorType}</td>
                        <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                          {sat.temporalSpan}
                        </td>
                        <td className="py-3 px-3 font-mono text-amber-300 whitespace-nowrap tabular-nums">
                          {sat.spatialResolution}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              sat.status === 'متصل ومقاس'
                                ? 'text-emerald-400'
                                : sat.status === 'متاح بالمقارنة'
                                  ? 'text-sky-300'
                                  : 'text-amber-300'
                            }`}
                          >
                            {sat.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-300 leading-relaxed min-w-[240px]">
                          {sat.siteReading}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
