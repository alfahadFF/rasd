import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Flame,
  Loader2,
  MapPin,
  Moon,
  RefreshCw,
  Satellite,
  Sun,
} from 'lucide-react';
import type {
  ThermalAnomalyGridCell,
  ThermalAnomalyPhase,
  ThermalInfraredAnomalyData,
  ThermalVoidCavityCandidate,
} from '../types/geo';

interface ThermalAnomalyPanelProps {
  data: ThermalInfraredAnomalyData | null;
  loading: boolean;
  error: string | null;
  phase: ThermalAnomalyPhase;
  opacity: number;
  useModisBackdrop: boolean;
  collapsed: boolean;
  hoverSample?: ThermalAnomalyGridCell | null;
  onChangePhase: (p: ThermalAnomalyPhase) => void;
  onChangeOpacity: (v: number) => void;
  onToggleModisBackdrop: () => void;
  onToggleCollapsed: () => void;
  onRefresh: () => void;
  onFocusCandidate: (cand: ThermalVoidCavityCandidate) => void;
  onProjectCandidate?: (cand: ThermalVoidCavityCandidate) => void;
  docked?: boolean;
}

export function ThermalAnomalyPanel({
  data,
  loading,
  error,
  phase,
  opacity,
  useModisBackdrop,
  collapsed,
  hoverSample = null,
  onChangePhase,
  onChangeOpacity,
  onToggleModisBackdrop,
  onToggleCollapsed,
  onRefresh,
  onFocusCandidate,
  onProjectCandidate,
  docked = false,
}: ThermalAnomalyPanelProps) {
  // Build compact 24h diurnal SVG curve paths (0cm surface vs 54cm deep soil)
  const renderDiurnalChart = () => {
    if (!data || data.hourlyProfile.length < 6) return null;
    const profile = data.hourlyProfile;
    const w = 310;
    const h = 84;
    const padL = 26;
    const padR = 8;
    const padT = 10;
    const padB = 16;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const allVals = profile.flatMap((s) => [s.surfaceTempC, s.deep54cmTempC]);
    const minT = Math.floor(Math.min(...allVals) - 1);
    const maxT = Math.ceil(Math.max(...allVals) + 1);
    const span = Math.max(2, maxT - minT);

    const toPts = (pick: (s: (typeof profile)[number]) => number) =>
      profile
        .map((s, idx) => {
          const x = padL + (idx / Math.max(1, profile.length - 1)) * plotW;
          const y = padT + plotH - ((pick(s) - minT) / span) * plotH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return (
      <div className="bg-[#080C12] border border-[#1A2434] rounded p-2 space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-300 font-semibold">الموجة الحرارية اليومية 24س (السطح مقابل 54 سم)</span>
          <div className="flex items-center gap-2 text-[9.5px]">
            <span className="text-amber-300">سطح 0سم</span>
            <span className="text-sky-300">عميق 54سم</span>
          </div>
        </div>
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-20 bg-[#06090F] rounded border border-[#151F2E]">
          {/* Pre-dawn & afternoon optimal window shading */}
          <rect
            x={padL + (3 / 23) * plotW}
            y={padT}
            width={(2.5 / 23) * plotW}
            height={plotH}
            fill="#0EA5E9"
            opacity="0.14"
          />
          <rect
            x={padL + (13 / 23) * plotW}
            y={padT}
            width={(2.5 / 23) * plotW}
            height={plotH}
            fill="#F59E0B"
            opacity="0.14"
          />
          {[minT, Math.round((minT + maxT) / 2), maxT].map((val) => {
            const y = padT + plotH - ((val - minT) / span) * plotH;
            return (
              <g key={val}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#182233" strokeWidth="0.8" />
                <text x={padL - 3} y={y + 3} textAnchor="end" fill="#64748B" fontSize="8" fontFamily="monospace">
                  {val}°
                </text>
              </g>
            );
          })}
          <polyline
            fill="none"
            stroke="#38BDF8"
            strokeWidth="1.3"
            strokeDasharray="3 2"
            points={toPts((s) => s.deep54cmTempC)}
          />
          <polyline
            fill="none"
            stroke="#F59E0B"
            strokeWidth="1.8"
            points={toPts((s) => s.surfaceTempC)}
          />
          {['00', '06', '12', '18', '23'].map((hr) => {
            const idx = Number(hr);
            const x = padL + (idx / 23) * plotW;
            return (
              <text key={hr} x={x} y={h - 4} textAnchor="middle" fill="#64748B" fontSize="7.5" fontFamily="monospace">
                {hr}:00
              </text>
            );
          })}
        </svg>
      </div>
    );
  };

  return (
    <div
      dir="rtl"
      className={`${
        docked
          ? 'w-full bg-[#0B111B] border border-orange-500/40 rounded-md'
          : 'bg-[#0B111B]/95 border border-orange-500/45 rounded-md shadow-xl w-[335px] sm:w-[365px] max-w-[calc(100vw-24px)]'
      } overflow-hidden text-xs`}
    >
      {/* Header Bar */}
      <div className="px-3 py-2 bg-[#0F1724] border-b border-[#1E2A3C] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" />
          <span className="font-bold text-slate-100 truncate text-[11.5px]">
            طبقة الشذوذ الحراري الأرضي (TIR)
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title="تحديث قياس الشذوذ الحراري"
            className="p-1 rounded bg-[#080C12] border border-[#223044] text-slate-300 hover:text-amber-300 transition-colors"
          >
            {loading ? <Loader2 className="w-3 h-3 animate-spin text-amber-400" /> : <RefreshCw className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="p-1 rounded bg-[#080C12] border border-[#223044] text-slate-300 hover:text-white transition-colors"
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Mode Switcher (Always Accessible Even When Collapsed) */}
      <div className="px-2.5 py-2 border-b border-[#1A2434] bg-[#080C12] space-y-2">
        <div className="grid grid-cols-3 gap-1 text-[10px]">
          <button
            type="button"
            onClick={() => onChangePhase('diurnal_inversion')}
            className={`px-1.5 py-1.5 rounded border font-semibold transition-colors ${
              phase === 'diurnal_inversion'
                ? 'bg-orange-500/20 border-orange-400 text-orange-200'
                : 'bg-[#0C121C] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
            }`}
          >
            انقلاب نهاري-ليلي
          </button>
          <button
            type="button"
            onClick={() => onChangePhase('day_peak')}
            className={`px-1.5 py-1.5 rounded border font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
              phase === 'day_peak'
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-[#0C121C] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sun className="w-3 h-3" />
            <span>ذروة نهارية</span>
          </button>
          <button
            type="button"
            onClick={() => onChangePhase('pre_dawn')}
            className={`px-1.5 py-1.5 rounded border font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
              phase === 'pre_dawn'
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#0C121C] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Moon className="w-3 h-3" />
            <span>ما قبل الفجر</span>
          </button>
        </div>

        {/* Opacity + NASA GIBS MODIS LST Toggle */}
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <label className="flex items-center gap-1.5 flex-1 text-slate-400">
            <span className="shrink-0">الشفافية</span>
            <input
              type="range"
              min={25}
              max={90}
              step={5}
              value={Math.round(opacity * 100)}
              onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
              className="w-full accent-orange-400 cursor-pointer"
            />
            <span className="font-mono text-orange-300 tabular-nums shrink-0">
              {Math.round(opacity * 100)}%
            </span>
          </label>
          <button
            type="button"
            onClick={onToggleModisBackdrop}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[9.5px] shrink-0 transition-colors ${
              useModisBackdrop
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#0C121C] border-[#223044] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Satellite className="w-3 h-3" />
            <span>MODIS LST</span>
          </button>
        </div>

        {/* Scientific FLIR Ironbow Color Scale */}
        <div className="space-y-0.5">
          <div
            className="h-2 w-full rounded-sm border border-[#1E2A3C]"
            style={{
              background:
                'linear-gradient(to left, #FEF08A 0%, #EF4444 16%, #F59E0B 34%, #10B981 55%, #0E74B2 78%, #0D1544 100%)',
            }}
          />
          <div className="flex justify-between text-[9px] text-slate-400 font-mono tabular-nums">
            <span>صخر صلب / رطب (ATI مرتفع)</span>
            <span>فراغ / تجويف (انقلاب حراري قوي)</span>
          </div>
        </div>

        {/* Live Cursor Thermal Probe Strip */}
        {hoverSample && (
          <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#0C1422] border border-orange-500/35 text-[9.5px] font-mono tabular-nums">
            <span className="text-slate-300 font-sans truncate">مؤشر الفأرة:</span>
            <div className="flex items-center gap-2 shrink-0" dir="ltr">
              <span className="text-amber-300">
                {hoverSample.dayAnomalyC >= 0 ? '+' : ''}
                {hoverSample.dayAnomalyC}°C
              </span>
              <span className="text-orange-300">ΔT {hoverSample.inversionContrastC}°C</span>
              <span className="text-emerald-300">ATI {hoverSample.apparentThermalInertia}</span>
              <span
                className={
                  hoverSample.voidProbabilityPct >= 62
                    ? 'text-rose-300 font-bold'
                    : 'text-sky-300'
                }
              >
                {hoverSample.voidProbabilityPct}%
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Expandable Body */}
      {!collapsed && (
        <div className="p-2.5 space-y-2.5 max-h-[340px] overflow-y-auto">
          {loading && !data && (
            <div className="py-6 flex flex-col items-center justify-center gap-2 text-slate-400 text-[11px]">
              <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
              <span>جارٍ حساب الشذوذ الحراري الأرضي (TIR) والموجة اليومية...</span>
            </div>
          )}

          {error && (
            <div className="bg-rose-950/50 border border-rose-500/40 rounded p-2 text-[11px] text-rose-200">
              {error}
            </div>
          )}

          {data && (
            <>
              {/* 4-KPI Site Thermal Telemetry */}
              <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums">
                <div className="bg-[#080C12] border border-[#1A2434] rounded px-1.5 py-1.5 text-center">
                  <div className="text-[9px] text-slate-400 font-sans">ذروة نهار</div>
                  <div className="text-amber-300 font-bold" dir="ltr">{data.baselineDayLstC}°C</div>
                </div>
                <div className="bg-[#080C12] border border-[#1A2434] rounded px-1.5 py-1.5 text-center">
                  <div className="text-[9px] text-slate-400 font-sans">قبل الفجر</div>
                  <div className="text-sky-300 font-bold" dir="ltr">{data.baselineNightLstC}°C</div>
                </div>
                <div className="bg-[#080C12] border border-[#1A2434] rounded px-1.5 py-1.5 text-center">
                  <div className="text-[9px] text-slate-400 font-sans">السعة ΔT</div>
                  <div className="text-orange-300 font-bold" dir="ltr">{data.diurnalAmplitudeC}°C</div>
                </div>
                <div className="bg-[#080C12] border border-[#1A2434] rounded px-1.5 py-1.5 text-center">
                  <div className="text-[9px] text-slate-400 font-sans">القصور ATI</div>
                  <div className="text-emerald-300 font-bold">{data.siteThermalInertiaIndex}/100</div>
                </div>
              </div>

              {/* Diurnal 24h Curve */}
              {renderDiurnalChart()}

              {/* Optimal Thermal Survey Window */}
              <div className="bg-[#080C12] border border-[#1A2434] rounded px-2.5 py-1.5 text-[10px] text-slate-300 leading-relaxed">
                <span className="text-orange-300 font-semibold">نافذة الرصد الحراري المثلى: </span>
                {data.optimalThermalWindowAr}
              </div>

              {/* Detected Thermal Void / Cavity Candidates */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-200">
                  <span>بؤر الشذوذ الحراري للفراغات والتجاويف ({data.voidCandidates.length})</span>
                  <span className="font-mono text-[9.5px] text-slate-400">عمق التخميد ~{data.dampingDepthCm} سم</span>
                </div>

                {data.voidCandidates.map((cand, idx) => (
                  <div
                    key={cand.id}
                    className="bg-[#080C12] border border-[#1E2A3C] hover:border-orange-500/50 rounded p-2 space-y-1.5 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-slate-100 truncate">
                          #{idx + 1} · {cand.label}
                        </div>
                        <div className="text-[9.5px] text-orange-300 font-medium">
                          {cand.thermalSignatureClassAr}
                        </div>
                      </div>
                      <span className="font-mono text-[10.5px] font-bold text-amber-300 tabular-nums shrink-0">
                        فراغ {cand.cavityLikelihoodPct}%
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1 text-[9.5px] font-mono tabular-nums bg-[#0C121C] border border-[#1A2434] rounded px-1.5 py-1">
                      <div>
                        <span className="text-slate-400 font-sans">انقلاب ΔT: </span>
                        <span className="text-orange-300 font-bold" dir="ltr">{cand.inversionContrastC}°C</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-sans">هبوط ATI: </span>
                        <span className="text-rose-300 font-bold">-{cand.atiDropPct}%</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-sans">العمق: </span>
                        <span className="text-sky-300 font-bold">~{cand.estimatedDepthM}م</span>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      {cand.interpretationAr}
                    </p>

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onFocusCandidate(cand)}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded bg-[#0F1622] hover:bg-[#172235] border border-[#24344B] text-[10px] text-slate-200 transition-colors"
                      >
                        <Crosshair className="w-3 h-3 text-sky-400" />
                        <span>تركيز</span>
                      </button>
                      {onProjectCandidate && (
                        <button
                          type="button"
                          onClick={() => onProjectCandidate(cand)}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded bg-orange-500/15 hover:bg-orange-500 text-orange-200 hover:text-slate-950 border border-orange-500/50 text-[10px] font-semibold transition-colors"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>إسقاط كبؤرة فراغ 2D</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
