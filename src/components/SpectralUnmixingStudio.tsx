import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Filter,
  FlaskConical,
  Magnet,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  evaluateTargetSpectralUnmixing,
  runVolcanicSpectralUnmixing,
  type SpectralBandInput,
} from '../utils/spectralUnmixing';
import type { SubsurfaceTarget } from '../types/geo';

interface SpectralUnmixingStudioProps {
  bands: SpectralBandInput;
  locationLabel?: string;
  monthLabel?: string;
  metallicTargets?: SubsurfaceTarget[];
  onInspectTargetIn3D?: (target: SubsurfaceTarget) => void;
}

type VolcanicPresetId = 'basalt_scoria' | 'scoria_hill' | 'basalt_hill' | 'low_volcanic';

const VOLCANIC_PRESETS: Record<
  VolcanicPresetId,
  {
    labelAr: string;
    basaltSup: number;
    scoriaSup: number;
    ferricSup: number;
  }
> = {
  basalt_scoria: {
    labelAr: 'تلال بازلت + خفان (متوازن)',
    basaltSup: 92,
    scoriaSup: 92,
    ferricSup: 80,
  },
  scoria_hill: {
    labelAr: 'تل حجر خفان بركاني (سكوريا)',
    basaltSup: 74,
    scoriaSup: 98,
    ferricSup: 76,
  },
  basalt_hill: {
    labelAr: 'تل بازلت صلب عالي التمعدن',
    basaltSup: 98,
    scoriaSup: 72,
    ferricSup: 88,
  },
  low_volcanic: {
    labelAr: 'أرض جيرية / منخفضة البازلت',
    basaltSup: 45,
    scoriaSup: 45,
    ferricSup: 55,
  },
};

export function SpectralUnmixingStudio({
  bands,
  locationLabel,
  monthLabel,
  metallicTargets = [],
  onInspectTargetIn3D,
}: SpectralUnmixingStudioProps) {
  const [preset, setPreset] = useState<VolcanicPresetId>('basalt_scoria');
  const [basaltSup, setBasaltSup] = useState<number>(92);
  const [scoriaSup, setScoriaSup] = useState<number>(92);
  const [ferricSup, setFerricSup] = useState<number>(80);
  const [showRefCurves, setShowRefCurves] = useState<boolean>(true);

  const applyPreset = (id: VolcanicPresetId) => {
    setPreset(id);
    setBasaltSup(VOLCANIC_PRESETS[id].basaltSup);
    setScoriaSup(VOLCANIC_PRESETS[id].scoriaSup);
    setFerricSup(VOLCANIC_PRESETS[id].ferricSup);
  };

  const result = useMemo(
    () =>
      runVolcanicSpectralUnmixing(bands, {
        basaltSuppressionPct: basaltSup,
        scoriaSuppressionPct: scoriaSup,
        ferricOxideSuppressionPct: ferricSup,
      }),
    [bands, basaltSup, scoriaSup, ferricSup]
  );

  const targetEvaluations = useMemo(() => {
    if (!metallicTargets.length) return [];
    return metallicTargets.map((t) => ({
      target: t,
      evalData: evaluateTargetSpectralUnmixing(t, bands, {
        basaltSuppressionPct: basaltSup,
        scoriaSuppressionPct: scoriaSup,
        ferricOxideSuppressionPct: ferricSup,
      }),
    }));
  }, [metallicTargets, bands, basaltSup, scoriaSup, ferricSup]);

  const verdictStyle =
    result.verdict === 'manufactured_metal'
      ? 'bg-amber-950/50 border-amber-400/60 text-amber-200'
      : result.verdict === 'raw_ore'
        ? 'bg-emerald-950/50 border-emerald-400/50 text-emerald-200'
        : result.verdict === 'volcanic_matrix_dominated'
          ? 'bg-slate-900 border-rose-500/45 text-rose-200'
          : 'bg-sky-950/50 border-sky-400/50 text-sky-200';

  return (
    <section
      dir="rtl"
      className="bg-[#0F1622] border border-[#223044] rounded-md p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1D2A3D] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-slate-100">
            <Filter className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              خوارزمية فصل البصمة الطيفية (OSP + FCLS + SAM) — تمييز الفلزات الخام عن الكتل المصنّعة وعزل البازلت والخفان
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed max-w-4xl">
            تستخدم الإسقاط المتعامد للمصفوفة (Orthogonal Subspace Projection) لطرح البصمة المركّبة لكلٍّ من{' '}
            <strong className="text-slate-200">حجر الخفان البركاني (Scoria/Pumice)</strong> و
            <strong className="text-slate-200">التلال البازلتية</strong> عبر 6 نطاقات موجية (490–2190 نانومتر)، ثم تقيس زاوية التطابق الطيفي (SAM) وحفرة امتصاص الحديديك (842nm) واستمرارية Drude المعدنية للفصل بين الفلزات الخام والكتل المصنّعة.
            {locationLabel ? ` · ${locationLabel}` : ''}
            {monthLabel ? ` (${monthLabel})` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className={`px-3 py-1.5 rounded border text-xs font-bold ${verdictStyle}`}>
            {result.verdictLabelAr}
          </div>
          <button
            type="button"
            onClick={() => applyPreset('basalt_scoria')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#080C12] border border-[#24344B] hover:border-amber-400 text-xs text-slate-300 hover:text-amber-200 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>إعادة المعايرة</span>
          </button>
        </div>
      </div>

      {/* 4 Core Physics KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1">
          <div className="text-[11px] text-slate-400 font-sans">كفاءة عزل البازلت والخفان (OSP)</div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold text-emerald-300">
              {result.filtering.volcanicRejectionPct}%
            </span>
            <span className="text-[11px] text-emerald-400/90" dir="ltr">
              +{result.filtering.volcanicSuppressionDb} dB
            </span>
          </div>
          <div className="text-[10px] text-slate-500 font-sans">
            RMSE تفكيك: {result.filtering.fitRmsePct}% · SNR {result.filtering.residualSnrRatio}×
          </div>
        </div>

        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1">
          <div className="text-[11px] text-slate-400 font-sans">زاوية المطابقة الطيفية (SAM)</div>
          <div className="flex items-baseline justify-between gap-2" dir="ltr">
            <span className="text-base font-bold text-emerald-300">
              خام {result.discrimination.samRawOreDeg}°
            </span>
            <span className="text-slate-600">/</span>
            <span className="text-base font-bold text-amber-300">
              مصنّع {result.discrimination.samManufacturedDeg}°
            </span>
          </div>
          <div className="text-[10px] text-slate-500 font-sans">
            الزاوية الأصغر تعني تطابقاً طيفياً أعلى بعد العزل
          </div>
        </div>

        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1">
          <div className="text-[11px] text-slate-400 font-sans">حفرة امتصاص Fe³⁺ (842nm)</div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold text-orange-300" dir="ltr">
              {result.discrimination.ferricCrystalFieldDepthPct}%
            </span>
            <span className="text-[10.5px] text-slate-400" dir="ltr">
              OH⁻ {result.discrimination.swirHydroxylDipPct}%
            </span>
          </div>
          <div className="text-[10px] text-slate-500 font-sans">
            مرتفعة في الفلزات الخام ومنخفضة في الكتل المصنّعة
          </div>
        </div>

        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1">
          <div className="text-[11px] text-slate-400 font-sans">استمرارية Drude المعدنية</div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold text-amber-300">
              {result.discrimination.drudeContinuumScorePct}%
            </span>
            <span className="text-[10.5px] text-sky-300">
              مصنّع {result.discrimination.manufacturedMassSharePct}%
            </span>
          </div>
          <div className="text-[10px] text-slate-500 font-sans">
            اتساق انعكاس الإلكترونات الحرة عبر B2→B12
          </div>
        </div>
      </div>

      {/* Controls + 4-Endmember Abundance Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Interactive OSP Volcanic Matrix Filter Controls (5 cols) */}
        <div className="lg:col-span-5 bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-200">
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
              <span>ضبط مصفوفة عزل الخلفية البركانية (OSP)</span>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(VOLCANIC_PRESETS) as VolcanicPresetId[]).map((pid) => (
              <button
                key={pid}
                type="button"
                onClick={() => applyPreset(pid)}
                className={`px-2 py-1.5 rounded border text-[11px] text-right transition-colors ${
                  preset === pid
                    ? 'bg-amber-500/15 border-amber-400 text-amber-200 font-semibold'
                    : 'bg-[#0C121C] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
                }`}
              >
                {VOLCANIC_PRESETS[pid].labelAr}
              </button>
            ))}
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">كبت خلفية التلال البازلتية (Basalt Matrix)</span>
                <span className="font-mono text-rose-300 font-bold tabular-nums">{basaltSup}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={basaltSup}
                onChange={(e) => setBasaltSup(Number(e.target.value))}
                className="w-full accent-rose-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">كبت خلفية حجر الخفان البركاني (Scoria / Pumice)</span>
                <span className="font-mono text-orange-300 font-bold tabular-nums">{scoriaSup}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={scoriaSup}
                onChange={(e) => setScoriaSup(Number(e.target.value))}
                className="w-full accent-orange-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">طرح هالة أكاسيد الحديديك (Fe³⁺ Charge-Transfer)</span>
                <span className="font-mono text-emerald-300 font-bold tabular-nums">{ferricSup}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={ferricSup}
                onChange={(e) => setFerricSup(Number(e.target.value))}
                className="w-full accent-emerald-400 cursor-pointer"
              />
            </label>
          </div>

          {/* 4-Endmember Constrained Linear Unmixing (FCLS) Breakdown */}
          <div className="pt-2 border-t border-[#1A2434] space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-semibold">نسب التفكيك الخطي المقيد (FCLS 4-Endmembers)</span>
              <span className="font-mono text-slate-400 text-[10px]">مجموع 100%</span>
            </div>
            <div className="h-3 w-full bg-[#0F1622] border border-[#223044] rounded-xs overflow-hidden flex">
              <div
                style={{ width: `${result.abundances.basaltPct}%` }}
                className="bg-slate-500 h-full"
                title={`بازلت: ${result.abundances.basaltPct}%`}
              />
              <div
                style={{ width: `${result.abundances.scoriaPct}%` }}
                className="bg-orange-500 h-full"
                title={`خفان بركاني: ${result.abundances.scoriaPct}%`}
              />
              <div
                style={{ width: `${result.abundances.rawOrePct}%` }}
                className="bg-emerald-500 h-full"
                title={`فلزات خام: ${result.abundances.rawOrePct}%`}
              />
              <div
                style={{ width: `${result.abundances.manufacturedMetalPct}%` }}
                className="bg-amber-400 h-full"
                title={`كتلة معدنية مصنّعة: ${result.abundances.manufacturedMetalPct}%`}
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono tabular-nums">
              <div className="flex items-center justify-between bg-[#0C121C] border border-[#1A2434] rounded px-2 py-1">
                <span className="inline-flex items-center gap-1.5 font-sans text-slate-300">
                  <span className="w-2 h-2 rounded-xs bg-slate-500" />
                  بازلت صلب
                </span>
                <span className="text-slate-200 font-bold">{result.abundances.basaltPct}%</span>
              </div>
              <div className="flex items-center justify-between bg-[#0C121C] border border-[#1A2434] rounded px-2 py-1">
                <span className="inline-flex items-center gap-1.5 font-sans text-orange-300">
                  <span className="w-2 h-2 rounded-xs bg-orange-500" />
                  حجر خفان
                </span>
                <span className="text-orange-200 font-bold">{result.abundances.scoriaPct}%</span>
              </div>
              <div className="flex items-center justify-between bg-[#0C121C] border border-[#1A2434] rounded px-2 py-1">
                <span className="inline-flex items-center gap-1.5 font-sans text-emerald-300">
                  <span className="w-2 h-2 rounded-xs bg-emerald-500" />
                  فلزات خام
                </span>
                <span className="text-emerald-200 font-bold">{result.abundances.rawOrePct}%</span>
              </div>
              <div className="flex items-center justify-between bg-[#0C121C] border border-[#1A2434] rounded px-2 py-1">
                <span className="inline-flex items-center gap-1.5 font-sans text-amber-300">
                  <span className="w-2 h-2 rounded-xs bg-amber-400" />
                  كتلة مصنّعة
                </span>
                <span className="text-amber-200 font-bold">
                  {result.abundances.manufacturedMetalPct}%
                </span>
              </div>
            </div>
          </div>

          {/* Raw Ore vs Manufactured Metal Final Split Meter */}
          <div className="pt-2 border-t border-[#1A2434] space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                <FlaskConical className="w-3.5 h-3.5" />
                فلزات خام: {result.discrimination.rawOreSharePct}%
              </span>
              <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                <Magnet className="w-3.5 h-3.5" />
                كتلة مصنّعة: {result.discrimination.manufacturedMassSharePct}%
              </span>
            </div>
            <div className="h-2.5 w-full bg-[#0F1622] border border-[#223044] rounded-xs overflow-hidden flex">
              <div
                style={{ width: `${result.discrimination.rawOreSharePct}%` }}
                className="bg-emerald-500 h-full transition-all"
              />
              <div
                style={{ width: `${result.discrimination.manufacturedMassSharePct}%` }}
                className="bg-amber-400 h-full transition-all"
              />
            </div>
          </div>
        </div>

        {/* Right: 6-Band Endmember & OSP-Cleaned Residual Chart (7 cols) */}
        <div className="lg:col-span-7 bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-100">
                منحنى فصل الأطياف الموجية (490–2190 nm) — قبل وبعد طرح البازلت والخفان
              </h3>
              <p className="text-[10.5px] text-slate-400 mt-0.5">
                لاحظ الفارق الفيزيائي الحاسم عند B8 (842nm) و B12 (2190nm): الفلز الخام يهبط بشدة بينما الكتلة المصنّعة تصعد بسلاسة.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRefCurves((v) => !v)}
              className={`px-2.5 py-1 rounded border text-[10.5px] transition-colors ${
                showRefCurves
                  ? 'bg-sky-500/15 border-sky-400/60 text-sky-200'
                  : 'bg-[#0C121C] border-[#223044] text-slate-400'
              }`}
            >
              {showRefCurves ? 'إخفاء المراجع البركانية' : 'إظهار مراجع البازلت والخفان'}
            </button>
          </div>

          <div className="h-[260px] w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={result.bandProfiles}
                margin={{ top: 10, right: 14, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#182233" />
                <XAxis dataKey="code" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} unit="%" domain={[0, 62]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F1622',
                    borderColor: '#223044',
                    color: '#F1F5F9',
                    fontSize: '11.5px',
                  }}
                  labelFormatter={(_code, payload) => {
                    const row = payload?.[0]?.payload as
                      | { code: string; wavelengthNm: number; labelAr: string }
                      | undefined;
                    return row ? `${row.code} (${row.wavelengthNm} nm) · ${row.labelAr}` : '';
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '10.5px' }} />
                <Line
                  type="monotone"
                  dataKey="observedPct"
                  name="طيف الموقع المرصود (%)"
                  stroke="#38BDF8"
                  strokeWidth={2.4}
                  dot={{ r: 3.5, fill: '#38BDF8' }}
                />
                <Line
                  type="monotone"
                  dataKey="ospResidualPct"
                  name="المتبقي المعزول OSP (%)"
                  stroke="#FACC15"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#FACC15' }}
                />
                <Line
                  type="monotone"
                  dataKey="rawOreRefPct"
                  name="مرجع فلزات خام (Fe³⁺/OH⁻)"
                  stroke="#10B981"
                  strokeWidth={1.7}
                  strokeDasharray="4 3"
                  dot={{ r: 2.5 }}
                />
                <Line
                  type="monotone"
                  dataKey="manufacturedRefPct"
                  name="مرجع كتلة معدنية مصنّعة (Drude)"
                  stroke="#F59E0B"
                  strokeWidth={1.7}
                  strokeDasharray="6 3"
                  dot={{ r: 2.5 }}
                />
                {showRefCurves && (
                  <>
                    <Line
                      type="monotone"
                      dataKey="basaltRefPct"
                      name="خلفية البازلت"
                      stroke="#94A3B8"
                      strokeWidth={1.3}
                      strokeDasharray="2 3"
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="scoriaRefPct"
                      name="خلفية حجر الخفان"
                      stroke="#FB923C"
                      strokeWidth={1.3}
                      strokeDasharray="2 3"
                      dot={false}
                    />
                  </>
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="bg-[#0C121C] border border-[#1A2434] rounded p-3 space-y-1.5 text-xs">
            <p className="text-slate-200 leading-relaxed">{result.diagnosticSummaryAr}</p>
            <div className="flex items-start gap-1.5 text-[11px] text-sky-300 pt-1 border-t border-[#182233]">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{result.fieldConfirmationRuleAr}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Target OSP + SAM Raw Ore vs Manufactured Metal Breakdown Table */}
      {targetEvaluations.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-[#1D2A3D]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-100">
              نتائج الفصل الطيفي OSP/SAM لكل هدف معدني مرصود في الموقع ({targetEvaluations.length})
            </span>
            <span className="text-[11px] text-slate-400">
              يُعاد حساب كل هدف فورياً عند تعديل نسب كبت البازلت والخفان أعلاه
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {targetEvaluations.map(({ target, evalData }) => {
              const isMass = evalData.category === 'solid_metal_mass';
              const isOre = evalData.category === 'natural_ore';
              return (
                <div
                  key={target.id}
                  className={`bg-[#080C12] border rounded p-3 space-y-2 text-xs ${
                    isMass
                      ? 'border-amber-400/50'
                      : isOre
                        ? 'border-emerald-500/40'
                        : 'border-sky-500/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-100 truncate">{target.label}</div>
                      <div
                        className={`text-[10.5px] font-semibold mt-0.5 ${
                          isMass
                            ? 'text-amber-300'
                            : isOre
                              ? 'text-emerald-300'
                              : 'text-sky-300'
                        }`}
                      >
                        {evalData.verdictAr}
                      </div>
                    </div>
                    {onInspectTargetIn3D && (
                      <button
                        type="button"
                        onClick={() => onInspectTargetIn3D(target)}
                        className="px-2 py-1 rounded bg-[#141E2E] hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-[#24344B] text-[10.5px] font-semibold shrink-0 transition-colors"
                      >
                        عرض 3D
                      </button>
                    )}
                  </div>

                  <div className="h-2 w-full bg-[#0F1622] rounded-xs overflow-hidden flex border border-[#1E2A3C]">
                    <div
                      className="bg-emerald-500 h-full"
                      style={{ width: `${evalData.rawOreScorePct}%` }}
                    />
                    <div
                      className="bg-amber-400 h-full"
                      style={{ width: `${evalData.manufacturedScorePct}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums text-center">
                    <div className="bg-[#0C121C] border border-[#1A2434] rounded py-1">
                      <div className="text-slate-500 font-sans">فلز خام</div>
                      <div className="text-emerald-300 font-bold">{evalData.rawOreScorePct}%</div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1A2434] rounded py-1">
                      <div className="text-slate-500 font-sans">مصنّع</div>
                      <div className="text-amber-300 font-bold">
                        {evalData.manufacturedScorePct}%
                      </div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1A2434] rounded py-1">
                      <div className="text-slate-500 font-sans">عزل بركاني</div>
                      <div className="text-sky-300 font-bold">
                        {evalData.volcanicRejectionPct}%
                      </div>
                    </div>
                    <div className="bg-[#0C121C] border border-[#1A2434] rounded py-1">
                      <div className="text-slate-500 font-sans">SNR</div>
                      <div className="text-slate-100 font-bold" dir="ltr">
                        {evalData.residualSnrRatio}×
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
