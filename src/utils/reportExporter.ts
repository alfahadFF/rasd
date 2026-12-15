import {
  buildHillshadeOverlayDataUrl,
  computePaleoDrainageFromDem,
  resolveEffectiveSoilProfile,
  type CalibrationConfig,
  type FieldSurveyGridPlan,
  type FusedTargetEvaluation,
  type PaleoDrainageAnalysis,
} from './precisionSuite';
import { describeDepthFilterAr, isDepthFilterActive, type DepthRangeFilter } from './depthFilter';
import type {
  GeoCoordinates,
  MagneticAnomalyData,
  SiteAnalysisReport,
  SubsurfaceTargetType,
  ThermalInfraredAnomalyData,
} from '../types/geo';

export type ExportTheme = 'obsidian' | 'light';

export interface ExportResultSheetParams {
  report: SiteAnalysisReport;
  coordinates: GeoCoordinates;
  radiusMeters: number;
  fusedTargets: FusedTargetEvaluation[];
  calibration: CalibrationConfig;
  depthFilter?: DepthRangeFilter;
  thermalData?: ThermalInfraredAnomalyData | null;
  magneticData?: MagneticAnomalyData | null;
  paleoDrainage?: PaleoDrainageAnalysis | null;
  surveyGrid?: FieldSurveyGridPlan | null;
  polygonVertices?: GeoCoordinates[];
  theme?: ExportTheme;
}

const TARGET_COLOR: Record<SubsurfaceTargetType, string> = {
  groundwater: '#0EA5E9',
  void: '#F59E0B',
  metallic: '#FACC15',
  non_metallic: '#94A3B8',
  mineral_vein: '#10B981',
  archaeological: '#F97316',
};

const TARGET_TYPE_AR: Record<SubsurfaceTargetType, string> = {
  groundwater: 'مياه جوفية',
  void: 'فراغ / تجويف',
  metallic: 'مؤشر معدني',
  non_metallic: 'جسم غير معدني',
  mineral_vein: 'عرق معدني',
  archaeological: 'بناء / شاهد أثري',
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 2 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

/**
 * Generates a high-resolution standalone Tactical Map canvas (used inside both the full PNG result sheet & PDF Brief).
 */
export async function renderTacticalMapCanvas(
  params: ExportResultSheetParams,
  width = 1040,
  height = 620
): Promise<HTMLCanvasElement> {
  const {
    report,
    coordinates,
    radiusMeters,
    fusedTargets,
    calibration,
    thermalData,
    magneticData,
    polygonVertices,
    surveyGrid,
    theme = 'obsidian',
  } = params;

  const isDark = theme === 'obsidian';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = isDark ? '#070B11' : '#F4F6F9';
  ctx.fillRect(0, 0, width, height);

  const paleo = params.paleoDrainage ?? computePaleoDrainageFromDem(report.dem, coordinates);
  const hillshade = buildHillshadeOverlayDataUrl(report.dem, coordinates, {
    mode: calibration.hillshadeMode,
    azimuthDeg: calibration.hillshadeAzimuthDeg,
    altitudeDeg: calibration.hillshadeAltitudeDeg,
  });

  const bounds = paleo.bounds;
  const padX = 56;
  const padY = 44;
  const mapW = width - padX * 2;
  const mapH = height - padY * 2;

  const lngSpan = Math.max(1e-6, bounds.east - bounds.west);
  const latSpan = Math.max(1e-6, bounds.north - bounds.south);

  const toXY = (pt: GeoCoordinates) => ({
    x: padX + ((pt.lng - bounds.west) / lngSpan) * mapW,
    y: padY + ((bounds.north - pt.lat) / latSpan) * mapH,
  });

  // 1. Background terrain elevation gradient + multi-direction hillshade
  ctx.save();
  drawRoundedRect(ctx, padX, padY, mapW, mapH, 10);
  ctx.clip();

  const bgGrad = ctx.createLinearGradient(padX, padY, padX + mapW, padY + mapH);
  if (isDark) {
    bgGrad.addColorStop(0, '#131D2B');
    bgGrad.addColorStop(0.5, '#1B242F');
    bgGrad.addColorStop(1, '#111924');
  } else {
    bgGrad.addColorStop(0, '#E8ECEF');
    bgGrad.addColorStop(1, '#DCE4EC');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(padX, padY, mapW, mapH);

  if (hillshade?.dataUrl) {
    const hsImg = await loadImage(hillshade.dataUrl);
    if (hsImg) {
      ctx.globalAlpha = isDark ? 0.72 : 0.65;
      ctx.drawImage(hsImg, padX, padY, mapW, mapH);
      ctx.globalAlpha = 1;
    }
  }

  // 2. Subtle coordinate grid lines
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(51,65,85,0.12)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    const gx = padX + (mapW * i) / 6;
    const gy = padY + (mapH * i) / 6;
    ctx.beginPath();
    ctx.moveTo(gx, padY);
    ctx.lineTo(gx, padY + mapH);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(padX, gy);
    ctx.lineTo(padX + mapW, gy);
    ctx.stroke();
  }

  // 3. Thermal & Magnetic soft hotspot halos (if loaded)
  if (thermalData) {
    for (const c of thermalData.voidCandidates) {
      const p = toXY(c);
      const r = 38;
      const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, r);
      g.addColorStop(0, 'rgba(249, 115, 22, 0.42)');
      g.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (magneticData) {
    for (const c of magneticData.oreCandidates) {
      const p = toXY(c);
      const r = 40;
      const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, r);
      g.addColorStop(0, 'rgba(217, 70, 239, 0.38)');
      g.addColorStop(1, 'rgba(217, 70, 239, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Paleo-Drainage flow channels
  for (const ch of paleo.channels) {
    if (ch.points.length < 2) continue;
    ctx.beginPath();
    ch.points.forEach((pt, idx) => {
      const p = toXY(pt);
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.72)' : 'rgba(2, 132, 199, 0.72)';
    ctx.lineWidth = Math.min(3.2, 1.4 + ch.maxAccumulation / 22);
    ctx.stroke();
  }

  // 5. Optional Field Survey Grid lines
  if (surveyGrid && surveyGrid.lines.length > 0) {
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(34, 211, 238, 0.45)' : 'rgba(8, 145, 178, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    for (const l of surveyGrid.lines) {
      const s = toXY(l.start);
      const e = toXY(l.end);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(e.x, e.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 6. Scan perimeter circle or Polygon AOI
  const centerXY = toXY(coordinates);
  if (polygonVertices && polygonVertices.length >= 3) {
    ctx.beginPath();
    polygonVertices.forEach((v, i) => {
      const p = toXY(v);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
    ctx.fill();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  } else {
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = '#D99B26';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(centerXY.x, centerXY.y, mapW * 0.44, mapH * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Center crosshair
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(centerXY.x - 10, centerXY.y);
  ctx.lineTo(centerXY.x + 10, centerXY.y);
  ctx.moveTo(centerXY.x, centerXY.y - 10);
  ctx.lineTo(centerXY.x, centerXY.y + 10);
  ctx.stroke();

  // 7. Numbered Priority Subsurface Targets
  fusedTargets.forEach((ev, idx) => {
    const p = toXY({ lat: ev.lat, lng: ev.lng });
    const color = TARGET_COLOR[ev.target.type] ?? '#F59E0B';

    // Outer confidence halo
    ctx.beginPath();
    ctx.arc(p.x, p.y, ev.priorityTier === 'A' ? 18 : 14, 0, Math.PI * 2);
    ctx.fillStyle = `${color}28`;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = ev.priorityTier === 'A' ? 2.4 : 1.6;
    ctx.stroke();

    // Crisp numbered badge
    ctx.beginPath();
    ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? '#080C12' : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${idx + 1}`, p.x, p.y + 0.5);

    // Compact depth tag beside pin
    const depthTag = `-${ev.calibratedDepthM}م · ${ev.priorityTier}`;
    ctx.font = '700 10.5px "IBM Plex Sans Arabic", "JetBrains Mono", sans-serif';
    const tagW = ctx.measureText(depthTag).width + 10;
    const tagX = Math.min(padX + mapW - tagW - 6, Math.max(padX + 6, p.x + 13));
    const tagY = Math.max(padY + 6, p.y - 11);
    drawRoundedRect(ctx, tagX, tagY, tagW, 18, 4);
    ctx.fillStyle = isDark ? 'rgba(8,12,18,0.88)' : 'rgba(255,255,255,0.92)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = isDark ? '#F1F5F9' : '#0F172A';
    ctx.textAlign = 'center';
    ctx.fillText(depthTag, tagX + tagW / 2, tagY + 9.5);
  });

  ctx.restore();

  // Outer Map Frame Border
  drawRoundedRect(ctx, padX, padY, mapW, mapH, 10);
  ctx.strokeStyle = isDark ? '#243247' : '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Corner Coordinate Labels
  ctx.fillStyle = isDark ? '#94A3B8' : '#475569';
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${bounds.north.toFixed(5)}°N, ${bounds.west.toFixed(5)}°E`, padX + 4, padY - 12);
  ctx.textAlign = 'right';
  ctx.fillText(`${bounds.south.toFixed(5)}°N, ${bounds.east.toFixed(5)}°E`, padX + mapW - 4, padY + mapH + 22);

  // North Arrow (Top-Right inside map)
  const naX = padX + mapW - 34;
  const naY = padY + 34;
  ctx.beginPath();
  ctx.arc(naX, naY, 18, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? 'rgba(8,12,18,0.85)' : 'rgba(255,255,255,0.9)';
  ctx.fill();
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = '#F59E0B';
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N ↑', naX, naY);

  // Scale bar (Bottom-Left inside map)
  const scaleMeters = Math.max(10, Math.round((radiusMeters * 0.5) / 5) * 5);
  const scalePx = Math.max(60, Math.min(180, (scaleMeters / Math.max(1, radiusMeters * 2)) * mapW));
  const sbX = padX + 18;
  const sbY = padY + mapH - 22;
  drawRoundedRect(ctx, sbX - 8, sbY - 16, scalePx + 16, 26, 4);
  ctx.fillStyle = isDark ? 'rgba(8,12,18,0.84)' : 'rgba(255,255,255,0.9)';
  ctx.fill();
  ctx.strokeStyle = isDark ? '#334155' : '#94A3B8';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(sbX, sbY);
  ctx.lineTo(sbX + scalePx, sbY);
  ctx.stroke();
  ctx.fillStyle = isDark ? '#E2E8F0' : '#0F172A';
  ctx.font = '700 10.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${scaleMeters} m`, sbX + scalePx / 2, sbY - 8);

  return canvas;
}

/**
 * Renders the full Publication-Grade Arabic RTL Analysis Result Sheet as a PNG Canvas (1600px wide).
 */
export async function renderResultSheetCanvas(
  params: ExportResultSheetParams
): Promise<HTMLCanvasElement> {
  const { report, coordinates, radiusMeters, fusedTargets, calibration, depthFilter, theme = 'obsidian' } =
    params;

  const isDark = theme === 'obsidian';
  const rows = fusedTargets.slice(0, 10);
  const width = 1600;
  const rowHeight = 56;
  const tableHeight = 64 + Math.max(1, rows.length) * rowHeight;
  const height = 1130 + tableHeight + 170;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const palette = isDark
    ? {
        bg: '#080C12',
        surface: '#0F1622',
        card: '#0B1018',
        border: '#223044',
        text: '#F1F5F9',
        muted: '#94A3B8',
        accent: '#F59E0B',
        cyan: '#22D3EE',
        emerald: '#34D399',
        rowAlt: '#111A29',
      }
    : {
        bg: '#F8FAFC',
        surface: '#FFFFFF',
        card: '#F1F5F9',
        border: '#CBD5E1',
        text: '#0F172A',
        muted: '#475569',
        accent: '#B45309',
        cyan: '#0369A1',
        emerald: '#047857',
        rowAlt: '#F8FAFC',
      };

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  const margin = 48;
  const innerW = width - margin * 2;
  const soil = resolveEffectiveSoilProfile(calibration, report);

  // 1. Header Banner
  drawRoundedRect(ctx, margin, 36, innerW, 134, 12);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Accent vertical edge on RTL right side
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(width - margin - 6, 48, 4, 110);

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.accent;
  ctx.font = '700 16px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('راصد ألفا — بطاقة نتائج المسح الجيولوجي والأثري الفضائي', width - margin - 24, 72);

  ctx.fillStyle = palette.text;
  ctx.font = '700 30px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(truncateText(ctx, report.locationName, innerW - 440), width - margin - 24, 114);

  ctx.fillStyle = palette.muted;
  ctx.font = '500 15px "IBM Plex Sans Arabic", sans-serif';
  const subMeta = `${report.geologicalProvince} · الصخر السائد: ${report.minerals.dominantLithology} · نطاق المسح: ${radiusMeters * 2}×${radiusMeters * 2} م`;
  ctx.fillText(truncateText(ctx, subMeta, innerW - 440), width - margin - 24, 148);

  // Left-aligned coordinate & timestamp block
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.cyan;
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(`${coordinates.lat.toFixed(6)}°N, ${coordinates.lng.toFixed(6)}°E`, margin + 24, 84);

  ctx.fillStyle = palette.muted;
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(`WGS-84 · ${new Date(report.timestamp).toLocaleString('en-GB')}`, margin + 24, 112);

  ctx.direction = 'rtl';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.emerald;
  ctx.font = '600 14px "IBM Plex Sans Arabic", sans-serif';
  const calNote = `التربة: ${soil.shortAr}${
    calibration.groundTruth.enabled
      ? ` · معايرة مرجعية (×${rows[0]?.depthCorrectionFactor ?? 1})`
      : ''
  }${isDepthFilterActive(depthFilter) ? ` · العمق: ${describeDepthFilterAr(depthFilter)}` : ''}`;
  ctx.fillText(calNote, margin + 24, 146);

  // 2. KPI Strip (5 metrics)
  const kpiY = 192;
  const kpiH = 88;
  const kpiGap = 16;
  const kpiW = (innerW - kpiGap * 4) / 5;
  const tierACount = fusedTargets.filter((t) => t.priorityTier === 'A').length;
  const kpis = [
    { label: 'الأهداف المعروضة (أولوية A)', value: `${fusedTargets.length} (${tierACount} أولوية A)`, color: palette.accent },
    { label: 'المنسوب وفارق الارتفاع', value: `${report.dem.centerElevation}م (Δ${report.dem.reliefMeters}م)`, color: palette.text },
    { label: 'متوسط الانحدار الطبوغرافي', value: `${report.dem.averageSlopeDeg}°`, color: palette.cyan },
    { label: 'احتمال الفراغات / الرطوبة', value: `${report.subsurface.voidProbabilityPct}% / ${report.moisture.surfaceMoisturePct}%`, color: palette.emerald },
    { label: 'منسوب المياه الجوفية التقديري', value: `~${report.subsurface.estimatedWaterTableDepthM} م`, color: '#38BDF8' },
  ];

  kpis.forEach((k, i) => {
    const x = width - margin - (i + 1) * kpiW - i * kpiGap;
    drawRoundedRect(ctx, x, kpiY, kpiW, kpiH, 8);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.muted;
    ctx.font = '600 13px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(k.label, x + kpiW - 16, kpiY + 30);

    ctx.fillStyle = k.color;
    ctx.font = '700 22px "JetBrains Mono", "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(k.value, x + kpiW - 16, kpiY + 64);
  });

  // 3. Tactical High-Res Site Map + Legend Panel
  const mapSectionY = 302;
  const mapCanvas = await renderTacticalMapCanvas(params, 1080, 660);
  ctx.drawImage(mapCanvas, width - margin - 1080, mapSectionY);

  // Side Diagnostic Card (Left of map in RTL layout)
  const sideX = margin;
  const sideW = innerW - 1080 - 20;
  const sideH = 660;
  drawRoundedRect(ctx, sideX, mapSectionY, sideW, sideH, 10);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.accent;
  ctx.font = '700 17px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('دليل الطبقات والرموز', sideX + sideW - 20, mapSectionY + 36);

  const legendItems: Array<{ label: string; color: string }> = [
    { label: 'جسم معدني (Metallic)', color: TARGET_COLOR.metallic },
    { label: 'فراغ / تجويف (Void)', color: TARGET_COLOR.void },
    { label: 'بناء / شاهد أثري', color: TARGET_COLOR.archaeological },
    { label: 'عرق معدني طبيعي', color: TARGET_COLOR.mineral_vein },
    { label: 'مياه جوفية (Aquifer)', color: TARGET_COLOR.groundwater },
    { label: 'صخر / جسم غير معدني', color: TARGET_COLOR.non_metallic },
    { label: 'مجاري سيول قديمة (D8)', color: '#38BDF8' },
    { label: 'تظليل تضاريس Hillshade', color: '#CBD5E1' },
  ];

  legendItems.forEach((item, i) => {
    const ly = mapSectionY + 72 + i * 32;
    ctx.fillStyle = item.color;
    ctx.fillRect(sideX + sideW - 34, ly - 9, 14, 14);
    ctx.fillStyle = palette.text;
    ctx.font = '500 14px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(item.label, sideX + sideW - 46, ly + 2);
  });

  // Strata summary inside side card
  const strataStartY = mapSectionY + 350;
  ctx.strokeStyle = palette.border;
  ctx.beginPath();
  ctx.moveTo(sideX + 18, strataStartY - 16);
  ctx.lineTo(sideX + sideW - 18, strataStartY - 16);
  ctx.stroke();

  ctx.fillStyle = palette.cyan;
  ctx.font = '700 16px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('الطبقات الصخرية السائدة', sideX + sideW - 20, strataStartY + 10);

  report.subsurface.strata.slice(0, 5).forEach((s, i) => {
    const sy = strataStartY + 42 + i * 48;
    ctx.fillStyle = s.colorHex || '#64748B';
    ctx.fillRect(sideX + sideW - 30, sy - 8, 10, 26);

    ctx.fillStyle = palette.text;
    ctx.font = '600 13.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(truncateText(ctx, s.name, sideW - 54), sideX + sideW - 40, sy + 2);

    ctx.fillStyle = palette.muted;
    ctx.font = '500 12px "JetBrains Mono", "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(
      `عمق ${s.depthFromM}–${s.depthToM}م · مسامية ${s.porosityPct}%`,
      sideX + sideW - 40,
      sy + 21
    );
  });

  // 4. Cross-Validated Ranked Targets Table
  const tableY = mapSectionY + sideH + 26;
  drawRoundedRect(ctx, margin, tableY, innerW, tableHeight, 10);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.text;
  ctx.font = '700 17px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(
    `جدول الأهداف المرتبة بتقاطع الطبقات والمعايرة (${rows.length} من ${fusedTargets.length})`,
    width - margin - 20,
    tableY + 34
  );

  // Column header band
  const headY = tableY + 50;
  ctx.fillStyle = palette.card;
  ctx.fillRect(margin + 1, headY, innerW - 2, 34);
  ctx.fillStyle = palette.muted;
  ctx.font = '700 13px "IBM Plex Sans Arabic", sans-serif';

  const colX = {
    idx: width - margin - 24,
    label: width - margin - 72,
    depth: width - margin - 430,
    conf: width - margin - 565,
    layers: width - margin - 715,
    coords: width - margin - 945,
    tool: width - margin - 1170,
  };

  ctx.fillText('#', colX.idx, headY + 22);
  ctx.fillText('الهدف والتصنيف', colX.label, headY + 22);
  ctx.fillText('العمق المعاير', colX.depth, headY + 22);
  ctx.fillText('الثقة المدمجة', colX.conf, headY + 22);
  ctx.fillText('تقاطع الطبقات', colX.layers, headY + 22);
  ctx.fillText('إحداثيات WGS-84', colX.coords, headY + 22);
  ctx.fillText('الجهاز الميداني المقترح', colX.tool, headY + 22);

  if (rows.length === 0) {
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'center';
    ctx.font = '500 15px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('لا توجد أهداف مطابقة لنطاق العمق أو الفلترة الحالية.', width / 2, headY + 62);
  } else {
    rows.forEach((ev, i) => {
      const ry = headY + 34 + i * rowHeight;
      if (i % 2 === 1) {
        ctx.fillStyle = palette.rowAlt;
        ctx.fillRect(margin + 1, ry, innerW - 2, rowHeight);
      }
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(margin + 10, ry);
      ctx.lineTo(width - margin - 10, ry);
      ctx.stroke();

      const color = TARGET_COLOR[ev.target.type] ?? '#F59E0B';
      const tierColor =
        ev.priorityTier === 'A' ? '#34D399' : ev.priorityTier === 'B' ? '#FBBF24' : '#94A3B8';

      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = tierColor;
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText(`${i + 1}·${ev.priorityTier}`, colX.idx, ry + 32);

      ctx.fillStyle = palette.text;
      ctx.font = '700 14px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(truncateText(ctx, ev.target.label, 330), colX.label, ry + 24);
      ctx.fillStyle = color;
      ctx.font = '500 12px "IBM Plex Sans Arabic", sans-serif';
      const warnSuffix =
        ev.interference.level === 'high' ? ' · ⚠ تداخل بشري قريب' : '';
      ctx.fillText(`${TARGET_TYPE_AR[ev.target.type]}${warnSuffix}`, colX.label, ry + 43);

      ctx.fillStyle = palette.cyan;
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText(`-${ev.calibratedDepthM} م`, colX.depth, ry + 32);

      ctx.fillStyle = tierColor;
      ctx.font = '700 15px "JetBrains Mono", monospace';
      ctx.fillText(`${ev.fusedConfidencePct}%`, colX.conf, ry + 32);

      const matchedTags: string[] = [];
      if (ev.layerMatches.thermal) matchedTags.push('TIR');
      if (ev.layerMatches.magnetic) matchedTags.push('MAG');
      if (ev.layerMatches.topography) matchedTags.push('DEM');
      if (ev.layerMatches.spectral) matchedTags.push('SPEC');
      ctx.fillStyle = palette.text;
      ctx.font = '600 12.5px "JetBrains Mono", monospace';
      ctx.fillText(
        matchedTags.length > 0 ? `${ev.corroboratingCount}/4 (${matchedTags.join('+')})` : '1/4 مبدئي',
        colX.layers,
        ry + 32
      );

      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.fillStyle = palette.text;
      ctx.font = '600 12.5px "JetBrains Mono", monospace';
      ctx.fillText(`${ev.lat.toFixed(5)}, ${ev.lng.toFixed(5)}`, colX.coords, ry + 32);

      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = palette.muted;
      ctx.font = '500 12.5px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(truncateText(ctx, ev.recommendedInstrumentAr, 315), colX.tool, ry + 32);
    });
  }

  // 5. Footer Transparency Disclaimer
  const footY = tableY + tableHeight + 28;
  drawRoundedRect(ctx, margin, footY, innerW, 92, 8);
  ctx.fillStyle = palette.card;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.accent;
  ctx.font = '700 14px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('ملاحظة منهجية وتوجيه ميداني:', width - margin - 20, footY + 30);

  ctx.fillStyle = palette.muted;
  ctx.font = '500 13px "IBM Plex Sans Arabic", sans-serif';
  const note1 =
    'تعتمد هذه البطاقة على الاستشعار عن بُعد الفضائي (DEM، التحليل الحراري TIR، الشذوذ المغناطيسي RTP، والتصريف الهيدروليكي D8) وتقدم تقديرات استرشادية عالية التنظيم.';
  const note2 =
    'للتحقق القطعي قبل أي عمل ميداني، يُنصح بفحص الأهداف ذات الأولوية (A) أولاً باستخدام الجهاز الميداني المقترح ومسارات الـ GPX المرفقة.';
  ctx.fillText(truncateText(ctx, note1, innerW - 40), width - margin - 20, footY + 55);
  ctx.fillText(truncateText(ctx, note2, innerW - 40), width - margin - 20, footY + 76);

  return canvas;
}

export async function downloadResultAsPng(params: ExportResultSheetParams): Promise<string> {
  const canvas = await renderResultSheetCanvas(params);
  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `rasid-alard-result-${params.coordinates.lat.toFixed(5)}-${params.coordinates.lng.toFixed(5)}.png`;
  a.click();
  return dataUrl;
}

/**
 * Generates and prints an A4 Arabic RTL Printable Field Brief PDF via a clean hidden iframe
 * (never calls window.open / window.alert so it works reliably inside sandboxed iframes).
 */
export async function printPdfFieldBrief(params: ExportResultSheetParams): Promise<void> {
  const { report, coordinates, radiusMeters, fusedTargets, calibration, depthFilter } = params;
  const mapCanvas = await renderTacticalMapCanvas({ ...params, theme: 'light' }, 1080, 620);
  const mapDataUrl = mapCanvas.toDataURL('image/png');
  const soil = resolveEffectiveSoilProfile(calibration, report);

  const rowsHtml = fusedTargets
    .map((ev, i) => {
      const tags: string[] = [];
      if (ev.layerMatches.thermal) tags.push('حراري TIR');
      if (ev.layerMatches.magnetic) tags.push('مغناطيسي RTP');
      if (ev.layerMatches.topography) tags.push('طبوغرافي DEM');
      if (ev.layerMatches.spectral) tags.push('طيفي');
      const tierBadge =
        ev.priorityTier === 'A'
          ? 'background:#dcfce7;color:#166534;border:1px solid #86efac;'
          : ev.priorityTier === 'B'
            ? 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;'
            : 'background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;';
      const interferenceHtml =
        ev.interference.level === 'high'
          ? `<div style="color:#b91c1c;font-size:10px;font-weight:700;">⚠ تداخل بشري (${ev.interference.distanceM}م)</div>`
          : ev.interference.level === 'moderate'
            ? `<div style="color:#b45309;font-size:10px;">تنبيه قرب منشأة (${ev.interference.distanceM}م)</div>`
            : `<div style="color:#15803d;font-size:10px;">نظيف من التداخل الحديث</div>`;

      return `<tr>
        <td style="text-align:center;font-weight:700;">${i + 1}</td>
        <td><span style="display:inline-block;padding:2px 7px;border-radius:4px;font-weight:700;font-size:11px;${tierBadge}">${ev.priorityTier}</span></td>
        <td>
          <div style="font-weight:700;color:#0f172a;">${ev.target.label}</div>
          <div style="font-size:11px;color:#475569;">${TARGET_TYPE_AR[ev.target.type]}</div>
          ${interferenceHtml}
        </td>
        <td style="font-family:monospace;font-weight:700;color:#0369a1;">-${ev.calibratedDepthM} م</td>
        <td style="font-family:monospace;font-weight:700;">${ev.fusedConfidencePct}%</td>
        <td style="font-size:11px;">${tags.length ? tags.join(' + ') : 'مؤشر أولي'}</td>
        <td dir="ltr" style="font-family:monospace;font-size:11px;">${ev.lat.toFixed(6)}, ${ev.lng.toFixed(6)}</td>
        <td style="font-size:11px;color:#334155;">${ev.recommendedInstrumentAr}</td>
      </tr>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>تقرير ميداني — ${report.locationName}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif; color: #0f172a; margin: 0; background: #fff; font-size: 12px; line-height: 1.5; }
    .header { border-bottom: 2px solid #d97706; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
    .title { font-size: 20px; font-weight: 800; margin: 2px 0; color: #0f172a; }
    .subtitle { font-size: 12px; color: #475569; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi-l { font-size: 10.5px; color: #475569; }
    .kpi-v { font-size: 15px; font-weight: 800; font-family: monospace; color: #0f172a; margin-top: 2px; }
    .map-box { border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; margin-bottom: 14px; }
    .map-box img { width: 100%; display: block; }
    h2 { font-size: 14px; font-weight: 800; margin: 14px 0 8px; color: #0f172a; border-right: 4px solid #d97706; padding-right: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 7px; vertical-align: top; text-align: right; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; }
    .note { margin-top: 14px; padding: 10px; background: #fffbeb; border: 1px solid #fcd34d; border-radius: 6px; font-size: 11px; color: #78350f; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div style="font-size:11px;font-weight:700;color:#b45309;">راصد ألفا — ملف التوجيه والمسح الميداني (Field Brief)</div>
      <div class="title">${report.locationName}</div>
      <div class="subtitle">${report.geologicalProvince} · الصخر السائد: ${report.minerals.dominantLithology} · نطاق المسح ${radiusMeters * 2}×${radiusMeters * 2} م</div>
    </div>
    <div style="text-align:left;">
      <div dir="ltr" style="font-family:monospace;font-size:13px;font-weight:700;color:#0369a1;">${coordinates.lat.toFixed(6)}°N, ${coordinates.lng.toFixed(6)}°E</div>
      <div style="font-size:11px;color:#475569;">التربة المعايرة: ${soil.shortAr}</div>
      ${isDepthFilterActive(depthFilter) ? `<div style="font-size:11px;color:#047857;">فلتر العمق: ${describeDepthFilterAr(depthFilter)}</div>` : ''}
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="kpi-l">المنسوب / فارق الارتفاع</div><div class="kpi-v">${report.dem.centerElevation}م (Δ${report.dem.reliefMeters}م)</div></div>
    <div class="kpi"><div class="kpi-l">متوسط الانحدار</div><div class="kpi-v">${report.dem.averageSlopeDeg}°</div></div>
    <div class="kpi"><div class="kpi-l">الفراغات / الرطوبة</div><div class="kpi-v">${report.subsurface.voidProbabilityPct}% / ${report.moisture.surfaceMoisturePct}%</div></div>
    <div class="kpi"><div class="kpi-l">الأهداف المطابقة للفلتر</div><div class="kpi-v">${fusedTargets.length} (${fusedTargets.filter((t) => t.priorityTier === 'A').length} أولوية A)</div></div>
  </div>

  <div class="map-box">
    <img src="${mapDataUrl}" alt="خريطة الأهداف والتضاريس" />
  </div>

  <h2>جدول الأهداف المرتبة حسب تقاطع الطبقات والمعايرة الميدانية</h2>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>الأولوية</th>
        <th>الهدف والتصنيف</th>
        <th>العمق المعاير</th>
        <th>الثقة</th>
        <th>الطبقات المتقاطعة</th>
        <th>إحداثيات WGS-84</th>
        <th>الجهاز الميداني المقترح</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="8" style="text-align:center;color:#64748b;">لا توجد أهداف مطابقة للفلاتر الحالية.</td></tr>'}
    </tbody>
  </table>

  <div class="note">
    <strong>ملاحظة علمية:</strong> جميع الأعماق والأولويات مستخلصة من دمج نموذج الارتفاعات Copernicus DEM مع المؤشرات الحرارية والمغناطيسية والطيفية ومعايرة التربة (${soil.labelAr}). يُنصح بالتحقق الميداني المباشر من نقاط الأولوية (A) باستخدام الأجهزة المقترحة أعلاه.
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.srcdoc = html;
  document.body.appendChild(iframe);

  iframe.onload = () => {
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(() => {
          iframe.remove();
        }, 1200);
      }
    }, 250);
  };
}
