import type { SubsurfaceTarget } from '../types/geo';

export type DepthFilterPreset =
  | 'all'
  | 'ultra_shallow'
  | 'shallow'
  | 'medium'
  | 'deep'
  | 'custom';

export interface DepthRangeFilter {
  preset: DepthFilterPreset;
  minDepthM: number;
  maxDepthM: number;
}

export interface DepthPresetMeta {
  id: DepthFilterPreset;
  labelAr: string;
  shortLabelAr: string;
  rangeLabelAr: string;
  hintAr: string;
  accentHex: string;
}

export const DEFAULT_DEPTH_FILTER: DepthRangeFilter = {
  preset: 'all',
  minDepthM: 0,
  maxDepthM: 120,
};

export const DEPTH_FILTER_PRESETS: DepthPresetMeta[] = [
  {
    id: 'all',
    labelAr: 'جميع الأعماق',
    shortLabelAr: 'الكل',
    rangeLabelAr: '0 – ∞ م',
    hintAr: 'إظهار كافة الأهداف تحت السطحية بجميع أعماقها',
    accentHex: '#94A3B8',
  },
  {
    id: 'ultra_shallow',
    labelAr: 'أقل من 2 متر',
    shortLabelAr: '< 2م',
    rangeLabelAr: '< 2 م',
    hintAr: 'أهداف سطحية جداً (قطع بحجم اليد، دفائن ضحلة، قبور قريبة)',
    accentHex: '#34D399',
  },
  {
    id: 'shallow',
    labelAr: '2 إلى 5 متر',
    shortLabelAr: '2–5م',
    rangeLabelAr: '2 – 5 م',
    hintAr: 'أهداف ضحلة (أساسات، فراغات قريبة، غرف مدفونة)',
    accentHex: '#FBBF24',
  },
  {
    id: 'medium',
    labelAr: '5 إلى 20 متر',
    shortLabelAr: '5–20م',
    rangeLabelAr: '5 – 20 م',
    hintAr: 'أهداف متوسطة العمق (أنفاق، سراديب، كتل وتراكيز معدنية)',
    accentHex: '#FB923C',
  },
  {
    id: 'deep',
    labelAr: 'أكثر من 20 متر',
    shortLabelAr: '> 20م',
    rangeLabelAr: '> 20 م',
    hintAr: 'أهداف عميقة (عروق خامات رئيسية، خزانات مياه جوفية)',
    accentHex: '#38BDF8',
  },
  {
    id: 'custom',
    labelAr: 'نطاق مخصص',
    shortLabelAr: 'مخصص',
    rangeLabelAr: 'مخصص',
    hintAr: 'تحديد الحد الأدنى والأقصى للعمق يدوياً بالمتر',
    accentHex: '#C084FC',
  },
];

export function isDepthFilterActive(filter?: DepthRangeFilter | null): boolean {
  if (!filter) return false;
  return filter.preset !== 'all';
}

export function normalizeCustomBounds(minDepthM: number, maxDepthM: number): {
  min: number;
  max: number;
} {
  const safeMin = Number.isFinite(minDepthM) ? Math.max(0, minDepthM) : 0;
  const safeMax = Number.isFinite(maxDepthM) ? Math.max(0, maxDepthM) : 120;
  return {
    min: Math.min(safeMin, safeMax),
    max: Math.max(safeMin, safeMax),
  };
}

export function matchesDepthFilter(
  depthMeters: number,
  filter?: DepthRangeFilter | null
): boolean {
  if (!filter || filter.preset === 'all') return true;
  if (!Number.isFinite(depthMeters)) return true;

  switch (filter.preset) {
    case 'ultra_shallow':
      return depthMeters < 2;
    case 'shallow':
      return depthMeters >= 2 && depthMeters < 5;
    case 'medium':
      return depthMeters >= 5 && depthMeters <= 20;
    case 'deep':
      return depthMeters > 20;
    case 'custom': {
      const { min, max } = normalizeCustomBounds(filter.minDepthM, filter.maxDepthM);
      return depthMeters >= min && depthMeters <= max;
    }
    default:
      return true;
  }
}

export function filterTargetsByDepth<T extends Pick<SubsurfaceTarget, 'depthMeters'>>(
  targets: T[],
  filter?: DepthRangeFilter | null
): T[] {
  if (!filter || filter.preset === 'all') return targets;
  return targets.filter((t) => matchesDepthFilter(t.depthMeters, filter));
}

export function countTargetsByDepthPreset(
  targets: Pick<SubsurfaceTarget, 'depthMeters'>[],
  customFilter?: DepthRangeFilter
): Record<DepthFilterPreset, number> {
  const counts: Record<DepthFilterPreset, number> = {
    all: targets.length,
    ultra_shallow: 0,
    shallow: 0,
    medium: 0,
    deep: 0,
    custom: 0,
  };

  const bounds = customFilter
    ? normalizeCustomBounds(customFilter.minDepthM, customFilter.maxDepthM)
    : { min: 0, max: 5 };

  for (const t of targets) {
    const d = t.depthMeters;
    if (!Number.isFinite(d)) continue;
    if (d < 2) counts.ultra_shallow += 1;
    else if (d < 5) counts.shallow += 1;
    else if (d <= 20) counts.medium += 1;
    else counts.deep += 1;

    if (d >= bounds.min && d <= bounds.max) {
      counts.custom += 1;
    }
  }

  return counts;
}

export function describeDepthFilterAr(filter?: DepthRangeFilter | null): string {
  if (!filter || filter.preset === 'all') return 'جميع الأعماق';
  if (filter.preset === 'ultra_shallow') return 'أقل من 2 م (ضحل جداً)';
  if (filter.preset === 'shallow') return '2 – 5 م (ضحل)';
  if (filter.preset === 'medium') return '5 – 20 م (متوسط)';
  if (filter.preset === 'deep') return 'أكثر من 20 م (عميق)';
  const { min, max } = normalizeCustomBounds(filter.minDepthM, filter.maxDepthM);
  return `${min} – ${max} م`;
}

export function createPresetDepthFilter(
  preset: DepthFilterPreset,
  current?: DepthRangeFilter
): DepthRangeFilter {
  switch (preset) {
    case 'all':
      return { preset: 'all', minDepthM: 0, maxDepthM: 120 };
    case 'ultra_shallow':
      return { preset: 'ultra_shallow', minDepthM: 0, maxDepthM: 2 };
    case 'shallow':
      return { preset: 'shallow', minDepthM: 2, maxDepthM: 5 };
    case 'medium':
      return { preset: 'medium', minDepthM: 5, maxDepthM: 20 };
    case 'deep':
      return { preset: 'deep', minDepthM: 20, maxDepthM: 120 };
    case 'custom':
      return {
        preset: 'custom',
        minDepthM: current ? current.minDepthM : 0,
        maxDepthM: current ? Math.min(120, Math.max(current.maxDepthM, 5)) : 5,
      };
  }
}

export function getSuggested3DSliceDepthM(filter: DepthRangeFilter): number | null {
  switch (filter.preset) {
    case 'ultra_shallow':
      return 2;
    case 'shallow':
      return 5;
    case 'medium':
      return 14;
    case 'deep':
      return 26;
    case 'custom': {
      const { min, max } = normalizeCustomBounds(filter.minDepthM, filter.maxDepthM);
      return Math.max(1, Math.min(100, Math.round((min + max) / 2)));
    }
    default:
      return null;
  }
}
