import { ownerFetch } from '../firebase';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Crosshair,
  Droplets,
  Eye,
  Flame,
  Layers,
  Loader2,
  Magnet,
  MapPin,
  Maximize2,
  Mountain,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import {
  computeBodyVsHaloAnalysis,
  formatVolDisplay,
  resolveTargetMorphology,
} from '../utils/targetShapes';
import { resolveTargetMetalNature } from '../utils/geoPhysics';
import { buildThermalAnomalyCanvas } from '../utils/thermalOverlay';
import { buildMagneticAnomalyCanvas } from '../utils/magneticOverlay';
import { DepthRangeFilterBar } from './DepthRangeFilterBar';
import {
  DEFAULT_DEPTH_FILTER,
  filterTargetsByDepth,
  getSuggested3DSliceDepthM,
  isDepthFilterActive,
  matchesDepthFilter,
  type DepthRangeFilter,
} from '../utils/depthFilter';
import {
  bilinearSampleDemAtLatLng,
  buildSurroundingPoints,
  latLngToOffsetMeters,
  offsetMetersToLatLng,
  wgs84MetersPerDegLat,
  wgs84MetersPerDegLng,
} from '../utils/geodesy';
import type {
  GeologicalStratum,
  MagneticAnomalyData,
  MagneticAnomalyMode,
  ProjectedMapPoint,
  SiteAnalysisReport,
  SubsurfaceShapeKind,
  SubsurfaceTarget,
  SubsurfaceTargetType,
  SurfaceFeaturesResponse,
  TargetShapeOverride,
  ThermalAnomalyPhase,
  ThermalInfraredAnomalyData,
} from '../types/geo';

interface Geological3DMapProps {
  report: SiteAnalysisReport;
  selectedTargetId: string | null;
  projectedPoints?: ProjectedMapPoint[];
  analyzing?: boolean;
  showThermalLayer?: boolean;
  thermalPhase?: ThermalAnomalyPhase;
  thermalData?: ThermalInfraredAnomalyData | null;
  onToggleThermalLayer?: () => void;
  onChangeThermalPhase?: (phase: ThermalAnomalyPhase) => void;
  onThermalDataChange?: (data: ThermalInfraredAnomalyData | null) => void;
  showMagneticLayer?: boolean;
  magneticMode?: MagneticAnomalyMode;
  magneticData?: MagneticAnomalyData | null;
  onToggleMagneticLayer?: () => void;
  onChangeMagneticMode?: (mode: MagneticAnomalyMode) => void;
  onMagneticDataChange?: (data: MagneticAnomalyData | null) => void;
  onSelectTarget: (target: SubsurfaceTarget | null) => void;
  onProjectPointToMap?: (point: ProjectedMapPoint) => void;
  onProjectPointsBatch?: (points: ProjectedMapPoint[]) => void;
  onChangeStudyRadius?: (radiusMeters: number) => void;
  depthFilter?: DepthRangeFilter;
  onChangeDepthFilter?: (filter: DepthRangeFilter) => void;
  onDeepAnalyzeTarget?: (target: SubsurfaceTarget) => void;
}

type SurfaceMode = 'cutaway' | 'xray' | 'natural' | 'moisture' | 'mineral';
type CameraPreset = 'isometric' | 'cross_section' | 'top' | 'deep_focus';

interface ProbeReading {
  lat: number;
  lng: number;
  elevationM: number;
  depthFromSurfaceM: number;
  stratumName: string;
}

const WORLD_SIZE = 16; // 16x16 world units representing 2 * radiusMeters
const MAX_DEPTH_M = 120;
const DEPTH_WORLD_SCALE = 7.8 / MAX_DEPTH_M; // 120m depth -> 7.8 world units down

const TARGET_LABELS_AR: Record<SubsurfaceTargetType, string> = {
  groundwater: 'مياه جوفية',
  void: 'فراغ / تجويف',
  metallic: 'جسم / تركّز معدني صلب',
  non_metallic: 'جسم صلب غير معدني',
  mineral_vein: 'عرق معدني صخري',
  archaeological: 'بنية حجرية / شاهد أثري',
};

const TARGET_COLORS_HEX: Record<SubsurfaceTargetType, number> = {
  groundwater: 0x0ea5e9,
  void: 0xf59e0b,
  metallic: 0xfacc15,
  non_metallic: 0xdbeafe,
  mineral_vein: 0x10b981,
  archaeological: 0xf97316,
};

const SHAPE_KIND_LABELS_AR: Record<SubsurfaceShapeKind, string> = {
  vault_chamber: 'غرفة / قبو مفرّغ (قبة)',
  tunnel_corridor: 'نفق / ممر مقبب ممتد',
  shaft_grave: 'قبر ببئر عمودي + حجرة دفن',
  bunker_shelter: 'ملجأ / دشمة خرسانية أو حجرية',
  building_foundation: 'أساسات بناء حجري مدفون',
  stone_monolith: 'كتلة صخرية / نصب حجري صلب',
  ore_vein_network: 'عروق فلزات طبيعية متفرعة (في الصخر)',
  disseminated_ore_lens: 'عدسة فلزات / ترسبات معدنية متناثرة',
  solid_metal_ingot_cache: 'كتلة معدنية مصمتة / سبائك أو صندوق',
  metallic_vessel_jar: 'إناء / جرة معدنية مدفونة',
  coin_jewelry_cluster: 'تجمّع قطع بحجم اليد أو أقل (عملات/حلي)',
  metallic_cluster: 'كتلة / تركّز معدني متعدد الأوجه',
  hand_metal_artifact: 'قطعة معدنية مفردة بحجم اليد (5–22 سم)',
  mineral_vein_line: 'عرق معدني خطي / تبلور صخري',
  aquifer_lens: 'عدسة / خزان مياه جوفية',
};

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function bilinearSampleDem(
  gridSize: number,
  elevations: number[],
  u: number,
  v: number
): number {
  const gx = THREE.MathUtils.clamp(u * (gridSize - 1), 0, gridSize - 1);
  const gz = THREE.MathUtils.clamp(v * (gridSize - 1), 0, gridSize - 1);
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const x1 = Math.min(gridSize - 1, x0 + 1);
  const z1 = Math.min(gridSize - 1, z0 + 1);
  const fx = gx - x0;
  const fz = gz - z0;

  const e00 = elevations[z0 * gridSize + x0] ?? 0;
  const e10 = elevations[z0 * gridSize + x1] ?? 0;
  const e01 = elevations[z1 * gridSize + x0] ?? 0;
  const e11 = elevations[z1 * gridSize + x1] ?? 0;

  const top = e00 * (1 - fx) + e10 * fx;
  const bot = e01 * (1 - fx) + e11 * fx;
  return top * (1 - fz) + bot * fz;
}

function resolveRenderStrata(report: SiteAnalysisReport): GeologicalStratum[] {
  if (report.subsurface.strata && report.subsurface.strata.length >= 2) {
    return report.subsurface.strata;
  }
  const wt = report.subsurface.estimatedWaterTableDepthM || 44;
  return [
    {
      name: 'غطاء ترابي ورسوبيات سطحية',
      rockType: 'تربة طمية وحصى مفكك',
      depthFromM: 0,
      depthToM: 12,
      porosityPct: 28,
      waterBearing: false,
      colorHex: '#8C6B4A',
      notes: 'طبقة سطحية متأثرة بالتجوية',
    },
    {
      name: 'طبقة الحجر الجيري والرملي العلوي',
      rockType: 'صخر جيري رسوبي متطبق',
      depthFromM: 12,
      depthToM: Math.max(24, Math.min(wt, 50)),
      porosityPct: 18,
      waterBearing: false,
      colorHex: '#A89474',
      notes: 'قابلة لتشكّل الشقوق والفراغات الكارستية',
    },
    {
      name: 'نطاق الخزان الجوفي المسامي',
      rockType: 'دولوميت وحجر رملي مشبع بالمياه',
      depthFromM: Math.max(24, Math.min(wt, 50)),
      depthToM: Math.min(92, Math.max(66, wt + 30)),
      porosityPct: 24,
      waterBearing: true,
      colorHex: '#1D5E7A',
      notes: 'نطاق تخزين وجريان المياه الجوفية',
    },
    {
      name: 'صخر الأساس الصلب العميق',
      rockType: 'صخر أساس كثيف غير منفذ',
      depthFromM: Math.min(92, Math.max(66, wt + 30)),
      depthToM: 120,
      porosityPct: 5,
      waterBearing: false,
      colorHex: '#333D4D',
      notes: 'قاعدة صخرية صلبة',
    },
  ];
}

function resolveRenderTargets(report: SiteAnalysisReport): SubsurfaceTarget[] {
  if (report.subsurface.targets && report.subsurface.targets.length > 0) {
    return report.subsurface.targets;
  }
  return [
    {
      id: 'auto-void-1',
      label: 'فراغ / تجويف صخري تقديري',
      type: 'void',
      offsetX: 0.22,
      offsetZ: -0.24,
      depthMeters: 16,
      heightMeters: 7,
      radiusMeters: 42,
      confidencePct: report.subsurface.voidProbabilityPct || 58,
      materialOrSignature: 'فراغ كارستي أو تجويف داخلي',
      description: report.subsurface.voidSummary,
    },
    {
      id: 'auto-solid-1',
      label: 'جسم صلب حجري / أساس مدفون',
      type: 'non_metallic',
      offsetX: -0.25,
      offsetZ: -0.18,
      depthMeters: 9,
      heightMeters: 5,
      radiusMeters: 38,
      confidencePct: 64,
      materialOrSignature: 'كتلة صلبة غير معدنية عالية الكثافة',
      description: report.subsurface.nonMetallicSummary,
    },
    {
      id: 'auto-metal-1',
      label: 'جسم / تركّز معدني صلب',
      type: 'metallic',
      offsetX: 0.3,
      offsetZ: 0.16,
      depthMeters: 22,
      heightMeters: 6,
      radiusMeters: 32,
      confidencePct: 56,
      materialOrSignature: 'مؤشر تركّز أكاسيد ومعادن صلبة',
      description: report.subsurface.metallicSummary,
    },
    {
      id: 'auto-water-1',
      label: 'عدسة المياه الجوفية الرئيسية',
      type: 'groundwater',
      offsetX: -0.05,
      offsetZ: 0.18,
      depthMeters: report.subsurface.estimatedWaterTableDepthM || 44,
      heightMeters: 16,
      radiusMeters: 85,
      confidencePct: report.subsurface.groundwaterProbabilityPct || 62,
      materialOrSignature: report.subsurface.aquiferType,
      description: `منسوب تقديري للخزان الجوفي (${report.subsurface.aquiferType}).`,
    },
  ];
}

async function loadSatelliteSurfaceCanvas(
  report: SiteAnalysisReport
): Promise<HTMLCanvasElement | null> {
  const { lat, lng } = report.coordinates;
  const r = Math.max(10, report.radiusMeters);
  const latDeg = r / wgs84MetersPerDegLat(lat);
  const lngDeg = r / wgs84MetersPerDegLng(lat);

  const northLat = Math.min(85, lat + latDeg);
  const southLat = Math.max(-85, lat - latDeg);
  const westLng = lng - lngDeg;
  const eastLng = lng + lngDeg;

  const z = r <= 350 ? 17 : 16;
  const n = 2 ** z;
  const lonToX = (lon: number) => ((lon + 180) / 360) * n;
  const latToY = (lt: number) => {
    const rad = (lt * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  };

  const xMin = lonToX(westLng);
  const xMax = lonToX(eastLng);
  const yMin = latToY(northLat);
  const yMax = latToY(southLat);

  const txStart = Math.floor(xMin);
  const txEnd = Math.floor(xMax);
  const tyStart = Math.floor(yMin);
  const tyEnd = Math.floor(yMax);

  // Guard against overly large tile grids
  if ((txEnd - txStart + 1) * (tyEnd - tyStart + 1) > 25) return null;

  const size = 768;
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  const tasks: Promise<boolean>[] = [];
  for (let ty = tyStart; ty <= tyEnd; ty++) {
    for (let tx = txStart; tx <= txEnd; tx++) {
      const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
      tasks.push(
        new Promise<boolean>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            const dx = ((tx - xMin) / Math.max(1e-6, xMax - xMin)) * size;
            const dy = ((ty - yMin) / Math.max(1e-6, yMax - yMin)) * size;
            const dw = (1 / Math.max(1e-6, xMax - xMin)) * size;
            const dh = (1 / Math.max(1e-6, yMax - yMin)) * size;
            ctx.drawImage(img, dx, dy, dw + 0.5, dh + 0.5);
            resolve(true);
          };
          img.onerror = () => resolve(false);
          img.src = url;
        })
      );
    }
  }

  const results = await Promise.all(tasks);
  return results.some(Boolean) ? out : null;
}

function createContourCanvasTexture(
  report: SiteAnalysisReport,
  mode: SurfaceMode,
  maxAnisotropy: number,
  satelliteCanvas?: HTMLCanvasElement | null
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const { gridSize, points, minElevation, maxElevation } = report.dem;
  const elevs = points.map((p) => p.elevation);
  const range = Math.max(2, maxElevation - minElevation);
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  const deepMoisture = report.moisture.deepMoisturePct / 100;

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const elev = bilinearSampleDem(gridSize, elevs, u, v);
      const norm = THREE.MathUtils.clamp((elev - minElevation) / range, 0, 1);

      let r = 80;
      let g = 90;
      let b = 95;

      if (mode === 'natural' || mode === 'cutaway') {
        if (norm < 0.35) {
          const t = norm / 0.35;
          r = 78 + t * 44;
          g = 90 + t * 34;
          b = 70 + t * 24;
        } else if (norm < 0.72) {
          const t = (norm - 0.35) / 0.37;
          r = 122 + t * 56;
          g = 124 + t * 30;
          b = 94 + t * 12;
        } else {
          const t = (norm - 0.72) / 0.28;
          r = 178 + t * 42;
          g = 154 + t * 44;
          b = 106 + t * 50;
        }
      } else if (mode === 'moisture') {
        const localMoist = THREE.MathUtils.clamp(
          deepMoisture * 1.45 + (1 - norm) * 0.42 + Math.sin(u * 9) * Math.cos(v * 9) * 0.05,
          0,
          1
        );
        r = 175 * (1 - localMoist) + 14 * localMoist;
        g = 135 * (1 - localMoist) + 165 * localMoist;
        b = 85 * (1 - localMoist) + 233 * localMoist;
      } else if (mode === 'mineral') {
        const vein = Math.sin((u * 3.8 + v * 2.4) * Math.PI) * 0.5 + 0.5;
        r = 95 + norm * 85 + vein * 45;
        g = 80 + (1 - norm) * 65 + vein * 30;
        b = 70 + (1 - vein) * 75;
      } else {
        r = 35 + norm * 40;
        g = 90 + norm * 75;
        b = 125 + norm * 85;
      }

      // Contour lines
      const contourFreq = 12;
      const frac = (norm * contourFreq) % 1;
      if (frac < 0.045) {
        r *= 0.68;
        g *= 0.68;
        b *= 0.68;
      }

      if (x % 64 === 0 || y % 64 === 0) {
        r = Math.min(255, r + 22);
        g = Math.min(255, g + 22);
        b = Math.min(255, b + 24);
      }

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(r);
      data[idx + 1] = Math.round(g);
      data[idx + 2] = Math.round(b);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Drape real Esri World Imagery satellite photo right onto the 3D surface so every real building, roof & road appears!
  if (satelliteCanvas) {
    ctx.save();
    ctx.globalAlpha = mode === 'cutaway' || mode === 'natural' ? 0.92 : mode === 'xray' ? 0.55 : 0.48;
    ctx.drawImage(satelliteCanvas, 0, 0, size, size);
    ctx.restore();

    // Subtle metric coordinate grid over the real satellite surface
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    for (let g = 64; g < size; g += 64) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(size, g);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural Lithologic Rock Texture for each 3D Rock Stratum Slab
 */
function createRockStratumTexture(
  baseHex: string,
  waterBearing: boolean,
  seed: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex || '#6B6254';
  ctx.fillRect(0, 0, w, h);

  // Horizontal sedimentary rock bedding striations
  for (let y = 0; y < h; y += 6) {
    const shade = Math.sin((y + seed * 19) * 0.24) * 0.5 + 0.5;
    ctx.fillStyle = shade > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, y, w, 3);
  }

  // Natural rock joints & fractures
  ctx.strokeStyle = waterBearing ? 'rgba(56, 189, 248, 0.45)' : 'rgba(15, 23, 42, 0.36)';
  ctx.lineWidth = waterBearing ? 2 : 1.3;
  for (let i = 0; i < 14; i++) {
    const x0 = ((i * 53 + seed * 31) % w);
    const y0 = ((i * 29 + seed * 17) % h);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + ((i % 3) - 1) * 26, y0 + 28 + (i % 5) * 9);
    ctx.stroke();
  }

  // Lithologic mineral pebbles / pores
  for (let i = 0; i < 240; i++) {
    const px = (i * 73 + seed * 41) % w;
    const py = (i * 47 + seed * 23) % h;
    const sz = 1.5 + (i % 4);
    ctx.fillStyle = waterBearing
      ? i % 3 === 0
        ? 'rgba(56,189,248,0.45)'
        : 'rgba(186,230,253,0.18)'
      : i % 2 === 0
        ? 'rgba(255,255,255,0.11)'
        : 'rgba(0,0,0,0.22)';
    ctx.fillRect(px, py, sz * 1.4, sz * 0.8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds an L-shaped 3D volumetric rock stratum slab (front-right quadrant cut open so the viewer sees straight inside)
 * or a full rectangular block when cutaway is off.
 */
function createStratumSlabGeometry(
  size: number,
  thickness: number,
  cutawayOpen: boolean
): THREE.BufferGeometry {
  const half = size / 2;
  const shape = new THREE.Shape();

  if (cutawayOpen) {
    // Cut open the front-right quadrant (x > 0.25, z > 0.25 in world space; after rotateX(PI/2), shape y maps to world z)
    const cut = 0.2;
    shape.moveTo(-half, -half);
    shape.lineTo(half, -half);
    shape.lineTo(half, cut);
    shape.lineTo(cut, cut);
    shape.lineTo(cut, half);
    shape.lineTo(-half, half);
    shape.closePath();
  } else {
    shape.moveTo(-half, -half);
    shape.lineTo(half, -half);
    shape.lineTo(half, half);
    shape.lineTo(-half, half);
    shape.closePath();
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.18, thickness),
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 1,
    steps: 1,
  });

  // ExtrudeGeometry extrudes along +Z; rotate +90deg around X so +Z goes DOWN (-Y) and shape Y maps to +Z
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Composite 3–6 part 3D models for all 10 subsurface object & void morphologies,
 * supporting live user shape switching, X/Y/Z dimensional calibration, and azimuth rotation.
 */
function buildCompositeTargetGroup(
  target: SubsurfaceTarget,
  surfaceY: number,
  targetY: number,
  worldRadius: number,
  override?: TargetShapeOverride
): THREE.Group {
  const group = new THREE.Group();
  group.name = `target_${target.id}`;
  group.userData = { target };

  const morph = resolveTargetMorphology(target);
  const effectiveShape: SubsurfaceShapeKind = override?.shapeKind ?? morph.shapeKind;
  const sx = THREE.MathUtils.clamp(override?.scaleX ?? 1, 0.4, 2.5);
  const sy = THREE.MathUtils.clamp(override?.scaleY ?? 1, 0.4, 2.5);
  const sz = THREE.MathUtils.clamp(override?.scaleZ ?? 1, 0.4, 2.5);
  const rotDeg = override?.rotationDeg ?? morph.orientationDeg;
  const rotRad = THREE.MathUtils.degToRad(rotDeg);
  const dipRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(override?.dipDeg ?? 0, -60, 60));

  const colorHex = TARGET_COLORS_HEX[target.type] ?? 0xd99b26;
  // Ensure clear readability inside the cutaway volume
  const r = THREE.MathUtils.clamp(worldRadius * 1.15, 0.72, 2.35);
  const h = THREE.MathUtils.clamp(target.heightMeters * DEPTH_WORLD_SCALE * 1.25, 0.52, 1.85);

  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = targetY;
  bodyGroup.rotation.set(0, rotRad, dipRad);
  bodyGroup.scale.set(sx, sy, sz);
  bodyGroup.userData = { target };
  group.add(bodyGroup);

  if (effectiveShape === 'aquifer_lens') {
    // 1. Saturated aquifer reservoir body
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.68,
      clearcoat: 0.95,
      emissive: 0x0369a1,
      emissiveIntensity: 0.32,
      depthWrite: false,
    });
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.28, r * 1.05, h, 32), lensMat);
    lens.userData = { target };
    bodyGroup.add(lens);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.25,
      metalness: 0.55,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.55,
    });
    const ringTop = new THREE.Mesh(new THREE.TorusGeometry(r * 1.32, 0.06, 12, 36), ringMat);
    ringTop.rotation.x = Math.PI / 2;
    ringTop.position.y = h * 0.42;
    ringTop.userData = { target };
    bodyGroup.add(ringTop);

    const ringBot = new THREE.Mesh(new THREE.TorusGeometry(r * 1.05, 0.045, 10, 32), ringMat);
    ringBot.rotation.x = Math.PI / 2;
    ringBot.position.y = -h * 0.42;
    ringBot.userData = { target };
    bodyGroup.add(ringBot);
  } else if (effectiveShape === 'tunnel_corridor') {
    // Elongated vaulted corridor / subterranean gallery with 3 structural arch ribs
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x05070a,
      roughness: 0.95,
      metalness: 0.04,
    });
    const wireMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.28,
      metalness: 0.72,
      wireframe: true,
      emissive: 0xd97706,
      emissiveIntensity: 0.72,
    });
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.32,
      metalness: 0.65,
      emissive: 0xb45309,
      emissiveIntensity: 0.48,
    });

    const tunnelLen = r * 2.4;
    const tunnelR = Math.max(0.28, Math.min(r * 0.45, h * 0.55));
    const core = new THREE.Mesh(new THREE.CylinderGeometry(tunnelR, tunnelR, tunnelLen, 16), coreMat);
    core.rotation.z = Math.PI / 2;
    core.userData = { target };
    bodyGroup.add(core);

    const shell = new THREE.Mesh(new THREE.CylinderGeometry(tunnelR * 1.14, tunnelR * 1.14, tunnelLen * 1.04, 14), wireMat);
    shell.rotation.z = Math.PI / 2;
    shell.userData = { target };
    bodyGroup.add(shell);

    for (const frac of [-0.38, 0, 0.38]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(tunnelR * 1.16, 0.045, 10, 24), ribMat);
      rib.rotation.y = Math.PI / 2;
      rib.position.x = tunnelLen * frac;
      rib.userData = { target };
      bodyGroup.add(rib);
    }

    const portal = new THREE.Mesh(new THREE.BoxGeometry(0.14, tunnelR * 2.2, tunnelR * 2.3), ribMat);
    portal.position.x = tunnelLen * 0.52;
    portal.userData = { target };
    bodyGroup.add(portal);
  } else if (effectiveShape === 'shaft_grave') {
    // Vertical burial shaft descending into offset rock-cut burial chamber + small golden grave artifact
    const hollowMat = new THREE.MeshStandardMaterial({
      color: 0x05070a,
      roughness: 0.95,
      metalness: 0.02,
    });
    const wireMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.25,
      metalness: 0.72,
      wireframe: true,
      emissive: 0xd97706,
      emissiveIntensity: 0.72,
    });
    const slabMat = new THREE.MeshStandardMaterial({
      color: 0xd6b48a,
      roughness: 0.82,
      metalness: 0.08,
    });
    const relicMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.14,
      metalness: 0.96,
      emissive: 0xca8a04,
      emissiveIntensity: 0.65,
    });

    const shaftH = Math.max(0.85, h * 1.35);
    const shaftR = Math.max(0.24, r * 0.32);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftR, shaftR, shaftH, 14), wireMat);
    shaft.position.set(-r * 0.38, shaftH * 0.32, 0);
    shaft.userData = { target };
    bodyGroup.add(shaft);

    const chamberW = r * 1.25;
    const chamberH = Math.max(0.42, h * 0.68);
    const chamberD = r * 0.9;
    const chamberCore = new THREE.Mesh(new THREE.BoxGeometry(chamberW * 0.88, chamberH * 0.82, chamberD * 0.86), hollowMat);
    chamberCore.position.set(r * 0.26, -0.1, 0);
    chamberCore.userData = { target };
    bodyGroup.add(chamberCore);

    const chamberWire = new THREE.Mesh(new THREE.BoxGeometry(chamberW, chamberH, chamberD), wireMat);
    chamberWire.position.set(r * 0.26, -0.1, 0);
    chamberWire.userData = { target };
    bodyGroup.add(chamberWire);

    // Stone blocking slab between shaft and burial chamber
    const sealSlab = new THREE.Mesh(new THREE.BoxGeometry(0.14, chamberH * 0.92, chamberD * 0.88), slabMat);
    sealSlab.position.set(-r * 0.14, -0.1, 0);
    sealSlab.userData = { target };
    bodyGroup.add(sealSlab);

    // Hand-sized funerary metallic artifact indicator resting inside chamber floor
    const relic = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), relicMat);
    relic.position.set(r * 0.42, -0.1 - chamberH * 0.22, 0.08);
    relic.userData = { target };
    bodyGroup.add(relic);
  } else if (effectiveShape === 'bunker_shelter') {
    // Reinforced military bunker / subterranean shelter with thick roof slab, hollow interior & blast ramp
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.78,
      metalness: 0.14,
    });
    const hollowMat = new THREE.MeshStandardMaterial({
      color: 0x05070a,
      roughness: 0.95,
      metalness: 0.04,
    });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xf59e0b });

    const bw = r * 1.75;
    const bh = Math.max(0.55, h * 0.92);
    const bd = r * 1.3;

    // Dark recessed bunker room
    const room = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.86, bh * 0.72, bd * 0.84), hollowMat);
    room.userData = { target };
    bodyGroup.add(room);

    // Thick reinforced roof slab
    const roof = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.06, bh * 0.24, bd * 1.06), concreteMat);
    roof.position.y = bh * 0.46;
    roof.userData = { target };
    bodyGroup.add(roof);

    // Floor foundation slab
    const floor = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.04, bh * 0.18, bd * 1.04), concreteMat);
    floor.position.y = -bh * 0.44;
    floor.userData = { target };
    bodyGroup.add(floor);

    // Angled blast entrance wing wall
    const rampWall = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.48, bh * 0.65, 0.16), concreteMat);
    rampWall.position.set(bw * 0.62, 0, bd * 0.34);
    rampWall.rotation.y = -0.35;
    rampWall.userData = { target };
    bodyGroup.add(rampWall);

    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(bw * 1.08, bh * 1.05, bd * 1.08)), edgeMat);
    bodyGroup.add(frame);
  } else if (effectiveShape === 'vault_chamber') {
    // Hollow vaulted chamber / dome cavity
    const cavernMat = new THREE.MeshStandardMaterial({
      color: 0x05070a,
      roughness: 0.95,
      metalness: 0.02,
    });
    const cavern = new THREE.Mesh(new THREE.SphereGeometry(r * 0.78, 18, 14), cavernMat);
    cavern.scale.set(1.25, 0.72, 1.05);
    cavern.userData = { target };
    bodyGroup.add(cavern);

    const cageMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.25,
      metalness: 0.75,
      wireframe: true,
      emissive: 0xd97706,
      emissiveIntensity: 0.75,
    });
    const cage = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.9, 1), cageMat);
    cage.scale.set(1.26, 0.76, 1.06);
    cage.userData = { target };
    bodyGroup.add(cage);

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.3,
      metalness: 0.75,
      emissive: 0xb45309,
      emissiveIntensity: 0.5,
    });
    const floorRing = new THREE.Mesh(new THREE.TorusGeometry(r * 1.04, 0.055, 10, 32), rimMat);
    floorRing.rotation.x = Math.PI / 2;
    floorRing.position.y = -h * 0.32;
    floorRing.userData = { target };
    bodyGroup.add(floorRing);

    const sideGallery = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.26, r * 0.34, r * 1.15, 12), cageMat);
    sideGallery.rotation.z = Math.PI / 2;
    sideGallery.position.set(r * 0.65, -0.08, 0);
    sideGallery.userData = { target };
    bodyGroup.add(sideGallery);
  } else if (effectiveShape === 'ore_vein_network') {
    // Realistic natural ore veins branching through dark basalt/scoria host rock fractures
    const hostMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.92,
      metalness: 0.08,
      transparent: true,
      opacity: 0.65,
    });
    const oreMat = new THREE.MeshPhysicalMaterial({
      color: 0x10b981,
      roughness: 0.28,
      metalness: 0.52,
      clearcoat: 0.7,
      emissive: 0x065f46,
      emissiveIntensity: 0.48,
    });
    const copperOxideMat = new THREE.MeshPhysicalMaterial({
      color: 0xd97706,
      roughness: 0.36,
      metalness: 0.65,
      emissive: 0x78350f,
      emissiveIntensity: 0.3,
    });

    const hostBlock = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.72, 0), hostMat);
    hostBlock.scale.set(1.55, 0.52, 0.95);
    hostBlock.position.y = -h * 0.18;
    hostBlock.userData = { target };
    bodyGroup.add(hostBlock);

    const veinCurves = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-r * 1.25, -h * 0.25, -r * 0.18),
        new THREE.Vector3(-r * 0.4, h * 0.12, r * 0.16),
        new THREE.Vector3(r * 0.35, -h * 0.08, -r * 0.12),
        new THREE.Vector3(r * 1.22, h * 0.26, r * 0.14),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-r * 0.35, h * 0.1, r * 0.14),
        new THREE.Vector3(0, h * 0.34, r * 0.56),
        new THREE.Vector3(r * 0.42, h * 0.45, r * 0.85),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(r * 0.28, -h * 0.06, -r * 0.1),
        new THREE.Vector3(r * 0.52, -h * 0.22, -r * 0.65),
        new THREE.Vector3(r * 0.86, -h * 0.1, -r * 0.95),
      ]),
    ];
    veinCurves.forEach((curve, i) => {
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 22, i === 0 ? 0.11 : 0.075, 8, false),
        i === 2 ? copperOxideMat : oreMat
      );
      tube.userData = { target };
      bodyGroup.add(tube);
    });
    for (const [bx, by, bz] of [
      [-r * 0.38, h * 0.14, r * 0.16],
      [r * 0.34, -h * 0.06, -r * 0.1],
      [r * 0.9, h * 0.22, r * 0.1],
    ]) {
      const bud = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), oreMat);
      bud.position.set(bx, by, bz);
      bud.userData = { target };
      bodyGroup.add(bud);
    }
  } else if (effectiveShape === 'disseminated_ore_lens') {
    // Disseminated natural ore & iron-oxide mineral nodules inside porous volcanic lens
    const matrixMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.9,
      metalness: 0.12,
      transparent: true,
      opacity: 0.62,
    });
    const oxideCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x34d399,
      roughness: 0.3,
      metalness: 0.58,
      emissive: 0x047857,
      emissiveIntensity: 0.42,
    });
    const hematiteMat = new THREE.MeshStandardMaterial({
      color: 0xb45309,
      roughness: 0.45,
      metalness: 0.62,
      emissive: 0x78350f,
      emissiveIntensity: 0.28,
    });
    const lens = new THREE.Mesh(new THREE.SphereGeometry(r * 0.95, 20, 14), matrixMat);
    lens.scale.set(1.25, 0.38, 0.92);
    lens.userData = { target };
    bodyGroup.add(lens);

    const noduleCoords: [number, number, number, number][] = [
      [-0.55, 0.12, -0.22, 0.17],
      [0.48, 0.18, 0.25, 0.19],
      [-0.18, -0.08, 0.44, 0.15],
      [0.22, -0.14, -0.4, 0.16],
      [0.05, 0.22, 0.04, 0.21],
      [-0.65, -0.05, 0.28, 0.14],
      [0.68, -0.02, -0.18, 0.15],
    ];
    noduleCoords.forEach(([nx, ny, nz, nr], idx) => {
      const nod = new THREE.Mesh(
        new THREE.OctahedronGeometry(nr, 0),
        idx % 2 === 0 ? oxideCrystalMat : hematiteMat
      );
      nod.position.set(r * nx, h * ny, r * nz);
      nod.rotation.set(idx * 0.6, idx * 0.9, idx * 0.3);
      nod.userData = { target };
      bodyGroup.add(nod);
    });
  } else if (effectiveShape === 'solid_metal_ingot_cache') {
    // Solid crafted metal mass: stacked beveled metallic ingots / reinforced metal chest
    const goldIngotMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.14,
      metalness: 0.98,
      clearcoat: 0.9,
      emissive: 0x92400e,
      emissiveIntensity: 0.42,
    });
    const strapMat = new THREE.MeshStandardMaterial({
      color: 0x92400e,
      roughness: 0.35,
      metalness: 0.85,
    });
    const bw = r * 1.15;
    const bh = Math.max(0.36, h * 0.62);
    const bd = r * 0.78;

    const baseIngot = new THREE.Mesh(new THREE.BoxGeometry(bw, bh * 0.56, bd), goldIngotMat);
    baseIngot.position.y = -bh * 0.22;
    baseIngot.userData = { target };
    bodyGroup.add(baseIngot);

    const topBarA = new THREE.Mesh(
      new THREE.CylinderGeometry(bd * 0.22, bd * 0.3, bw * 0.76, 4),
      goldIngotMat
    );
    topBarA.rotation.z = Math.PI / 2;
    topBarA.rotation.x = Math.PI / 4;
    topBarA.position.set(0, bh * 0.24, -bd * 0.18);
    topBarA.userData = { target };
    bodyGroup.add(topBarA);

    const topBarB = topBarA.clone();
    topBarB.position.set(0, bh * 0.24, bd * 0.18);
    topBarB.userData = { target };
    bodyGroup.add(topBarB);

    for (const sxPos of [-bw * 0.32, bw * 0.32]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.08, bh * 0.6, bd * 1.04), strapMat);
      strap.position.set(sxPos, -bh * 0.22, 0);
      strap.userData = { target };
      bodyGroup.add(strap);
    }

    const edgeLines = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(bw * 1.04, bh * 0.6, bd * 1.04)),
      new THREE.LineBasicMaterial({ color: 0xfef08a })
    );
    edgeLines.position.y = -bh * 0.22;
    bodyGroup.add(edgeLines);
  } else if (effectiveShape === 'metallic_vessel_jar') {
    // Sculpted LatheGeometry buried metallic amphora / bronze-copper jar with handles
    const bronzeVesselMat = new THREE.MeshPhysicalMaterial({
      color: 0xeab308,
      roughness: 0.22,
      metalness: 0.94,
      clearcoat: 0.72,
      emissive: 0x854d0e,
      emissiveIntensity: 0.38,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.25,
      metalness: 0.6,
      emissive: 0x0284c7,
      emissiveIntensity: 0.55,
    });
    const vh = Math.max(0.75, h * 1.15);
    const vr = Math.max(0.32, r * 0.48);
    const profilePts = [
      new THREE.Vector2(0.01, -vh * 0.5),
      new THREE.Vector2(vr * 0.45, -vh * 0.48),
      new THREE.Vector2(vr * 0.98, -vh * 0.14),
      new THREE.Vector2(vr * 0.88, vh * 0.16),
      new THREE.Vector2(vr * 0.42, vh * 0.34),
      new THREE.Vector2(vr * 0.52, vh * 0.48),
      new THREE.Vector2(vr * 0.4, vh * 0.5),
    ];
    const jar = new THREE.Mesh(new THREE.LatheGeometry(profilePts, 24), bronzeVesselMat);
    jar.userData = { target };
    bodyGroup.add(jar);

    for (const side of [-1, 1]) {
      const handle = new THREE.Mesh(
        new THREE.TorusGeometry(vr * 0.28, 0.045, 8, 18, Math.PI),
        bronzeVesselMat
      );
      handle.position.set(side * vr * 0.62, vh * 0.24, 0);
      handle.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      handle.userData = { target };
      bodyGroup.add(handle);
    }

    const coilHalo = new THREE.Mesh(new THREE.TorusGeometry(vr * 1.48, 0.032, 10, 32), rimMat);
    coilHalo.rotation.x = Math.PI / 2;
    coilHalo.position.y = -vh * 0.42;
    coilHalo.userData = { target };
    bodyGroup.add(coilHalo);
  } else if (effectiveShape === 'coin_jewelry_cluster') {
    // Hand-sized or smaller (<=22cm) cluster of coins, rings, bracelets & micro-coil footprint
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.12,
      metalness: 0.98,
      clearcoat: 0.92,
      emissive: 0xb45309,
      emissiveIntensity: 0.52,
    });
    const silverMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      roughness: 0.18,
      metalness: 0.95,
      emissive: 0x475569,
      emissiveIntensity: 0.28,
    });
    const haloMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.2,
      metalness: 0.6,
      emissive: 0x0284c7,
      emissiveIntensity: 0.65,
    });
    const cr = THREE.MathUtils.clamp(r * 0.42, 0.28, 0.56);
    const coinPositions: [number, number, number, number][] = [
      [-0.36, 0.02, -0.18, 0.2],
      [0.08, 0.06, -0.12, 0.22],
      [0.34, 0.0, 0.24, 0.18],
      [-0.18, 0.1, 0.3, 0.19],
      [0.02, 0.14, 0.05, 0.21],
    ];
    coinPositions.forEach(([cx, cy, cz, rad], idx) => {
      const coin = new THREE.Mesh(
        new THREE.CylinderGeometry(cr * rad, cr * rad, 0.055, 16),
        idx % 3 === 0 ? silverMat : goldMat
      );
      coin.position.set(cr * cx, cy, cr * cz);
      coin.rotation.set(0.18 * (idx - 2), idx * 0.5, 0.12 * idx);
      coin.userData = { target };
      bodyGroup.add(coin);
    });
    const bracelet = new THREE.Mesh(new THREE.TorusGeometry(cr * 0.44, 0.055, 10, 24), goldMat);
    bracelet.rotation.x = Math.PI / 2.3;
    bracelet.position.set(cr * 0.52, 0.08, -cr * 0.25);
    bracelet.userData = { target };
    bodyGroup.add(bracelet);

    const microRing = new THREE.Mesh(new THREE.TorusGeometry(cr * 1.95, 0.032, 10, 32), haloMat);
    microRing.rotation.x = Math.PI / 2;
    microRing.userData = { target };
    bodyGroup.add(microRing);
  } else if (effectiveShape === 'hand_metal_artifact') {
    // Compact hand-sized (5–22 cm) tomb metal artifact + micro-coil (25cm) detection halo
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.14,
      metalness: 0.98,
      clearcoat: 0.85,
      emissive: 0xb45309,
      emissiveIntensity: 0.58,
    });
    const bronzeMat = new THREE.MeshPhysicalMaterial({
      color: 0xd97706,
      roughness: 0.28,
      metalness: 0.88,
      emissive: 0x78350f,
      emissiveIntensity: 0.35,
    });
    const haloMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.2,
      metalness: 0.6,
      emissive: 0x0284c7,
      emissiveIntensity: 0.65,
    });

    const coreR = THREE.MathUtils.clamp(r * 0.32, 0.24, 0.48);
    const artifact = new THREE.Mesh(new THREE.OctahedronGeometry(coreR, 0), goldMat);
    artifact.scale.set(1.3, 0.58, 0.9);
    artifact.userData = { target };
    bodyGroup.add(artifact);

    const secondaryPiece = new THREE.Mesh(new THREE.TorusGeometry(coreR * 0.52, coreR * 0.16, 10, 20), bronzeMat);
    secondaryPiece.rotation.x = Math.PI / 2.2;
    secondaryPiece.position.set(coreR * 1.05, -0.06, coreR * 0.45);
    secondaryPiece.userData = { target };
    bodyGroup.add(secondaryPiece);

    // 25cm VLF/PI micro-coil search footprint ring around the hand-sized item
    const coilRing = new THREE.Mesh(new THREE.TorusGeometry(coreR * 2.15, 0.035, 10, 32), haloMat);
    coilRing.rotation.x = Math.PI / 2;
    coilRing.userData = { target };
    bodyGroup.add(coilRing);

    const verticalRing = new THREE.Mesh(new THREE.TorusGeometry(coreR * 1.45, 0.025, 8, 28), haloMat);
    verticalRing.userData = { target };
    bodyGroup.add(verticalRing);
  } else if (effectiveShape === 'metallic_cluster') {
    // Solid Metallic Body / High-Density Ore Core
    const metalMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.16,
      metalness: 0.96,
      clearcoat: 0.75,
      emissive: 0x854d0e,
      emissiveIntensity: 0.42,
    });
    const core = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.65, 0), metalMat);
    core.scale.set(1.15, 0.88, 1.05);
    core.userData = { target };
    bodyGroup.add(core);

    const nodule = new THREE.Mesh(new THREE.BoxGeometry(r * 0.62, r * 0.42, r * 0.48), metalMat);
    nodule.position.set(r * 0.42, -0.1, r * 0.22);
    nodule.rotation.set(0.3, 0.5, 0.2);
    nodule.userData = { target };
    bodyGroup.add(nodule);

    const haloMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      roughness: 0.2,
      metalness: 0.92,
      emissive: 0xca8a04,
      emissiveIntensity: 0.55,
    });
    const halo1 = new THREE.Mesh(new THREE.TorusGeometry(r * 0.96, 0.045, 10, 32), haloMat);
    halo1.rotation.x = Math.PI / 3;
    halo1.userData = { target };
    bodyGroup.add(halo1);

    const halo2 = new THREE.Mesh(new THREE.TorusGeometry(r * 0.96, 0.045, 10, 32), haloMat);
    halo2.rotation.y = Math.PI / 3;
    halo2.rotation.x = -Math.PI / 4;
    halo2.userData = { target };
    bodyGroup.add(halo2);
  } else if (effectiveShape === 'mineral_vein_line') {
    // Solid Faceted Mineral Vein / Crystal Cluster (5 composite hexagonal prisms)
    const veinMat = new THREE.MeshPhysicalMaterial({
      color: 0x10b981,
      roughness: 0.2,
      metalness: 0.35,
      clearcoat: 0.85,
      emissive: 0x047857,
      emissiveIntensity: 0.45,
    });
    const rockBaseMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.88,
      metalness: 0.1,
    });
    const hostRock = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.62, 0), rockBaseMat);
    hostRock.scale.set(1.3, 0.55, 1.1);
    hostRock.position.y = -h * 0.3;
    hostRock.userData = { target };
    bodyGroup.add(hostRock);

    const offsets = [
      { x: 0, z: 0, s: 1.1, tilt: 0.12 },
      { x: r * 0.36, z: r * 0.2, s: 0.82, tilt: -0.35 },
      { x: -r * 0.32, z: r * 0.22, s: 0.74, tilt: 0.42 },
      { x: r * 0.1, z: -r * 0.32, s: 0.68, tilt: -0.22 },
    ];
    for (const o of offsets) {
      const crystal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, r * 0.28 * o.s, h * 1.25 * o.s, 6),
        veinMat
      );
      crystal.position.set(o.x, 0.08, o.z);
      crystal.rotation.z = o.tilt;
      crystal.userData = { target };
      bodyGroup.add(crystal);
    }
  } else if (effectiveShape === 'stone_monolith') {
    // Natural or carved solid rock boulder / monolith with fracture lines
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.88,
      metalness: 0.06,
    });
    const subRockMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.92,
      metalness: 0.05,
    });

    const mainBoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.78, 0), rockMat);
    mainBoulder.scale.set(1.25, 0.82, 0.95);
    mainBoulder.userData = { target };
    bodyGroup.add(mainBoulder);

    const flankA = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.48, 0), subRockMat);
    flankA.position.set(r * 0.52, -0.14, r * 0.24);
    flankA.rotation.set(0.4, 0.7, 0.2);
    flankA.userData = { target };
    bodyGroup.add(flankA);

    const flankB = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.42, 0), subRockMat);
    flankB.position.set(-r * 0.48, -0.18, -r * 0.22);
    flankB.rotation.set(-0.3, 0.5, 0.4);
    flankB.userData = { target };
    bodyGroup.add(flankB);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.DodecahedronGeometry(r * 0.8, 0)),
      new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.65 })
    );
    edges.scale.set(1.25, 0.82, 0.95);
    bodyGroup.add(edges);
  } else {
    // building_foundation: Cut-stone masonry & archaeological foundation (6-part composite)
    const isArch = target.type === 'archaeological';
    const stoneMat = new THREE.MeshStandardMaterial({
      color: isArch ? 0xd99b66 : 0xcbd5e1,
      roughness: 0.86,
      metalness: 0.06,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: isArch ? 0xf97316 : 0x94a3b8,
      roughness: 0.45,
      metalness: 0.35,
      emissive: isArch ? 0x9a3412 : 0x334155,
      emissiveIntensity: 0.35,
    });

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(r * 1.5, h * 0.36, r * 1.2), stoneMat);
    plinth.position.y = -h * 0.26;
    plinth.userData = { target };
    bodyGroup.add(plinth);

    const wallA = new THREE.Mesh(new THREE.BoxGeometry(r * 1.38, h * 0.62, r * 0.26), stoneMat);
    wallA.position.set(0, h * 0.18, r * 0.38);
    wallA.userData = { target };
    bodyGroup.add(wallA);

    const wallB = new THREE.Mesh(new THREE.BoxGeometry(r * 0.26, h * 0.62, r * 1.02), stoneMat);
    wallB.position.set(-r * 0.54, h * 0.18, 0);
    wallB.userData = { target };
    bodyGroup.add(wallB);

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.18, r * 0.22, h * 0.72, 8), stoneMat);
    pillar.position.set(r * 0.36, h * 0.22, -r * 0.22);
    pillar.userData = { target };
    bodyGroup.add(pillar);

    const edgeFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(r * 1.54, h * 0.4, r * 1.24)),
      new THREE.LineBasicMaterial({ color: isArch ? 0xf97316 : 0x60a5fa })
    );
    edgeFrame.position.y = -h * 0.26;
    bodyGroup.add(edgeFrame);

    const trimCap = new THREE.Mesh(new THREE.BoxGeometry(r * 1.56, 0.08, r * 1.26), accentMat);
    trimCap.position.y = -h * 0.46;
    trimCap.userData = { target };
    bodyGroup.add(trimCap);
  }

  // Vertical borehole / depth projection drop-line connecting buried object to terrain surface
  const linePts = [
    new THREE.Vector3(0, targetY, 0),
    new THREE.Vector3(0, surfaceY + 0.68, 0),
  ];
  const dropLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(linePts),
    new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 })
  );
  group.add(dropLine);

  // Surface survey beacon pin sitting flush on terrain
  const beaconMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.25,
    metalness: 0.75,
    emissive: colorHex,
    emissiveIntensity: 0.45,
  });
  const beaconCap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 6), beaconMat);
  beaconCap.rotation.x = Math.PI;
  beaconCap.position.y = surfaceY + 0.68;
  beaconCap.userData = { target };
  group.add(beaconCap);

  const surfaceRing = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.34, 24), beaconMat);
  surfaceRing.rotation.x = -Math.PI / 2;
  surfaceRing.position.y = surfaceY + 0.05;
  surfaceRing.userData = { target };
  group.add(surfaceRing);

  // Floating 3D measurement tag above surface beacon (visible only when target is selected)
  const scaledVol = Number((morph.estimatedVolumeM3 * sx * sy * sz).toFixed(2));
  const volShort =
    scaledVol >= 100 ? Math.round(scaledVol).toLocaleString('en-US') : scaledVol;
  const tagHex = `#${colorHex.toString(16).padStart(6, '0')}`;
  const labelSprite = createTextSprite(
    `عمق -${target.depthMeters}م · ~${volShort}م³`,
    tagHex,
    '#080C12',
    2.45,
    0.58
  );
  labelSprite.position.set(0, surfaceY + 1.28, 0);
  labelSprite.visible = false;
  labelSprite.userData = { target, isTargetFloatingLabel: true };
  group.add(labelSprite);

  // Crisp 3D bounding dimension cage scaled & rotated with user calibration
  const cageW = Math.max(0.75, r * 1.45) * sx;
  const cageH = Math.max(0.45, h * 0.95) * sy;
  const cageD = Math.max(0.75, r * 1.25) * sz;
  const dimCage = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(cageW, cageH, cageD)),
    new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.45,
    })
  );
  dimCage.position.y = targetY;
  dimCage.rotation.y = rotRad;
  dimCage.userData = { isMeasurementLabel: true };
  group.add(dimCage);

  return group;
}

function createTextSprite(
  text: string,
  borderColor: string,
  bgColor: string,
  scaleW: number,
  scaleH: number,
  textColor = '#F8FAFC'
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = bgColor;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.roundRect(10, 14, canvas.width - 20, canvas.height - 28, 18);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.font = '700 40px "IBM Plex Sans Arabic", "JetBrains Mono", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scaleW, scaleH, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function formatHeadingArabic(deg: number): string {
  const norm = ((Math.round(deg) % 360) + 360) % 360;
  if (norm >= 338 || norm < 23) return `شمال ${norm}°`;
  if (norm < 68) return `شمال-شرق ${norm}°`;
  if (norm < 113) return `شرق ${norm}°`;
  if (norm < 158) return `جنوب-شرق ${norm}°`;
  if (norm < 203) return `جنوب ${norm}°`;
  if (norm < 248) return `جنوب-غرب ${norm}°`;
  if (norm < 293) return `غرب ${norm}°`;
  return `شمال-غرب ${norm}°`;
}

export function Geological3DMap({
  report,
  selectedTargetId,
  projectedPoints = [],
  analyzing = false,
  showThermalLayer: controlledShowThermal,
  thermalPhase: controlledThermalPhase,
  thermalData: sharedThermalData = null,
  onToggleThermalLayer,
  onChangeThermalPhase,
  onThermalDataChange,
  showMagneticLayer: controlledShowMagnetic,
  magneticMode: controlledMagneticMode,
  magneticData: sharedMagneticData = null,
  onToggleMagneticLayer,
  onChangeMagneticMode,
  onMagneticDataChange,
  onSelectTarget,
  onProjectPointToMap,
  onProjectPointsBatch,
  onChangeStudyRadius,
  depthFilter: controlledDepthFilter,
  onChangeDepthFilter,
  onDeepAnalyzeTarget,
}: Geological3DMapProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const toolsScrollRef = useRef<HTMLDivElement | null>(null);
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('cutaway');
  const [verticalExaggeration, setVerticalExaggeration] = useState(1.8);
  const [depthSliceM, setDepthSliceM] = useState(38);
  const [explodeFactor, setExplodeFactor] = useState(0.22); // Slight initial strata separation so layers read unmistakably!
  const [showRockStrata, setShowRockStrata] = useState(true);
  const [showModernBuildings, setShowModernBuildings] = useState(true);
  const [showMeasurements, setShowMeasurements] = useState(true);
  const [internalShowThermal, setInternalShowThermal] = useState(false);
  const [internalThermalPhase, setInternalThermalPhase] =
    useState<ThermalAnomalyPhase>('diurnal_inversion');
  const [localThermalData, setLocalThermalData] = useState<ThermalInfraredAnomalyData | null>(null);
  const [loadingThermal, setLoadingThermal] = useState(false);
  const [internalShowMagnetic, setInternalShowMagnetic] = useState(true);
  const [internalMagneticMode, setInternalMagneticMode] = useState<MagneticAnomalyMode>('rtp');
  const [localMagneticData, setLocalMagneticData] = useState<MagneticAnomalyData | null>(null);
  const [loadingMagnetic, setLoadingMagnetic] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [probe, setProbe] = useState<ProbeReading | null>(null);
  const [cameraHeadingAr, setCameraHeadingAr] = useState('شمال 346°');
  const [surfaceFeatures, setSurfaceFeatures] = useState<SurfaceFeaturesResponse | null>(null);
  const [loadingBuildings, setLoadingBuildings] = useState(false);
  const [satelliteCanvas, setSatelliteCanvas] = useState<HTMLCanvasElement | null>(null);
  const [shapeOverrides, setShapeOverrides] = useState<Record<string, TargetShapeOverride>>({});
  const [sunAzimuthDeg, setSunAzimuthDeg] = useState<number>(48);
  const [sunElevationDeg, setSunElevationDeg] = useState<number>(46);
  const [internalDepthFilter, setInternalDepthFilter] =
    useState<DepthRangeFilter>(DEFAULT_DEPTH_FILTER);

  const showThermalLayer = controlledShowThermal ?? internalShowThermal;
  const thermalPhase = controlledThermalPhase ?? internalThermalPhase;
  const showMagneticLayer = controlledShowMagnetic ?? internalShowMagnetic;
  const magneticMode = controlledMagneticMode ?? internalMagneticMode;
  const depthFilter = controlledDepthFilter ?? internalDepthFilter;

  const handleChangeDepthFilter = (next: DepthRangeFilter) => {
    if (onChangeDepthFilter) {
      onChangeDepthFilter(next);
    } else {
      setInternalDepthFilter(next);
    }
    const suggestedSlice = getSuggested3DSliceDepthM(next);
    if (suggestedSlice !== null) {
      setDepthSliceM(suggestedSlice);
    }
  };

  const sharedThermalMatchesSite =
    sharedThermalData != null &&
    Math.hypot(
      sharedThermalData.coordinates.lat - report.coordinates.lat,
      sharedThermalData.coordinates.lng - report.coordinates.lng
    ) < 0.0006 &&
    Math.abs(sharedThermalData.radiusMeters - report.radiusMeters) <= 12;

  const activeThermalData = sharedThermalMatchesSite ? sharedThermalData : localThermalData;

  const sharedMagneticMatchesSite =
    sharedMagneticData != null &&
    Math.hypot(
      sharedMagneticData.coordinates.lat - report.coordinates.lat,
      sharedMagneticData.coordinates.lng - report.coordinates.lng
    ) < 0.0006 &&
    Math.abs(sharedMagneticData.radiusMeters - report.radiusMeters) <= 12;

  const activeMagneticData = sharedMagneticMatchesSite ? sharedMagneticData : localMagneticData;

  const handleToggleThermal = () => {
    if (onToggleThermalLayer) {
      onToggleThermalLayer();
    } else {
      setInternalShowThermal((v) => !v);
    }
  };

  const handleChangeThermalPhase = (p: ThermalAnomalyPhase) => {
    if (onChangeThermalPhase) {
      onChangeThermalPhase(p);
    } else {
      setInternalThermalPhase(p);
    }
  };

  const handleToggleMagnetic = () => {
    if (onToggleMagneticLayer) {
      onToggleMagneticLayer();
    } else {
      setInternalShowMagnetic((v) => !v);
    }
  };

  const handleChangeMagneticMode = (m: MagneticAnomalyMode) => {
    if (onChangeMagneticMode) {
      onChangeMagneticMode(m);
    } else {
      setInternalMagneticMode(m);
    }
  };

  const [visibleLayers, setVisibleLayers] = useState({
    groundwater: true,
    void: true,
    metallic: true,
    non_metallic: true,
    mineral_vein: true,
    archaeological: true,
  });

  const renderStrata = resolveRenderStrata(report);
  const renderTargets = resolveRenderTargets(report);
  const filteredRenderTargets = filterTargetsByDepth(renderTargets, depthFilter);
  const depthFilterActive = isDepthFilterActive(depthFilter);

  const sceneApiRef = useRef<{
    setCameraPreset: (preset: CameraPreset) => void;
    focusTarget: (target: SubsurfaceTarget) => void;
    updateSliceDepth: (depthM: number) => void;
    updateLayerVisibility: (
      layers: Record<SubsurfaceTargetType, boolean>,
      activeDepthFilter: DepthRangeFilter
    ) => void;
    updateStrataVisibility: (show: boolean) => void;
    updateModernBuildingsVisibility: (show: boolean) => void;
    updateMeasurementsVisibility: (show: boolean) => void;
    updateSelectedTarget: (id: string | null) => void;
    updateSurfaceFeatures: (features: SurfaceFeaturesResponse | null) => void;
    updateProjectedPins: (pins: ProjectedMapPoint[]) => void;
    updateExplode: (factor: number) => void;
    updateLightAngle: (azimuthDeg: number, elevationDeg: number) => void;
    updateThermalOverlay: (
      data: ThermalInfraredAnomalyData | null,
      visible: boolean,
      phase: ThermalAnomalyPhase
    ) => void;
    updateMagneticOverlay: (
      data: MagneticAnomalyData | null,
      visible: boolean,
      mode: MagneticAnomalyMode
    ) => void;
    rebuildGeometry: (exag: number, mode: SurfaceMode) => void;
  } | null>(null);

  const onSelectTargetRef = useRef(onSelectTarget);
  onSelectTargetRef.current = onSelectTarget;
  const onThermalDataChangeRef = useRef(onThermalDataChange);
  onThermalDataChangeRef.current = onThermalDataChange;
  const onMagneticDataChangeRef = useRef(onMagneticDataChange);
  onMagneticDataChangeRef.current = onMagneticDataChange;
  const selectedTargetIdRef = useRef<string | null>(selectedTargetId);
  selectedTargetIdRef.current = selectedTargetId;
  const surfaceFeaturesRef = useRef<SurfaceFeaturesResponse | null>(null);
  surfaceFeaturesRef.current = surfaceFeatures;
  const projectedPointsRef = useRef<ProjectedMapPoint[]>(projectedPoints);
  projectedPointsRef.current = projectedPoints;
  const satelliteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  satelliteCanvasRef.current = satelliteCanvas;
  const shapeOverridesRef = useRef<Record<string, TargetShapeOverride>>({});
  shapeOverridesRef.current = shapeOverrides;
  const activeThermalDataRef = useRef<ThermalInfraredAnomalyData | null>(activeThermalData);
  activeThermalDataRef.current = activeThermalData;
  const showThermalLayerRef = useRef<boolean>(showThermalLayer);
  showThermalLayerRef.current = showThermalLayer;
  const thermalPhaseRef = useRef<ThermalAnomalyPhase>(thermalPhase);
  thermalPhaseRef.current = thermalPhase;
  const activeMagneticDataRef = useRef<MagneticAnomalyData | null>(activeMagneticData);
  activeMagneticDataRef.current = activeMagneticData;
  const showMagneticLayerRef = useRef<boolean>(showMagneticLayer);
  showMagneticLayerRef.current = showMagneticLayer;
  const depthFilterRef = useRef<DepthRangeFilter>(depthFilter);
  depthFilterRef.current = depthFilter;
  const magneticModeRef = useRef<MagneticAnomalyMode>(magneticMode);
  magneticModeRef.current = magneticMode;

  // Fetch live TIR grid for the 3D terrain drape if enabled and not already loaded from 2D view
  useEffect(() => {
    if (!showThermalLayer || sharedThermalMatchesSite) return;
    let cancelled = false;
    setLoadingThermal(true);
    const voidHints = renderTargets
      .filter((t) => t.type === 'void' || t.type === 'archaeological')
      .slice(0, 6)
      .map((t) => {
        const c =
          typeof t.lat === 'number' && typeof t.lng === 'number'
            ? { lat: t.lat, lng: t.lng }
            : offsetMetersToLatLng(
                report.coordinates,
                t.offsetX * report.radiusMeters,
                t.offsetZ * report.radiusMeters
              );
        return {
          lat: c.lat,
          lng: c.lng,
          depthMeters: t.depthMeters,
          radiusMeters: t.radiusMeters,
          label: t.label,
          type: t.type,
        };
      });

    ownerFetch('/api/thermal-anomaly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: report.coordinates.lat,
        lng: report.coordinates.lng,
        radiusMeters: report.radiusMeters,
        voidHints,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: ThermalInfraredAnomalyData | null) => {
        if (!cancelled && json) {
          setLocalThermalData(json);
          onThermalDataChangeRef.current?.(json);
        }
      })
      .catch(() => {
        // Non-fatal; 3D block remains fully interactive without TIR drape
      })
      .finally(() => {
        if (!cancelled) setLoadingThermal(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    showThermalLayer,
    sharedThermalMatchesSite,
    report.id,
    report.coordinates.lat,
    report.coordinates.lng,
    report.radiusMeters,
  ]);

  // Fetch live Magnetic Anomaly grid for the 3D terrain drape if enabled and not already loaded from 2D view
  useEffect(() => {
    if (!showMagneticLayer || sharedMagneticMatchesSite) return;
    let cancelled = false;
    setLoadingMagnetic(true);
    const metalHints = renderTargets
      .filter((t) => t.type === 'metallic' || t.type === 'mineral_vein')
      .slice(0, 6)
      .map((t) => {
        const c =
          typeof t.lat === 'number' && typeof t.lng === 'number'
            ? { lat: t.lat, lng: t.lng }
            : offsetMetersToLatLng(
                report.coordinates,
                t.offsetX * report.radiusMeters,
                t.offsetZ * report.radiusMeters
              );
        return {
          lat: c.lat,
          lng: c.lng,
          depthMeters: t.depthMeters,
          radiusMeters: t.radiusMeters,
          label: t.label,
          type: t.type,
        };
      });

    ownerFetch('/api/magnetic-anomaly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: report.coordinates.lat,
        lng: report.coordinates.lng,
        radiusMeters: report.radiusMeters,
        metalHints,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: MagneticAnomalyData | null) => {
        if (!cancelled && json) {
          setLocalMagneticData(json);
          onMagneticDataChangeRef.current?.(json);
        }
      })
      .catch(() => {
        // Non-fatal; 3D block remains fully interactive without magnetic drape
      })
      .finally(() => {
        if (!cancelled) setLoadingMagnetic(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    showMagneticLayer,
    sharedMagneticMatchesSite,
    report.id,
    report.coordinates.lat,
    report.coordinates.lng,
    report.radiusMeters,
  ]);

  // Load real Esri World Imagery satellite mosaic draped onto the 3D DEM surface
  useEffect(() => {
    let cancelled = false;
    setSatelliteCanvas(null);
    loadSatelliteSurfaceCanvas(report).then((cvs) => {
      if (!cancelled && cvs) {
        setSatelliteCanvas(cvs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [report.id, report.coordinates.lat, report.coordinates.lng, report.radiusMeters]);

  // Fetch real modern building footprints & roads (OpenStreetMap API v0.6 + Overpass FR, 100% free)
  useEffect(() => {
    let cancelled = false;
    setLoadingBuildings(true);
    setSurfaceFeatures(null);

    ownerFetch('/api/surface-features', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: report.coordinates.lat,
        lng: report.coordinates.lng,
        radiusMeters: report.radiusMeters,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SurfaceFeaturesResponse | null) => {
        if (!cancelled && data) {
          setSurfaceFeatures(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSurfaceFeatures({
            buildings: [],
            roads: [],
            source: 'OpenStreetMap',
            osmCoverageStatus: 'unmapped_in_osm',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBuildings(false);
      });

    return () => {
      cancelled = true;
    };
  }, [report.id, report.coordinates.lat, report.coordinates.lng, report.radiusMeters]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('تعذر تشغيل محرك العرض ثلاثي الأبعاد WebGL على هذا المتصفح.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 560, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('انقطع سياق الرسوميات WebGL مؤقتاً.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080c12);
    scene.fog = new THREE.FogExp2(0x080c12, 0.015);

    // Mandatory Studio RoomEnvironment for crisp PBR metals & rock specular response
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      44,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 560),
      0.1,
      220
    );
    // North-facing isometric angle: North (-Z) is strictly UP/BACK, South (+Z) is DOWN/FRONT, East (+X) is RIGHT
    camera.position.set(5.5, 13.8, 22.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, -2.2, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 8;
    controls.maxDistance = 44;
    controls.maxPolarAngle = Math.PI * 0.85;
    controls.update();

    // 3-Point Warm/Cool Studio Rig
    const hemiLight = new THREE.HemisphereLight(0xa5d8ff, 0x1e293b, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.35);
    keyLight.position.set(18, 22, 16);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -15;
      keyLight.shadow.camera.right = 15;
      keyLight.shadow.camera.top = 15;
      keyLight.shadow.camera.bottom = -15;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimLight.position.set(-16, 8, -14);
    scene.add(rimLight);

    const interiorFill = new THREE.PointLight(0xfef3c7, 2.2, 26);
    interiorFill.position.set(5.5, -2.2, 5.5);
    scene.add(interiorFill);

    const bottomY = -MAX_DEPTH_M * DEPTH_WORLD_SCALE;
    const baseGrid = new THREE.GridHelper(WORLD_SIZE + 5, 22, 0x223044, 0x131c2b);
    baseGrid.position.y = bottomY - 1.4;
    scene.add(baseGrid);

    // Corner calibration depth poles (0m down to -120m)
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.4,
      metalness: 0.7,
    });
    const tickMat = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.3,
      metalness: 0.8,
    });
    const half = WORLD_SIZE / 2;
    const corners: [number, number][] = [
      [-half, -half],
      [half, -half],
      [-half, half],
      [half, half],
    ];
    for (const [cx, cz] of corners) {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, Math.abs(bottomY) + 1.8, 8),
        poleMat
      );
      pole.position.set(cx, bottomY / 2 + 0.3, cz);
      scene.add(pole);

      for (const d of [0, 30, 60, 90, 120]) {
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.32), tickMat);
        tick.position.set(cx, -d * DEPTH_WORLD_SCALE, cz);
        scene.add(tick);
      }
    }

    // Dynamic Scene Groups
    const terrainGroup = new THREE.Group();
    scene.add(terrainGroup);

    const modernBuildingsGroup = new THREE.Group();
    scene.add(modernBuildingsGroup);

    const strataGroup = new THREE.Group();
    scene.add(strataGroup);

    const bouldersGroup = new THREE.Group();
    scene.add(bouldersGroup);

    const targetsGroup = new THREE.Group();
    scene.add(targetsGroup);

    const measurementsGroup = new THREE.Group();
    scene.add(measurementsGroup);

    const projectedPinsGroup = new THREE.Group();
    scene.add(projectedPinsGroup);

    const polygonOutlineGroup = new THREE.Group();
    scene.add(polygonOutlineGroup);

    const thermalOverlayGroup = new THREE.Group();
    scene.add(thermalOverlayGroup);
    const magneticOverlayGroup = new THREE.Group();
    scene.add(magneticOverlayGroup);

    // 3D Cardinal Directions & Metric Scale Rulers inside the 3D Scene
    const northArrowMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0x9f1239,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.6,
    });
    const northShaft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 1.35), northArrowMat);
    northShaft.position.set(0, 0.2, -half - 0.85);
    measurementsGroup.add(northShaft);
    const northCone = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.72, 4), northArrowMat);
    northCone.rotation.x = -Math.PI / 2;
    northCone.position.set(0, 0.2, -half - 1.72);
    measurementsGroup.add(northCone);

    const nSprite = createTextSprite('شمال N · 0°', '#F43F5E', '#190A10', 2.6, 0.65, '#FDA4AF');
    nSprite.position.set(0, 0.95, -half - 2.35);
    measurementsGroup.add(nSprite);

    const sSprite = createTextSprite('جنوب S · 180°', '#64748B', '#0B111A', 2.4, 0.6, '#CBD5E1');
    sSprite.position.set(0, 0.85, half + 1.55);
    measurementsGroup.add(sSprite);

    const eSprite = createTextSprite('شرق E · 90°', '#D99B26', '#0B111A', 2.35, 0.6, '#FDE68A');
    eSprite.position.set(half + 1.75, 0.85, 0);
    measurementsGroup.add(eSprite);

    const wSprite = createTextSprite('غرب W · 270°', '#64748B', '#0B111A', 2.35, 0.6, '#CBD5E1');
    wSprite.position.set(-half - 1.75, 0.85, 0);
    measurementsGroup.add(wSprite);

    // Vertical Depth Ruler Labels along the front-right pole (+half, +half)
    for (const d of [0, 20, 40, 60, 80, 100, 120]) {
      const label = d === 0 ? '0م السطح' : `-${d}م`;
      const dSprite = createTextSprite(
        label,
        d === 0 ? '#F59E0B' : '#38BDF8',
        '#080C12',
        1.7,
        0.44,
        d === 0 ? '#FDE68A' : '#BAE6FD'
      );
      dSprite.position.set(half + 1.15, -d * DEPTH_WORLD_SCALE, half + 0.35);
      measurementsGroup.add(dSprite);
    }

    // Horizontal Metric Scale Bars along South (+Z) and East (+X) block edges
    const spanMeters = Math.round(report.radiusMeters * 2);
    const scaleLineMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.8 });
    const southScalePts = [
      new THREE.Vector3(-half, bottomY - 0.55, half + 0.65),
      new THREE.Vector3(half, bottomY - 0.55, half + 0.65),
    ];
    measurementsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(southScalePts), scaleLineMat));
    const eastScalePts = [
      new THREE.Vector3(half + 0.65, bottomY - 0.55, -half),
      new THREE.Vector3(half + 0.65, bottomY - 0.55, half),
    ];
    measurementsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(eastScalePts), scaleLineMat));

    const spanLabelSouth = createTextSprite(
      `العرض شرق–غرب: ${spanMeters} م`,
      '#F59E0B',
      '#080C12',
      3.5,
      0.6,
      '#FDE68A'
    );
    spanLabelSouth.position.set(0, bottomY - 0.55, half + 1.45);
    measurementsGroup.add(spanLabelSouth);

    const spanLabelEast = createTextSprite(
      `الطول شمال–جنوب: ${spanMeters} م`,
      '#F59E0B',
      '#080C12',
      3.5,
      0.6,
      '#FDE68A'
    );
    spanLabelEast.position.set(half + 2.1, bottomY - 0.55, 0);
    measurementsGroup.add(spanLabelEast);

    // Horizontal Depth Slicer Plane
    const slicePlaneMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const slicePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_SIZE + 0.8, WORLD_SIZE + 0.8),
      slicePlaneMat
    );
    slicePlane.rotation.x = -Math.PI / 2;
    slicePlane.position.y = -depthSliceM * DEPTH_WORLD_SCALE;
    scene.add(slicePlane);

    const sliceBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(WORLD_SIZE + 0.8, 0.02, WORLD_SIZE + 0.8)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 })
    );
    sliceBorder.position.y = -depthSliceM * DEPTH_WORLD_SCALE;
    scene.add(sliceBorder);

    // Interactive clicked surface probe marker
    const probeGroup = new THREE.Group();
    probeGroup.visible = false;
    const probeStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, Math.abs(bottomY) + 2, 8),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e })
    );
    probeStem.position.y = bottomY / 2;
    probeGroup.add(probeStem);
    const probeHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 16, 16),
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xbe123c,
        emissiveIntensity: 0.6,
        roughness: 0.25,
      })
    );
    probeGroup.add(probeHead);
    scene.add(probeGroup);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    let terrainMesh: THREE.Mesh | null = null;
    let terrainTex: THREE.CanvasTexture | null = null;
    let thermalDrapeTex: THREE.CanvasTexture | null = null;
    let magneticDrapeTex: THREE.CanvasTexture | null = null;
    const strataTextures: THREE.CanvasTexture[] = [];
    let strataSlabRefs: Array<{ mesh: THREE.Group; baseY: number; index: number }> = [];
    let currentExaggeration = verticalExaggeration;
    let currentMode: SurfaceMode = surfaceMode;
    let currentExplode = explodeFactor;
    let targetExplode = explodeFactor;

    const { gridSize, points, minElevation, maxElevation, centerElevation } = report.dem;
    const elevArray = points.map((p) => p.elevation);
    const elevRange = Math.max(4, maxElevation - minElevation);

    function elevationToWorldY(elevM: number, exag: number): number {
      const normalized = (elevM - centerElevation) / Math.max(elevRange, 20);
      return THREE.MathUtils.clamp(normalized * 2.1 * exag, -1.6, 3.4);
    }

    function disposeGroup(g: THREE.Group) {
      g.traverse((obj) => {
        if ((obj as THREE.Sprite).isSprite) {
          const sp = obj as THREE.Sprite;
          sp.material?.map?.dispose();
          sp.material?.dispose();
          return;
        }
        if (
          (obj as THREE.Mesh).isMesh ||
          (obj as THREE.LineSegments).isLineSegments ||
          (obj as THREE.Line).isLine
        ) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mt) => mt.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
      g.clear();
    }

    function latLngToWorldXZ(ptLat: number, ptLng: number): { x: number; z: number } {
      const offset = latLngToOffsetMeters(report.coordinates, { lat: ptLat, lng: ptLng });
      const meterToWorld = WORLD_SIZE / (report.radiusMeters * 2);
      return {
        x: offset.eastM * meterToWorld,
        z: -offset.northM * meterToWorld,
      };
    }

    function buildModernSurfaceFeatures(
      features: SurfaceFeaturesResponse | null,
      exag: number,
      mode: SurfaceMode
    ) {
      disposeGroup(modernBuildingsGroup);
      if (!features) return;

      const isCutaway = mode === 'cutaway';
      const meterToWorld = WORLD_SIZE / (report.radiusMeters * 2);
      const bldMat = new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.42,
        metalness: 0.18,
        emissive: 0x1e3a5f,
        emissiveIntensity: 0.16,
      });
      const bldEdgeMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.55,
      });
      const roadMat = new THREE.LineBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.72,
      });

      // 1. Real OpenStreetMap Modern Building Extrusions seated flush on DEM terrain
      for (const bld of features.buildings) {
        if (bld.polygon.length < 3) continue;
        const centerXZ = latLngToWorldXZ(bld.centroid.lat, bld.centroid.lng);
        if (Math.abs(centerXZ.x) > half - 0.15 || Math.abs(centerXZ.z) > half - 0.15) continue;
        if (isCutaway && centerXZ.x > 0.25 && centerXZ.z > 0.25) continue;

        const shape = new THREE.Shape();
        let validPts = 0;
        bld.polygon.forEach((pt, idx) => {
          const xz = latLngToWorldXZ(pt.lat, pt.lng);
          const cx = THREE.MathUtils.clamp(xz.x, -half, half);
          const cz = THREE.MathUtils.clamp(xz.z, -half, half);
          // Map (worldX, -worldZ) so rotateX(-PI/2) produces exact (worldX, +Y height, worldZ)
          if (idx === 0) shape.moveTo(cx, -cz);
          else shape.lineTo(cx, -cz);
          validPts++;
        });
        if (validPts < 3) continue;
        shape.closePath();

        const bldHeightWorld = THREE.MathUtils.clamp(
          bld.heightMeters * meterToWorld * 1.65,
          0.16,
          1.35
        );
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: bldHeightWorld,
          bevelEnabled: false,
        });
        geo.rotateX(-Math.PI / 2);

        const u = THREE.MathUtils.clamp((centerXZ.x + half) / WORLD_SIZE, 0, 1);
        const v = THREE.MathUtils.clamp((centerXZ.z + half) / WORLD_SIZE, 0, 1);
        const baseElev = bilinearSampleDem(gridSize, elevArray, u, v);
        const groundY = elevationToWorldY(baseElev, exag);

        const mesh = new THREE.Mesh(geo, bldMat);
        mesh.position.y = groundY + 0.02;
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
        modernBuildingsGroup.add(mesh);

        const outline = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), bldEdgeMat);
        outline.position.y = groundY + 0.022;
        modernBuildingsGroup.add(outline);
      }

      // 2. Real OpenStreetMap Roads draped over DEM terrain
      for (const road of features.roads) {
        if (road.points.length < 2) continue;
        const pts: THREE.Vector3[] = [];
        for (const pt of road.points) {
          const xz = latLngToWorldXZ(pt.lat, pt.lng);
          if (Math.abs(xz.x) > half || Math.abs(xz.z) > half) continue;
          if (isCutaway && xz.x > 0.25 && xz.z > 0.25) continue;
          const u = THREE.MathUtils.clamp((xz.x + half) / WORLD_SIZE, 0, 1);
          const v = THREE.MathUtils.clamp((xz.z + half) / WORLD_SIZE, 0, 1);
          const elev = bilinearSampleDem(gridSize, elevArray, u, v);
          pts.push(new THREE.Vector3(xz.x, elevationToWorldY(elev, exag) + 0.05, xz.z));
        }
        if (pts.length >= 2) {
          const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
          modernBuildingsGroup.add(new THREE.Line(lineGeo, roadMat));
        }
      }

      modernBuildingsGroup.visible = showModernBuildings;
    }

    function buildProjectedPins(pins: ProjectedMapPoint[], exag: number) {
      disposeGroup(projectedPinsGroup);
      const pinMat = new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xbe123c,
        emissiveIntensity: 0.65,
        roughness: 0.25,
        metalness: 0.6,
      });

      for (const pin of pins) {
        const xz = latLngToWorldXZ(pin.lat, pin.lng);
        if (Math.abs(xz.x) > half + 0.5 || Math.abs(xz.z) > half + 0.5) continue;
        const u = THREE.MathUtils.clamp((xz.x + half) / WORLD_SIZE, 0, 1);
        const v = THREE.MathUtils.clamp((xz.z + half) / WORLD_SIZE, 0, 1);
        const elev = bilinearSampleDem(gridSize, elevArray, u, v);
        const surfY = elevationToWorldY(elev, exag);
        const depthY = -pin.depthMeters * DEPTH_WORLD_SCALE;

        const grp = new THREE.Group();
        grp.position.set(xz.x, 0, xz.z);
        const stemPts = [
          new THREE.Vector3(0, depthY, 0),
          new THREE.Vector3(0, surfY + 1.1, 0),
        ];
        grp.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(stemPts),
            new THREE.LineBasicMaterial({ color: 0xf43f5e })
          )
        );
        const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), pinMat);
        head.position.y = surfY + 1.15;
        grp.add(head);

        projectedPinsGroup.add(grp);
      }
    }

    function buildThermalOverlay(
      data: ThermalInfraredAnomalyData | null,
      visible: boolean,
      phase: ThermalAnomalyPhase,
      exag: number,
      mode: SurfaceMode
    ) {
      disposeGroup(thermalOverlayGroup);
      if (thermalDrapeTex) {
        thermalDrapeTex.dispose();
        thermalDrapeTex = null;
      }
      if (!visible || !data) return;

      const canvas = buildThermalAnomalyCanvas(data, phase, { featherEdges: false });
      if (!canvas) return;

      const isCutaway = mode === 'cutaway';
      const segs = 54;
      const drapeGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
      drapeGeo.rotateX(-Math.PI / 2);

      const pos = drapeGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const u = (x + half) / WORLD_SIZE;
        const v = (z + half) / WORLD_SIZE;
        const elev = bilinearSampleDem(gridSize, elevArray, u, v);
        pos.setY(i, elevationToWorldY(elev, exag) + 0.075);
      }
      pos.needsUpdate = true;

      if (isCutaway && drapeGeo.index) {
        const idxArr = drapeGeo.index.array;
        const kept: number[] = [];
        for (let i = 0; i < idxArr.length; i += 3) {
          const a = idxArr[i];
          const b = idxArr[i + 1];
          const c = idxArr[i + 2];
          const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
          const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
          if (!(cx > 0.2 && cz > 0.2)) {
            kept.push(a, b, c);
          }
        }
        drapeGeo.setIndex(kept);
      }
      drapeGeo.computeVertexNormals();

      thermalDrapeTex = new THREE.CanvasTexture(canvas);
      thermalDrapeTex.colorSpace = THREE.SRGBColorSpace;
      thermalDrapeTex.anisotropy = Math.min(4, maxAniso);
      thermalDrapeTex.needsUpdate = true;

      const drapeMat = new THREE.MeshBasicMaterial({
        map: thermalDrapeTex,
        transparent: true,
        opacity: mode === 'xray' ? 0.55 : 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });

      const drapeMesh = new THREE.Mesh(drapeGeo, drapeMat);
      drapeMesh.renderOrder = 4;
      thermalOverlayGroup.add(drapeMesh);

      // Vertical thermal void-correlation plumes linking surface TIR peaks straight down to buried cavities
      data.voidCandidates.forEach((cand, idx) => {
        const xz = latLngToWorldXZ(cand.lat, cand.lng);
        if (Math.abs(xz.x) > half + 0.2 || Math.abs(xz.z) > half + 0.2) return;
        const cx = THREE.MathUtils.clamp(xz.x, -half + 0.2, half - 0.2);
        const cz = THREE.MathUtils.clamp(xz.z, -half + 0.2, half - 0.2);
        const u = THREE.MathUtils.clamp((cx + half) / WORLD_SIZE, 0, 1);
        const v = THREE.MathUtils.clamp((cz + half) / WORLD_SIZE, 0, 1);
        const elev = bilinearSampleDem(gridSize, elevArray, u, v);
        const surfY = elevationToWorldY(elev, exag);
        const depthY = -THREE.MathUtils.clamp(cand.estimatedDepthM, 1.5, MAX_DEPTH_M) * DEPTH_WORLD_SCALE;
        const plumeH = Math.max(0.45, surfY - depthY);

        const isStrong = cand.cavityLikelihoodPct >= 62;
        const accentHex = isStrong ? 0xfef08a : 0xfb923c;

        // Glowing surface isotherm ring
        const ringGeo = new THREE.RingGeometry(0.28, 0.44, 24);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(cx, surfY + 0.14, cz);
        ring.renderOrder = 8;
        thermalOverlayGroup.add(ring);

        // Translucent vertical thermal correlation cone dropping toward the subsurface void
        const plumeGeo = new THREE.CylinderGeometry(0.08, 0.24, plumeH, 14, 1, true);
        const plumeMat = new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const plume = new THREE.Mesh(plumeGeo, plumeMat);
        plume.position.set(cx, depthY + plumeH / 2, cz);
        thermalOverlayGroup.add(plume);

        // Crisp vertical centerline
        const linePts = [
          new THREE.Vector3(cx, depthY, cz),
          new THREE.Vector3(cx, surfY + 0.72, cz),
        ];
        thermalOverlayGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(linePts),
            new THREE.LineBasicMaterial({
              color: accentHex,
              transparent: true,
              opacity: 0.85,
            })
          )
        );

        const tag = createTextSprite(
          `TIR #${idx + 1} · ΔT ${cand.inversionContrastC}°C · فراغ ${cand.cavityLikelihoodPct}%`,
          isStrong ? '#FDE047' : '#FB923C',
          '#1C0D06',
          3.1,
          0.52,
          '#FEF08A'
        );
        tag.position.set(cx, surfY + 1.05, cz);
        thermalOverlayGroup.add(tag);
      });
    }

    function applyExplodeOffsets(factor: number) {
      for (const entry of strataSlabRefs) {
        entry.mesh.position.y = entry.baseY - entry.index * factor * 0.95;
      }
    }

    function buildBlockAndTargets(exag: number, mode: SurfaceMode) {
      currentExaggeration = exag;
      currentMode = mode;
      disposeGroup(terrainGroup);
      disposeGroup(strataGroup);
      disposeGroup(bouldersGroup);
      disposeGroup(targetsGroup);
      if (terrainTex) {
        terrainTex.dispose();
        terrainTex = null;
      }
      while (strataTextures.length) {
        strataTextures.pop()?.dispose();
      }
      strataSlabRefs = [];

      const isXray = mode === 'xray';
      const isCutaway = mode === 'cutaway';

      // 1. Top DEM Surface Mesh (with front-right quadrant open in Cutaway mode so viewer sees right into rock strata!)
      const segs = 54;
      const planeGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
      planeGeo.rotateX(-Math.PI / 2);

      const pos = planeGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const u = (x + half) / WORLD_SIZE;
        const v = (z + half) / WORLD_SIZE;
        const elev = bilinearSampleDem(gridSize, elevArray, u, v);
        pos.setY(i, elevationToWorldY(elev, exag));
      }
      pos.needsUpdate = true;

      // In cutaway mode, remove triangles in the front-right quadrant (x > 0.2 && z > 0.2)
      if (isCutaway && planeGeo.index) {
        const idxArr = planeGeo.index.array;
        const kept: number[] = [];
        for (let i = 0; i < idxArr.length; i += 3) {
          const a = idxArr[i];
          const b = idxArr[i + 1];
          const c = idxArr[i + 2];
          const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
          const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
          if (!(cx > 0.2 && cz > 0.2)) {
            kept.push(a, b, c);
          }
        }
        planeGeo.setIndex(kept);
      }

      planeGeo.computeVertexNormals();
      terrainTex = createContourCanvasTexture(report, mode, maxAniso, satelliteCanvasRef.current);

      const terrainMat = new THREE.MeshStandardMaterial({
        map: terrainTex,
        roughness: isXray ? 0.35 : 0.78,
        metalness: isXray ? 0.25 : 0.06,
        transparent: isXray,
        opacity: isXray ? 0.34 : 0.96,
        side: THREE.DoubleSide,
        depthWrite: !isXray,
      });

      terrainMesh = new THREE.Mesh(planeGeo, terrainMat);
      terrainMesh.receiveShadow = !isSoftwareGl;
      terrainMesh.castShadow = !isSoftwareGl && !isXray;
      terrainMesh.name = 'dem_terrain';
      terrainGroup.add(terrainMesh);

      if (isXray) {
        const wireGeo = new THREE.WireframeGeometry(planeGeo);
        const terrainWire = new THREE.LineSegments(
          wireGeo,
          new THREE.LineBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.22,
          })
        );
        terrainGroup.add(terrainWire);
      }

      // 2. Real 3D Volumetric Stacked Geological Rock Strata Slabs
      const strata = resolveRenderStrata(report);
      strata.forEach((layer, idx) => {
        const depthFrom = THREE.MathUtils.clamp(layer.depthFromM, 0, MAX_DEPTH_M - 4);
        const depthTo = THREE.MathUtils.clamp(layer.depthToM, depthFrom + 5, MAX_DEPTH_M);
        const topY = -depthFrom * DEPTH_WORLD_SCALE - 0.15;
        const thicknessWorld = Math.max(0.26, (depthTo - depthFrom) * DEPTH_WORLD_SCALE - 0.04);

        const rockTex = createRockStratumTexture(
          layer.colorHex || '#7A6F5D',
          layer.waterBearing,
          idx + 1,
          maxAniso
        );
        strataTextures.push(rockTex);

        const slabGeo = createStratumSlabGeometry(
          WORLD_SIZE - 0.08,
          thicknessWorld,
          isCutaway || isXray
        );

        const slabMat = new THREE.MeshStandardMaterial({
          map: rockTex,
          color: layer.waterBearing ? 0x99d6f2 : 0xffffff,
          roughness: layer.waterBearing ? 0.42 : 0.88,
          metalness: layer.waterBearing ? 0.18 : 0.06,
          transparent: isXray,
          opacity: isXray ? 0.32 : 0.96,
          depthWrite: !isXray,
        });

        const slabGroup = new THREE.Group();
        slabGroup.position.y = topY;

        const slabMesh = new THREE.Mesh(slabGeo, slabMat);
        slabMesh.receiveShadow = !isSoftwareGl;
        slabMesh.castShadow = !isSoftwareGl && !isXray;
        slabGroup.add(slabMesh);

        // Crisp stratigraphic bedding outline separating each rock layer clearly
        const edgeMat = new THREE.LineBasicMaterial({
          color: layer.waterBearing ? 0x38bdf8 : 0xd99b26,
          transparent: true,
          opacity: layer.waterBearing ? 0.65 : 0.32,
        });
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(slabGeo, 25), edgeMat);
        slabGroup.add(edges);

        strataGroup.add(slabGroup);
        strataSlabRefs.push({ mesh: slabGroup, baseY: topY, index: idx });
      });

      strataGroup.visible = showRockStrata;
      applyExplodeOffsets(currentExplode);

      // 3. Embedded Natural Subsurface Rock Boulders & Fractured Limestone Blocks (InstancedMesh)
      const boulderCount = 42;
      const boulderGeo = new THREE.DodecahedronGeometry(0.36, 0);
      const boulderMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.9,
        metalness: 0.06,
      });
      const boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
      const dummy = new THREE.Object3D();
      const tint = new THREE.Color();
      const palette = [0x6b6052, 0x87765f, 0x525d6b, 0x9c8971, 0x454f5e];

      for (let i = 0; i < boulderCount; i++) {
        // Place solid rocks embedded along the cutaway faces and subsurface strata ledges
        const angle = (i / boulderCount) * Math.PI * 2 + (i % 5) * 0.25;
        const dist = 1.6 + ((i * 1.73) % 5.4);
        let bx = Math.cos(angle) * dist;
        let bz = Math.sin(angle) * dist;
        // Keep a few exposed rock boulders right on the cutaway step walls so solid rock mass reads immediately
        if (i < 14) {
          bx = i % 2 === 0 ? 0.35 + (i % 4) * 1.55 : -0.35 - (i % 4) * 1.4;
          bz = i % 2 === 0 ? -0.25 : 0.55 + (i % 4) * 1.5;
        }
        const depthM = 6 + ((i * 19) % 92);
        const by = -depthM * DEPTH_WORLD_SCALE;
        dummy.position.set(bx, by, bz);
        dummy.rotation.set(i * 0.7, i * 1.1, i * 0.4);
        const sx = 0.75 + (i % 5) * 0.24;
        const sy = 0.48 + (i % 4) * 0.16;
        const sz = 0.7 + ((i + 2) % 5) * 0.22;
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        boulders.setMatrixAt(i, dummy.matrix);
        tint.setHex(palette[i % palette.length]);
        boulders.setColorAt(i, tint);
      }
      boulders.instanceMatrix.needsUpdate = true;
      if (boulders.instanceColor) boulders.instanceColor.needsUpdate = true;
      boulders.computeBoundingSphere();
      boulders.visible = showRockStrata;
      bouldersGroup.add(boulders);

      // 4. Build Subsurface Solid Objects, Cavities/Voids, Mineral Veins & Groundwater Aquifer
      // Strictly anchored to true geographic offsets (1:1 GPS alignment with the 2D Satellite Map!)
      const targets = resolveRenderTargets(report);
      const meterToWorldXZ = WORLD_SIZE / (report.radiusMeters * 2);

      targets.forEach((target) => {
        let tx = target.offsetX * half;
        let tz = -target.offsetZ * half;
        if (typeof target.lat === 'number' && typeof target.lng === 'number') {
          const exactXZ = latLngToWorldXZ(target.lat, target.lng);
          tx = THREE.MathUtils.clamp(exactXZ.x, -half + 0.4, half - 0.4);
          tz = THREE.MathUtils.clamp(exactXZ.z, -half + 0.4, half - 0.4);
        }
        const u = THREE.MathUtils.clamp((tx + half) / WORLD_SIZE, 0, 1);
        const v = THREE.MathUtils.clamp((tz + half) / WORLD_SIZE, 0, 1);
        const surfElev = bilinearSampleDem(gridSize, elevArray, u, v);
        const surfaceY = elevationToWorldY(surfElev, exag);
        const targetY = -target.depthMeters * DEPTH_WORLD_SCALE;
        const worldR = target.radiusMeters * meterToWorldXZ;

        const grp = buildCompositeTargetGroup(
          target,
          surfaceY,
          targetY,
          worldR,
          shapeOverridesRef.current[target.id]
        );
        grp.position.set(tx, 0, tz);
        grp.visible =
          visibleLayers[target.type] &&
          matchesDepthFilter(target.depthMeters, depthFilterRef.current);
        grp.traverse((child) => {
          if (child.userData?.isMeasurementLabel) {
            child.visible = showMeasurements;
          }
          if (child.userData?.isTargetFloatingLabel) {
            child.visible = showMeasurements && selectedTargetIdRef.current === target.id;
          }
        });
        targetsGroup.add(grp);
      });

      // 5. Rebuild Real Modern Buildings/Roads, Drawn Polygon Perimeter & Projected Survey Pins
      buildModernSurfaceFeatures(surfaceFeaturesRef.current, exag, mode);
      buildProjectedPins(projectedPointsRef.current, exag);

      // Draw exact amber 3D polygon perimeter draped onto DEM surface when user constrained analysis by a custom polygon
      disposeGroup(polygonOutlineGroup);
      if (report.polygonAoi && report.polygonAoi.vertices.length >= 3) {
        const verts = report.polygonAoi.vertices;
        const loopPts: THREE.Vector3[] = [];
        const stakeMat = new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0xb45309,
          emissiveIntensity: 0.45,
          roughness: 0.3,
        });
        for (let i = 0; i <= verts.length; i++) {
          const vtx = verts[i % verts.length];
          const xz = latLngToWorldXZ(vtx.lat, vtx.lng);
          const cx = THREE.MathUtils.clamp(xz.x, -half, half);
          const cz = THREE.MathUtils.clamp(xz.z, -half, half);
          const u = THREE.MathUtils.clamp((cx + half) / WORLD_SIZE, 0, 1);
          const v = THREE.MathUtils.clamp((cz + half) / WORLD_SIZE, 0, 1);
          const elev = bilinearSampleDem(gridSize, elevArray, u, v);
          const wy = elevationToWorldY(elev, exag) + 0.08;
          loopPts.push(new THREE.Vector3(cx, wy, cz));
          if (i < verts.length) {
            const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.55, 8), stakeMat);
            stake.position.set(cx, wy + 0.25, cz);
            polygonOutlineGroup.add(stake);
          }
        }
        if (loopPts.length >= 4) {
          const polyLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(loopPts),
            new THREE.LineBasicMaterial({ color: 0xfbbf24 })
          );
          polygonOutlineGroup.add(polyLine);
        }
      }

      buildThermalOverlay(
        activeThermalDataRef.current,
        showThermalLayerRef.current,
        thermalPhaseRef.current,
        exag,
        mode
      );

      buildMagneticOverlay(
        activeMagneticDataRef.current,
        showMagneticLayerRef.current,
        magneticModeRef.current,
        exag,
        mode
      );

      measurementsGroup.visible = showMeasurements;
    }

    function buildMagneticOverlay(
      data: MagneticAnomalyData | null,
      visible: boolean,
      magMode: MagneticAnomalyMode,
      exag: number,
      mode: SurfaceMode
    ) {
      disposeGroup(magneticOverlayGroup);
      if (magneticDrapeTex) {
        magneticDrapeTex.dispose();
        magneticDrapeTex = null;
      }
      if (!visible || !data) return;

      const canvas = buildMagneticAnomalyCanvas(data, magMode, { featherEdges: false });
      if (!canvas) return;

      const isCutaway = mode === 'cutaway';
      const segs = 54;
      const drapeGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
      drapeGeo.rotateX(-Math.PI / 2);

      const pos = drapeGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const u = (x + half) / WORLD_SIZE;
        const v = (z + half) / WORLD_SIZE;
        const elev = bilinearSampleDem(gridSize, elevArray, u, v);
        pos.setY(i, elevationToWorldY(elev, exag) + 0.095);
      }
      pos.needsUpdate = true;

      if (isCutaway && drapeGeo.index) {
        const idxArr = drapeGeo.index.array;
        const kept: number[] = [];
        for (let i = 0; i < idxArr.length; i += 3) {
          const a = idxArr[i];
          const b = idxArr[i + 1];
          const c = idxArr[i + 2];
          const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
          const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
          if (!(cx > 0.2 && cz > 0.2)) {
            kept.push(a, b, c);
          }
        }
        drapeGeo.setIndex(kept);
      }
      drapeGeo.computeVertexNormals();

      magneticDrapeTex = new THREE.CanvasTexture(canvas);
      magneticDrapeTex.colorSpace = THREE.SRGBColorSpace;
      magneticDrapeTex.anisotropy = Math.min(4, maxAniso);
      magneticDrapeTex.needsUpdate = true;

      const drapeMat = new THREE.MeshBasicMaterial({
        map: magneticDrapeTex,
        transparent: true,
        opacity: mode === 'xray' ? 0.56 : 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });

      const drapeMesh = new THREE.Mesh(drapeGeo, drapeMat);
      drapeMesh.renderOrder = 5;
      magneticOverlayGroup.add(drapeMesh);

      // Vertical magnetic flux correlation plumes linking surface RTP/AS peaks down to Euler source depths
      data.oreCandidates.forEach((cand) => {
        const xz = latLngToWorldXZ(cand.lat, cand.lng);
        if (Math.abs(xz.x) > half + 0.2 || Math.abs(xz.z) > half + 0.2) return;
        const cx = THREE.MathUtils.clamp(xz.x, -half + 0.2, half - 0.2);
        const cz = THREE.MathUtils.clamp(xz.z, -half + 0.2, half - 0.2);
        const u = THREE.MathUtils.clamp((cx + half) / WORLD_SIZE, 0, 1);
        const v = THREE.MathUtils.clamp((cz + half) / WORLD_SIZE, 0, 1);
        const elev = bilinearSampleDem(gridSize, elevArray, u, v);
        const surfY = elevationToWorldY(elev, exag);
        const depthY = -THREE.MathUtils.clamp(cand.eulerDepthM, 1.5, MAX_DEPTH_M) * DEPTH_WORLD_SCALE;
        const plumeH = Math.max(0.45, surfY - depthY);

        const accentHex = cand.ferrousLikelihoodPct >= 70 ? 0xf472b6 : 0xc084fc;

        const ringGeo = new THREE.RingGeometry(0.28, 0.45, 24);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(cx, surfY + 0.16, cz);
        ring.renderOrder = 9;
        magneticOverlayGroup.add(ring);

        const plumeGeo = new THREE.CylinderGeometry(0.08, 0.24, plumeH, 14, 1, true);
        const plumeMat = new THREE.MeshBasicMaterial({
          color: 0xa855f7,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const plume = new THREE.Mesh(plumeGeo, plumeMat);
        plume.position.set(cx, depthY + plumeH / 2, cz);
        magneticOverlayGroup.add(plume);

        const linePts = [
          new THREE.Vector3(cx, depthY, cz),
          new THREE.Vector3(cx, surfY + 0.78, cz),
        ];
        magneticOverlayGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(linePts),
            new THREE.LineBasicMaterial({ color: accentHex, transparent: true, opacity: 0.85 })
          )
        );
      });
    }

    // Coalesced on-demand renderer + Software WebGL fence sync pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const camTargetPos = new THREE.Vector3();
    const camTargetLook = new THREE.Vector3();
    let isCameraTransitioning = false;
    let isExplodeTransitioning = false;
    let lastTransitionTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        const now = performance.now();
        const dt = Math.min(0.05, (now - lastTransitionTime) / 1000);
        lastTransitionTime = now;

        if (isCameraTransitioning) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetPos.x, 7, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetPos.y, 7, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetPos.z, 7, dt);

          controls.target.x = THREE.MathUtils.damp(controls.target.x, camTargetLook.x, 7, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, camTargetLook.y, 7, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, camTargetLook.z, 7, dt);

          if (
            camera.position.distanceTo(camTargetPos) < 0.08 &&
            controls.target.distanceTo(camTargetLook) < 0.08
          ) {
            isCameraTransitioning = false;
          } else {
            renderDirty = true;
          }
        }

        if (isExplodeTransitioning) {
          currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 9, dt);
          applyExplodeOffsets(currentExplode);
          if (Math.abs(currentExplode - targetExplode) < 0.004) {
            currentExplode = targetExplode;
            applyExplodeOffsets(currentExplode);
            isExplodeTransitioning = false;
          } else {
            renderDirty = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    let lastHeadingUpdate = 0;
    controls.addEventListener('change', () => {
      const now = performance.now();
      if (now - lastHeadingUpdate > 120) {
        lastHeadingUpdate = now;
        const dx = controls.target.x - camera.position.x;
        const dz = controls.target.z - camera.position.z;
        // North = -Z (0 deg), East = +X (90 deg)
        const azimuthDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
        setCameraHeadingAr(formatHeadingArabic(azimuthDeg));
      }
      requestRender();
    });
    controls.addEventListener('start', () => {
      isCameraTransitioning = false;
    });

    // Click Raycasting for Subsurface Solid Objects, Voids & Terrain Probing
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moveDist > 6) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);

      const visibleTargetGroups = targetsGroup.children.filter((c) => c.visible);
      const targetHits = raycaster.intersectObjects(visibleTargetGroups, true);
      if (targetHits.length > 0) {
        const hitObj = targetHits[0].object;
        const target = hitObj.userData?.target as SubsurfaceTarget | undefined;
        if (target) {
          onSelectTargetRef.current(target);
          return;
        }
      }

      if (terrainMesh) {
        const terrainHits = raycaster.intersectObject(terrainMesh, false);
        if (terrainHits.length > 0) {
          const pt = terrainHits[0].point;
          const u = THREE.MathUtils.clamp((pt.x + half) / WORLD_SIZE, 0, 1);
          const v = THREE.MathUtils.clamp((pt.z + half) / WORLD_SIZE, 0, 1);
          const elevM = bilinearSampleDem(gridSize, elevArray, u, v);

          const normZ = 1 - 2 * v;
          const normX = 2 * u - 1;
          const exactCoord = offsetMetersToLatLng(
            report.coordinates,
            normX * report.radiusMeters,
            normZ * report.radiusMeters
          );

          const activeStratum =
            resolveRenderStrata(report).find(
              (s) => depthSliceM >= s.depthFromM && depthSliceM <= s.depthToM
            )?.name ?? 'طبقة صخرية تحت السطح';

          probeGroup.position.set(pt.x, 0, pt.z);
          probeHead.position.y = pt.y + 0.14;
          probeGroup.visible = true;
          requestRender();

          setProbe({
            lat: exactCoord.lat,
            lng: exactCoord.lng,
            elevationM: Number(elevM.toFixed(1)),
            depthFromSurfaceM: depthSliceM,
            stratumName: activeStratum,
          });
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let resizeRafId = 0;
    let lastW = container.clientWidth || 800;
    let lastH = Math.max(1, container.clientHeight || 560);
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        if (!container || disposed) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0 || (w === lastW && h === lastH)) return;
        lastW = w;
        lastH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        requestRender();
      });
    });
    resizeObserver.observe(container);

    sceneApiRef.current = {
      setCameraPreset(preset: CameraPreset) {
        if (preset === 'isometric') {
          camTargetPos.set(5.5, 13.8, 22.8);
          camTargetLook.set(0, -2.2, 0);
        } else if (preset === 'cross_section') {
          camTargetPos.set(0, -1.6, 23.0);
          camTargetLook.set(0, -3.4, 0);
        } else if (preset === 'top') {
          // Strict North-Up (x=0, z>0 -> looking directly down with -Z North strictly UP & +X East strictly RIGHT)
          camTargetPos.set(0, 26.5, 0.35);
          camTargetLook.set(0, -0.5, 0);
        } else if (preset === 'deep_focus') {
          camTargetPos.set(4.2, -1.0, 16.8);
          camTargetLook.set(0.4, -3.6, 0.4);
        }
        lastTransitionTime = performance.now();
        isCameraTransitioning = true;
        requestRender();
      },
      focusTarget(target: SubsurfaceTarget) {
        let tx = target.offsetX * half;
        let tz = -target.offsetZ * half;
        if (typeof target.lat === 'number' && typeof target.lng === 'number') {
          const exactXZ = latLngToWorldXZ(target.lat, target.lng);
          tx = THREE.MathUtils.clamp(exactXZ.x, -half + 0.4, half - 0.4);
          tz = THREE.MathUtils.clamp(exactXZ.z, -half + 0.4, half - 0.4);
        }
        const ty = -target.depthMeters * DEPTH_WORLD_SCALE;
        camTargetLook.set(tx, ty, tz);
        // Keep camera strictly South (+Z) of target so North/South orientation stays consistent with 2D map
        camTargetPos.set(tx + 2.5, Math.max(ty + 4.4, 2.6), tz + 10.5);
        lastTransitionTime = performance.now();
        isCameraTransitioning = true;
        requestRender();
      },
      updateSliceDepth(depthM: number) {
        const y = -depthM * DEPTH_WORLD_SCALE;
        slicePlane.position.y = y;
        sliceBorder.position.y = y;
        requestRender();
      },
      updateLayerVisibility(
        layers: Record<SubsurfaceTargetType, boolean>,
        activeDepthFilter: DepthRangeFilter
      ) {
        targetsGroup.children.forEach((child) => {
          const target = child.userData?.target as SubsurfaceTarget | undefined;
          if (target) {
            child.visible =
              layers[target.type] && matchesDepthFilter(target.depthMeters, activeDepthFilter);
          }
        });
        requestRender();
      },
      updateStrataVisibility(show: boolean) {
        strataGroup.visible = show;
        bouldersGroup.visible = show;
        requestRender();
      },
      updateModernBuildingsVisibility(show: boolean) {
        modernBuildingsGroup.visible = show;
        requestRender();
      },
      updateMeasurementsVisibility(show: boolean) {
        measurementsGroup.visible = show;
        targetsGroup.traverse((child) => {
          if (child.userData?.isMeasurementLabel) {
            child.visible = show;
          }
          if (child.userData?.isTargetFloatingLabel) {
            const t = child.userData?.target as SubsurfaceTarget | undefined;
            child.visible = show && Boolean(t && t.id === selectedTargetIdRef.current);
          }
        });
        requestRender();
      },
      updateSelectedTarget(id: string | null) {
        targetsGroup.traverse((child) => {
          if (child.userData?.isTargetFloatingLabel) {
            const t = child.userData?.target as SubsurfaceTarget | undefined;
            child.visible = Boolean(t && t.id === id);
          }
        });
        requestRender();
      },
      updateSurfaceFeatures(features: SurfaceFeaturesResponse | null) {
        buildModernSurfaceFeatures(features, currentExaggeration, currentMode);
        requestRender();
      },
      updateProjectedPins(pins: ProjectedMapPoint[]) {
        buildProjectedPins(pins, currentExaggeration);
        requestRender();
      },
      updateExplode(factor: number) {
        targetExplode = factor;
        lastTransitionTime = performance.now();
        isExplodeTransitioning = true;
        requestRender();
      },
      updateLightAngle(azimuthDeg: number, elevationDeg: number) {
        const azRad = THREE.MathUtils.degToRad(azimuthDeg);
        const elRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(elevationDeg, 8, 82));
        const dist = 28;
        const horiz = dist * Math.cos(elRad);
        const lx = horiz * Math.sin(azRad);
        const ly = dist * Math.sin(elRad);
        const lz = -horiz * Math.cos(azRad);
        keyLight.position.set(lx, ly, lz);
        const isRaking = elevationDeg <= 26;
        keyLight.intensity = isRaking ? 2.85 : 2.35;
        keyLight.color.setHex(isRaking ? 0xffe2b0 : 0xfff1d6);
        rimLight.position.set(-lx * 0.65, Math.max(6, ly * 0.45), -lz * 0.65);
        requestRender();
      },
      updateThermalOverlay(
        data: ThermalInfraredAnomalyData | null,
        visible: boolean,
        phase: ThermalAnomalyPhase
      ) {
        buildThermalOverlay(data, visible, phase, currentExaggeration, currentMode);
        requestRender();
      },
      updateMagneticOverlay(
        data: MagneticAnomalyData | null,
        visible: boolean,
        magMode: MagneticAnomalyMode
      ) {
        buildMagneticOverlay(data, visible, magMode, currentExaggeration, currentMode);
        requestRender();
      },
      rebuildGeometry(exag: number, mode: SurfaceMode) {
        buildBlockAndTargets(exag, mode);
        requestRender();
      },
    };

    buildBlockAndTargets(verticalExaggeration, surfaceMode);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      disposeGroup(terrainGroup);
      disposeGroup(modernBuildingsGroup);
      disposeGroup(strataGroup);
      disposeGroup(bouldersGroup);
      disposeGroup(targetsGroup);
      disposeGroup(measurementsGroup);
      disposeGroup(projectedPinsGroup);
      disposeGroup(polygonOutlineGroup);
      disposeGroup(thermalOverlayGroup);
      disposeGroup(magneticOverlayGroup);
      if (terrainTex) terrainTex.dispose();
      if (thermalDrapeTex) thermalDrapeTex.dispose();
      if (magneticDrapeTex) magneticDrapeTex.dispose();
      while (strataTextures.length) {
        strataTextures.pop()?.dispose();
      }
      envRT.dispose();
      renderer.dispose();
      sceneApiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report.id]);

  useEffect(() => {
    setShapeOverrides({});
  }, [report.id]);

  useEffect(() => {
    sceneApiRef.current?.rebuildGeometry(verticalExaggeration, surfaceMode);
  }, [verticalExaggeration, surfaceMode, satelliteCanvas, shapeOverrides]);

  useEffect(() => {
    sceneApiRef.current?.updateLightAngle(sunAzimuthDeg, sunElevationDeg);
  }, [sunAzimuthDeg, sunElevationDeg]);

  useEffect(() => {
    sceneApiRef.current?.updateSliceDepth(depthSliceM);
  }, [depthSliceM]);

  useEffect(() => {
    sceneApiRef.current?.updateLayerVisibility(visibleLayers, depthFilter);
  }, [visibleLayers, depthFilter]);

  useEffect(() => {
    sceneApiRef.current?.updateStrataVisibility(showRockStrata);
  }, [showRockStrata]);

  useEffect(() => {
    sceneApiRef.current?.updateModernBuildingsVisibility(showModernBuildings);
  }, [showModernBuildings]);

  useEffect(() => {
    sceneApiRef.current?.updateMeasurementsVisibility(showMeasurements);
  }, [showMeasurements]);

  useEffect(() => {
    sceneApiRef.current?.updateSurfaceFeatures(surfaceFeatures);
  }, [surfaceFeatures]);

  useEffect(() => {
    sceneApiRef.current?.updateProjectedPins(projectedPoints);
  }, [projectedPoints]);

  useEffect(() => {
    sceneApiRef.current?.updateExplode(explodeFactor);
  }, [explodeFactor]);

  useEffect(() => {
    sceneApiRef.current?.updateThermalOverlay(
      activeThermalData,
      showThermalLayer,
      thermalPhase
    );
  }, [activeThermalData, showThermalLayer, thermalPhase]);

  useEffect(() => {
    sceneApiRef.current?.updateMagneticOverlay(
      activeMagneticData,
      showMagneticLayer,
      magneticMode
    );
  }, [activeMagneticData, showMagneticLayer, magneticMode]);

  useEffect(() => {
    sceneApiRef.current?.updateSelectedTarget(selectedTargetId);
    if (!selectedTargetId) return;
    const found = renderTargets.find((t) => t.id === selectedTargetId);
    if (found) {
      sceneApiRef.current?.focusTarget(found);
      setDepthSliceM(Math.round(found.depthMeters));
    }
  }, [selectedTargetId, renderTargets]);

  const selectedTarget = renderTargets.find((t) => t.id === selectedTargetId) ?? null;
  const sliceAltitudeASL = Number((report.dem.centerElevation - depthSliceM).toFixed(1));
  const activeStratum =
    renderStrata.find((s) => depthSliceM >= s.depthFromM && depthSliceM <= s.depthToM) ?? null;

  const toggleLayer = (key: SubsurfaceTargetType) => {
    setVisibleLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const spanMeters = Math.round(report.radiusMeters * 2);
  const blockAreaSqM = report.polygonAoi
    ? report.polygonAoi.areaSqMeters
    : spanMeters * spanMeters;
  const blockAreaDonums = report.polygonAoi
    ? report.polygonAoi.areaDonums
    : Number((blockAreaSqM / 1000).toFixed(2));

  const scrollToolsStrip = (deltaX: number) => {
    toolsScrollRef.current?.scrollBy({ left: deltaX, behavior: 'smooth' });
  };

  if (webglError) {
    return (
      <div className="w-full h-full min-h-[520px] bg-[#0B1018] border border-[#223044] flex flex-col items-center justify-center p-8 text-center">
        <Mountain className="w-10 h-10 text-amber-400 mb-3" />
        <p className="text-sm font-medium text-slate-200 mb-1">{webglError}</p>
        <p className="text-xs text-slate-400">
          تأكد من تفعيل تسريع الرسوميات WebGL لعرض النموذج الجيولوجي ثلاثي الأبعاد.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full h-full min-h-[640px] bg-[#080C12]">
      {/* Top Interactive 3D WebGL Viewport (Zero overlapping bottom dock hiding canvas or clipping buttons) */}
      <div className="relative flex-1 min-h-[430px] bg-[#080C12] overflow-hidden select-none">
        {/* Isolated WebGL Canvas Mount positioned absolutely so canvas never triggers ResizeObserver feedback */}
        <div ref={mountRef} className="absolute inset-0 cursor-crosshair" />

        {/* Minimal Top Telemetry Readout Strip (Solid/RGBA backing, zero backdrop-blur over WebGL) */}
        <div className="absolute top-3 right-3 left-3 z-10 pointer-events-none flex flex-wrap items-start justify-between gap-2.5">
          <div className="pointer-events-auto bg-[#0F1622]/95 border border-[#223044] rounded-md px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs max-w-full">
            <div className="flex items-center gap-1.5 text-slate-200 font-semibold">
              <Mountain className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                {report.polygonAoi
                  ? `نطاق المضلع: ${blockAreaSqM.toLocaleString('en-US')} م² (${blockAreaDonums} دونم)`
                  : `مساحة المقطع: ${spanMeters}×${spanMeters} م (${blockAreaDonums} دونم)`}
              </span>
            </div>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-400">
              الطبقات:{' '}
              <strong className="font-mono text-amber-300 tabular-nums">{renderStrata.length}</strong>
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-400">
              أجسام وفراغات:{' '}
              <strong className="font-mono text-emerald-300 tabular-nums">
                {depthFilterActive
                  ? `${filteredRenderTargets.length}/${renderTargets.length}`
                  : renderTargets.length}
              </strong>
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-400 inline-flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span>
                {loadingBuildings ? (
                  'جارٍ تحميل الأبنية...'
                ) : (surfaceFeatures?.buildings.length ?? 0) > 0 ? (
                  <>
                    أبنية 3D (OSM):{' '}
                    <strong className="font-mono text-sky-300 tabular-nums">
                      {surfaceFeatures?.buildings.length}
                    </strong>
                  </>
                ) : satelliteCanvas ? (
                  <strong className="text-sky-300 font-medium">
                    السطح فضائي حقيقي (OSM غير مرقّمة هنا)
                  </strong>
                ) : (
                  'سطح طبوغرافي'
                )}
              </span>
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => sceneApiRef.current?.setCameraPreset('top')}
              title="ضبط الشمال للأعلى (0° North-Up) ليطابق الخريطة الفضائية 2D"
              className="pointer-events-auto text-slate-300 hover:text-white inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 hover:bg-rose-500/25 transition-colors"
            >
              <Compass className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span className="font-mono text-rose-300 tabular-nums">{cameraHeadingAr}</span>
              <span className="text-[10px] text-rose-200 font-semibold">· شمال للأعلى</span>
            </button>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-400">
              مشرط العمق:{' '}
              <strong className="font-mono text-sky-400 tabular-nums">-{depthSliceM} م</strong>{' '}
              <span className="font-mono text-slate-500 tabular-nums">({sliceAltitudeASL} م)</span>
            </span>
          </div>

          {/* Active Target or Clicked Surface Probe Readout with Direct 3D-to-2D Map Projection & Live Shape Calibration */}
          {(selectedTarget || probe) && (
            <div className="pointer-events-auto bg-[#0F1622]/95 border border-amber-500/50 rounded-md px-3.5 py-2.5 text-xs max-w-md max-h-[390px] overflow-y-auto">
              {selectedTarget ? (() => {
                const morph = resolveTargetMorphology(selectedTarget);
                const metalNature = resolveTargetMetalNature(selectedTarget);
                const activeOv: TargetShapeOverride = shapeOverrides[selectedTarget.id] ?? {
                  shapeKind: morph.shapeKind,
                  scaleX: 1,
                  scaleY: 1,
                  scaleZ: 1,
                  rotationDeg: morph.orientationDeg,
                  dipDeg: 0,
                };
                const hasCustomShape = Boolean(shapeOverrides[selectedTarget.id]);
                const calibratedVol = Number(
                  (morph.estimatedVolumeM3 * activeOv.scaleX * activeOv.scaleY * activeOv.scaleZ).toFixed(2)
                );
                const volLabel =
                  calibratedVol >= 100
                    ? Math.round(calibratedVol).toLocaleString('en-US')
                    : calibratedVol;
                const updateTargetShape = (patch: Partial<TargetShapeOverride>) => {
                  setShapeOverrides((prev) => ({
                    ...prev,
                    [selectedTarget.id]: { ...activeOv, ...patch },
                  }));
                };
                const resetTargetShape = () => {
                  setShapeOverrides((prev) => {
                    const next = { ...prev };
                    delete next[selectedTarget.id];
                    return next;
                  });
                };

                const fallbackCoord = offsetMetersToLatLng(
                  report.coordinates,
                  selectedTarget.offsetX * report.radiusMeters,
                  selectedTarget.offsetZ * report.radiusMeters
                );
                const targetLat =
                  typeof selectedTarget.lat === 'number' ? Number(selectedTarget.lat.toFixed(6)) : fallbackCoord.lat;
                const targetLng =
                  typeof selectedTarget.lng === 'number' ? Number(selectedTarget.lng.toFixed(6)) : fallbackCoord.lng;
                const targetGeo = latLngToOffsetMeters(report.coordinates, { lat: targetLat, lng: targetLng });
                const targetElevM = bilinearSampleDemAtLatLng(
                  report.dem,
                  targetLat,
                  targetLng,
                  report.coordinates
                );
                const microRingR = Math.max(4, Math.min(15, Math.round(report.radiusMeters * 0.2)));
                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-semibold text-amber-300">{selectedTarget.label}</span>
                      <button
                        type="button"
                        onClick={() => onSelectTarget(null)}
                        className="text-slate-400 hover:text-white text-[11px]"
                      >
                        إغلاق
                      </button>
                    </div>
                    <div className="text-slate-300 flex flex-wrap items-center gap-2 font-mono tabular-nums">
                      <span>{TARGET_LABELS_AR[selectedTarget.type]}</span>
                      <span className="text-slate-600">·</span>
                      <span>العمق: ~{selectedTarget.depthMeters} م</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-amber-200">الحجم: ~{volLabel} م³</span>
                      <span className="text-slate-600">·</span>
                      <span>الثقة: {selectedTarget.confidencePct}%</span>
                    </div>
                    <div className="text-[11px] text-slate-300 space-y-0.5 bg-[#080C12] border border-[#1E2A3C] rounded px-2 py-1.5">
                      <div>
                        <span className="text-slate-400">الإحداثيات الدقيقة: </span>
                        <span className="font-mono text-emerald-300 tabular-nums" dir="ltr">
                          {targetLat.toFixed(6)}, {targetLng.toFixed(6)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">الشكل النشط: </span>
                        <span className="text-slate-100 font-medium">
                          {SHAPE_KIND_LABELS_AR[activeOv.shapeKind]}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">الأبعاد الدقيقة: </span>
                        <span className="font-mono text-sky-300 tabular-nums">
                          {hasCustomShape
                            ? `${(morph.lengthM * activeOv.scaleX).toFixed(2)} م × ${(morph.widthM * activeOv.scaleZ).toFixed(2)} م × ${(morph.heightM * activeOv.scaleY).toFixed(2)} م`
                            : morph.dimensionsLabel}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-amber-200/90 leading-relaxed">
                        {morph.volumeFormulaAr}
                      </div>
                      {morph.secondaryVolumeNoteAr && (
                        <div className="text-[10px] text-slate-400 leading-relaxed">
                          {morph.secondaryVolumeNoteAr}
                        </div>
                      )}
                      {(() => {
                        const effL = hasCustomShape ? Number((morph.lengthM * activeOv.scaleX).toFixed(2)) : morph.lengthM;
                        const effW = hasCustomShape ? Number((morph.widthM * activeOv.scaleZ).toFixed(2)) : morph.widthM;
                        const effH = hasCustomShape ? Number((morph.heightM * activeOv.scaleY).toFixed(2)) : morph.heightM;
                        const effVol = hasCustomShape
                          ? Number((morph.estimatedVolumeM3 * activeOv.scaleX * activeOv.scaleY * activeOv.scaleZ).toFixed(3))
                          : morph.estimatedVolumeM3;
                        const bvh = computeBodyVsHaloAnalysis(
                          selectedTarget,
                          {
                            shapeKind: activeOv.shapeKind,
                            lengthM: effL,
                            widthM: effW,
                            heightM: effH,
                            estimatedVolumeM3: effVol,
                          },
                          report.moisture?.deepMoisturePct
                        );
                        return (
                          <div className="mt-1.5 pt-1.5 border-t border-[#1E2A3C] space-y-1">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="text-slate-200 font-semibold">فصل الجسم عن الهالة</span>
                              <span className="font-mono text-amber-300 tabular-nums">
                                تضخيم ×{bvh.haloExpansionRatio} (+{bvh.haloThicknessM}م)
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                              <span className="text-amber-200">
                                الجسم: {formatVolDisplay(bvh.coreVolumeM3)} ({bvh.coreSharePct}%)
                              </span>
                              <span className="text-sky-300">
                                الهالة: {formatVolDisplay(bvh.pureHaloVolumeM3)} ({bvh.haloSharePct}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full bg-[#152033] rounded-sm overflow-hidden flex">
                              <div className="bg-amber-400 h-full" style={{ width: `${bvh.coreSharePct}%` }} />
                              <div className="bg-sky-400 h-full" style={{ width: `${bvh.haloSharePct}%` }} />
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {metalNature.nature && (
                      <div className="bg-[#080C12] border border-[#24344B] rounded px-2.5 py-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[10.5px]">
                          <span className="font-semibold text-amber-300">
                            تمييز المعدن: {metalNature.categoryLabelAr}
                          </span>
                          <span className="font-mono text-slate-300 tabular-nums">
                            فلزات {metalNature.oreProbabilityPct}% · كتلة {metalNature.metalMassProbabilityPct}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#152033] rounded-sm overflow-hidden flex">
                          <div
                            className="bg-emerald-500 h-full"
                            style={{ width: `${metalNature.oreProbabilityPct}%` }}
                          />
                          <div
                            className="bg-amber-400 h-full"
                            style={{ width: `${metalNature.metalMassProbabilityPct}%` }}
                          />
                        </div>
                        <p className="text-[10px] text-slate-400 leading-relaxed">
                          {metalNature.shortHintAr}
                        </p>
                      </div>
                    )}

                    {/* Interactive Shape & Dimensions Calibrator for Voids, Rocks, Ores & Metal Masses */}
                    <div className="bg-[#080C12] border border-[#24344B] rounded p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-amber-300 inline-flex items-center gap-1.5">
                          <SlidersHorizontal className="w-3 h-3" />
                          <span>تشكيل الشكل الحقيقي / المتوقع (فلزات · كتل · فراغات)</span>
                        </span>
                        {hasCustomShape && (
                          <button
                            type="button"
                            onClick={resetTargetShape}
                            className="text-[10px] text-sky-300 hover:text-sky-200 underline"
                          >
                            إعادة الافتراضي
                          </button>
                        )}
                      </div>

                      {/* Quick Realistic Metal / Ore Presets */}
                      <div className="grid grid-cols-2 gap-1 text-[10px]">
                        <button
                          type="button"
                          onClick={() => updateTargetShape({ shapeKind: 'ore_vein_network' })}
                          className={`px-2 py-1 rounded border text-right transition-colors ${
                            activeOv.shapeKind === 'ore_vein_network'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-[#0F1622] border-[#223044] text-slate-300 hover:border-emerald-500/50'
                          }`}
                        >
                          فلزات طبيعية: شبكة عروق
                        </button>
                        <button
                          type="button"
                          onClick={() => updateTargetShape({ shapeKind: 'disseminated_ore_lens' })}
                          className={`px-2 py-1 rounded border text-right transition-colors ${
                            activeOv.shapeKind === 'disseminated_ore_lens'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-[#0F1622] border-[#223044] text-slate-300 hover:border-emerald-500/50'
                          }`}
                        >
                          فلزات طبيعية: عدسة متناثرة
                        </button>
                        <button
                          type="button"
                          onClick={() => updateTargetShape({ shapeKind: 'solid_metal_ingot_cache' })}
                          className={`px-2 py-1 rounded border text-right transition-colors ${
                            activeOv.shapeKind === 'solid_metal_ingot_cache'
                              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                              : 'bg-[#0F1622] border-[#223044] text-slate-300 hover:border-amber-500/50'
                          }`}
                        >
                          كتلة معدنية: سبائك/صندوق
                        </button>
                        <button
                          type="button"
                          onClick={() => updateTargetShape({ shapeKind: 'metallic_vessel_jar' })}
                          className={`px-2 py-1 rounded border text-right transition-colors ${
                            activeOv.shapeKind === 'metallic_vessel_jar'
                              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                              : 'bg-[#0F1622] border-[#223044] text-slate-300 hover:border-amber-500/50'
                          }`}
                        >
                          كتلة معدنية: إناء/جرة
                        </button>
                        <button
                          type="button"
                          onClick={() => updateTargetShape({ shapeKind: 'coin_jewelry_cluster' })}
                          className={`col-span-2 px-2 py-1 rounded border text-center transition-colors ${
                            activeOv.shapeKind === 'coin_jewelry_cluster'
                              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                              : 'bg-[#0F1622] border-[#223044] text-slate-300 hover:border-sky-500/50'
                          }`}
                        >
                          قطع صغيرة بحجم اليد أو أقل (عملات / حلي / خواتم ≤ 22 سم)
                        </button>
                      </div>

                      <select
                        value={activeOv.shapeKind}
                        onChange={(e) =>
                          updateTargetShape({ shapeKind: e.target.value as SubsurfaceShapeKind })
                        }
                        className="w-full bg-[#0F1622] border border-[#2A3B55] focus:border-amber-500 rounded px-2 py-1 text-[11px] text-slate-100 focus:outline-none"
                      >
                        {(Object.keys(SHAPE_KIND_LABELS_AR) as SubsurfaceShapeKind[]).map((sk) => (
                          <option key={sk} value={sk}>
                            {SHAPE_KIND_LABELS_AR[sk]}
                          </option>
                        ))}
                      </select>

                      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px]">
                        <label className="space-y-0.5">
                          <div className="flex justify-between text-slate-400">
                            <span>الطول / العرض (X)</span>
                            <span className="font-mono text-amber-300 tabular-nums">
                              {activeOv.scaleX.toFixed(1)}×
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.4}
                            max={2.5}
                            step={0.1}
                            value={activeOv.scaleX}
                            onChange={(e) => updateTargetShape({ scaleX: Number(e.target.value) })}
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <div className="flex justify-between text-slate-400">
                            <span>الارتفاع / السماكة (Y)</span>
                            <span className="font-mono text-amber-300 tabular-nums">
                              {activeOv.scaleY.toFixed(1)}×
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.4}
                            max={2.5}
                            step={0.1}
                            value={activeOv.scaleY}
                            onChange={(e) => updateTargetShape({ scaleY: Number(e.target.value) })}
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <div className="flex justify-between text-slate-400">
                            <span>الامتداد العرضي (Z)</span>
                            <span className="font-mono text-sky-300 tabular-nums">
                              {activeOv.scaleZ.toFixed(1)}×
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.4}
                            max={2.5}
                            step={0.1}
                            value={activeOv.scaleZ}
                            onChange={(e) => updateTargetShape({ scaleZ: Number(e.target.value) })}
                            className="w-full accent-sky-400 cursor-pointer"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <div className="flex justify-between text-slate-400">
                            <span>زاوية الاتجاه (Azimuth)</span>
                            <span className="font-mono text-emerald-300 tabular-nums">
                              {Math.round(activeOv.rotationDeg)}°
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={360}
                            step={5}
                            value={activeOv.rotationDeg}
                            onChange={(e) =>
                              updateTargetShape({ rotationDeg: Number(e.target.value) })
                            }
                            className="w-full accent-emerald-400 cursor-pointer"
                          />
                        </label>
                        <label className="col-span-2 space-y-0.5">
                          <div className="flex justify-between text-slate-400">
                            <span>زاوية الميل الجيولوجي (Dip Angle)</span>
                            <span className="font-mono text-rose-300 tabular-nums">
                              {Math.round(activeOv.dipDeg ?? 0)}°
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-60}
                            max={60}
                            step={3}
                            value={activeOv.dipDeg ?? 0}
                            onChange={(e) =>
                              updateTargetShape({ dipDeg: Number(e.target.value) })
                            }
                            className="w-full accent-rose-400 cursor-pointer"
                          />
                        </label>
                      </div>
                    </div>

                    <p className="text-slate-400 leading-relaxed">{selectedTarget.description}</p>
                    {onDeepAnalyzeTarget && (
                      <button
                        type="button"
                        onClick={() => onDeepAnalyzeTarget(selectedTarget)}
                        className="w-full mt-1 py-1.5 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded font-bold text-[11px] transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        <span>تحليل النقطة موسّعاً (فحص المدفن + تمييز 7 معادن وأحجار)</span>
                      </button>
                    )}
                    {onProjectPointToMap && (
                      <button
                        type="button"
                        onClick={() =>
                          onProjectPointToMap({
                            id: `proj-target-${selectedTarget.id}`,
                            label: selectedTarget.label,
                            lat: targetLat,
                            lng: targetLng,
                            elevationM: targetElevM,
                            depthMeters: selectedTarget.depthMeters,
                            kind: 'target',
                            shapeKind: activeOv.shapeKind,
                            metalCategory: metalNature.metalCategory ?? undefined,
                            dimensionsLabel: `${SHAPE_KIND_LABELS_AR[activeOv.shapeKind]} (${morph.dimensionsLabel})`,
                            estimatedVolumeM3: calibratedVol,
                            originCenter: report.coordinates,
                            distanceFromCenterM: targetGeo.distanceM,
                            bearingFromCenterDeg: targetGeo.bearingDeg,
                            bearingAr: targetGeo.bearingAr,
                            surroundingPoints: buildSurroundingPoints(
                              { lat: targetLat, lng: targetLng },
                              microRingR,
                              report.dem,
                              4
                            ),
                          })
                        }
                        className="w-full mt-1 py-1.5 px-3 bg-rose-500/20 hover:bg-rose-500 text-rose-200 hover:text-slate-950 border border-rose-500/60 rounded font-semibold text-[11px] transition-colors flex items-center justify-center gap-1.5"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>إسقاط هذا الهدف على الخريطة الفضائية الفعلية</span>
                      </button>
                    )}
                  </div>
                );
              })() : (
                probe && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-semibold text-rose-300">نقطة قياس السطح والأعماق</span>
                      <button
                        type="button"
                        onClick={() => setProbe(null)}
                        className="text-slate-400 hover:text-white text-[11px]"
                      >
                        إغلاق
                      </button>
                    </div>
                    <div className="text-slate-300 flex flex-wrap items-center gap-2 font-mono tabular-nums">
                      <span dir="ltr">
                        {probe.lat}°, {probe.lng}°
                      </span>
                      <span className="text-slate-600">·</span>
                      <span>الارتفاع: {probe.elevationM} م</span>
                      <span className="text-slate-600">·</span>
                      <span>
                        عند -{probe.depthFromSurfaceM} م: {probe.stratumName}
                      </span>
                    </div>
                    {onProjectPointToMap && (
                      <button
                        type="button"
                        onClick={() => {
                          const probeGeo = latLngToOffsetMeters(report.coordinates, {
                            lat: probe.lat,
                            lng: probe.lng,
                          });
                          const microRingR = Math.max(4, Math.min(15, Math.round(report.radiusMeters * 0.2)));
                          onProjectPointToMap({
                            id: `proj-probe-${Date.now()}`,
                            label: `نقطة مُسقطة من 3D (${probe.stratumName})`,
                            lat: probe.lat,
                            lng: probe.lng,
                            elevationM: probe.elevationM,
                            depthMeters: probe.depthFromSurfaceM,
                            stratumName: probe.stratumName,
                            kind: 'probe',
                            originCenter: report.coordinates,
                            distanceFromCenterM: probeGeo.distanceM,
                            bearingFromCenterDeg: probeGeo.bearingDeg,
                            bearingAr: probeGeo.bearingAr,
                            surroundingPoints: buildSurroundingPoints(
                              { lat: probe.lat, lng: probe.lng },
                              microRingR,
                              report.dem,
                              4
                            ),
                          });
                        }}
                        className="w-full py-1.5 px-3 bg-rose-500/20 hover:bg-rose-500 text-rose-200 hover:text-slate-950 border border-rose-500/60 rounded font-semibold text-[11px] transition-colors flex items-center justify-center gap-1.5"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>إسقاط هذه النقطة على الخريطة الفعلية</span>
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dedicated Non-Overlapping Collapsible 3D Control Dock (100% Visible, Full Wrap + Working Horizontal Scroll Controls) */}
      <div className="shrink-0 bg-[#0B1018] border-t border-[#1E2A3C]">
        {/* Dock Header Bar: Collapse Toggle + Direct Projection Button + Study Area Switcher + Scroll Arrows */}
        <div className="px-3 py-2 border-b border-[#1A2434] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDockCollapsed((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-[#141E2E] hover:bg-[#1C2A40] border border-[#26364F] text-slate-200 hover:text-amber-300 rounded transition-colors whitespace-nowrap"
            >
              {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>{dockCollapsed ? 'إظهار أدوات المجسم 3D' : 'طي أدوات المجسم'}</span>
            </button>

            {/* Always-Visible Primary 3D-to-2D Map Projection Button right inside the 3D Toolbar */}
            {(onProjectPointToMap || onProjectPointsBatch) && (
              <button
                type="button"
                onClick={() => {
                  const microRingR = Math.max(4, Math.min(15, Math.round(report.radiusMeters * 0.2)));
                  const buildTargetProjection = (t: SubsurfaceTarget): ProjectedMapPoint => {
                    const morph = resolveTargetMorphology(t);
                    const ov = shapeOverrides[t.id];
                    const fallback = offsetMetersToLatLng(
                      report.coordinates,
                      t.offsetX * report.radiusMeters,
                      t.offsetZ * report.radiusMeters
                    );
                    const tLat = typeof t.lat === 'number' ? Number(t.lat.toFixed(6)) : fallback.lat;
                    const tLng = typeof t.lng === 'number' ? Number(t.lng.toFixed(6)) : fallback.lng;
                    const geo = latLngToOffsetMeters(report.coordinates, { lat: tLat, lng: tLng });
                    const elevM = bilinearSampleDemAtLatLng(report.dem, tLat, tLng, report.coordinates);
                    const vol = ov
                      ? Number((morph.estimatedVolumeM3 * ov.scaleX * ov.scaleY * ov.scaleZ).toFixed(2))
                      : morph.estimatedVolumeM3;
                    return {
                      id: `proj-target-${t.id}`,
                      label: t.label,
                      lat: tLat,
                      lng: tLng,
                      elevationM: elevM,
                      depthMeters: t.depthMeters,
                      kind: 'target',
                      dimensionsLabel: ov
                        ? `${SHAPE_KIND_LABELS_AR[ov.shapeKind]} (${morph.dimensionsLabel})`
                        : morph.dimensionsLabel,
                      estimatedVolumeM3: vol,
                      originCenter: report.coordinates,
                      distanceFromCenterM: geo.distanceM,
                      bearingFromCenterDeg: geo.bearingDeg,
                      bearingAr: geo.bearingAr,
                      surroundingPoints: buildSurroundingPoints({ lat: tLat, lng: tLng }, microRingR, report.dem, 4),
                    };
                  };

                  if (selectedTarget && onProjectPointToMap) {
                    onProjectPointToMap(buildTargetProjection(selectedTarget));
                    return;
                  }

                  if (probe && onProjectPointToMap) {
                    const probeGeo = latLngToOffsetMeters(report.coordinates, {
                      lat: probe.lat,
                      lng: probe.lng,
                    });
                    onProjectPointToMap({
                      id: `proj-probe-${Date.now()}`,
                      label: `نقطة مُسقطة من 3D (${probe.stratumName})`,
                      lat: probe.lat,
                      lng: probe.lng,
                      elevationM: probe.elevationM,
                      depthMeters: probe.depthFromSurfaceM,
                      stratumName: probe.stratumName,
                      kind: 'probe',
                      originCenter: report.coordinates,
                      distanceFromCenterM: probeGeo.distanceM,
                      bearingFromCenterDeg: probeGeo.bearingDeg,
                      bearingAr: probeGeo.bearingAr,
                      surroundingPoints: buildSurroundingPoints(
                        { lat: probe.lat, lng: probe.lng },
                        microRingR,
                        report.dem,
                        4
                      ),
                    });
                    return;
                  }

                  // Project all visible targets in the 3D block straight onto the real 2D Satellite Map
                  const batch: ProjectedMapPoint[] = renderTargets.map(buildTargetProjection);

                  if (batch.length > 0 && onProjectPointsBatch) {
                    onProjectPointsBatch(batch);
                  } else if (batch.length > 0 && onProjectPointToMap) {
                    onProjectPointToMap(batch[0]);
                  } else if (onProjectPointToMap) {
                    onProjectPointToMap({
                      id: `proj-center-${Date.now()}`,
                      label: `مركز المقطع 3D (${report.locationName})`,
                      lat: report.coordinates.lat,
                      lng: report.coordinates.lng,
                      elevationM: report.dem.centerElevation,
                      depthMeters: depthSliceM,
                      stratumName: activeStratum?.name,
                      kind: 'probe',
                      originCenter: report.coordinates,
                      distanceFromCenterM: 0,
                      bearingFromCenterDeg: 0,
                      bearingAr: 'المركز',
                      surroundingPoints: buildSurroundingPoints(
                        report.coordinates,
                        microRingR,
                        report.dem,
                        4
                      ),
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-slate-950 rounded transition-colors whitespace-nowrap"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {selectedTarget
                    ? 'إسقاط الهدف المحدد على الخريطة 2D'
                    : probe
                      ? 'إسقاط النقطة المحددة على الخريطة 2D'
                      : `إسقاط نقاط المقطع على الخريطة 2D (${renderTargets.length})`}
                </span>
              </button>
            )}

            {onChangeStudyRadius && (
              <div className="flex flex-wrap items-center gap-1 bg-[#080C12] border border-[#223044] rounded px-1.5 py-0.5">
                <span className="text-[11px] text-slate-400 px-1 inline-flex items-center gap-1 whitespace-nowrap">
                  <Maximize2 className="w-3 h-3 text-amber-400" />
                  <span>مساحة المقطع:</span>
                </span>
                {(
                  [
                    { r: 20, label: '40×40م' },
                    { r: 50, label: '100×100م' },
                    { r: 100, label: '200×200م' },
                    { r: 250, label: '500×500م' },
                  ] as const
                ).map((preset) => {
                  const isActive = !report.polygonAoi && Math.abs(report.radiusMeters - preset.r) <= 3;
                  return (
                    <button
                      key={preset.r}
                      type="button"
                      disabled={analyzing}
                      onClick={() => onChangeStudyRadius(preset.r)}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded transition-colors whitespace-nowrap disabled:opacity-50 ${
                        isActive
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:bg-[#162032] hover:text-amber-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                {analyzing && <Loader2 className="w-3 h-3 text-amber-400 animate-spin mx-1" />}
              </div>
            )}
          </div>

          {!dockCollapsed && (
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              {activeStratum && (
                <div className="flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <strong className="text-slate-200">{activeStratum.name}</strong>
                  <span className="text-slate-600">·</span>
                  <span className="font-mono tabular-nums">مسامية {activeStratum.porosityPct}%</span>
                  {activeStratum.waterBearing && (
                    <span className="inline-flex items-center gap-1 text-sky-400 font-medium">
                      <Droplets className="w-3 h-3" />
                      <span>حامل للمياه</span>
                    </span>
                  )}
                </div>
              )}
              <div className="flex items-center gap-1 border-r border-[#1E2A3C] pr-2">
                <button
                  type="button"
                  onClick={() => scrollToolsStrip(220)}
                  title="تمرير الأدوات يميناً"
                  className="p-1 bg-[#141E2E] hover:bg-[#1E2C44] text-slate-300 border border-[#26364F] rounded"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToolsStrip(-220)}
                  title="تمرير الأدوات يساراً"
                  className="p-1 bg-[#141E2E] hover:bg-[#1E2C44] text-slate-300 border border-[#26364F] rounded"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Full Expandable Tools Area — Always Visible, Never Clipped, Smooth Horizontal Scroll Support */}
        {!dockCollapsed && (
          <div className="px-3.5 py-3 space-y-3 bg-[#0D141F]">
            {/* Row 1: Camera Presets & Surface Modes (Horizontally scrollable strip + wrapping for complete visibility) */}
            <div
              ref={toolsScrollRef}
              className="flex flex-wrap items-center justify-between gap-2.5 overflow-x-auto pb-1"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 ml-1 inline-flex items-center gap-1 whitespace-nowrap">
                  <Compass className="w-3.5 h-3.5 text-amber-400" />
                  المنظور:
                </span>
                {(
                  [
                    { id: 'isometric', label: 'القطاع المفتوح (شمال للأعلى)' },
                    { id: 'cross_section', label: 'واجهة الطبقات (شمال)' },
                    { id: 'deep_focus', label: 'داخل الفراغات والأجسام' },
                    { id: 'top', label: 'علوي شمال 0°' },
                  ] as const
                ).map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => sceneApiRef.current?.setCameraPreset(cam.id)}
                    className="px-2.5 py-1 text-xs bg-[#162032] hover:bg-[#1E2C44] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap shrink-0"
                  >
                    {cam.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    onSelectTarget(null);
                    setProbe(null);
                    setExplodeFactor(0.22);
                    sceneApiRef.current?.setCameraPreset('isometric');
                  }}
                  title="إعادة ضبط الكاميرا"
                  className="p-1.5 bg-[#162032] hover:bg-[#1E2C44] text-slate-300 border border-[#26364F] rounded transition-colors shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1 bg-[#080C12] p-1 rounded border border-[#223044]">
                {(
                  [
                    { id: 'cutaway', label: 'مقطع صخري مفتوح' },
                    { id: 'xray', label: 'شفاف للأعماق' },
                    { id: 'natural', label: 'كتلة صلبة' },
                    { id: 'moisture', label: 'رطوبة' },
                    { id: 'mineral', label: 'معادن' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setSurfaceMode(mode.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      surfaceMode === mode.id
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Row 2: Sliders (Depth Slicer, Explode Rock Strata, Vertical Exaggeration) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#1D2A3D] items-center">
              <div className="flex items-center gap-2.5">
                <label
                  htmlFor="depth-slice-range"
                  className="text-xs text-slate-300 whitespace-nowrap inline-flex items-center gap-1"
                >
                  <Layers className="w-3.5 h-3.5 text-sky-400" />
                  <span>مشرط العمق:</span>
                </label>
                <input
                  id="depth-slice-range"
                  type="range"
                  min={0}
                  max={120}
                  step={1}
                  value={depthSliceM}
                  onChange={(e) => setDepthSliceM(Number(e.target.value))}
                  className="flex-1 accent-sky-500 cursor-pointer"
                />
                <span className="font-mono text-xs text-sky-300 w-12 text-left tabular-nums">
                  -{depthSliceM} م
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <label
                  htmlFor="explode-range"
                  className="text-xs text-slate-300 whitespace-nowrap"
                >
                  تفكيك طبقات الصخر:
                </label>
                <input
                  id="explode-range"
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={explodeFactor}
                  onChange={(e) => setExplodeFactor(Number(e.target.value))}
                  className="flex-1 accent-amber-500 cursor-pointer"
                />
                <span className="font-mono text-xs text-amber-300 w-10 text-left tabular-nums">
                  {Math.round(explodeFactor * 100)}%
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <label
                  htmlFor="exag-range"
                  className="text-xs text-slate-400 whitespace-nowrap"
                >
                  تضخيم السطح:
                </label>
                <input
                  id="exag-range"
                  type="range"
                  min={0.8}
                  max={3.2}
                  step={0.1}
                  value={verticalExaggeration}
                  onChange={(e) => setVerticalExaggeration(Number(e.target.value))}
                  className="flex-1 accent-emerald-500 cursor-pointer"
                />
                <span className="font-mono text-xs text-emerald-300 w-9 text-left tabular-nums">
                  {verticalExaggeration.toFixed(1)}×
                </span>
              </div>
            </div>

            {/* Row 2b: Multi-Angle Oblique Raking Light & SAR Pass Illumination Simulator */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#1A2434]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-amber-300 font-medium inline-flex items-center gap-1 whitespace-nowrap">
                  <Sun className="w-3.5 h-3.5" />
                  <span>تعدد الزوايا والظل المائل:</span>
                </span>
                {(
                  [
                    { label: 'قياسي', az: 48, el: 46 },
                    { label: 'شمس مائلة شرق 110°', az: 110, el: 18 },
                    { label: 'شمس مائلة غرب 255°', az: 255, el: 18 },
                    { label: 'SAR صاعد 100°', az: 100, el: 28 },
                    { label: 'SAR هابط 260°', az: 260, el: 28 },
                  ] as const
                ).map((preset) => {
                  const active =
                    Math.abs(sunAzimuthDeg - preset.az) <= 4 &&
                    Math.abs(sunElevationDeg - preset.el) <= 4;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setSunAzimuthDeg(preset.az);
                        setSunElevationDeg(preset.el);
                      }}
                      className={`px-2 py-0.5 text-[11px] rounded border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                          : 'bg-[#080C12] border-[#223044] text-slate-300 hover:border-amber-500/50 hover:text-amber-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-400 whitespace-nowrap">سمت الإضاءة:</span>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={5}
                    value={sunAzimuthDeg}
                    onChange={(e) => setSunAzimuthDeg(Number(e.target.value))}
                    className="w-24 accent-amber-400 cursor-pointer"
                  />
                  <span className="font-mono text-amber-300 w-9 tabular-nums">{sunAzimuthDeg}°</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-400 whitespace-nowrap">زاوية الميل:</span>
                  <input
                    type="range"
                    min={10}
                    max={75}
                    step={1}
                    value={sunElevationDeg}
                    onChange={(e) => setSunElevationDeg(Number(e.target.value))}
                    className="w-20 accent-sky-400 cursor-pointer"
                  />
                  <span className="font-mono text-sky-300 w-8 tabular-nums">{sunElevationDeg}°</span>
                </label>
              </div>
            </div>

            {/* Row 2c: Advanced Subsurface Depth-Range Target Filter */}
            <div className="pt-2 border-t border-[#1A2434]">
              <DepthRangeFilterBar
                variant="compact"
                targets={renderTargets}
                filter={depthFilter}
                onChange={handleChangeDepthFilter}
              />
            </div>

            {/* Row 3: All Layer Visibility Toggles (Cleanly Wrapped — Every Single Tool Visible) */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#1A2434]">
              {/* Ground Thermal Infrared Anomaly (TIR) 3D Surface Drape & Vertical Plumes Toggle */}
              <button
                type="button"
                onClick={handleToggleThermal}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showThermalLayer
                    ? 'bg-orange-500/20 border-orange-400 text-orange-200 font-semibold'
                    : 'bg-[#080C12] border-[#1A2434] text-slate-400 hover:border-orange-500/50 hover:text-orange-200'
                }`}
              >
                <Flame className="w-3 h-3 text-orange-400" />
                <span>
                  {loadingThermal
                    ? 'الشذوذ الحراري TIR (جاري القياس...)'
                    : activeThermalData && showThermalLayer
                      ? `الشذوذ الحراري TIR (${activeThermalData.voidCandidates.length} بؤر)`
                      : 'الشذوذ الحراري TIR 3D'}
                </span>
              </button>

              {showThermalLayer && (
                <div className="inline-flex items-center gap-0.5 bg-[#080C12] border border-orange-500/35 rounded p-0.5 text-[10px]">
                  {(
                    [
                      { id: 'diurnal_inversion', label: 'انقلاب ΔT' },
                      { id: 'day_peak', label: 'نهار' },
                      { id: 'pre_dawn', label: 'فجر' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleChangeThermalPhase(p.id)}
                      className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap ${
                        thermalPhase === p.id
                          ? 'bg-orange-500 text-slate-950 font-bold'
                          : 'text-slate-400 hover:text-orange-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Ground Magnetic Anomaly 3D Surface Drape & Flux Plumes Toggle */}
              <button
                type="button"
                onClick={handleToggleMagnetic}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showMagneticLayer
                    ? 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200 font-semibold'
                    : 'bg-[#080C12] border-[#1A2434] text-slate-400 hover:border-fuchsia-500/50 hover:text-fuchsia-200'
                }`}
              >
                <Magnet className="w-3 h-3 text-fuchsia-400" />
                <span>
                  {loadingMagnetic
                    ? 'الشذوذ المغناطيسي (جاري القياس...)'
                    : activeMagneticData && showMagneticLayer
                      ? `الشذوذ المغناطيسي (${activeMagneticData.oreCandidates.length} بؤر)`
                      : 'الشذوذ المغناطيسي 3D'}
                </span>
              </button>

              {showMagneticLayer && (
                <div className="inline-flex items-center gap-0.5 bg-[#080C12] border border-fuchsia-500/35 rounded p-0.5 text-[10px]">
                  {(
                    [
                      { id: 'rtp', label: 'RTP' },
                      { id: 'tmi', label: 'TMI' },
                      { id: 'analytic_signal', label: '|AS|' },
                      { id: 'vertical_gradient', label: '1VD' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleChangeMagneticMode(m.id)}
                      className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap ${
                        magneticMode === m.id
                          ? 'bg-fuchsia-500 text-slate-950 font-bold'
                          : 'text-slate-400 hover:text-fuchsia-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowModernBuildings((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showModernBuildings
                    ? 'bg-[#16283E] border-sky-400/60 text-sky-200 font-semibold'
                    : 'bg-[#080C12] border-[#1A2434] text-slate-500'
                }`}
              >
                <Building2 className="w-3 h-3" />
                <span>
                  {(surfaceFeatures?.buildings.length ?? 0) > 0
                    ? `أبنية 3D (${surfaceFeatures?.buildings.length})`
                    : loadingBuildings
                      ? 'أبنية 3D (جاري التحميل...)'
                      : 'أبنية 3D (OSM غير مرقّمة)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowMeasurements((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showMeasurements
                    ? 'bg-[#1B2940] border-rose-400/60 text-rose-200 font-semibold'
                    : 'bg-[#080C12] border-[#1A2434] text-slate-500'
                }`}
              >
                <Ruler className="w-3 h-3" />
                <span>المقاسات والاتجاهات</span>
              </button>

              <button
                type="button"
                onClick={() => setShowRockStrata((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showRockStrata
                    ? 'bg-[#1B2940] border-amber-500/60 text-amber-200 font-semibold'
                    : 'bg-[#080C12] border-[#1A2434] text-slate-500'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: showRockStrata ? '#A89474' : '#334155' }}
                />
                <span>طبقات الصخور والكتل</span>
              </button>

              {(
                [
                  { id: 'void', label: 'فراغات وتجاويف', dot: '#F59E0B' },
                  { id: 'metallic', label: 'أجسام معدنية صلبة', dot: '#FACC15' },
                  { id: 'non_metallic', label: 'أجسام حجرية صلبة', dot: '#DBEAFE' },
                  { id: 'groundwater', label: 'مياه جوفية', dot: '#0EA5E9' },
                  { id: 'mineral_vein', label: 'عروق معدنية', dot: '#10B981' },
                  { id: 'archaeological', label: 'شواهد أثرية', dot: '#F97316' },
                ] as const
              ).map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => toggleLayer(layer.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                    visibleLayers[layer.id]
                      ? 'bg-[#162032] border-[#334866] text-slate-100'
                      : 'bg-[#080C12] border-[#1A2434] text-slate-500'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{
                      backgroundColor: visibleLayers[layer.id] ? layer.dot : '#334155',
                    }}
                  />
                  <span>{layer.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
