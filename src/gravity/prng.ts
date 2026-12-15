/**
 * Deterministic seeded PRNG (Mulberry32) + Box-Muller Gaussian sampler.
 * Ensures 100% reproducible results across runs and environments for any given random_seed.
 */
export class SeededRng {
  private state: number;
  private spareNormal: number | null = null;

  constructor(seed: number) {
    // Normalize seed to unsigned 32-bit integer
    this.state = (Math.floor(seed) >>> 0) || 1;
  }

  /** Uniform random float in [0, 1) */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform random float in [min, max) */
  uniform(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Standard normal N(0, 1) via Box-Muller transform */
  randn(): number {
    if (this.spareNormal !== null) {
      const val = this.spareNormal;
      this.spareNormal = null;
      return val;
    }
    let u = 0;
    let v = 0;
    while (u <= 1e-12) u = this.next();
    v = this.next();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    const z0 = mag * Math.cos(2.0 * Math.PI * v);
    const z1 = mag * Math.sin(2.0 * Math.PI * v);
    this.spareNormal = z1;
    return z0;
  }

  /** Gaussian N(mean, sigma^2) */
  normal(mean: number, sigma: number): number {
    return mean + sigma * this.randn();
  }

  /** Spawn an independent deterministic child RNG stream */
  fork(salt: number): SeededRng {
    const mixed = (this.state ^ Math.imul(salt | 0, 2654435761)) >>> 0;
    return new SeededRng(mixed || 1);
  }
}

export function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const clamped = Math.max(0, Math.min(1, q));
  const pos = clamped * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const frac = pos - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

export function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return quantileSorted(s, 0.5);
}

export function sampleStd(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  let acc = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m;
    acc += d * d;
  }
  return Math.sqrt(acc / (values.length - 1));
}

export function rms(values: number[]): number {
  if (values.length === 0) return 0;
  let acc = 0;
  for (let i = 0; i < values.length; i++) acc += values[i] * values[i];
  return Math.sqrt(acc / values.length);
}

/** Wilson score 95% confidence interval for binomial proportion k / n */
export function wilsonCi95(k: number, n: number): [number, number] {
  if (n <= 0) return [0, 1];
  const z = 1.959963984540054;
  const z2 = z * z;
  const p = k / n;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}
