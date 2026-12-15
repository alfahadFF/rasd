import { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  Loader2,
  LocateFixed,
  Mountain,
  Navigation,
  Ruler,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  buildMeasureClipboardText,
  computePointToPointGeodesic,
  formatDistanceAr,
  getMeasurePointTag,
  parseManualCoordInput,
  type DistanceMeasureMode,
  type LiveElevationProfileData,
  type MeasurePathSummary,
  type MeasurePoint,
} from '../utils/distanceMeasure';
import type { GeoCoordinates } from '../types/geo';

interface DistanceMeasurePanelProps {
  isActive: boolean;
  mode: DistanceMeasureMode;
  points: MeasurePoint[];
  hoverCoord: GeoCoordinates | null;
  summary: MeasurePathSummary;
  anchorCenter: GeoCoordinates;
  elevationProfile?: LiveElevationProfileData | null;
  elevationLoading?: boolean;
  elevationError?: string | null;
  docked?: boolean;
  onChangeMode: (mode: DistanceMeasureMode) => void;
  onUseCenterAsStart: () => void;
  onSwapPoints: () => void;
  onUndoPoint: () => void;
  onClearPoints: () => void;
  onCloseTool?: () => void;
  onToggleActive: () => void;
  onFocusPoint: (pt: GeoCoordinates) => void;
  onFitMeasuredPoints: () => void;
  onSetManualPair: (from: GeoCoordinates, to: GeoCoordinates) => void;
}

export function DistanceMeasurePanel({
  isActive,
  mode,
  points,
  hoverCoord,
  summary,
  anchorCenter,
  elevationProfile = null,
  elevationLoading = false,
  elevationError = null,
  docked = false,
  onChangeMode,
  onUseCenterAsStart,
  onSwapPoints,
  onUndoPoint,
  onClearPoints,
  onCloseTool,
  onToggleActive,
  onFocusPoint,
  onFitMeasuredPoints,
  onSetManualPair,
}: DistanceMeasurePanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [fromInput, setFromInput] = useState('');
  const [toInput, setToInput] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const livePreview =
    isActive &&
    hoverCoord &&
    points.length >= 1 &&
    (mode === 'multi_point' || points.length === 1)
      ? computePointToPointGeodesic(points[points.length - 1], hoverCoord)
      : null;

  const hasLockedMeasure = points.length >= 2;
  const primaryDistM = hasLockedMeasure
    ? summary.totalDistanceM
    : livePreview
      ? livePreview.distanceM
      : 0;
  const primaryDistFmt = formatDistanceAr(primaryDistM);

  const primaryBearingDeg = hasLockedMeasure
    ? summary.directBearingDeg
    : livePreview
      ? livePreview.bearingDeg
      : null;
  const primaryBackBearingDeg = hasLockedMeasure
    ? summary.directBackBearingDeg
    : livePreview
      ? livePreview.backBearingDeg
      : null;
  const primaryBearingAr = hasLockedMeasure
    ? summary.directBearingAr
    : livePreview
      ? livePreview.bearingAr
      : null;
  const primaryEastM = hasLockedMeasure
    ? summary.directEastM
    : livePreview
      ? livePreview.eastM
      : null;
  const primaryNorthM = hasLockedMeasure
    ? summary.directNorthM
    : livePreview
      ? livePreview.northM
      : null;

  const handleCopySummary = () => {
    const text = buildMeasureClipboardText(points, summary, elevationProfile);
    if (!text) return;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedSummary(true);
    window.setTimeout(() => setCopiedSummary(false), 1800);
  };

  const handleApplyManualPair = (e: React.FormEvent) => {
    e.preventDefault();
    const p1 = parseManualCoordInput(fromInput);
    const p2 = parseManualCoordInput(toInput);
    if (!p1 || !p2) {
      setManualError('أدخل إحداثيين صحيحين بصيغة: خط العرض، خط الطول (مثال: 32.2808, 35.8914)');
      return;
    }
    setManualError(null);
    onSetManualPair(p1, p2);
    setManualOpen(false);
  };

  const statusPrompt = !isActive
    ? hasLockedMeasure
      ? 'القياس محفوظ · اسحب أي نقطة على الخريطة للتعديل أو فعّل القياس'
      : 'اضغط «تفعيل» ثم انقر على الخريطة لقياس البُعد والميل'
    : points.length === 0
      ? 'انقر على الخريطة لتحديد النقطة الأولى (أ)'
      : points.length === 1
        ? 'انقر لتحديد النقطة الثانية (ب) لحساب البُعد وفرق الارتفاع وزاوية الميل'
        : mode === 'two_point'
          ? 'تم القياس بين (أ) و (ب) · اسحب أي نقطة للتحديث الفوري أو انقر لقياس جديد'
          : `مسار من ${points.length} نقاط · انقر لإضافة (${getMeasurePointTag(points.length)}) أو اسحب للتعديل`;

  // Compact SVG topographic elevation cross-section between Point A and Point B
  const renderElevationSvg = () => {
    if (!elevationProfile || elevationProfile.profile.length < 2 || !hasLockedMeasure) return null;
    const pts = elevationProfile.profile;
    const w = 296;
    const h = 76;
    const padL = 32;
    const padR = 8;
    const padT = 10;
    const padB = 16;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const minE = elevationProfile.minElevationM;
    const maxE = elevationProfile.maxElevationM;
    const padE = Math.max(1.5, (maxE - minE) * 0.14);
    const yMin = minE - padE;
    const yMax = maxE + padE;
    const spanE = Math.max(2, yMax - yMin);
    const maxD = Math.max(1, pts[pts.length - 1].distanceFromStartM);

    const coords = pts.map((p) => {
      const x = padL + (p.distanceFromStartM / maxD) * plotW;
      const y = padT + plotH - ((p.elevationM - yMin) / spanE) * plotH;
      return { x, y };
    });

    const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const areaPath = [
      `M ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)}`,
      ...coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`),
      `L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)}`,
      'Z',
    ].join(' ');

    const startPt = coords[0];
    const endPt = coords[coords.length - 1];

    return (
      <div className="bg-[#06090F] border border-[#182233] rounded p-2 space-y-1.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-300 font-semibold">المقطع الطبوغرافي بين النقطتين (DEM 30m)</span>
          <span className="font-mono text-slate-400 tabular-nums" dir="ltr">
            +{elevationProfile.totalAscentM}m / -{elevationProfile.totalDescentM}m
          </span>
        </div>
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[74px] bg-[#04070C] rounded border border-[#141D2B]">
          {[Math.round(minE), Math.round((minE + maxE) / 2), Math.round(maxE)].map((val, i) => {
            const y = padT + plotH - ((val - yMin) / spanE) * plotH;
            return (
              <g key={`${val}-${i}`}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#172030" strokeWidth="0.7" />
                <text x={padL - 3} y={y + 2.5} textAnchor="end" fill="#64748B" fontSize="7.5" fontFamily="monospace">
                  {val}م
                </text>
              </g>
            );
          })}
          {/* Straight sightline connecting Point A elevation directly to Point B elevation */}
          <line
            x1={startPt.x}
            y1={startPt.y}
            x2={endPt.x}
            y2={endPt.y}
            stroke="#F59E0B"
            strokeWidth="1"
            strokeDasharray="3 2.5"
            opacity="0.7"
          />
          <path d={areaPath} fill="#06B6D4" opacity="0.16" />
          <polyline fill="none" stroke="#22D3EE" strokeWidth="1.7" points={linePoints} />
          <circle cx={startPt.x} cy={startPt.y} r="2.8" fill="#22D3EE" stroke="#080C12" strokeWidth="1" />
          <circle cx={endPt.x} cy={endPt.y} r="2.8" fill="#F59E0B" stroke="#080C12" strokeWidth="1" />
          <text x={padL} y={h - 4} textAnchor="start" fill="#67E8F9" fontSize="7.5" fontFamily="sans-serif">
            ({getMeasurePointTag(0)}) {summary.startElevM ?? minE}م
          </text>
          <text x={w - padR} y={h - 4} textAnchor="end" fill="#FDE68A" fontSize="7.5" fontFamily="sans-serif">
            ({getMeasurePointTag(points.length - 1)}) {summary.endElevM ?? maxE}م
          </text>
        </svg>
        <div className="flex items-center justify-between text-[9.5px] text-slate-400">
          <span>أقصى ميل محلي على المسار:</span>
          <span className="font-mono text-amber-300 tabular-nums" dir="ltr">
            {elevationProfile.maxLocalSlopeDeg}°
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      dir="rtl"
      className={`${
        docked ? 'w-full' : 'w-[344px] max-w-[calc(100vw-24px)]'
      } bg-[#0A0F17]/96 border rounded-md text-xs overflow-hidden transition-colors ${
        isActive ? 'border-cyan-500/65' : 'border-[#24344B]'
      }`}
    >
      {/* Panel Header */}
      <div className="px-3 py-2 bg-[#0F1622] border-b border-[#1E2A3C] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-1.5 font-semibold text-slate-100 hover:text-cyan-300 transition-colors min-w-0"
        >
          <Ruler className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="truncate">قياس المسافة والانحدار الطبوغرافي</span>
          {!docked &&
            (collapsed ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ))}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleActive}
            className={`px-2 py-0.5 text-[10.5px] font-semibold rounded border transition-colors whitespace-nowrap shrink-0 ${
              isActive
                ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                : 'bg-[#141E2E] border-[#26364F] text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200'
            }`}
          >
            {isActive ? 'نشط على الخريطة' : 'تفعيل القياس'}
          </button>
          {!docked && onCloseTool && (
            <button
              type="button"
              onClick={onCloseTool}
              title="إغلاق أداة القياس ومسح الخط"
              className="p-1 text-slate-400 hover:text-rose-300 transition-colors rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {(!collapsed || docked) && (
        <div className="p-3 space-y-2.5">
          {/* Mode Switcher: Point-to-Point vs Multi-Point Path */}
          <div className="grid grid-cols-2 gap-1 bg-[#080C12] border border-[#1E2A3C] rounded p-0.5">
            <button
              type="button"
              onClick={() => onChangeMode('two_point')}
              className={`py-1.5 px-2 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                mode === 'two_point'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              نقطة ← نقطة (أ — ب)
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('multi_point')}
              className={`py-1.5 px-2 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                mode === 'multi_point'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              مسار متعدد النقاط
            </button>
          </div>

          {/* Primary Scientific Numeric Distance & Azimuth Readout */}
          <div className="bg-[#080C12] border border-[#1E2A3C] rounded px-3 py-2.5 space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-[10.5px] text-slate-400">
                  {hasLockedMeasure
                    ? points.length === 2
                      ? 'المسافة الأفقية بين (أ) و (ب)'
                      : `طول المسار الكلي (${points.length - 1} مقاطع)`
                    : livePreview
                      ? 'المسافة الحية حتى المؤشر'
                      : 'المسافة المقاسة'}
                </div>
                <div className="flex items-baseline gap-1.5" dir="ltr">
                  <span className="text-2xl font-mono font-bold text-cyan-300 tabular-nums leading-none">
                    {primaryDistFmt.value}
                  </span>
                  <span className="text-xs font-mono text-slate-400">{primaryDistFmt.unit}</span>
                  {primaryDistM >= 1000 && (
                    <span className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                      ({Math.round(primaryDistM).toLocaleString('en-US')} م)
                    </span>
                  )}
                  {primaryDistM > 0 && primaryDistM < 10 && (
                    <span className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                      ({Math.round(primaryDistM * 100)} سم)
                    </span>
                  )}
                </div>
              </div>

              {primaryBearingDeg !== null && primaryBearingAr && (
                <div className="text-left shrink-0">
                  <div className="text-[10px] text-slate-400">السمت (الاتجاه)</div>
                  <div className="font-mono text-sm font-semibold text-amber-300 tabular-nums" dir="ltr">
                    {primaryBearingDeg.toFixed(1)}°
                  </div>
                  <div className="text-[10px] text-slate-300">{primaryBearingAr}</div>
                </div>
              )}
            </div>

            {/* Instant Elevation Difference (ΔZ) & Topographic Slope Angle (° / %) */}
            {hasLockedMeasure && (
              <div className="pt-2 border-t border-[#182233] space-y-2">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-200">
                    <Mountain className="w-3 h-3 text-amber-400" />
                    <span>فرق الارتفاع وزاوية الميل الطبوغرافي</span>
                  </span>
                  {elevationLoading && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-cyan-300">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>جلب DEM...</span>
                    </span>
                  )}
                </div>

                {summary.netDeltaElevM !== null && summary.directSlopeAngleDeg !== null ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-[#0C1320] border border-[#1C2A3E] rounded px-2.5 py-2">
                        <div className="text-[10px] text-slate-400">فرق الارتفاع (ΔZ)</div>
                        <div className="flex items-baseline gap-1 mt-0.5" dir="ltr">
                          <span
                            className={`text-lg font-mono font-bold tabular-nums leading-none ${
                              summary.netDeltaElevM > 0
                                ? 'text-amber-300'
                                : summary.netDeltaElevM < 0
                                  ? 'text-sky-300'
                                  : 'text-slate-200'
                            }`}
                          >
                            {summary.netDeltaElevM >= 0 ? '+' : ''}
                            {summary.netDeltaElevM.toFixed(1)}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">م</span>
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {summary.netDeltaElevM > 0.2
                            ? 'صعود من (أ) إلى (ب)'
                            : summary.netDeltaElevM < -0.2
                              ? 'هبوط من (أ) إلى (ب)'
                              : 'نفس المستوى الطبوغرافي'}
                        </div>
                      </div>

                      <div className="bg-[#0C1320] border border-[#1C2A3E] rounded px-2.5 py-2">
                        <div className="text-[10px] text-slate-400">زاوية الميل الطبوغرافي</div>
                        <div className="flex items-baseline gap-1.5 mt-0.5" dir="ltr">
                          <span className="text-lg font-mono font-bold text-emerald-300 tabular-nums leading-none">
                            {summary.directSlopeAngleDeg.toFixed(1)}°
                          </span>
                          <span className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                            ({summary.directGradePct}%)
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-300 mt-0.5 truncate">
                          {summary.directSlopeClassAr}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-[10px] bg-[#06090F] border border-[#151F2E] rounded px-2 py-1.5">
                      <div>
                        <div className="text-slate-500">منسوب ({getMeasurePointTag(0)})</div>
                        <div className="font-mono text-slate-200 tabular-nums" dir="ltr">
                          {summary.startElevM !== null ? `${summary.startElevM} م` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">
                          منسوب ({getMeasurePointTag(points.length - 1)})
                        </div>
                        <div className="font-mono text-slate-200 tabular-nums" dir="ltr">
                          {summary.endElevM !== null ? `${summary.endElevM} م` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">مسافة مائلة 3D</div>
                        <div className="font-mono text-cyan-300 tabular-nums">
                          {summary.totalSlopeDistanceM !== null
                            ? formatDistanceAr(summary.totalSlopeDistanceM).compact
                            : '—'}
                        </div>
                      </div>
                    </div>

                    {renderElevationSvg()}
                  </>
                ) : elevationLoading ? (
                  <div className="text-[10.5px] text-slate-400 py-1">
                    جارٍ استعلام الارتفاعات الطبوغرافية الدقيقة (Copernicus 30m DEM)...
                  </div>
                ) : elevationError ? (
                  <div className="text-[10.5px] text-rose-300 py-1">{elevationError}</div>
                ) : null}
              </div>
            )}

            {/* Secondary Geodesic Breakdown: ΔE, ΔN, Back Azimuth */}
            {(hasLockedMeasure || livePreview) &&
              primaryEastM !== null &&
              primaryNorthM !== null &&
              primaryBackBearingDeg !== null && (
                <div className="pt-2 border-t border-[#182233] grid grid-cols-3 gap-2 text-[10.5px]">
                  <div>
                    <div className="text-slate-500">شرق / غرب ΔE</div>
                    <div className="font-mono text-slate-200 tabular-nums" dir="ltr">
                      {primaryEastM >= 0 ? '+' : ''}
                      {primaryEastM} م
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">شمال / جنوب ΔN</div>
                    <div className="font-mono text-slate-200 tabular-nums" dir="ltr">
                      {primaryNorthM >= 0 ? '+' : ''}
                      {primaryNorthM} م
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">السمت العكسي</div>
                    <div className="font-mono text-slate-200 tabular-nums" dir="ltr">
                      {primaryBackBearingDeg.toFixed(1)}°
                    </div>
                  </div>
                </div>
              )}

            {/* Multi-Point Direct Straight-Line Distance (First -> Last) */}
            {hasLockedMeasure && points.length >= 3 && (
              <div className="pt-1.5 border-t border-[#182233] flex items-center justify-between text-[10.5px]">
                <span className="text-slate-400">
                  البُعد المباشر ({getMeasurePointTag(0)} ← {getMeasurePointTag(points.length - 1)}):
                </span>
                <span className="font-mono font-semibold text-sky-300 tabular-nums">
                  {formatDistanceAr(summary.directDistanceM).compact}
                </span>
              </div>
            )}
          </div>

          {/* Step Instruction Text */}
          <div className="text-[11px] text-slate-300 leading-snug">{statusPrompt}</div>

          {/* Quick Action Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onUseCenterAsStart}
              title="ضبط النقطة الأولى (أ) عند مركز الإحداثيات الحالي"
              className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium bg-[#141E2E] hover:bg-[#1C2A40] text-amber-300 border border-amber-500/40 rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Crosshair className="w-3 h-3" />
              <span>ابدأ من المركز</span>
            </button>

            {points.length >= 2 && (
              <button
                type="button"
                onClick={onSwapPoints}
                title="عكس اتجاه القياس لمعرفة السمت والميل العكسي"
                className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight className="w-3 h-3 text-cyan-400" />
                <span>عكس الاتجاه</span>
              </button>
            )}

            {points.length >= 2 && (
              <button
                type="button"
                onClick={onFitMeasuredPoints}
                title="توسيط الخريطة على نقاط القياس"
                className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap shrink-0"
              >
                <LocateFixed className="w-3 h-3 text-cyan-400" />
                <span>احتواء</span>
              </button>
            )}

            {points.length >= 1 && (
              <button
                type="button"
                onClick={onUndoPoint}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium bg-[#141E2E] hover:bg-[#1C2A40] text-slate-200 border border-[#26364F] rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Undo2 className="w-3 h-3" />
                <span>تراجع</span>
              </button>
            )}

            {points.length >= 1 && (
              <button
                type="button"
                onClick={onClearPoints}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-500/40 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                <span>مسح</span>
              </button>
            )}

            {hasLockedMeasure && (
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium bg-[#141E2E] hover:bg-[#1C2A40] text-cyan-300 border border-cyan-500/40 rounded transition-colors whitespace-nowrap shrink-0"
              >
                {copiedSummary ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>نسخ القياس</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Placed Points Coordinate & Elevation List */}
          {points.length > 0 && (
            <div className="border-t border-[#1E2A3C] pt-2 space-y-1 max-h-36 overflow-y-auto">
              {points.map((pt, idx) => {
                const segFromPrev = idx > 0 ? summary.segments[idx - 1] : null;
                const ptElev =
                  idx === 0
                    ? summary.startElevM
                    : segFromPrev?.toElevM ?? elevationProfile?.vertexElevationsM?.[idx] ?? null;
                return (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => onFocusPoint(pt)}
                    className="w-full text-right bg-[#080C12] hover:bg-[#111927] border border-[#1E2A3C] hover:border-cyan-500/50 rounded px-2 py-1.5 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-cyan-500/20 border border-cyan-400/70 text-cyan-200 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                        {getMeasurePointTag(idx)}
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono text-[10.5px] text-slate-200 tabular-nums truncate" dir="ltr">
                          {pt.lat.toFixed(6)}, {pt.lng.toFixed(6)}
                        </div>
                        {ptElev !== null && (
                          <div className="font-mono text-[9.5px] text-slate-400 tabular-nums">
                            المنسوب: {ptElev} م
                            {segFromPrev?.slopeAngleDeg !== null && segFromPrev?.slopeAngleDeg !== undefined
                              ? ` · ميل ${segFromPrev.slopeAngleDeg}°`
                              : ''}
                          </div>
                        )}
                      </div>
                    </div>
                    {segFromPrev ? (
                      <span className="font-mono text-[10px] text-cyan-300 tabular-nums whitespace-nowrap shrink-0">
                        +{formatDistanceAr(segFromPrev.distanceM).compact}
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-500 whitespace-nowrap shrink-0">
                        البداية
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Optional Manual Coordinate Entry for Point A & Point B */}
          <div className="border-t border-[#1E2A3C] pt-2">
            <button
              type="button"
              onClick={() => {
                setManualOpen((v) => {
                  const next = !v;
                  if (next) {
                    setFromInput(
                      points[0]
                        ? `${points[0].lat.toFixed(6)}, ${points[0].lng.toFixed(6)}`
                        : `${anchorCenter.lat.toFixed(6)}, ${anchorCenter.lng.toFixed(6)}`
                    );
                    setToInput(
                      points[1]
                        ? `${points[1].lat.toFixed(6)}, ${points[1].lng.toFixed(6)}`
                        : ''
                    );
                    setManualError(null);
                  }
                  return next;
                });
              }}
              className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-cyan-300 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Navigation className="w-3 h-3 text-cyan-400" />
                <span>قياس يدوي بإدخال إحداثيات نقطتين</span>
              </span>
              {manualOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {manualOpen && (
              <form onSubmit={handleApplyManualPair} className="mt-2 space-y-1.5">
                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-400">إحداثيات النقطة (أ)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={fromInput}
                    onChange={(e) => setFromInput(e.target.value)}
                    placeholder="32.280800, 35.891400"
                    className="w-full bg-[#080C12] border border-[#223044] focus:border-cyan-500 rounded px-2 py-1 text-[11px] font-mono text-slate-100 focus:outline-none tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[10px] text-slate-400">إحداثيات النقطة (ب)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={toInput}
                    onChange={(e) => setToInput(e.target.value)}
                    placeholder="32.281500, 35.892200"
                    className="w-full bg-[#080C12] border border-[#223044] focus:border-cyan-500 rounded px-2 py-1 text-[11px] font-mono text-slate-100 focus:outline-none tabular-nums"
                  />
                </div>
                {manualError && <div className="text-[10px] text-rose-400">{manualError}</div>}
                <button
                  type="submit"
                  className="w-full py-1.5 px-2.5 text-[11px] font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded transition-colors"
                >
                  حساب البُعد والميل ورسم المسار
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
