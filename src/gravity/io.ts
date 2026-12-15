import {
  DEFAULT_GRAVITY_CONFIG,
  type CorrectedStation,
  type GravityPipelineConfig,
  type QcLogEntry,
  type RawGravityStation,
  type CavityShape,
} from './types';

export interface ParsedStationsResult {
  stations: RawGravityStation[];
  errors: string[];
  warnings: string[];
}

function parseBoolField(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === '1' || v === 'yes' || v === 'y' || v === 'base') return true;
  if (v === 'false' || v === '0' || v === 'no' || v === 'n' || v === '') return false;
  return null;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === ',' || ch === ';' || ch === '\t') && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

const REQUIRED_COLUMNS = [
  'station_id',
  'easting_m',
  'northing_m',
  'elevation_m',
  'g_reading_mgal',
  'time_utc',
  'is_base',
] as const;

/**
 * Strictly parses and validates stations.csv per SPEC.md Section 2.1 & 3.1.
 */
export function parseStationsCsv(csvText: string): ParsedStationsResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const stations: RawGravityStation[] = [];

  const rawLines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (rawLines.length < 2) {
    errors.push('ملف stations.csv فارغ أو لا يحتوي على صفوف بيانات بعد الترويسة.');
    return { stations, errors, warnings };
  }

  const headers = splitCsvLine(rawLines[0]).map((h) => h.toLowerCase().trim());
  const colIndex: Record<string, number> = {};
  headers.forEach((h, idx) => {
    colIndex[h] = idx;
  });

  const missingCols = REQUIRED_COLUMNS.filter((c) => colIndex[c] === undefined);
  if (missingCols.length > 0) {
    errors.push(`أعمدة إلزامية مفقودة في stations.csv: ${missingCols.join(', ')}`);
    return { stations, errors, warnings };
  }

  if (colIndex['repeat_group'] === undefined) {
    warnings.push(
      'العمود الموصى به repeat_group غير موجود — لن يُقدّر الضجيج σ من المحطات المكررة ما لم توجد قراءات مكررة.'
    );
  }
  if (colIndex['elevation_sigma_m'] === undefined) {
    warnings.push(
      'العمود الموصى به elevation_sigma_m غير موجود — يُفترض التحقق ميدانياً من أن دقة الارتفاع ≤ 1 سم (RTK GNSS / تاكيومتر).'
    );
  }

  const seenIds = new Set<string>();

  for (let rowIdx = 1; rowIdx < rawLines.length; rowIdx++) {
    const cells = splitCsvLine(rawLines[rowIdx]);
    const lineNum = rowIdx + 1;

    const getCell = (col: string): string => {
      const idx = colIndex[col];
      return idx !== undefined && idx < cells.length ? cells[idx].trim() : '';
    };

    const station_id = getCell('station_id');
    const easting_m = Number(getCell('easting_m'));
    const northing_m = Number(getCell('northing_m'));
    const elevation_m = Number(getCell('elevation_m'));
    const g_reading_mgal = Number(getCell('g_reading_mgal'));
    const time_utc = getCell('time_utc');
    const isBaseParsed = parseBoolField(getCell('is_base'));

    if (!station_id) {
      errors.push(`السطر ${lineNum}: معرّف المحطة station_id فارغ.`);
      continue;
    }
    if (seenIds.has(station_id)) {
      warnings.push(`السطر ${lineNum}: معرّف المحطة ${station_id} مكرر — يُفضّل إعطاء station_id فريد واستخدام repeat_group للمكررات.`);
    }
    seenIds.add(station_id);

    if (!Number.isFinite(easting_m) || !Number.isFinite(northing_m)) {
      errors.push(`السطر ${lineNum} (${station_id}): إحداثيات easting_m / northing_m غير صالحة.`);
      continue;
    }
    if (!Number.isFinite(elevation_m)) {
      errors.push(`السطر ${lineNum} (${station_id}): الارتفاع elevation_m غير صالح.`);
      continue;
    }
    if (!Number.isFinite(g_reading_mgal)) {
      errors.push(`السطر ${lineNum} (${station_id}): قراءة الجاذبية g_reading_mgal غير صالحة.`);
      continue;
    }
    const ts = Date.parse(time_utc);
    if (!time_utc || Number.isNaN(ts)) {
      errors.push(`السطر ${lineNum} (${station_id}): وقت القراءة time_utc غير صالح (مطلوب صيغة ISO-8601 مثل 2026-04-15T08:00:00Z).`);
      continue;
    }
    if (isBaseParsed === null) {
      errors.push(`السطر ${lineNum} (${station_id}): قيمة is_base غير صالحة (استخدم true/false أو 1/0).`);
      continue;
    }

    const repeat_group = getCell('repeat_group') || undefined;
    const elevSigmaRaw = getCell('elevation_sigma_m');
    let elevation_sigma_m: number | undefined;
    if (elevSigmaRaw !== '') {
      const parsed = Number(elevSigmaRaw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        warnings.push(`السطر ${lineNum} (${station_id}): قيمة elevation_sigma_m غير صالحة وتم تجاهلها.`);
      } else {
        elevation_sigma_m = parsed;
      }
    }

    stations.push({
      station_id,
      easting_m,
      northing_m,
      elevation_m,
      g_reading_mgal,
      time_utc: new Date(ts).toISOString(),
      is_base: isBaseParsed,
      repeat_group,
      elevation_sigma_m,
    });
  }

  return { stations, errors, warnings };
}

/**
 * Lightweight, deterministic YAML / JSON config parser supporting SPEC.md Section 2.2 config.yaml.
 */
export function parseConfigYamlOrJson(
  text: string,
  base: GravityPipelineConfig = DEFAULT_GRAVITY_CONFIG
): { config: GravityPipelineConfig; warnings: string[] } {
  const warnings: string[] = [];
  const trimmed = text.trim();
  if (!trimmed) {
    return { config: structuredClone(base), warnings };
  }

  let parsedObj: Record<string, unknown> = {};
  if (trimmed.startsWith('{')) {
    try {
      parsedObj = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      warnings.push('تعذر قراءة JSON في ملف الإعدادات — تم اعتماد الإعدادات الافتراضية.');
      return { config: structuredClone(base), warnings };
    }
  } else {
    parsedObj = parseSimpleYaml(trimmed);
  }

  const cfg: GravityPipelineConfig = structuredClone(base);

  const num = (v: unknown, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const str = (v: unknown, fallback: string): string =>
    typeof v === 'string' && v.trim().length > 0 ? v.trim() : fallback;

  if (parsedObj.survey_id) cfg.survey_id = str(parsedObj.survey_id, cfg.survey_id);
  if (parsedObj.bouguer_density_kg_m3 !== undefined) {
    cfg.bouguer_density_kg_m3 = num(parsedObj.bouguer_density_kg_m3, cfg.bouguer_density_kg_m3);
  } else if (parsedObj.bouguer_density !== undefined) {
    cfg.bouguer_density_kg_m3 = num(parsedObj.bouguer_density, cfg.bouguer_density_kg_m3);
  }
  if (parsedObj.void_density_contrast_kg_m3 !== undefined) {
    cfg.void_density_contrast_kg_m3 = num(parsedObj.void_density_contrast_kg_m3, cfg.void_density_contrast_kg_m3);
  } else if (parsedObj.void_density_contrast !== undefined) {
    cfg.void_density_contrast_kg_m3 = num(parsedObj.void_density_contrast, cfg.void_density_contrast_kg_m3);
  }
  if (parsedObj.tidal_model === 'longman' || parsedObj.tidal_model === 'none') {
    cfg.tidal_model = parsedObj.tidal_model;
  }
  if (
    parsedObj.drift_model === 'linear' ||
    parsedObj.drift_model === 'poly2' ||
    parsedObj.drift_model === 'piecewise'
  ) {
    cfg.drift_model = parsedObj.drift_model;
  }
  if (parsedObj.random_seed !== undefined) {
    cfg.random_seed = Math.floor(num(parsedObj.random_seed, cfg.random_seed));
  }

  const inst = parsedObj.instrument as Record<string, unknown> | undefined;
  if (inst && typeof inst === 'object') {
    cfg.instrument.name = str(inst.name, cfg.instrument.name);
    cfg.instrument.model = str(inst.model, cfg.instrument.model);
    cfg.instrument.scale_factor = num(inst.scale_factor, cfg.instrument.scale_factor);
    cfg.instrument.declared_sigma_mgal = num(
      inst.declared_sigma_mgal,
      cfg.instrument.declared_sigma_mgal
    );
  }

  const dens = parsedObj.density as Record<string, unknown> | undefined;
  if (dens && typeof dens === 'object') {
    cfg.density.host_rock_kg_m3 = num(
      dens.host_rock_kg_m3 ?? dens.value_kg_m3 ?? dens.host,
      cfg.density.host_rock_kg_m3
    );
    cfg.density.host_rock_sigma_kg_m3 = num(
      dens.host_rock_sigma_kg_m3 ?? dens.sigma_kg_m3 ?? dens.sigma,
      cfg.density.host_rock_sigma_kg_m3
    );
  }

  const loc = parsedObj.site_location as Record<string, unknown> | undefined;
  if (loc && typeof loc === 'object') {
    cfg.site_location.latitude_deg = num(loc.latitude_deg ?? loc.lat, cfg.site_location.latitude_deg);
    cfg.site_location.longitude_deg = num(loc.longitude_deg ?? loc.lng, cfg.site_location.longitude_deg);
  }

  const grid = parsedObj.grid as Record<string, unknown> | undefined;
  if (grid && typeof grid === 'object') {
    cfg.grid.nominal_spacing_m = num(grid.nominal_spacing_m ?? grid.spacing_m, cfg.grid.nominal_spacing_m);
  }

  const reg = parsedObj.regional as Record<string, unknown> | undefined;
  if (reg && typeof reg === 'object') {
    const d = Number(reg.degree);
    if (d === 2 || d === 3) cfg.regional.degree = d;
    if (reg.primary_method === 'polynomial' || reg.primary_method === 'upward_continuation') {
      cfg.regional.primary_method = reg.primary_method;
    }
    cfg.regional.upward_continuation_height_m = num(
      reg.upward_continuation_height_m,
      cfg.regional.upward_continuation_height_m
    );
  }

  const inv = parsedObj.inversion as Record<string, unknown> | undefined;
  if (inv && typeof inv === 'object') {
    if (Array.isArray(inv.shapes)) {
      const valid = inv.shapes.filter(
        (s): s is CavityShape => s === 'sphere' || s === 'cylinder' || s === 'prism'
      );
      if (valid.length > 0) cfg.inversion.shapes = valid;
    }
    cfg.inversion.min_depth_m = num(inv.min_depth_m, cfg.inversion.min_depth_m);
    cfg.inversion.max_depth_m = num(inv.max_depth_m, cfg.inversion.max_depth_m);
    cfg.inversion.boundary_margin_m = num(inv.boundary_margin_m, cfg.inversion.boundary_margin_m);
    cfg.inversion.multi_start_count = Math.max(
      10,
      Math.min(200, Math.round(num(inv.multi_start_count, cfg.inversion.multi_start_count)))
    );
    cfg.inversion.mcmc_samples = Math.max(
      200,
      Math.min(5000, Math.round(num(inv.mcmc_samples, cfg.inversion.mcmc_samples)))
    );
  }

  const det = parsedObj.detection as Record<string, unknown> | undefined;
  if (det && typeof det === 'object') {
    cfg.detection.target_false_alarm_alpha = Math.max(
      0.005,
      Math.min(0.25, num(det.target_false_alarm_alpha ?? det.alpha, cfg.detection.target_false_alarm_alpha))
    );
    cfg.detection.null_calibration_trials = Math.max(
      40,
      Math.min(600, Math.round(num(det.null_calibration_trials ?? det.trials, cfg.detection.null_calibration_trials)))
    );
    cfg.detection.outlier_sigma_threshold = Math.max(
      2.0,
      Math.min(6.0, num(det.outlier_sigma_threshold, cfg.detection.outlier_sigma_threshold))
    );
  }

  return { config: cfg, warnings };
}

function parseSimpleYamlScalar(val: string): unknown {
  const v = val.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  if (v.startsWith('[') && v.endsWith(']')) {
    return v
      .slice(1, -1)
      .split(',')
      .map((s) => parseSimpleYamlScalar(s))
      .filter((s) => s !== '');
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v !== '' && !Number.isNaN(Number(v))) return Number(v);
  return v;
}

function parseSimpleYaml(text: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  let currentSection: Record<string, unknown> | null = null;
  let currentKey: string | null = null;

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    // Strip inline comments outside quotes
    const hashIdx = rawLine.indexOf('#');
    const cleanLine = (hashIdx >= 0 ? rawLine.slice(0, hashIdx) : rawLine).replace(/\s+$/, '');
    if (!cleanLine.trim()) continue;

    const indent = cleanLine.length - cleanLine.trimStart().length;
    const content = cleanLine.trim();

    if (content.startsWith('- ') && currentSection && currentKey) {
      const existing = currentSection[currentKey];
      const item = parseSimpleYamlScalar(content.slice(2));
      if (Array.isArray(existing)) {
        existing.push(item);
      } else {
        currentSection[currentKey] = [item];
      }
      continue;
    }

    const colonIdx = content.indexOf(':');
    if (colonIdx < 0) continue;

    const key = content.slice(0, colonIdx).trim();
    const rest = content.slice(colonIdx + 1).trim();

    if (indent === 0) {
      if (rest === '') {
        const section: Record<string, unknown> = {};
        root[key] = section;
        currentSection = section;
        currentKey = null;
      } else {
        root[key] = parseSimpleYamlScalar(rest);
        currentSection = null;
        currentKey = null;
      }
    } else if (currentSection) {
      if (rest === '') {
        currentSection[key] = [];
        currentKey = key;
      } else {
        currentSection[key] = parseSimpleYamlScalar(rest);
        currentKey = key;
      }
    }
  }

  return root;
}

/** Serialize GravityPipelineConfig to clean SPEC Section 2.2 YAML */
export function serializeConfigToYaml(cfg: GravityPipelineConfig): string {
  return [
    `# Microgravity Cavity Detection Pipeline — Config (Phase 1)`,
    `survey_id: "${cfg.survey_id}"`,
    `bouguer_density_kg_m3: ${cfg.bouguer_density_kg_m3}`,
    `void_density_contrast_kg_m3: ${cfg.void_density_contrast_kg_m3}`,
    `tidal_model: "${cfg.tidal_model}"`,
    `drift_model: "${cfg.drift_model}"`,
    `random_seed: ${cfg.random_seed}`,
    ``,
    `instrument:`,
    `  name: "${cfg.instrument.name}"`,
    `  model: "${cfg.instrument.model}"`,
    `  scale_factor: ${cfg.instrument.scale_factor}`,
    `  declared_sigma_mgal: ${cfg.instrument.declared_sigma_mgal}`,
    ``,
    `density:`,
    `  host_rock_kg_m3: ${cfg.density.host_rock_kg_m3}`,
    `  host_rock_sigma_kg_m3: ${cfg.density.host_rock_sigma_kg_m3}`,
    ``,
    `site_location:`,
    `  latitude_deg: ${cfg.site_location.latitude_deg}`,
    `  longitude_deg: ${cfg.site_location.longitude_deg}`,
    ``,
    `grid:`,
    `  nominal_spacing_m: ${cfg.grid.nominal_spacing_m}`,
    ``,
    `regional:`,
    `  degree: ${cfg.regional.degree}`,
    `  primary_method: "${cfg.regional.primary_method}"`,
    `  upward_continuation_height_m: ${cfg.regional.upward_continuation_height_m}`,
    ``,
    `inversion:`,
    `  shapes: [${cfg.inversion.shapes.join(', ')}]`,
    `  min_depth_m: ${cfg.inversion.min_depth_m}`,
    `  max_depth_m: ${cfg.inversion.max_depth_m}`,
    `  boundary_margin_m: ${cfg.inversion.boundary_margin_m}`,
    `  multi_start_count: ${cfg.inversion.multi_start_count}`,
    `  mcmc_samples: ${cfg.inversion.mcmc_samples}`,
    ``,
    `detection:`,
    `  target_false_alarm_alpha: ${cfg.detection.target_false_alarm_alpha}`,
    `  null_calibration_trials: ${cfg.detection.null_calibration_trials}`,
    `  outlier_sigma_threshold: ${cfg.detection.outlier_sigma_threshold}`,
  ].join('\n');
}

/** Export corrected stations table as CSV (SPEC Section 8.2) */
export function exportCorrectedStationsCsv(stations: CorrectedStation[]): string {
  const header = [
    'station_id',
    'easting_m',
    'northing_m',
    'elevation_m',
    'elevation_sigma_m',
    'time_utc',
    'repeat_count',
    'g_raw_scaled_mgal',
    'tide_correction_mgal',
    'drift_correction_mgal',
    'free_air_correction_mgal',
    'bouguer_correction_mgal',
    'terrain_correction_mgal',
    'bouguer_anomaly_mgal',
    'regional_poly_mgal',
    'residual_poly_mgal',
    'regional_uc_mgal',
    'residual_uc_mgal',
    'modeled_cavity_mgal',
    'misfit_mgal',
  ].join(',');

  const rows = stations.map((s) =>
    [
      s.station_id,
      s.easting_m.toFixed(3),
      s.northing_m.toFixed(3),
      s.elevation_m.toFixed(4),
      s.elevation_sigma_m !== null ? s.elevation_sigma_m.toFixed(4) : '',
      s.time_utc,
      s.repeat_count,
      s.g_raw_scaled_mgal.toFixed(6),
      s.tide_correction_mgal.toFixed(6),
      s.drift_correction_mgal.toFixed(6),
      s.free_air_correction_mgal.toFixed(6),
      s.bouguer_correction_mgal.toFixed(6),
      s.terrain_correction_mgal.toFixed(6),
      s.bouguer_anomaly_mgal.toFixed(6),
      s.regional_poly_mgal.toFixed(6),
      s.residual_poly_mgal.toFixed(6),
      s.regional_uc_mgal.toFixed(6),
      s.residual_uc_mgal.toFixed(6),
      s.modeled_cavity_mgal.toFixed(6),
      s.misfit_mgal.toFixed(6),
    ].join(',')
  );

  return [header, ...rows].join('\n');
}

/** Export QC audit log as CSV (SPEC Section 3.1 & 8.2) */
export function exportQcLogCsv(entries: QcLogEntry[]): string {
  const header = [
    'timestamp_utc',
    'station_id',
    'repeat_group',
    'action',
    'reason',
    'observed_mgal',
    'deviation_mgal',
    'threshold_mgal',
  ].join(',');

  const escapeCsv = (s: string): string =>
    s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;

  const rows = entries.map((e) =>
    [
      e.timestamp_utc,
      escapeCsv(e.station_id),
      escapeCsv(e.repeat_group),
      e.action,
      escapeCsv(e.reason),
      e.observed_mgal.toFixed(6),
      e.deviation_mgal !== undefined ? e.deviation_mgal.toFixed(6) : '',
      e.threshold_mgal !== undefined ? e.threshold_mgal.toFixed(6) : '',
    ].join(',')
  );

  return [header, ...rows].join('\n');
}

/**
 * Pure TypeScript synchronous SHA-256 implementation (FIPS 180-4)
 * so input_hash is identical in both Node.js and browser without async/env mismatch.
 */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}
