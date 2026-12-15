import React from 'react';
import { Crosshair, Leaf, Sprout } from 'lucide-react';
import type {
  CropMarkAnalysisData,
  CropMarkCandidate,
  CropMarkSeason,
} from '../utils/precisionSuite';

interface CropMarkStressPanelProps {
  data: CropMarkAnalysisData | null;
  season: CropMarkSeason;
  onChangeSeason: (season: CropMarkSeason) => void;
  opacity: number;
  onChangeOpacity: (opacity: number) => void;
  onFocusCandidate: (candidate: CropMarkCandidate) => void;
  onDeepAnalyzeCandidate?: (candidate: CropMarkCandidate) => void;
}

const SEASON_OPTIONS: { id: CropMarkSeason; shortAr: string; hintAr: string }[] = [
  { id: 'spring_dry', shortAr: 'ربيع جاف', hintAr: 'ذروة الجدران' },
  { id: 'summer_peak', shortAr: 'ذروة الصيف', hintAr: 'إجهاد أقصى' },
  { id: 'late_winter', shortAr: 'أواخر الشتاء', hintAr: 'خنادق رطبة' },
  { id: 'seasonal_delta', shortAr: 'تباين موسمي', hintAr: 'ربيع − صيف' },
];

export const CropMarkStressPanel: React.FC<CropMarkStressPanelProps> = ({
  data,
  season,
  onChangeSeason,
  opacity,
  onChangeOpacity,
  onFocusCandidate,
  onDeepAnalyzeCandidate,
}) => {
  const opacityPct = Math.round(opacity * 100);

  return (
    <div
      className="mt-2 rounded-lg border border-emerald-500/35 bg-[#0A0F17] p-2.5 text-right"
      dir="rtl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1E2A3C]">
        <div className="flex items-center gap-1.5">
          <Sprout className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="text-[11px] font-bold text-slate-100">
            الإجهاد النباتي الموسمي (Crop Marks)
          </span>
        </div>
        {data && (
          <span className="text-[10px] font-mono tabular-nums font-bold text-emerald-300">
            تباين {data.aridityContrastIndex}%
          </span>
        )}
      </div>

      {/* Seasonal Window Switcher */}
      <div className="grid grid-cols-2 gap-1.5 mt-2">
        {SEASON_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChangeSeason(opt.id)}
            className={`px-2 py-1.5 rounded border text-right transition cursor-pointer ${
              season === opt.id
                ? 'bg-emerald-500/18 border-emerald-400/80 text-emerald-100'
                : 'bg-[#0F1622] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="text-[10.5px] font-bold leading-tight">{opt.shortAr}</div>
            <div className="text-[9px] text-slate-400 leading-tight mt-0.5">{opt.hintAr}</div>
          </button>
        ))}
      </div>

      {/* Opacity Control */}
      <div className="mt-2.5">
        <div className="flex items-center justify-between text-[10px] mb-0.5">
          <span className="text-slate-400">شفافية طبقة الإجهاد النباتي</span>
          <span className="font-mono tabular-nums text-emerald-300">{opacityPct}%</span>
        </div>
        <input
          type="range"
          min={25}
          max={95}
          step={5}
          value={opacityPct}
          onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
          className="w-full h-1.5 accent-emerald-400 cursor-pointer"
        />
      </div>

      {/* Color Scale Legend */}
      <div className="mt-2.5 bg-[#0F1622] border border-[#1E2A3C] rounded p-2">
        <div
          className="h-2 rounded-sm w-full"
          style={{
            background:
              'linear-gradient(to left, #ef4444 0%, #f59e0b 32%, rgba(15,22,34,0.6) 50%, #10b981 68%, #4ade80 100%)',
          }}
        />
        <div className="flex items-center justify-between text-[9px] mt-1 font-mono">
          <span className="text-rose-300 font-bold">-ΔNDVI جدران/أساسات</span>
          <span className="text-slate-500">محايد</span>
          <span className="text-emerald-300 font-bold">+ΔNDVI خنادق/حفر</span>
        </div>
      </div>

      {/* Site Baseline Telemetry */}
      {data && (
        <>
          <div className="grid grid-cols-3 gap-1.5 mt-2">
            <div className="bg-[#0F1622] border border-[#1E2A3C] rounded p-1.5 text-center">
              <div className="text-[9px] text-slate-400">NDVI مرجعي</div>
              <div className="text-[11px] font-mono tabular-nums font-bold text-emerald-300">
                {data.siteBaselineNdvi.toFixed(2)}
              </div>
            </div>
            <div className="bg-[#0F1622] border border-[#1E2A3C] rounded p-1.5 text-center">
              <div className="text-[9px] text-slate-400">إجهاد جدران</div>
              <div className="text-[11px] font-mono tabular-nums font-bold text-amber-300">
                {data.negativeWallCount} بؤر
              </div>
            </div>
            <div className="bg-[#0F1622] border border-[#1E2A3C] rounded p-1.5 text-center">
              <div className="text-[9px] text-slate-400">خنادق إيجابية</div>
              <div className="text-[11px] font-mono tabular-nums font-bold text-emerald-400">
                {data.positiveDitchCount} بؤر
              </div>
            </div>
          </div>

          <p className="mt-2 text-[10px] text-slate-300 leading-relaxed bg-[#0F1622]/80 border border-[#1E2A3C] rounded p-2">
            <Leaf className="w-3 h-3 inline ml-1 text-emerald-400" />
            {data.summaryAr}
          </p>

          {/* Detected Crop Mark Candidates */}
          {data.candidates.length > 0 && (
            <div className="mt-2 space-y-1.5">
              <div className="text-[10px] font-bold text-slate-300">
                البؤر المكتشفة على الخريطة ({data.candidates.length}):
              </div>
              <div className="space-y-1 max-h-48 overflow-y-auto pl-0.5">
                {data.candidates.map((cand) => {
                  const isNeg = cand.kind === 'negative_wall';
                  return (
                    <div
                      key={cand.id}
                      className={`rounded border p-2 transition ${
                        isNeg
                          ? 'bg-rose-950/20 border-amber-500/35 hover:border-amber-400/70'
                          : 'bg-emerald-950/20 border-emerald-500/35 hover:border-emerald-400/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => onFocusCandidate(cand)}
                          className="text-right flex-1 min-w-0 cursor-pointer"
                        >
                          <div
                            className={`text-[10.5px] font-bold leading-snug ${
                              isNeg ? 'text-amber-300' : 'text-emerald-300'
                            }`}
                          >
                            {cand.labelAr}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[9.5px] font-mono tabular-nums text-slate-300">
                            <span>
                              ΔNDVI {cand.stressDeltaNdvi > 0 ? '+' : ''}
                              {cand.stressDeltaNdvi.toFixed(3)}
                            </span>
                            <span>عمق ~{cand.estimatedDepthM}م</span>
                            <span>امتداد ~{cand.approxSpanM}م</span>
                          </div>
                        </button>

                        {onDeepAnalyzeCandidate && (
                          <button
                            type="button"
                            onClick={() => onDeepAnalyzeCandidate(cand)}
                            className="shrink-0 px-1.5 py-1 rounded border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[9.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="تحليل هذه النقطة بشكل منفصل وموسّع"
                          >
                            <Crosshair className="w-2.5 h-2.5" />
                            فحص
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
