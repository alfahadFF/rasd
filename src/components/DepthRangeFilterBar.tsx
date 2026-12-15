import { useMemo } from 'react';
import { ArrowDownToLine, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  countTargetsByDepthPreset,
  createPresetDepthFilter,
  DEFAULT_DEPTH_FILTER,
  DEPTH_FILTER_PRESETS,
  describeDepthFilterAr,
  isDepthFilterActive,
  normalizeCustomBounds,
  type DepthFilterPreset,
  type DepthRangeFilter,
} from '../utils/depthFilter';
import type { SubsurfaceTarget } from '../types/geo';

interface DepthRangeFilterBarProps {
  targets: Pick<SubsurfaceTarget, 'depthMeters'>[];
  filter: DepthRangeFilter;
  onChange: (next: DepthRangeFilter) => void;
  variant?: 'docked' | 'compact';
  className?: string;
}

export function DepthRangeFilterBar({
  targets,
  filter,
  onChange,
  variant = 'compact',
  className = '',
}: DepthRangeFilterBarProps) {
  const counts = useMemo(
    () => countTargetsByDepthPreset(targets, filter),
    [targets, filter]
  );

  const active = isDepthFilterActive(filter);
  const visibleCount = counts[filter.preset];
  const shallowCombinedCount = counts.ultra_shallow + counts.shallow;
  const isShallowQuickActive =
    filter.preset === 'custom' && filter.minDepthM === 0 && filter.maxDepthM === 5;

  const activeMeta = useMemo(
    () => DEPTH_FILTER_PRESETS.find((p) => p.id === filter.preset) ?? DEPTH_FILTER_PRESETS[0],
    [filter.preset]
  );

  const handleSelectPreset = (preset: DepthFilterPreset) => {
    onChange(createPresetDepthFilter(preset, filter));
  };

  const handleShallowFocus = () => {
    if (isShallowQuickActive) {
      onChange(DEFAULT_DEPTH_FILTER);
    } else {
      onChange({ preset: 'custom', minDepthM: 0, maxDepthM: 5 });
    }
  };

  const handleMinChange = (raw: string) => {
    const parsed = Number(raw);
    const nextMin = Number.isFinite(parsed) ? Math.max(0, Math.min(200, parsed)) : 0;
    onChange({
      preset: 'custom',
      minDepthM: nextMin,
      maxDepthM: Math.max(nextMin, filter.maxDepthM),
    });
  };

  const handleMaxChange = (raw: string) => {
    const parsed = Number(raw);
    const nextMax = Number.isFinite(parsed) ? Math.max(0, Math.min(200, parsed)) : 5;
    onChange({
      preset: 'custom',
      minDepthM: Math.min(filter.minDepthM, nextMax),
      maxDepthM: nextMax,
    });
  };

  const customBounds = normalizeCustomBounds(filter.minDepthM, filter.maxDepthM);

  if (variant === 'docked') {
    return (
      <div
        dir="rtl"
        className={`rounded-md border border-[#1E2A3C] bg-[#0B1018] p-2.5 space-y-2.5 ${className}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[11px] font-bold text-[#F1F5F9] truncate">
              فلترة الأهداف حسب العمق
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10.5px] font-mono tabular-nums text-emerald-300">
              {visibleCount}/{targets.length}
            </span>
            {active && (
              <button
                type="button"
                onClick={() => onChange(DEFAULT_DEPTH_FILTER)}
                title="إعادة عرض جميع الأعماق"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#243247] bg-[#0E1520] text-[#94A3B8] hover:text-[#F1F5F9] hover:border-amber-500/40 text-[10px] transition-colors"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                الكل
              </button>
            )}
          </div>
        </div>

        {/* One-click Shallow Focus shortcut */}
        <button
          type="button"
          onClick={handleShallowFocus}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded border text-[11px] font-semibold transition-colors ${
            isShallowQuickActive
              ? 'bg-emerald-500/18 border-emerald-400/70 text-emerald-200'
              : 'bg-[#080C12] border-[#1E2A3C] text-[#CBD5E1] hover:border-emerald-500/40 hover:text-emerald-200'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            تركيز سريع على الأهداف الضحلة (≤ 5 م)
          </span>
          <span className="font-mono tabular-nums text-[10.5px] text-emerald-300">
            {shallowCombinedCount}
          </span>
        </button>

        {/* Depth Band Grid */}
        <div className="grid grid-cols-3 gap-1">
          {DEPTH_FILTER_PRESETS.map((preset) => {
            const isSelected = filter.preset === preset.id && !isShallowQuickActive;
            const count = counts[preset.id];
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                title={preset.hintAr}
                className={`flex flex-col items-center justify-center px-1.5 py-1.5 rounded border text-center transition-colors ${
                  isSelected
                    ? 'bg-amber-500/15 border-amber-400/75 text-amber-200'
                    : 'bg-[#080C12] border-[#1E2A3C] text-[#CBD5E1] hover:border-[#334155]'
                }`}
              >
                <span className="text-[11px] font-bold font-mono tabular-nums whitespace-nowrap">
                  {preset.shortLabelAr}
                </span>
                <span
                  className={`text-[9.5px] font-mono tabular-nums ${
                    isSelected
                      ? 'text-amber-300'
                      : count > 0
                        ? 'text-[#94A3B8]'
                        : 'text-[#475569]'
                  }`}
                >
                  {preset.id === 'custom' ? 'يدوي' : `${count} هدف`}
                </span>
              </button>
            );
          })}
        </div>

        {/* Custom Min/Max Range Editor */}
        {filter.preset === 'custom' && (
          <div className="rounded border border-purple-500/35 bg-[#080C12] p-2 space-y-2">
            <div className="flex items-center justify-between text-[10.5px] text-purple-200">
              <span className="flex items-center gap-1 font-semibold">
                <SlidersHorizontal className="w-3 h-3 text-purple-400" />
                نطاق العمق المخصص
              </span>
              <span className="font-mono tabular-nums text-purple-300" dir="ltr">
                {customBounds.min}m – {customBounds.max}m
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="block text-[10px] text-[#94A3B8] mb-0.5">من عمق (م)</span>
                <input
                  type="number"
                  min={0}
                  max={200}
                  step={0.5}
                  value={filter.minDepthM}
                  onChange={(e) => handleMinChange(e.target.value)}
                  dir="ltr"
                  className="w-full px-2 py-1 rounded border border-[#243247] bg-[#0B1018] text-[#F1F5F9] font-mono tabular-nums text-[11.5px] focus:outline-none focus:border-purple-400"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] text-[#94A3B8] mb-0.5">إلى عمق (م)</span>
                <input
                  type="number"
                  min={0}
                  max={200}
                  step={0.5}
                  value={filter.maxDepthM}
                  onChange={(e) => handleMaxChange(e.target.value)}
                  dir="ltr"
                  className="w-full px-2 py-1 rounded border border-[#243247] bg-[#0B1018] text-[#F1F5F9] font-mono tabular-nums text-[11.5px] focus:outline-none focus:border-purple-400"
                />
              </label>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-[#94A3B8] shrink-0">سقف العمق:</span>
              <input
                type="range"
                min={1}
                max={80}
                step={1}
                value={Math.min(80, Math.max(1, filter.maxDepthM))}
                onChange={(e) => handleMaxChange(e.target.value)}
                className="flex-1 accent-purple-400 h-1 cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* Active Band Description / Empty Guidance */}
        <div className="text-[10.5px] leading-relaxed text-[#94A3B8] border-t border-[#1E2A3C] pt-1.5">
          {targets.length > 0 && visibleCount === 0 ? (
            <div className="flex items-center justify-between gap-2 text-amber-300">
              <span>لا توجد أهداف ضمن نطاق {describeDepthFilterAr(filter)}.</span>
              <button
                type="button"
                onClick={() => onChange(DEFAULT_DEPTH_FILTER)}
                className="underline text-amber-200 hover:text-white shrink-0"
              >
                عرض الكل
              </button>
            </div>
          ) : (
            <span>
              <strong className="text-[#CBD5E1]">{describeDepthFilterAr(filter)}:</strong>{' '}
              {activeMeta.hintAr}
            </span>
          )}
        </div>
      </div>
    );
  }

  // Compact single-strip scientific layout (for 3D HUD, Cross-Section, and Results table)
  return (
    <div dir="rtl" className={`space-y-1.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#94A3B8] ml-1 whitespace-nowrap">
            <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-400" />
            نطاق العمق:
          </span>

          {DEPTH_FILTER_PRESETS.map((preset) => {
            const isSelected = filter.preset === preset.id && !isShallowQuickActive;
            const count = counts[preset.id];
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                title={preset.hintAr}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'bg-amber-500/18 border-amber-400/75 text-amber-200'
                    : 'bg-[#080C12] border-[#1E2A3C] text-[#CBD5E1] hover:border-[#334155]'
                }`}
              >
                <span className="font-mono tabular-nums">{preset.shortLabelAr}</span>
                {preset.id !== 'custom' && (
                  <span
                    className={`text-[10px] font-mono tabular-nums ${
                      isSelected ? 'text-amber-300' : 'text-[#64748B]'
                    }`}
                  >
                    ({count})
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleShallowFocus}
            title="تركيز فوري على الأهداف الضحلة حتى 5 أمتار"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold whitespace-nowrap transition-colors ${
              isShallowQuickActive
                ? 'bg-emerald-500/20 border-emerald-400/75 text-emerald-200'
                : 'bg-[#080C12] border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10'
            }`}
          >
            <span>ضحلة ≤ 5م</span>
            <span className="font-mono tabular-nums text-[10px]">({shallowCombinedCount})</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[11px]">
          <span className="font-mono tabular-nums text-[#94A3B8]">
            المعروض:{' '}
            <strong className={visibleCount > 0 ? 'text-emerald-300' : 'text-amber-300'}>
              {visibleCount}
            </strong>{' '}
            / {targets.length}
          </span>
          {active && (
            <button
              type="button"
              onClick={() => onChange(DEFAULT_DEPTH_FILTER)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#243247] bg-[#0B1018] text-[#94A3B8] hover:text-white text-[10.5px]"
            >
              <RotateCcw className="w-3 h-3" />
              إلغاء الفلتر
            </button>
          )}
        </div>
      </div>

      {filter.preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-purple-500/35 bg-[#080C12] px-2.5 py-1.5 text-[11px]">
          <span className="text-purple-300 font-semibold whitespace-nowrap">العمق المخصص:</span>
          <label className="inline-flex items-center gap-1 text-[#94A3B8]">
            <span>من</span>
            <input
              type="number"
              min={0}
              max={200}
              step={0.5}
              value={filter.minDepthM}
              onChange={(e) => handleMinChange(e.target.value)}
              dir="ltr"
              className="w-16 px-1.5 py-0.5 rounded border border-[#243247] bg-[#0B1018] text-[#F1F5F9] font-mono tabular-nums text-[11px] focus:outline-none focus:border-purple-400"
            />
            <span>م</span>
          </label>
          <label className="inline-flex items-center gap-1 text-[#94A3B8]">
            <span>إلى</span>
            <input
              type="number"
              min={0}
              max={200}
              step={0.5}
              value={filter.maxDepthM}
              onChange={(e) => handleMaxChange(e.target.value)}
              dir="ltr"
              className="w-16 px-1.5 py-0.5 rounded border border-[#243247] bg-[#0B1018] text-[#F1F5F9] font-mono tabular-nums text-[11px] focus:outline-none focus:border-purple-400"
            />
            <span>م</span>
          </label>
          <input
            type="range"
            min={1}
            max={80}
            step={1}
            value={Math.min(80, Math.max(1, filter.maxDepthM))}
            onChange={(e) => handleMaxChange(e.target.value)}
            className="w-28 accent-purple-400 h-1 cursor-pointer"
          />
          <span className="font-mono tabular-nums text-purple-300 text-[10.5px]" dir="ltr">
            [{customBounds.min}m – {customBounds.max}m]
          </span>
        </div>
      )}
    </div>
  );
}
