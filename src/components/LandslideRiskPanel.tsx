import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CloudRain,
  Droplets,
  Mountain,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { computeLandslideRisk } from '../utils/geoPhysics';
import type { SiteAnalysisReport } from '../types/geo';

interface LandslideRiskPanelProps {
  report: SiteAnalysisReport;
}

export function LandslideRiskPanel({ report }: LandslideRiskPanelProps) {
  const [extraSaturationPct, setExtraSaturationPct] = useState<number>(0);

  const risk = useMemo(
    () =>
      computeLandslideRisk({
        dem: report.dem,
        moisture: report.moisture,
        landOrigin: report.terrainChanges.landOrigin,
        unnaturalPercentage: report.terrainChanges.unnaturalPercentage,
        strata: report.subsurface.strata,
        extraSaturationPct,
      }),
    [report, extraSaturationPct]
  );

  const levelTone =
    risk.riskLevel === 'حرج / شديد الخطورة'
      ? {
          badge: 'bg-rose-950/60 border-rose-500/60 text-rose-300',
          bar: 'bg-rose-500',
          text: 'text-rose-400',
        }
      : risk.riskLevel === 'مرتفع'
        ? {
            badge: 'bg-orange-950/60 border-orange-500/60 text-orange-300',
            bar: 'bg-orange-500',
            text: 'text-orange-400',
          }
        : risk.riskLevel === 'متوسط'
          ? {
              badge: 'bg-amber-950/60 border-amber-500/50 text-amber-300',
              bar: 'bg-amber-400',
              text: 'text-amber-300',
            }
          : {
              badge: 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300',
              bar: 'bg-emerald-500',
              text: 'text-emerald-400',
            };

  return (
    <section className="bg-[#0F1622] border border-[#223044] rounded-md p-6 space-y-6">
      {/* Header & Risk Level Banner */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1D2A3D] pb-4">
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
            <AlertTriangle className={`w-5 h-5 ${levelTone.text}`} />
            <span>مؤشر خطورة الانهيارات الأرضية وهشاشة التربة</span>
          </h2>
          <p className="text-xs text-slate-400 max-w-3xl">
            تحليل جيوتقني لمعامل أمان المنحدر (Infinite-Slope Factor of Safety) استناداً إلى زاوية
            الانحدار الحقيقية (DEM)، ضغط المياه المسامية من الرطوبة العميقة، وهشاشة الطبقة العليا.
          </p>
        </div>
        <div className={`text-xs sm:text-sm font-bold px-3.5 py-2 rounded border ${levelTone.badge}`}>
          مستوى الخطورة: {risk.riskLevel} ({risk.riskScore}/100)
        </div>
      </div>

      {/* Primary Geomechanical Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 text-xs">
        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
          <div className="text-slate-400">مؤشر خطورة الانهيار</div>
          <div className={`font-mono text-2xl font-bold tabular-nums ${levelTone.text}`}>
            {risk.riskScore}
            <span className="text-xs text-slate-500 font-normal"> / 100</span>
          </div>
          <div className="w-full h-1.5 bg-[#0F1622] rounded-xs overflow-hidden">
            <div className={`h-full transition-all ${levelTone.bar}`} style={{ width: `${risk.riskScore}%` }} />
          </div>
        </div>

        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
          <div className="text-slate-400">معامل الأمان الجيوتقني (FoS)</div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums ${
              risk.factorOfSafety < 1.05
                ? 'text-rose-400'
                : risk.factorOfSafety < 1.35
                  ? 'text-orange-400'
                  : risk.factorOfSafety < 1.75
                    ? 'text-amber-300'
                    : 'text-emerald-400'
            }`}
          >
            {risk.factorOfSafety.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500">
            {risk.factorOfSafety < 1.05
              ? 'أقل من حد الاستقرار (1.0)'
              : risk.factorOfSafety < 1.35
                ? 'استقرار حرج / هامشي'
                : 'ضمن النطاق المستقر (>1.35)'}
          </div>
        </div>

        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
          <div className="text-slate-400">مؤشر هشاشة التربة</div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums ${
              risk.soilFragilityPct >= 68
                ? 'text-rose-400'
                : risk.soilFragilityPct >= 48
                  ? 'text-amber-300'
                  : 'text-emerald-400'
            }`}
          >
            {risk.soilFragilityPct}%
          </div>
          <div className="text-[11px] text-slate-500 truncate" title={risk.fragilityClassAr}>
            {risk.soilFragilityPct >= 68
              ? 'تربة هشة جداً'
              : risk.soilFragilityPct >= 48
                ? 'هشاشة متوسطة'
                : 'تماسك جيد نسبياً'}
          </div>
        </div>

        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1">
          <div className="text-slate-400 flex items-center gap-1">
            <Mountain className="w-3.5 h-3.5 text-amber-400" />
            <span>زاوية الانحدار (DEM)</span>
          </div>
          <div className="font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {risk.maxLocalSlopeDeg}°
          </div>
          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
            متوسط {risk.averageSlopeDeg}° (أقصى موضعي)
          </div>
        </div>

        <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-3.5 space-y-1 col-span-2 lg:col-span-1">
          <div className="text-slate-400 flex items-center gap-1">
            <Droplets className="w-3.5 h-3.5 text-sky-400" />
            <span>الرطوبة العميقة الفعّالة</span>
          </div>
          <div className="font-mono text-2xl font-bold text-sky-300 tabular-nums">
            {risk.effectiveDeepMoisturePct}%
          </div>
          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
            ضغط مسامي ~{risk.poreWaterPressureKpa} kPa
          </div>
        </div>
      </div>

      {/* Interactive Rain / Deep Saturation Stress Simulator */}
      <div className="bg-[#080C12] border border-[#1E2A3C] rounded-md p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <CloudRain className="w-4 h-4 text-sky-400" />
            <span>محاكي الإشباع المطري واختبار استقرار التربة الهشة</span>
          </div>
          <div className="flex items-center gap-2">
            {[
              { val: 0, label: 'الوضع الحالي' },
              { val: 12, label: 'أمطار موسمية (+12%)' },
              { val: 25, label: 'عاصفة غزيرة (+25%)' },
              { val: 38, label: 'تشبع أقصى (+38%)' },
            ].map((preset) => (
              <button
                key={preset.val}
                type="button"
                onClick={() => setExtraSaturationPct(preset.val)}
                className={`px-2.5 py-1 text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                  extraSaturationPct === preset.val
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-semibold'
                    : 'bg-[#0F1622] border-[#223044] text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <input
            type="range"
            min={0}
            max={40}
            step={2}
            value={extraSaturationPct}
            onChange={(e) => setExtraSaturationPct(Number(e.target.value))}
            aria-label="محاكي زيادة الرطوبة العميقة"
            className="flex-1 accent-sky-400 cursor-pointer"
          />
          <span className="font-mono text-xs text-sky-300 tabular-nums shrink-0 w-28 text-left">
            +{extraSaturationPct}% رطوبة مضافة
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{risk.summaryAr}</p>
      </div>

      {/* Main Split: 4-Factor Breakdown + Interactive FoS Stability Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Contributing Geotechnical Factors */}
        <div className="lg:col-span-6 space-y-3">
          <div className="text-xs font-semibold text-slate-300">
            تفصيل العوامل الفيزيائية المساهمة في الانهيار وهشاشة التربة:
          </div>
          <div className="space-y-2.5">
            {risk.factors.map((f) => {
              const barColor =
                f.scorePct >= 70
                  ? 'bg-rose-500'
                  : f.scorePct >= 48
                    ? 'bg-amber-400'
                    : 'bg-emerald-500';
              return (
                <div
                  key={f.id}
                  className="bg-[#080C12] border border-[#1E2A3C] rounded p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-100">{f.labelAr}</span>
                    <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                      {f.scorePct}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[#0F1622] rounded-xs overflow-hidden">
                    <div className={`h-full ${barColor}`} style={{ width: `${f.scorePct}%` }} />
                  </div>
                  <div className="text-[11px] font-mono text-sky-300 tabular-nums">
                    {f.measuredValueAr}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">{f.noteAr}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Stability Curve Chart (FoS vs Rain Saturation) + Mitigation Guidance */}
        <div className="lg:col-span-6 flex flex-col justify-between gap-4">
          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-200">
                منحنى معامل الأمان (FoS) مع ارتفاع الإشباع المطري
              </span>
              <span className="font-mono text-[11px] text-rose-400">
                الحد الحرج للانهيار: FoS = 1.0
              </span>
            </div>
            <div className="h-52 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={risk.stressCurve}
                  margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                  <YAxis stroke="#94A3B8" fontSize={11} domain={[0.4, 'auto']} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F1622',
                      borderColor: '#223044',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                    formatter={(value, name) => [
                      name === 'factorOfSafety' ? `FoS ${value}` : `${value}/100`,
                      name === 'factorOfSafety' ? 'معامل الأمان' : 'خطورة الانهيار',
                    ]}
                  />
                  <ReferenceLine
                    y={1.0}
                    stroke="#F43F5E"
                    strokeDasharray="4 4"
                    label={{ value: 'حد الانهيار 1.0', fill: '#FDA4AF', fontSize: 10, position: 'insideTopRight' }}
                  />
                  <ReferenceLine y={1.35} stroke="#F59E0B" strokeDasharray="3 3" />
                  <Line
                    type="monotone"
                    dataKey="factorOfSafety"
                    stroke="#38BDF8"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#38BDF8' }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Engineering & Safety Recommendations */}
          <div className="bg-[#080C12] border border-[#1E2A3C] rounded p-4 space-y-2">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              {risk.riskScore >= 52 ? (
                <ShieldAlert className="w-4 h-4 text-orange-400" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              )}
              <span>التوصيات الجيوتقنية والوقائية للتربة والمنحدر</span>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-300">
              {risk.mitigationStepsAr.map((step, i) => (
                <li key={i} className="leading-relaxed flex items-start gap-2">
                  <span className="text-amber-400 font-bold">•</span>
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
