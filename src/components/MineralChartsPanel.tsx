import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownWideNarrow, BarChart3, Compass, Eye, PieChart as PieIcon, Radar as RadarIcon } from 'lucide-react';
import type { MineralComponent } from '../types/geo';

interface MineralChartsPanelProps {
  dominantLithology: string;
  summary: string;
  components: MineralComponent[];
}

type ChartMode = 'bar' | 'radar' | 'donut';
type MetricUnit = 'pct' | 'gkg';
type SortMode = 'desc' | 'asc' | 'default';

interface EnrichedMineral extends MineralComponent {
  id: string;
  concentrationGkg: number; // 1% = 10 g/kg
  concentrationPpm: number; // 1% = 10,000 ppm
  displayValue: number;
}

export function MineralChartsPanel({
  dominantLithology,
  summary,
  components,
}: MineralChartsPanelProps) {
  const [chartMode, setChartMode] = useState<ChartMode>('bar');
  const [unit, setUnit] = useState<MetricUnit>('pct');
  const [sortMode, setSortMode] = useState<SortMode>('desc');
  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const enrichedAll = useMemo<EnrichedMineral[]>(() => {
    return components.map((c, idx) => {
      const pct = Number(c.percentage) || 0;
      const concentrationGkg = Number((pct * 10).toFixed(1));
      const concentrationPpm = Math.round(pct * 10000);
      return {
        ...c,
        id: `${c.chemicalFormula}-${idx}`,
        concentrationGkg,
        concentrationPpm,
        displayValue: unit === 'pct' ? pct : concentrationGkg,
      };
    });
  }, [components, unit]);

  const sortedVisible = useMemo(() => {
    const visible = enrichedAll.filter((m) => !hiddenIds[m.id]);
    if (sortMode === 'desc') {
      return [...visible].sort((a, b) => b.percentage - a.percentage);
    }
    if (sortMode === 'asc') {
      return [...visible].sort((a, b) => a.percentage - b.percentage);
    }
    return visible;
  }, [enrichedAll, hiddenIds, sortMode]);

  const activeMineral =
    enrichedAll.find((m) => m.id === selectedId) ?? sortedVisible[0] ?? enrichedAll[0] ?? null;

  const visibleSumPct = useMemo(
    () => Number(sortedVisible.reduce((acc, m) => acc + m.percentage, 0).toFixed(1)),
    [sortedVisible]
  );

  const toggleMineralVisibility = (id: string) => {
    setHiddenIds((prev) => {
      const currentlyHidden = Boolean(prev[id]);
      const visibleCount = enrichedAll.filter((m) => !prev[m.id]).length;
      // Keep at least 1 mineral visible
      if (!currentlyHidden && visibleCount <= 1) return prev;
      return { ...prev, [id]: !currentlyHidden };
    });
  };

  const unitLabel = unit === 'pct' ? '%' : 'غ/كغ';

  return (
    <section className="bg-[#0F1622] border border-[#223044] rounded-md p-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1D2A3D] pb-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Compass className="w-4 h-4 text-amber-400" />
            <span>تحليل ومقارنة نسب وتراكيز العناصر المعدنية</span>
          </h2>
          <p className="text-xs text-amber-300">الصخور السائدة: {dominantLithology}</p>
        </div>

        {/* Interactive Chart Mode, Unit & Sort Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Chart Type Switcher */}
          <div className="flex items-center bg-[#080C12] border border-[#223044] rounded p-0.5">
            {(
              [
                { id: 'bar', label: 'أعمدة', icon: BarChart3 },
                { id: 'radar', label: 'رادار طيفي', icon: RadarIcon },
                { id: 'donut', label: 'توزيع دائري', icon: PieIcon },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChartMode(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    chartMode === tab.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Metric Unit Switcher */}
          <div className="flex items-center bg-[#080C12] border border-[#223044] rounded p-0.5">
            <button
              type="button"
              onClick={() => setUnit('pct')}
              className={`px-2.5 py-1.5 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                unit === 'pct'
                  ? 'bg-[#1B2940] text-amber-300 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              نسبة %
            </button>
            <button
              type="button"
              onClick={() => setUnit('gkg')}
              className={`px-2.5 py-1.5 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                unit === 'gkg'
                  ? 'bg-[#1B2940] text-sky-300 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              تركيز g/kg
            </button>
          </div>

          {/* Sort Button */}
          <button
            type="button"
            onClick={() =>
              setSortMode((m) => (m === 'desc' ? 'asc' : m === 'asc' ? 'default' : 'desc'))
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#080C12] hover:bg-[#141E2E] text-slate-300 border border-[#223044] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowDownWideNarrow className="w-3.5 h-3.5 text-amber-400" />
            <span>
              {sortMode === 'desc'
                ? 'تنازلي'
                : sortMode === 'asc'
                  ? 'تصاعدي'
                  : 'ترتيب التقرير'}
            </span>
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-400 leading-relaxed">{summary}</p>

      {/* Mineral Isolation Toggles (Helps compare trace minerals clearly) */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-400 inline-flex items-center gap-1 ml-1">
          <Eye className="w-3.5 h-3.5" />
          <span>تصفية العناصر للمقارنة:</span>
        </span>
        {enrichedAll.map((m) => {
          const isHidden = Boolean(hiddenIds[m.id]);
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => toggleMineralVisibility(m.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                isHidden
                  ? 'bg-[#080C12] border-[#1A2434] text-slate-500 line-through'
                  : 'bg-[#141E2E] border-[#2A3B55] text-slate-200 hover:border-amber-500/60'
              }`}
            >
              <span
                className="w-2 h-2 rounded-xs shrink-0"
                style={{ backgroundColor: isHidden ? '#334155' : m.colorHex || '#D99B26' }}
              />
              <span>{m.name.split('(')[0].trim()}</span>
              <span className="font-mono text-slate-400 tabular-nums" dir="ltr">
                {m.chemicalFormula}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Split: Interactive Recharts Stage + Mineral Detail Spotlight & Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Interactive Recharts Canvas */}
        <div className="lg:col-span-6 bg-[#080C12] border border-[#1E2A3C] rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              {chartMode === 'bar'
                ? 'مقارنة تراكيز المعادن المستخلصة'
                : chartMode === 'radar'
                  ? 'البصمة الرادارية للتركيب المعدني'
                  : 'توزيع الحصص الحجمية للصخور والمعادن'}
            </span>
            <span className="font-mono text-slate-300 tabular-nums">
              المجموع المعروض: {visibleSumPct}%
            </span>
          </div>

          <div className="h-72 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'bar' ? (
                <BarChart
                  data={sortedVisible}
                  layout="vertical"
                  margin={{ top: 8, right: 24, left: 10, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" horizontal={false} />
                  <XAxis
                    type="number"
                    stroke="#94A3B8"
                    fontSize={11}
                    unit={unit === 'pct' ? '%' : ''}
                  />
                  <YAxis
                    type="category"
                    dataKey="chemicalFormula"
                    stroke="#CBD5E1"
                    fontSize={11}
                    width={78}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    contentStyle={{
                      backgroundColor: '#0F1622',
                      borderColor: '#223044',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                    formatter={(value, _name, item) => {
                      const payload = item?.payload as EnrichedMineral | undefined;
                      if (!payload) return [`${value} ${unitLabel}`, 'التركيز'];
                      return [
                        `${payload.percentage}% (${payload.concentrationGkg} g/kg · ${payload.concentrationPpm.toLocaleString()} ppm)`,
                        payload.name,
                      ];
                    }}
                  />
                  <Bar
                    dataKey="displayValue"
                    radius={[0, 4, 4, 0]}
                    onClick={(entry) => {
                      const id = (entry as unknown as EnrichedMineral)?.id;
                      if (id) setSelectedId(id);
                    }}
                    className="cursor-pointer"
                  >
                    {sortedVisible.map((entry) => {
                      const isSelected = activeMineral?.id === entry.id;
                      return (
                        <Cell
                          key={entry.id}
                          fill={entry.colorHex || '#D99B26'}
                          fillOpacity={isSelected ? 1 : 0.78}
                          stroke={isSelected ? '#F8FAFC' : 'none'}
                          strokeWidth={isSelected ? 1.5 : 0}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              ) : chartMode === 'radar' ? (
                <RadarChart cx="50%" cy="50%" outerRadius="74%" data={sortedVisible}>
                  <PolarGrid stroke="#223044" />
                  <PolarAngleAxis
                    dataKey="chemicalFormula"
                    tick={{ fill: '#CBD5E1', fontSize: 11 }}
                  />
                  <PolarRadiusAxis
                    angle={30}
                    tick={{ fill: '#64748B', fontSize: 10 }}
                    stroke="#223044"
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F1622',
                      borderColor: '#223044',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                    formatter={(value, _name, item) => {
                      const payload = item?.payload as EnrichedMineral | undefined;
                      return [
                        `${value} ${unitLabel}`,
                        payload ? payload.name : 'التركيز',
                      ];
                    }}
                  />
                  <Radar
                    name="التركيز المعدني"
                    dataKey="displayValue"
                    stroke="#D99B26"
                    strokeWidth={2}
                    fill="#D99B26"
                    fillOpacity={0.28}
                  />
                </RadarChart>
              ) : (
                <PieChart>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F1622',
                      borderColor: '#223044',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                    formatter={(value, _name, item) => {
                      const payload = item?.payload as EnrichedMineral | undefined;
                      return [
                        `${value} ${unitLabel}`,
                        payload ? `${payload.name} (${payload.chemicalFormula})` : 'المعدن',
                      ];
                    }}
                  />
                  <Pie
                    data={sortedVisible}
                    dataKey="displayValue"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={62}
                    outerRadius={105}
                    paddingAngle={2}
                    onClick={(entry) => {
                      const id = (entry as unknown as EnrichedMineral)?.id;
                      if (id) setSelectedId(id);
                    }}
                    className="cursor-pointer"
                  >
                    {sortedVisible.map((entry) => {
                      const isSelected = activeMineral?.id === entry.id;
                      return (
                        <Cell
                          key={entry.id}
                          fill={entry.colorHex || '#D99B26'}
                          fillOpacity={isSelected ? 1 : 0.82}
                          stroke={isSelected ? '#F8FAFC' : '#080C12'}
                          strokeWidth={isSelected ? 2 : 1.5}
                        />
                      );
                    })}
                  </Pie>
                </PieChart>
              )}
            </ResponsiveContainer>
          </div>

          {/* Active Mineral Geochemical Spotlight */}
          {activeMineral && (
            <div className="bg-[#0F1622] border border-[#223044] rounded p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-100">
                  <span
                    className="w-3 h-3 rounded-xs shrink-0"
                    style={{ backgroundColor: activeMineral.colorHex || '#D99B26' }}
                  />
                  <span>{activeMineral.name}</span>
                  <span className="font-mono text-amber-300" dir="ltr">
                    ({activeMineral.chemicalFormula})
                  </span>
                </div>
                <span className="font-mono text-slate-400" dir="ltr">
                  {activeMineral.spectralBand}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums">
                <div className="bg-[#080C12] border border-[#1A2434] rounded px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-500 font-sans">النسبة المئوية</div>
                  <div className="text-sm font-semibold text-amber-300">
                    {activeMineral.percentage}%
                  </div>
                </div>
                <div className="bg-[#080C12] border border-[#1A2434] rounded px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-500 font-sans">التركيز (غ/كغ)</div>
                  <div className="text-sm font-semibold text-sky-300" dir="ltr">
                    {activeMineral.concentrationGkg} g/kg
                  </div>
                </div>
                <div className="bg-[#080C12] border border-[#1A2434] rounded px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-500 font-sans">جزء في المليون</div>
                  <div className="text-sm font-semibold text-slate-200" dir="ltr">
                    {activeMineral.concentrationPpm.toLocaleString()} ppm
                  </div>
                </div>
              </div>

              <p className="text-slate-400 leading-relaxed pt-0.5">{activeMineral.significance}</p>
            </div>
          )}
        </div>

        {/* Synchronized Interactive Mineral Table */}
        <div className="lg:col-span-6 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-[#223044] text-slate-400">
                <th className="py-2.5 pl-3 font-medium">المعدن / المركب</th>
                <th className="py-2.5 px-2.5 font-medium">الصيغة</th>
                <th className="py-2.5 px-2.5 font-medium">
                  {unit === 'pct' ? 'النسبة %' : 'التركيز g/kg'}
                </th>
                <th className="py-2.5 px-2.5 font-medium">النطاق الطيفي</th>
                <th className="py-2.5 pr-2.5 font-medium">الدلالة الجيولوجية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A2434]">
              {sortedVisible.map((m) => {
                const isSelected = activeMineral?.id === m.id;
                return (
                  <tr
                    key={m.id}
                    onClick={() => setSelectedId(m.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#162338]' : 'hover:bg-[#141E2E]/60'
                    }`}
                  >
                    <td className="py-3 pl-3 font-medium text-slate-100 whitespace-nowrap">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-xs ml-2 align-middle"
                        style={{ backgroundColor: m.colorHex || '#D99B26' }}
                      />
                      {m.name}
                    </td>
                    <td className="py-3 px-2.5 font-mono text-slate-300 whitespace-nowrap" dir="ltr">
                      {m.chemicalFormula}
                    </td>
                    <td className="py-3 px-2.5 font-mono font-semibold text-amber-300 whitespace-nowrap tabular-nums">
                      {unit === 'pct' ? `${m.percentage}%` : `${m.concentrationGkg} g/kg`}
                    </td>
                    <td
                      className="py-3 px-2.5 font-mono text-slate-400 whitespace-nowrap"
                      dir="ltr"
                    >
                      {m.spectralBand}
                    </td>
                    <td className="py-3 pr-2.5 text-slate-300 leading-relaxed">
                      {m.significance}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
