import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Loader2,
  Magnet,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import type {
  MagneticAnomalyData,
  MagneticAnomalyGridCell,
  MagneticAnomalyMode,
  MagneticOreCandidate,
} from '../types/geo';

interface MagneticAnomalyPanelProps {
  data: MagneticAnomalyData | null;
  loading: boolean;
  error: string | null;
  mode: MagneticAnomalyMode;
  opacity: number;
  collapsed: boolean;
  hoverSample?: MagneticAnomalyGridCell | null;
  onChangeMode: (m: MagneticAnomalyMode) => void;
  onChangeOpacity: (v: number) => void;
  onToggleCollapsed: () => void;
  onRefresh: () => void;
  onFocusCandidate: (cand: MagneticOreCandidate) => void;
  onProjectCandidate?: (cand: MagneticOreCandidate) => void;
  docked?: boolean;
}

const MODE_LABELS: Array<{ id: MagneticAnomalyMode; short: string; desc: string }> = [
  { id: 'rtp', short: 'RTP للقطب', desc: 'يُمركز الشذوذ مباشرةً فوق جسم الخام الحديدي' },
  { id: 'tmi', short: 'كلي TMI', desc: 'المجال الكلي ثنائي القطب (قمة موجبة + قاع سالب)' },
  { id: 'analytic_signal', short: 'تحليلي |AS|', desc: 'قمة موجبة مستقلة عن ميل المجال والبازلت' },
  { id: 'vertical_gradient', short: 'تدرج 1VD', desc: 'يعزل الأجسام والفلزات الضحلة عن العمق' },
];

export function MagneticAnomalyPanel({
  data,
  loading,
  error,
  mode,
  opacity,
  collapsed,
  hoverSample = null,
  onChangeMode,
  onChangeOpacity,
  onToggleCollapsed,
  onRefresh,
  onFocusCandidate,
  onProjectCandidate,
  docked = false,
}: MagneticAnomalyPanelProps) {
  const renderEwProfileSvg = () => {
    if (!data || data.ewProfile.length < 3) return null;
    const pts = data.ewProfile;
    const w = 310;
    const h = 84;
    const padL = 32;
    const padR = 8;
    const padT = 10;
    const padB = 16;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const allVals = pts.flatMap((p) => [p.tmiNt, p.rtpNt, 0]);
    const minV = Math.floor(Math.min(...allVals) - 10);
    const maxV = Math.ceil(Math.max(...allVals) + 10);
    const span = Math.max(20, maxV - minV);
    const zeroY = padT + plotH - ((0 - minV) / span) * plotH;

    const toPolyline = (pick: (p: (typeof pts)[number]) => number) =>
      pts
        .map((p, idx) => {
          const x = padL + (idx / Math.max(1, pts.length - 1)) * plotW;
          const y = padT + plotH - ((pick(p) - minV) / span) * plotH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return (
      <div className="bg-[#080C12] border border-[#1A2434] rounded p-2 space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-300 font-semibold">المقطع المغناطيسي شرق–غرب (nT)</span>
          <div className="flex items-center gap-2 text-[9.5px]">
            <span className="text-fuchsia-300">RTP للقطب</span>
            <span className="text-sky-300">TMI ثنائي القطب</span>
          </div>
        </div>
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-20 bg-[#06090F] rounded border border-[#151F2E]">
          {[minV, 0, maxV].map((val) => {
            const y = padT + plotH - ((val - minV) / span) * plotH;
            return (
              <g key={val}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke={val === 0 ? '#334155' : '#182233'}
                  strokeWidth={val === 0 ? '1' : '0.7'}
                  strokeDasharray={val === 0 ? '3 2' : undefined}
                />
                <text x={padL - 3} y={y + 3} textAnchor="end" fill="#64748B" fontSize="7.5" fontFamily="monospace">
                  {val}
                </text>
              </g>
            );
          })}
          <line x1={padL} y1={zeroY} x2={w - padR} y2={zeroY} stroke="#334155" strokeWidth="0.8" />
          <polyline
            fill="none"
            stroke="#38BDF8"
            strokeWidth="1.35"
            strokeDasharray="3 2"
            points={toPolyline((p) => p.tmiNt)}
          />
          <polyline
            fill="none"
            stroke="#E879F9"
            strokeWidth="1.9"
            points={toPolyline((p) => p.rtpNt)}
          />
          <text x={padL} y={h - 4} textAnchor="start" fill="#64748B" fontSize="7.5" fontFamily="monospace">
            {pts[0]?.label}
          </text>
          <text x={padL + plotW / 2} y={h - 4} textAnchor="middle" fill="#64748B" fontSize="7.5" fontFamily="monospace">
            0م
          </text>
          <text x={w - padR} y={h - 4} textAnchor="end" fill="#64748B" fontSize="7.5" fontFamily="monospace">
            {pts[pts.length - 1]?.label}
          </text>
        </svg>
      </div>
    );
  };

  const activeModeInfo = MODE_LABELS.find((m) => m.id === mode) ?? MODE_LABELS[0];

  return (
    <div
      dir="rtl"
      className={`${
        docked
          ? 'w-full bg-[#0B111B] border border-fuchsia-500/40 rounded-md'
          : 'bg-[#0B111B]/95 border border-fuchsia-500/45 rounded-md shadow-xl w-[335px] sm:w-[365px] max-w-[calc(100vw-24px)]'
      } overflow-hidden text-xs`}
    >
      {/* Header Bar */}
      <div className="px-3 py-2 bg-[#0F1724] border-b border-[#1E2A3C] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Magnet className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
          <span className="font-bold text-slate-100 truncate text-[11.5px]">
            طبقة الشذوذ المغناطيسي الأرضي (nT)
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title="إعادة حساب الشذوذ المغناطيسي"
            className="p-1 text-slate-400 hover:text-fuchsia-300 disabled:opacity-40 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-fuchsia-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onToggleCollapsed}
            title={collapsed ? 'توسيع اللوحة' : 'طي اللوحة'}
            className="p-1 text-slate-400 hover:text-slate-100 transition-colors"
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-3 space-y-2.5 max-h-[68vh] overflow-y-auto">
          {/* 4-Mode Magnetic Filter Switcher */}
          <div className="grid grid-cols-4 gap-1">
            {MODE_LABELS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeMode(m.id)}
                className={`px-1.5 py-1.5 text-[10.5px] font-semibold rounded border transition-colors whitespace-nowrap truncate ${
                  mode === m.id
                    ? 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200'
                    : 'bg-[#080C12] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.short}
              </button>
            ))}
          </div>
          <div className="text-[10.5px] text-slate-400 leading-snug">{activeModeInfo.desc}</div>

          {/* Opacity Slider */}
          <div className="flex items-center justify-between gap-2 text-[10.5px] bg-[#080C12] border border-[#1A2434] rounded px-2.5 py-1.5">
            <span className="text-slate-400 whitespace-nowrap">شفافية الطبقة</span>
            <input
              type="range"
              min={0.2}
              max={0.95}
              step={0.05}
              value={opacity}
              onChange={(e) => onChangeOpacity(Number(e.target.value))}
              className="flex-1 accent-fuchsia-400 cursor-pointer"
            />
            <span className="font-mono text-fuchsia-300 tabular-nums w-9 text-left" dir="ltr">
              {Math.round(opacity * 100)}%
            </span>
          </div>

          {/* Colorbar Scale */}
          <div className="space-y-1">
            <div
              className="h-2 w-full rounded-sm border border-[#1E2A3C]"
              style={{
                background:
                  mode === 'analytic_signal'
                    ? 'linear-gradient(90deg, #0f172a 0%, #4f46e5 30%, #a855f7 58%, #ec4899 80%, #fef08a 100%)'
                    : 'linear-gradient(90deg, #1d4ed8 0%, #0ea5e9 25%, #0f766e 50%, #f59e0b 72%, #e11d48 88%, #f472b6 100%)',
              }}
            />
            <div
              className="flex items-center justify-between text-[9.5px] font-mono text-slate-400 tabular-nums"
              dir="ltr"
            >
              {mode === 'analytic_signal' ? (
                <>
                  <span>0 nT/m</span>
                  <span>حافة خام</span>
                  <span>+{data?.summary.peakAnalyticSignalNtM ?? 15} nT/m</span>
                </>
              ) : (
                <>
                  <span>{data?.summary.minTmiNt ?? -60} nT (سالب)</span>
                  <span>0 nT</span>
                  <span>+{data?.summary.peakRtpNt ?? 140} nT (تركيز حديد)</span>
                </>
              )}
            </div>
          </div>

          {loading && !data ? (
            <div className="py-6 flex flex-col items-center justify-center gap-2 text-slate-300">
              <Loader2 className="w-5 h-5 animate-spin text-fuchsia-400" />
              <span className="text-[11px]">جارٍ حساب الشذوذ المغناطيسي IGRF-13 و RTP...</span>
            </div>
          ) : error ? (
            <div className="p-2.5 bg-rose-950/50 border border-rose-500/40 rounded text-[11px] text-rose-200">
              {error}
            </div>
          ) : data ? (
            <>
              {/* Live Mouse-Hover Magnetic Cursor Probe */}
              {hoverSample && (
                <div className="bg-[#0A1320] border border-fuchsia-500/40 rounded p-2 space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="flex items-center gap-1 text-fuchsia-300 font-semibold">
                      <Crosshair className="w-3 h-3" />
                      <span>قراءة المؤشر الفورية</span>
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums" dir="ltr">
                      {hoverSample.lat.toFixed(5)}°, {hoverSample.lng.toFixed(5)}°
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 text-[10px] font-mono tabular-nums" dir="ltr">
                    <div className="bg-[#080C12] rounded px-1.5 py-1">
                      <div className="text-[9px] text-slate-500">RTP</div>
                      <div className="text-fuchsia-300 font-bold">
                        {hoverSample.rtpAnomalyNt >= 0 ? '+' : ''}
                        {hoverSample.rtpAnomalyNt}
                      </div>
                    </div>
                    <div className="bg-[#080C12] rounded px-1.5 py-1">
                      <div className="text-[9px] text-slate-500">|AS|</div>
                      <div className="text-amber-300 font-bold">{hoverSample.analyticSignalNtM}</div>
                    </div>
                    <div className="bg-[#080C12] rounded px-1.5 py-1">
                      <div className="text-[9px] text-slate-500">κ SI</div>
                      <div className="text-sky-300 font-bold">{hoverSample.susceptibilitySi1e3}</div>
                    </div>
                    <div className="bg-[#080C12] rounded px-1.5 py-1">
                      <div className="text-[9px] text-slate-500">Euler z</div>
                      <div className="text-emerald-300 font-bold">{hoverSample.eulerDepthM}m</div>
                    </div>
                  </div>
                </div>
              )}

              {/* IGRF-13 Regional Geomagnetic Baseline Metrics */}
              <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono tabular-nums" dir="ltr">
                <div className="bg-[#080C12] border border-[#1A2434] rounded p-1.5">
                  <div className="text-[9.5px] text-slate-500 font-sans">المجال المرجعي F₀</div>
                  <div className="text-slate-100 font-bold">
                    {data.geomagneticBaseline.ambientFieldNt.toLocaleString('en-US')} nT
                  </div>
                </div>
                <div className="bg-[#080C12] border border-[#1A2434] rounded p-1.5">
                  <div className="text-[9.5px] text-slate-500 font-sans">الميل / الانحراف</div>
                  <div className="text-sky-300 font-bold">
                    I:{data.geomagneticBaseline.inclinationDeg}° D:{data.geomagneticBaseline.declinationDeg}°
                  </div>
                </div>
                <div className="bg-[#080C12] border border-[#1A2434] rounded p-1.5">
                  <div className="text-[9.5px] text-slate-500 font-sans">ذروة RTP</div>
                  <div className="text-fuchsia-300 font-bold">+{data.summary.peakRtpNt} nT</div>
                </div>
              </div>

              {/* Compact E-W Magnetic Dipole Profile */}
              {renderEwProfileSvg()}

              {/* Ranked Subsurface Ferrous / Ore Candidates */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-200">
                    بؤر تراكيز الخامات الحديدية ({data.oreCandidates.length})
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                    κ̄ {data.summary.meanSusceptibilitySi1e3}×10⁻³ SI
                  </span>
                </div>

                {data.oreCandidates.map((cand, idx) => (
                  <div
                    key={cand.id}
                    className="bg-[#080C12] border border-[#1E2A3C] hover:border-fuchsia-500/50 rounded p-2 space-y-1.5 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onFocusCandidate(cand)}
                        className="text-right min-w-0 flex-1 hover:text-fuchsia-300 transition-colors"
                      >
                        <div className="text-[11px] font-bold text-slate-100 truncate">
                          {idx + 1}. {cand.label}
                        </div>
                        <div className="text-[10px] text-fuchsia-300/90">{cand.oreClassAr}</div>
                      </button>
                      <span className="font-mono text-[11px] font-bold text-amber-300 tabular-nums shrink-0">
                        {cand.ferrousLikelihoodPct}%
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono text-slate-400 tabular-nums" dir="ltr">
                      <span>RTP +{cand.rtpPeakNt} nT</span>
                      <span>|AS| {cand.analyticSignalNtM} nT/m</span>
                      <span>Euler ~{cand.eulerDepthM}m</span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#151F2E]">
                      <button
                        type="button"
                        onClick={() => onFocusCandidate(cand)}
                        className="text-[10.5px] text-sky-400 hover:text-sky-300 underline"
                      >
                        تركيز على الخريطة
                      </button>
                      {onProjectCandidate && (
                        <button
                          type="button"
                          onClick={() => onProjectCandidate(cand)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-semibold bg-[#162032] hover:bg-fuchsia-500 hover:text-slate-950 text-fuchsia-200 border border-fuchsia-500/40 rounded transition-colors"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>إسقاط 2D</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
