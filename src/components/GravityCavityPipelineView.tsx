import { ownerFetch } from '../firebase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_BENCHMARK_REQUEST,
} from '../gravity/benchmark';
import {
  gridScatteredFieldMinimumCurvature,
  type RegularGrid2D,
} from '../gravity/gridding';
import {
  exportCorrectedStationsCsv,
  exportQcLogCsv,
  serializeConfigToYaml,
} from '../gravity/io';
import {
  DEFAULT_GRAVITY_CONFIG,
  type BenchmarkReport,
  type BenchmarkRequest,
  type CavityShape,
  type DemTerrainPoint,
  type GravityDetection,
  type GravityPipelineConfig,
  type GravityPipelineOutput,
  type SyntheticGroundTruthSpec,
} from '../gravity/types';
import type { SiteAnalysisReport } from '../types/geo';

interface GravityCavityPipelineViewProps {
  activeReport?: SiteAnalysisReport | null;
}

type PipelineSubTab = 'input' | 'results' | 'qc' | 'benchmark';

const SHAPE_LABELS_AR: Record<CavityShape, string> = {
  sphere: 'كرة فراغية (Sphere)',
  cylinder: 'أسطوانة أفقية / نفق (Cylinder)',
  prism: 'موشور مستطيل / غرفة (Prism)',
};

const SCENARIO_LABELS_AR: Record<SyntheticGroundTruthSpec['scenario'], string> = {
  sphere_cavity: 'كرة فراغية معلومة (R=2.4م، عمق 6م)',
  horizontal_tunnel: 'نفق أسطواني أفقي (طول 14م، عمق 6.5م)',
  rectangular_room: 'غرفة مستطيلة (5.2×4×2.8م، عمق 6م)',
  null_no_cavity: 'مسح خالٍ بلا تجويف (اختبار الإنذار الكاذب)',
};

/** Scientific diverging colormap (blue = negative gravity void, light neutral = 0, red = positive) */
function sampleDivergingColor(norm: number): [number, number, number] {
  // norm in [-1, 1]
  const t = Math.max(-1, Math.min(1, norm));
  if (t < 0) {
    const u = 1 + t; // 0 (deep blue) -> 1 (neutral dark slate)
    const r = Math.round(14 + u * (226 - 14));
    const g = Math.round(78 + u * (232 - 78));
    const b = Math.round(186 + u * (240 - 186));
    return [r, g, b];
  }
  const u = t; // 0 (neutral) -> 1 (deep crimson)
  const r = Math.round(226 + u * (200 - 226));
  const g = Math.round(232 + u * (42 - 232));
  const b = Math.round(240 + u * (48 - 240));
  return [r, g, b];
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface GravityPanelCanvasProps {
  title: string;
  subtitle: string;
  grid: RegularGrid2D;
  stations: Array<{ x: number; y: number }>;
  symmetricScale?: boolean;
  detection?: GravityDetection | null;
  groundTruth?: SyntheticGroundTruthSpec['cavity'] | null;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}

const GravityPanelCanvas: React.FC<GravityPanelCanvasProps> = ({
  title,
  subtitle,
  grid,
  stations,
  symmetricScale = true,
  detection,
  groundTruth,
  canvasRef,
}) => {
  const localRef = useRef<HTMLCanvasElement | null>(null);
  const ref = canvasRef ?? localRef;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 420;
    const H = 360;
    canvas.width = W;
    canvas.height = H;

    // Background
    ctx.fillStyle = '#090E16';
    ctx.fillRect(0, 0, W, H);

    const padLeft = 46;
    const padRight = 64;
    const padTop = 36;
    const padBottom = 34;
    const plotW = W - padLeft - padRight;
    const plotH = H - padTop - padBottom;

    // Value scale in µGal (1 mGal = 1000 µGal)
    const minU = grid.minVal * 1000;
    const maxU = grid.maxVal * 1000;
    const absMax = Math.max(1e-3, Math.max(Math.abs(minU), Math.abs(maxU)));
    const scaleMin = symmetricScale ? -absMax : minU;
    const scaleMax = symmetricScale ? absMax : Math.max(minU + 1e-3, maxU);

    // Draw rasterized minimum-curvature grid
    const img = ctx.createImageData(Math.round(plotW), Math.round(plotH));
    const iw = img.width;
    const ih = img.height;

    for (let py = 0; py < ih; py++) {
      // North is top -> iy = grid.ny - 1 at py = 0
      const fy = (1 - py / Math.max(1, ih - 1)) * (grid.ny - 1);
      const y0 = Math.floor(fy);
      const y1 = Math.min(grid.ny - 1, y0 + 1);
      const ty = fy - y0;

      for (let px = 0; px < iw; px++) {
        const fx = (px / Math.max(1, iw - 1)) * (grid.nx - 1);
        const x0 = Math.floor(fx);
        const x1 = Math.min(grid.nx - 1, x0 + 1);
        const tx = fx - x0;

        const v00 = grid.values[y0 * grid.nx + x0];
        const v10 = grid.values[y0 * grid.nx + x1];
        const v01 = grid.values[y1 * grid.nx + x0];
        const v11 = grid.values[y1 * grid.nx + x1];
        const valMgal =
          (1 - ty) * ((1 - tx) * v00 + tx * v10) +
          ty * ((1 - tx) * v01 + tx * v11);
        const valU = valMgal * 1000;

        const norm = symmetricScale
          ? valU / absMax
          : ((valU - scaleMin) / (scaleMax - scaleMin)) * 2 - 1;
        const [r, g, b] = sampleDivergingColor(norm);
        const idx = (py * iw + px) * 4;
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, padLeft, padTop);

    // Plot border
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(padLeft, padTop, plotW, plotH);

    const toPxX = (x: number) =>
      padLeft + ((x - grid.minX) / Math.max(1e-6, grid.maxX - grid.minX)) * plotW;
    const toPxY = (y: number) =>
      padTop + (1 - (y - grid.minY) / Math.max(1e-6, grid.maxY - grid.minY)) * plotH;

    // Original survey station dots (SPEC 3.7: inversion runs strictly on these points)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.45)';
    ctx.lineWidth = 0.7;
    for (const s of stations) {
      const sx = toPxX(s.x);
      const sy = toPxY(s.y);
      ctx.beginPath();
      ctx.arc(sx, sy, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Ground truth crosshair (only when testing synthetic ground truth)
    if (groundTruth) {
      const gx = toPxX(groundTruth.x_m);
      const gy = toPxY(groundTruth.y_m);
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(gx - 7, gy);
      ctx.lineTo(gx + 7, gy);
      ctx.moveTo(gx, gy - 7);
      ctx.lineTo(gx, gy + 7);
      ctx.stroke();
    }

    // Detected cavity location + MCMC 90% CI uncertainty box/ellipse
    if (detection) {
      const dx = toPxX(detection.x_m);
      const dy = toPxY(detection.y_m);
      const xLo = toPxX(detection.ci90.x[0]);
      const xHi = toPxX(detection.ci90.x[1]);
      const yLo = toPxY(detection.ci90.y[1]); // north is smaller py
      const yHi = toPxY(detection.ci90.y[0]);

      const rx = Math.max(3, 0.5 * Math.abs(xHi - xLo));
      const ry = Math.max(3, 0.5 * Math.abs(yHi - yLo));

      ctx.save();
      ctx.strokeStyle = detection.decision === 'cavity' ? '#FBBF24' : '#94A3B8';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.ellipse(dx, dy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = detection.decision === 'cavity' ? '#F59E0B' : '#CBD5E1';
      ctx.strokeStyle = '#090E16';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Colorbar on right
    const cbX = padLeft + plotW + 12;
    const cbW = 12;
    for (let i = 0; i < plotH; i++) {
      const frac = 1 - i / Math.max(1, plotH - 1); // 1 top -> 0 bottom
      const norm = frac * 2 - 1;
      const [r, g, b] = sampleDivergingColor(norm);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(cbX, padTop + i, cbW, 1.5);
    }
    ctx.strokeStyle = '#334155';
    ctx.strokeRect(cbX, padTop, cbW, plotH);

    // Colorbar labels (µGal)
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${scaleMax.toFixed(1)}`, cbX + cbW + 4, padTop + 8);
    ctx.fillText(`${((scaleMax + scaleMin) / 2).toFixed(1)}`, cbX + cbW + 4, padTop + plotH / 2 + 3);
    ctx.fillText(`${scaleMin.toFixed(1)}`, cbX + cbW + 4, padTop + plotH);
    ctx.fillStyle = '#94A3B8';
    ctx.fillText('µGal', cbX, padTop - 6);

    // Axis ticks (local meters from origin)
    ctx.fillStyle = '#94A3B8';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    const spanX = grid.maxX - grid.minX;
    const spanY = grid.maxY - grid.minY;
    ctx.fillText('0m', padLeft, padTop + plotH + 14);
    ctx.fillText(`${(spanX / 2).toFixed(0)}m`, padLeft + plotW / 2, padTop + plotH + 14);
    ctx.fillText(`${spanX.toFixed(0)}m`, padLeft + plotW, padTop + plotH + 14);
    ctx.fillText('Easting ΔX (m)', padLeft + plotW / 2, H - 6);

    ctx.textAlign = 'right';
    ctx.fillText(`${spanY.toFixed(0)}m`, padLeft - 6, padTop + 8);
    ctx.fillText(`${(spanY / 2).toFixed(0)}m`, padLeft - 6, padTop + plotH / 2 + 3);
    ctx.fillText('0m', padLeft - 6, padTop + plotH);

    // Title
    ctx.fillStyle = '#F1F5F9';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(title, padLeft, 18);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillText(subtitle, padLeft, 30);
  }, [grid, stations, symmetricScale, detection, groundTruth, title, subtitle, ref]);

  return (
    <canvas
      ref={ref}
      className="w-full h-auto rounded-md border border-[#1E2A3C] bg-[#090E16]"
    />
  );
};

export const GravityCavityPipelineView: React.FC<GravityCavityPipelineViewProps> = ({
  activeReport,
}) => {
  const [subTab, setSubTab] = useState<PipelineSubTab>('input');
  const [stationsCsv, setStationsCsv] = useState<string>('');
  const [config, setConfig] = useState<GravityPipelineConfig>(() =>
    structuredClone(DEFAULT_GRAVITY_CONFIG)
  );
  const [configYaml, setConfigYaml] = useState<string>(() =>
    serializeConfigToYaml(DEFAULT_GRAVITY_CONFIG)
  );
  const [useYamlEditor, setUseYamlEditor] = useState<boolean>(false);
  const [attachReportDem, setAttachReportDem] = useState<boolean>(false);

  // Explicit synthetic ground truth tracking (null whenever user uploads/enters real field data)
  const [syntheticTruth, setSyntheticTruth] = useState<SyntheticGroundTruthSpec | null>(null);
  const [syntheticLoading, setSyntheticLoading] = useState<boolean>(false);

  // Pipeline execution state
  const [running, setRunning] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<GravityPipelineOutput | null>(null);
  const [selectedShapeIdx, setSelectedShapeIdx] = useState<number>(0);
  const [showRawJson, setShowRawJson] = useState<boolean>(false);

  // Benchmark state
  const [benchReq, setBenchReq] = useState<BenchmarkRequest>(() =>
    structuredClone(DEFAULT_BENCHMARK_REQUEST)
  );
  const [benchRunning, setBenchRunning] = useState<boolean>(false);
  const [benchReport, setBenchReport] = useState<BenchmarkReport | null>(null);
  const [benchError, setBenchError] = useState<string | null>(null);

  // Canvas refs for multi-panel PNG export (SPEC 8.2)
  const canvasObservedRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRegionalRef = useRef<HTMLCanvasElement | null>(null);
  const canvasResidualRef = useRef<HTMLCanvasElement | null>(null);
  const canvasModeledRef = useRef<HTMLCanvasElement | null>(null);
  const canvasMisfitRef = useRef<HTMLCanvasElement | null>(null);

  const updateConfig = (updater: (prev: GravityPipelineConfig) => GravityPipelineConfig) => {
    setConfig((prev) => {
      const next = updater(structuredClone(prev));
      setConfigYaml(serializeConfigToYaml(next));
      return next;
    });
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setStationsCsv(text);
      setSyntheticTruth(null); // User real file — clear synthetic label
      setErrorMsg(null);
    };
    reader.readAsText(file);
  };

  const handleYamlFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setConfigYaml(text);
      setUseYamlEditor(true);
      setErrorMsg(null);
    };
    reader.readAsText(file);
  };

  const handleLoadSyntheticSample = async (
    scenario: SyntheticGroundTruthSpec['scenario']
  ) => {
    setSyntheticLoading(true);
    setErrorMsg(null);
    try {
      const res = await ownerFetch('/api/gravity/synthetic-sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenario,
          random_seed: config.random_seed,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر توليد عينة الاختبار التركيبي.');
      setStationsCsv(data.stationsCsv);
      setConfig(data.config);
      setConfigYaml(data.configYaml);
      setSyntheticTruth(data.groundTruth);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل عينة الاختبار.');
    } finally {
      setSyntheticLoading(false);
    }
  };

  const handleRunPipeline = async () => {
    if (!stationsCsv.trim()) {
      setErrorMsg(
        'يرجى رفع ملف المحطات الحقيقي stations.csv أولاً، أو تحميل إحدى عينات الاختبار التركيبي المعلومة الحقيقة.'
      );
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    try {
      // Optional local DEM points converted from activeReport if user opted in
      let demPoints: DemTerrainPoint[] | undefined;
      if (attachReportDem && activeReport?.dem?.points?.length) {
        const refLat = activeReport.coordinates.lat;
        const refLng = activeReport.coordinates.lng;
        const mPerLat = 111132;
        const mPerLng = 111320 * Math.cos((refLat * Math.PI) / 180);
        // Align DEM around first station centroid if UTM coordinates exist; otherwise local offset
        demPoints = activeReport.dem.points.map((pt) => ({
          easting_m: (pt.lng - refLng) * mPerLng,
          northing_m: (pt.lat - refLat) * mPerLat,
          elevation_m: pt.elevation,
          cell_size_m: Math.max(5, Math.round((activeReport.radiusMeters * 2) / activeReport.dem.gridSize)),
        }));
      }

      const res = await ownerFetch('/api/gravity/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationsCsv,
          configYaml: useYamlEditor ? configYaml : undefined,
          config: useYamlEditor ? undefined : config,
          demPoints,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل تشغيل خط معالجة الجاذبية الدقيقة.');

      setResult(data as GravityPipelineOutput);
      const bestI = (data as GravityPipelineOutput).detections.findIndex(
        (d) => d.shape === (data as GravityPipelineOutput).best_shape
      );
      setSelectedShapeIdx(bestI >= 0 ? bestI : 0);
      setSubTab('results');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تشغيل خط المعالجة.');
    } finally {
      setRunning(false);
    }
  };

  const handleRunBenchmark = async () => {
    setBenchRunning(true);
    setBenchError(null);
    try {
      const res = await ownerFetch('/api/gravity/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(benchReq),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر تشغيل الاختبار المرجعي.');
      setBenchReport(data as BenchmarkReport);
    } catch (err) {
      setBenchError(err instanceof Error ? err.message : 'تعذر تشغيل الاختبار المرجعي.');
    } finally {
      setBenchRunning(false);
    }
  };

  // Precompute minimum-curvature 2D grids strictly for visualization (SPEC 3.7)
  const visualGrids = useMemo(() => {
    if (!result || result.corrected_stations.length < 4) return null;
    const xs = result.corrected_stations.map((s) => s.easting_m);
    const ys = result.corrected_stations.map((s) => s.northing_m);
    const meanBouguer =
      result.corrected_stations.reduce((acc, s) => acc + s.bouguer_anomaly_mgal, 0) /
      result.corrected_stations.length;
    const obsCentered = result.corrected_stations.map(
      (s) => s.bouguer_anomaly_mgal - meanBouguer
    );
    const regCentered = result.corrected_stations.map(
      (s) => s.regional_poly_mgal - meanBouguer
    );
    const residual = result.corrected_stations.map((s) => s.residual_poly_mgal);
    const modeled = result.corrected_stations.map((s) => s.modeled_cavity_mgal);
    const misfit = result.corrected_stations.map((s) => s.misfit_mgal);

    return {
      stations: result.corrected_stations.map((s) => ({ x: s.easting_m, y: s.northing_m })),
      observed: gridScatteredFieldMinimumCurvature(xs, ys, obsCentered, 44, 44),
      regional: gridScatteredFieldMinimumCurvature(xs, ys, regCentered, 44, 44),
      residual: gridScatteredFieldMinimumCurvature(xs, ys, residual, 44, 44),
      modeled: gridScatteredFieldMinimumCurvature(xs, ys, modeled, 44, 44),
      misfit: gridScatteredFieldMinimumCurvature(xs, ys, misfit, 44, 44),
    };
  }, [result]);

  const activeDetection: GravityDetection | null =
    result?.detections[selectedShapeIdx] ?? result?.detections[0] ?? null;

  const handleExportCompositePng = () => {
    if (!result) return;
    const canvases = [
      canvasObservedRef.current,
      canvasRegionalRef.current,
      canvasResidualRef.current,
      canvasModeledRef.current,
      canvasMisfitRef.current,
    ].filter((c): c is HTMLCanvasElement => Boolean(c));
    if (canvases.length === 0) return;

    const cols = 3;
    const rows = 2;
    const cw = 420;
    const ch = 360;
    const pad = 16;
    const headerH = 74;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = cols * cw + (cols + 1) * pad;
    outCanvas.height = headerH + rows * ch + (rows + 1) * pad;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#070B12';
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(
      `Microgravity Cavity Pipeline — ${result.survey_id} (${result.pipeline_version})`,
      pad,
      30
    );
    ctx.fillStyle = '#94A3B8';
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    const det = activeDetection;
    ctx.fillText(
      `hash=${result.input_hash.slice(0, 16)} | sigma=${(result.qc.sigma_mgal * 1000).toFixed(2)} uGal (${result.qc.sigma_source}) | ΔChi²=${det ? det.delta_chi2.toFixed(1) : '-'} vs T=${det ? det.threshold.toFixed(1) : '-'} | Decision=${det ? det.decision.toUpperCase() : '-'}`,
      pad,
      54
    );

    canvases.forEach((c, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = pad + col * (cw + pad);
      const y = headerH + pad + row * (ch + pad);
      ctx.drawImage(c, x, y, cw, ch);
    });

    const url = outCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.survey_id.toLowerCase()}_gravity_maps.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const toggleShape = (shape: CavityShape) => {
    updateConfig((prev) => {
      const exists = prev.inversion.shapes.includes(shape);
      const next = exists
        ? prev.inversion.shapes.filter((s) => s !== shape)
        : [...prev.inversion.shapes, shape];
      prev.inversion.shapes = next.length > 0 ? next : ['sphere'];
      return prev;
    });
  };

  return (
    <div className="min-h-full bg-[#090E16] text-slate-100 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Scientific Header */}
        <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1.5">
              <h1 className="text-lg sm:text-xl font-bold text-slate-50 flex items-center gap-2">
                <Activity className="w-5 h-5 text-amber-400 shrink-0" />
                <span>راصد ألفا — تحليل الجاذبية الدقيق وكشف التجاويف</span>
              </h1>
              <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
                يعالج ملفات المحطات الميدانية (<span className="font-mono text-slate-300">stations.csv</span>) وإعدادات المسح (<span className="font-mono text-slate-300">config.yaml</span>)
                بتصحيحات فيزيائية قياسية (الانجراف، المدّ والجزر Longman، الارتفاع الحر، Bouguer، والطبوغرافيا)، ويقدّر الضجيج σ من المحطات المكررة، ثم ينفّذ عكساً متعدد البدايات (Variable Projection + MCMC 90% CI) ومعايرة عتبة ΔChi².
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="px-3 py-2 rounded-md bg-[#090E16] border border-[#1E2A3C] text-[11px] font-mono text-slate-300">
                <span className="text-slate-500 block">النطاق الفيزيائي</span>
                <span className="text-amber-300 font-semibold">كرة · نفق · غرفة (≤ 15 م)</span>
              </div>
            </div>
          </div>

          {/* Sub-navigation Tabs */}
          <div className="mt-5 pt-3 border-t border-[#1E2A3C] flex items-center gap-2 overflow-x-auto">
            {(
              [
                { id: 'input', label: '1. الإدخال والإعدادات (CSV / YAML)', icon: Upload },
                { id: 'results', label: '2. نتائج الكشف والخرائط وعدم اليقين', icon: Layers },
                { id: 'qc', label: '3. الجودة والتدقيق وقائمة التحقق (15)', icon: ClipboardCheck },
                { id: 'benchmark', label: '4. الاختبار المرجعي (Benchmark 6.2/6.3)', icon: BarChart3 },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                    active
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/50'
                      : 'bg-[#0A101A] text-slate-400 hover:text-slate-100 border-[#1E2A3C]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Global Error Alert */}
        {errorMsg && (
          <div className="bg-rose-950/60 border border-rose-500/40 rounded-lg p-3.5 flex items-start justify-between gap-3 text-xs text-rose-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <pre className="whitespace-pre-wrap font-sans leading-relaxed">{errorMsg}</pre>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-rose-300 hover:text-white underline shrink-0"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* ==================== SUB-TAB 1: INPUT & CONFIG ==================== */}
        {subTab === 'input' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Right/Main Column: CSV & Synthetic Ground Truth Loader */}
            <div className="lg:col-span-7 space-y-4">
              {/* Explicit Synthetic Test Dataset Selector (clearly labeled!) */}
              <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
                    <FlaskConical className="w-4 h-4 text-sky-400" />
                    <span>تحميل عينة اختبار تركيبي معلومة الحقيقة (للتحقق من دقة النظام فقط)</span>
                  </div>
                  {syntheticLoading && <Loader2 className="w-4 h-4 animate-spin text-sky-400" />}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  لا يولّد النظام أي بيانات ميدانية تلقائياً. ارفع ملف المسح الحقيقي <span className="font-mono text-slate-300">stations.csv</span> أدناه، أو حمّل إحدى عينات الاختبار التركيبي المعلومة الحقيقة (بمدّ Longman وانجراف ومكررات وضجيج معلوم) للتحقق الشفاف من استرجاع الموقع والعمق ورفض المسوحات الخالية.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      'sphere_cavity',
                      'horizontal_tunnel',
                      'rectangular_room',
                      'null_no_cavity',
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      disabled={syntheticLoading}
                      onClick={() => handleLoadSyntheticSample(sc)}
                      className={`text-right px-3 py-2 rounded-md border text-xs font-medium transition-colors ${
                        syntheticTruth?.scenario === sc
                          ? 'bg-sky-500/15 border-sky-500/60 text-sky-200'
                          : 'bg-[#090E16] border-[#1E2A3C] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {SCENARIO_LABELS_AR[sc]}
                    </button>
                  ))}
                </div>

                {syntheticTruth && (
                  <div className="bg-sky-950/40 border border-sky-500/40 rounded-md p-3 text-[11px] text-sky-200 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>وضع الاختبار التركيبي النشط — بيانات معلومة الحقيقة وليست قياسات ميدانية حقيقية</span>
                    </div>
                    <div className="font-mono text-sky-300/90 tabular-nums">
                      {syntheticTruth.cavity ? (
                        <>
                          الحقيقة المرجعية: الشكل={syntheticTruth.cavity.shape} · E={syntheticTruth.cavity.x_m.toFixed(2)}م · N={syntheticTruth.cavity.y_m.toFixed(2)}م · العمق={syntheticTruth.cavity.depth_m.toFixed(2)}م · الكتلة={syntheticTruth.cavity.mass_kg.toFixed(0)} كغ · σ={(syntheticTruth.noise_sigma_mgal * 1000).toFixed(1)} µGal
                        </>
                      ) : (
                        <>
                          الحقيقة المرجعية: مسح خالٍ تماماً من أي تجويف (Null Control) · σ={(syntheticTruth.noise_sigma_mgal * 1000).toFixed(1)} µGal — المتوقع رفض الكشف (rejected).
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* stations.csv Input & Upload */}
              <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-100">
                      ملف المحطات الميدانية (<span className="font-mono text-amber-300">stations.csv</span>)
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      الأعمدة الإلزامية: station_id, easting_m, northing_m, elevation_m, g_reading_mgal, time_utc, is_base (+ اختياري: repeat_group, elevation_sigma_m)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#162032] hover:bg-[#1E2C44] border border-[#26364F] text-xs font-medium text-slate-100">
                      <Upload className="w-3.5 h-3.5 text-amber-400" />
                      <span>رفع stations.csv</span>
                      <input
                        type="file"
                        accept=".csv,.txt"
                        onChange={handleCsvFileUpload}
                        className="hidden"
                      />
                    </label>
                    {stationsCsv && (
                      <button
                        type="button"
                        onClick={() => downloadTextFile('stations.csv', stationsCsv, 'text/csv;charset=utf-8')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#090E16] hover:bg-[#162032] border border-[#1E2A3C] text-xs text-slate-300"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>حفظ CSV</span>
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  value={stationsCsv}
                  onChange={(e) => {
                    setStationsCsv(e.target.value);
                    setSyntheticTruth(null);
                  }}
                  rows={12}
                  dir="ltr"
                  spellCheck={false}
                  placeholder={
                    'station_id,easting_m,northing_m,elevation_m,g_reading_mgal,time_utc,is_base,repeat_group,elevation_sigma_m\nBASE-1,772397.0,3575097.0,582.400,979482.5012,2026-04-15T06:00:00Z,true,,0.005\nS-001,772400.0,3575100.0,582.410,979482.4998,2026-04-15T06:04:00Z,false,RG-01,0.008'
                  }
                  className="w-full rounded-md bg-[#070B12] border border-[#1E2A3C] focus:border-amber-500 p-3 font-mono text-[11px] text-slate-200 placeholder:text-slate-600 focus:outline-none leading-relaxed"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
                  <span>
                    عدد الأسطر غير الفارغة:{' '}
                    <strong className="text-slate-200">
                      {stationsCsv ? stationsCsv.trim().split(/\r?\n/).filter(Boolean).length : 0}
                    </strong>
                  </span>
                  {activeReport?.dem && (
                    <label className="inline-flex items-center gap-2 cursor-pointer text-slate-300 font-sans">
                      <input
                        type="checkbox"
                        checked={attachReportDem}
                        onChange={(e) => setAttachReportDem(e.target.checked)}
                        className="accent-amber-500"
                      />
                      <span>إرفاق نموذج DEM للموقع النشط للتصحيح الطبوغرافي</span>
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* Left Column: Structured config.yaml Controls + Execute CTA */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-100">
                    إعدادات المسح والعكس (<span className="font-mono text-amber-300">config.yaml</span>)
                  </h2>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer px-2.5 py-1 rounded bg-[#162032] hover:bg-[#1E2C44] border border-[#26364F] text-[11px] text-slate-200">
                      رفع YAML
                      <input
                        type="file"
                        accept=".yaml,.yml,.json,.txt"
                        onChange={handleYamlFileUpload}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setUseYamlEditor((v) => !v)}
                      className="px-2.5 py-1 rounded bg-[#090E16] border border-[#1E2A3C] text-[11px] text-amber-300 hover:border-amber-500/50"
                    >
                      {useYamlEditor ? 'عرض الحقول المنظمة' : 'تحرير YAML خام'}
                    </button>
                  </div>
                </div>

                {useYamlEditor ? (
                  <textarea
                    value={configYaml}
                    onChange={(e) => setConfigYaml(e.target.value)}
                    rows={18}
                    dir="ltr"
                    spellCheck={false}
                    className="w-full rounded-md bg-[#070B12] border border-[#1E2A3C] focus:border-amber-500 p-3 font-mono text-[11px] text-slate-200 focus:outline-none"
                  />
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">معرّف المسح (survey_id)</span>
                        <input
                          type="text"
                          dir="ltr"
                          value={config.survey_id}
                          onChange={(e) => updateConfig((c) => ({ ...c, survey_id: e.target.value }))}
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2.5 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">البذرة العشوائية (random_seed)</span>
                        <input
                          type="number"
                          dir="ltr"
                          value={config.random_seed}
                          onChange={(e) =>
                            updateConfig((c) => ({ ...c, random_seed: Number(e.target.value) || 1 }))
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2.5 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">كثافة الصخر (kg/m³)</span>
                        <input
                          type="number"
                          dir="ltr"
                          value={config.density.host_rock_kg_m3}
                          onChange={(e) =>
                            updateConfig((c) => {
                              const v = Number(e.target.value) || 2300;
                              c.density.host_rock_kg_m3 = v;
                              c.void_density_contrast_kg_m3 = -Math.abs(v);
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">عدم يقين الكثافة (±σ)</span>
                        <input
                          type="number"
                          dir="ltr"
                          value={config.density.host_rock_sigma_kg_m3}
                          onChange={(e) =>
                            updateConfig((c) => {
                              c.density.host_rock_sigma_kg_m3 = Number(e.target.value) || 0;
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">كثافة Bouguer</span>
                        <input
                          type="number"
                          dir="ltr"
                          value={config.bouguer_density_kg_m3}
                          onChange={(e) =>
                            updateConfig((c) => ({
                              ...c,
                              bouguer_density_kg_m3: Number(e.target.value) || 2670,
                            }))
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">نموذج المدّ</span>
                        <select
                          value={config.tidal_model}
                          onChange={(e) =>
                            updateConfig((c) => ({
                              ...c,
                              tidal_model: e.target.value as 'longman' | 'none',
                            }))
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 text-xs text-slate-100"
                        >
                          <option value="longman">Longman (1959)</option>
                          <option value="none">بدون تصحيح مدّ</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">نموذج الانجراف</span>
                        <select
                          value={config.drift_model}
                          onChange={(e) =>
                            updateConfig((c) => ({
                              ...c,
                              drift_model: e.target.value as 'linear' | 'poly2' | 'piecewise',
                            }))
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 text-xs text-slate-100"
                        >
                          <option value="linear">خطي (Linear)</option>
                          <option value="piecewise">متعدد القطع</option>
                          <option value="poly2">درجة ثانية</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">درجة الإقليمي</span>
                        <select
                          value={config.regional.degree}
                          onChange={(e) =>
                            updateConfig((c) => {
                              c.regional.degree = Number(e.target.value) === 3 ? 3 : 2;
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 text-xs text-slate-100"
                        >
                          <option value={2}>كثير حدود درجة 2</option>
                          <option value={3}>كثير حدود درجة 3</option>
                        </select>
                      </label>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[11px] text-slate-400 block">الأشكال المختبرة في العكس (SPEC 4)</span>
                      <div className="flex flex-wrap gap-2">
                        {(['sphere', 'cylinder', 'prism'] as const).map((sh) => {
                          const active = config.inversion.shapes.includes(sh);
                          return (
                            <button
                              key={sh}
                              type="button"
                              onClick={() => toggleShape(sh)}
                              className={`px-2.5 py-1.5 rounded border text-[11px] font-medium transition-colors ${
                                active
                                  ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                                  : 'bg-[#070B12] border-[#1E2A3C] text-slate-400'
                              }`}
                            >
                              {SHAPE_LABELS_AR[sh]}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">أدنى عمق (م)</span>
                        <input
                          type="number"
                          step="0.5"
                          dir="ltr"
                          value={config.inversion.min_depth_m}
                          onChange={(e) =>
                            updateConfig((c) => {
                              c.inversion.min_depth_m = Number(e.target.value) || 1.5;
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">أقصى عمق (م)</span>
                        <input
                          type="number"
                          step="0.5"
                          dir="ltr"
                          value={config.inversion.max_depth_m}
                          onChange={(e) =>
                            updateConfig((c) => {
                              c.inversion.max_depth_m = Number(e.target.value) || 15;
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">بدايات العكس (≥50)</span>
                        <input
                          type="number"
                          min={50}
                          max={200}
                          dir="ltr"
                          value={config.inversion.multi_start_count}
                          onChange={(e) =>
                            updateConfig((c) => {
                              c.inversion.multi_start_count = Math.max(50, Number(e.target.value) || 50);
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">الإنذار الكاذب α</span>
                        <input
                          type="number"
                          step="0.01"
                          min={0.01}
                          max={0.2}
                          dir="ltr"
                          value={config.detection.target_false_alarm_alpha}
                          onChange={(e) =>
                            updateConfig((c) => {
                              c.detection.target_false_alarm_alpha = Number(e.target.value) || 0.05;
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">تجارب المعايرة Null</span>
                        <input
                          type="number"
                          min={40}
                          max={500}
                          step={20}
                          dir="ltr"
                          value={config.detection.null_calibration_trials}
                          onChange={(e) =>
                            updateConfig((c) => {
                              c.detection.null_calibration_trials = Number(e.target.value) || 120;
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-slate-400">عينات MCMC</span>
                        <input
                          type="number"
                          min={400}
                          max={4000}
                          step={200}
                          dir="ltr"
                          value={config.inversion.mcmc_samples}
                          onChange={(e) =>
                            updateConfig((c) => {
                              c.inversion.mcmc_samples = Number(e.target.value) || 1200;
                              return c;
                            })
                          }
                          className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-xs text-slate-100"
                        />
                      </label>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={running || !stationsCsv.trim()}
                  onClick={handleRunPipeline}
                  className="w-full py-2.5 px-4 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  {running ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جاري تنفيذ التصحيحات والعكس متعدد البدايات ومعايرة العتبة...</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      <span>تشغيل خط المعالجة الدقيق (POST /api/gravity/analyze)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SUB-TAB 2: RESULTS, MAPS & UNCERTAINTY ==================== */}
        {subTab === 'results' && (
          <>
            {!result || !activeDetection ? (
              <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-10 text-center space-y-3">
                <Layers className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm text-slate-300 font-semibold">
                  لم يتم تشغيل خط المعالجة بعد
                </p>
                <p className="text-xs text-slate-400">
                  انتقل إلى تبويب «الإدخال والإعدادات» لرفع ملف المحطات أو تحميل عينة اختبار تركيبي ثم تشغيل المعالجة.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Decision Banner + Export Bar */}
                <div
                  className={`rounded-lg border p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 ${
                    activeDetection.decision === 'cavity'
                      ? 'bg-emerald-950/30 border-emerald-500/40'
                      : 'bg-slate-900/80 border-slate-700'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      {activeDetection.decision === 'cavity' ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      ) : (
                        <XCircle className="w-5 h-5 text-slate-400" />
                      )}
                      <span className="text-base font-bold text-slate-50">
                        {activeDetection.decision === 'cavity'
                          ? `قرار الكشف: رصد تجويف مطابق للمعايير (${SHAPE_LABELS_AR[activeDetection.shape]})`
                          : 'قرار الكشف: مرفوض (لا يوجد دليل إحصائي كافٍ فوق عتبة الإنذار الكاذب)'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-300">
                      <span>
                        ΔChi² = <strong className="text-amber-300">{activeDetection.delta_chi2.toFixed(2)}</strong>
                      </span>
                      <span>
                        العتبة المعايرة T = <strong className="text-slate-100">{activeDetection.threshold.toFixed(2)}</strong>
                      </span>
                      <span>
                        p-value = <strong>{activeDetection.p_value_empirical.toFixed(4)}</strong>
                      </span>
                      <span>
                        الإنذار الكاذب ={' '}
                        <strong className="text-sky-300">
                          {(result.null_calibration.empirical_far_fraction * 100).toFixed(1)}% [95% CI: {(result.null_calibration.empirical_far_ci95[0] * 100).toFixed(1)}%–{(result.null_calibration.empirical_far_ci95[1] * 100).toFixed(1)}%]
                        </strong>
                      </span>
                      <span>
                        معدل/كم² = <strong>{result.false_alarm_rate_per_km2.toFixed(1)}</strong>
                      </span>
                    </div>
                  </div>

                  {/* Section 8 Exports */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${result.survey_id.toLowerCase()}_results.json`,
                          JSON.stringify(result, null, 2),
                          'application/json'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#162032] hover:bg-[#1E2C44] border border-[#26364F] text-xs font-medium text-slate-100"
                    >
                      <Code2 className="w-3.5 h-3.5 text-amber-400" />
                      <span>JSON (8.1)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${result.survey_id.toLowerCase()}_corrected_stations.csv`,
                          exportCorrectedStationsCsv(result.corrected_stations),
                          'text/csv;charset=utf-8'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#162032] hover:bg-[#1E2C44] border border-[#26364F] text-xs font-medium text-slate-100"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                      <span>المحطات CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${result.survey_id.toLowerCase()}_qc_log.csv`,
                          exportQcLogCsv(result.qc_log),
                          'text/csv;charset=utf-8'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#162032] hover:bg-[#1E2C44] border border-[#26364F] text-xs font-medium text-slate-100"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5 text-sky-400" />
                      <span>qc_log.csv</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCompositePng}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>خرائط PNG</span>
                    </button>
                  </div>
                </div>

                {/* Mandatory Scientific Disclaimer (SPEC Section 15) */}
                <div className="bg-amber-950/30 border border-amber-500/35 rounded-lg px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-200">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    تحذير صريح (البند 15): هذه المخرجات ناتج عكس إحصائي لقياسات الجاذبية الدقيقة ولا تُغني بأي حال عن التحقق الميداني الأعمى أو الحفر الاختباري المصرح به. جميع الأرقام محسوبة حتمياً من البيانات دون أي تدخل من نموذج لغوي.
                  </span>
                </div>

                {/* Synthetic Ground Truth Comparison (ONLY shown when running synthetic test sample) */}
                {syntheticTruth && (
                  <div className="bg-sky-950/30 border border-sky-500/40 rounded-lg p-3.5 text-xs text-sky-200 space-y-1">
                    <div className="font-bold">مقارنة الاسترجاع مع الحقيقة التركيبية المعلومة (Synthetic Verification):</div>
                    {syntheticTruth.cavity ? (
                      <div className="font-mono tabular-nums text-[11px] flex flex-wrap gap-x-5 gap-y-1">
                        <span>
                          خطأ الموقع الأفقي:{' '}
                          <strong className="text-white">
                            {Math.hypot(
                              activeDetection.x_m - syntheticTruth.cavity.x_m,
                              activeDetection.y_m - syntheticTruth.cavity.y_m
                            ).toFixed(3)}{' '}
                            م
                          </strong>
                        </span>
                        <span>
                          خطأ العمق:{' '}
                          <strong className="text-white">
                            {(
                              (Math.abs(activeDetection.depth_m - syntheticTruth.cavity.depth_m) /
                                syntheticTruth.cavity.depth_m) *
                              100
                            ).toFixed(1)}
                            %
                          </strong>{' '}
                          (المسترجع {activeDetection.depth_m.toFixed(2)} م مقابل {syntheticTruth.cavity.depth_m.toFixed(2)} م)
                        </span>
                        <span>
                          خطأ الكتلة:{' '}
                          <strong className="text-white">
                            {(
                              (Math.abs(activeDetection.mass_kg - syntheticTruth.cavity.mass_kg) /
                                Math.abs(syntheticTruth.cavity.mass_kg)) *
                              100
                            ).toFixed(1)}
                            %
                          </strong>
                        </span>
                      </div>
                    ) : (
                      <div className="font-mono text-[11px]">
                        عينة خالية (Null Control): قرار النظام = <strong>{activeDetection.decision}</strong> (الصحيح: rejected).
                      </div>
                    )}
                  </div>
                )}

                {/* Multi-Shape Comparison Table + MCMC 90% CI */}
                <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-slate-100">
                      نتائج العكس متعدد الأشكال وفواصل الثقة الخلفية (MCMC 90% CI)
                    </h2>
                    <span className="text-[11px] font-mono text-slate-400">
                      σ = {(result.qc.sigma_mgal * 1000).toFixed(2)} µGal ({result.qc.sigma_source === 'repeat_stations' ? 'من المكررات' : 'ضجيج معلن'})
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right border-collapse">
                      <thead>
                        <tr className="border-b border-[#1E2A3C] text-slate-400 text-[11px]">
                          <th className="py-2 px-2.5">النموذج</th>
                          <th className="py-2 px-2.5">القرار</th>
                          <th className="py-2 px-2.5">ΔChi² / العتبة</th>
                          <th className="py-2 px-2.5">العمق (م) [CI 90%]</th>
                          <th className="py-2 px-2.5">الموقع E / N (م)</th>
                          <th className="py-2 px-2.5">نقص الكتلة (طن)</th>
                          <th className="py-2 px-2.5">نصف القطر المكافئ [CI 90%]</th>
                          <th className="py-2 px-2.5">RMS Misfit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#182232] font-mono tabular-nums">
                        {result.detections.map((det, idx) => {
                          const isSelected = idx === selectedShapeIdx;
                          return (
                            <tr
                              key={det.shape}
                              onClick={() => setSelectedShapeIdx(idx)}
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-amber-500/10' : 'hover:bg-[#121B2B]'
                              }`}
                            >
                              <td className="py-2.5 px-2.5 font-sans font-semibold text-slate-100">
                                {SHAPE_LABELS_AR[det.shape]}
                              </td>
                              <td className="py-2.5 px-2.5">
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                    det.decision === 'cavity'
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                      : 'bg-slate-800 text-slate-300 border border-slate-600'
                                  }`}
                                >
                                  {det.decision === 'cavity' ? 'CAVITY' : 'REJECTED'}
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5 text-amber-300">
                                {det.delta_chi2.toFixed(1)} / {det.threshold.toFixed(1)}
                              </td>
                              <td className="py-2.5 px-2.5 text-slate-100">
                                {det.depth_m.toFixed(2)}{' '}
                                <span className="text-slate-400">
                                  [{det.ci90.depth[0].toFixed(2)}–{det.ci90.depth[1].toFixed(2)}]
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5 text-slate-200">
                                {det.x_m.toFixed(2)} / {det.y_m.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-2.5 text-sky-300">
                                {(det.mass_kg / 1000).toFixed(1)} t
                              </td>
                              <td className="py-2.5 px-2.5 text-slate-100">
                                {det.equivalent_radius_m.toFixed(2)} م{' '}
                                <span className="text-slate-400">
                                  [{det.ci90.equivalent_radius_m[0].toFixed(2)}–{det.ci90.equivalent_radius_m[1].toFixed(2)}]
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5 text-slate-300">
                                {(det.rms_misfit_mgal * 1000).toFixed(2)} µGal
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* 4 Decision Checks + Geometry Details + Secondary Solutions */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#1E2A3C]">
                    <div className="bg-[#090E16] border border-[#1E2A3C] rounded-md p-3 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-200">معايير القرار الأربعة (البند 5.3)</div>
                      {[
                        { ok: activeDetection.decision_checks.above_threshold, label: 'ΔChi² أعلى من العتبة المعايرة' },
                        { ok: activeDetection.decision_checks.negative_mass, label: 'الكتلة سالبة (نقص كتلة / فراغ)' },
                        { ok: activeDetection.decision_checks.inside_survey_bounds, label: 'الموقع داخل حدود المسح' },
                        { ok: activeDetection.decision_checks.within_depth_bounds, label: 'العمق ضمن الحدود المعلنة' },
                      ].map((chk, i) => (
                        <div key={i} className="flex items-center gap-2 text-[11px]">
                          {chk.ok ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          )}
                          <span className={chk.ok ? 'text-slate-200' : 'text-rose-300'}>{chk.label}</span>
                        </div>
                      ))}
                    </div>

                    <div className="bg-[#090E16] border border-[#1E2A3C] rounded-md p-3 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-200">حساسية فصل الحقل الإقليمي (البند 3.6)</div>
                      <div className="text-[11px] text-slate-400">
                        مقارنة كثير الحدود (درجة {result.regional_comparison.polynomial_degree}) مقابل الاستمرار الصاعد ({result.regional_comparison.upward_continuation_height_m} م):
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-slate-200 space-y-0.5">
                        <div>إزاحة الموقع الأفقي: {result.regional_comparison.horizontal_shift_m.toFixed(2)} م</div>
                        <div>إزاحة العمق: {result.regional_comparison.depth_shift_m.toFixed(2)} م</div>
                        <div>
                          التقييم:{' '}
                          <span
                            className={
                              result.regional_comparison.sensitivity_assessment === 'stable'
                                ? 'text-emerald-400 font-bold'
                                : result.regional_comparison.sensitivity_assessment === 'moderate_shift'
                                  ? 'text-amber-300 font-bold'
                                  : 'text-rose-400 font-bold'
                            }
                          >
                            {result.regional_comparison.sensitivity_assessment === 'stable'
                              ? 'مستقر بين الطريقتين'
                              : result.regional_comparison.sensitivity_assessment === 'moderate_shift'
                                ? 'حساسية متوسطة'
                                : 'حساسية عالية — راجع الحقل الإقليمي'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-[#090E16] border border-[#1E2A3C] rounded-md p-3 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-200">الحلول الثانوية — فحص عدم الوحدانية (البند 5.1)</div>
                      {activeDetection.secondary_solutions.length === 0 ? (
                        <div className="text-[11px] text-emerald-300/90">
                          لم يُرصد حد أدنى محلي ثانوي منافس على مسافة ≥ 1.5 م من الحل الأساسي.
                        </div>
                      ) : (
                        <div className="space-y-1 font-mono text-[11px] tabular-nums text-slate-300">
                          {activeDetection.secondary_solutions.map((sec, idx) => (
                            <div key={idx} className="flex items-center justify-between border-b border-[#182232] pb-1">
                              <span>
                                #{idx + 2}: z={sec.depth_m.toFixed(1)}م (بُعد {sec.distance_from_primary_m.toFixed(1)}م)
                              </span>
                              <span className="text-amber-300">ΔChi²={sec.delta_chi2.toFixed(1)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 5-Panel Minimum-Curvature Visualization Maps (SPEC 3.7 & 8.2) */}
                {visualGrids && (
                  <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-slate-100">
                          خرائط الجاذبية الدقيقة (استيفاء Minimum Curvature للعرض فقط — العكس على المحطات الأصلية)
                        </h2>
                        <p className="text-[11px] text-slate-400">
                          النقاط السوداء = المحطات الأصلية · الدائرة المتقطعة الذهبية = فاصل الثقة 90% MCMC · الزائد الأخضر = الحقيقة التركيبية عند الاختبار فقط.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                      <GravityPanelCanvas
                        canvasRef={canvasObservedRef}
                        title="1. Bouguer Anomaly (Observed)"
                        subtitle="الشذوذ المرصود بعد التصحيحات (مُمركز حول المتوسط)"
                        grid={visualGrids.observed}
                        stations={visualGrids.stations}
                        symmetricScale={true}
                      />
                      <GravityPanelCanvas
                        canvasRef={canvasRegionalRef}
                        title={`2. Regional Field (Poly Deg ${result.config.regional.degree})`}
                        subtitle="الحقل الإقليمي المحلول خطياً داخل Variable Projection"
                        grid={visualGrids.regional}
                        stations={visualGrids.stations}
                        symmetricScale={true}
                      />
                      <GravityPanelCanvas
                        canvasRef={canvasResidualRef}
                        title="3. Residual Anomaly + 90% CI"
                        subtitle="الشذوذ المتبقي (الأزرق = نقص كتلة / تجويف محتمل)"
                        grid={visualGrids.residual}
                        stations={visualGrids.stations}
                        symmetricScale={true}
                        detection={activeDetection}
                        groundTruth={syntheticTruth?.cavity ?? null}
                      />
                      <GravityPanelCanvas
                        canvasRef={canvasModeledRef}
                        title={`4. Modeled Cavity (${result.best_shape})`}
                        subtitle="الاستجابة الجاذبية للنموذج المعكوس الأفضل"
                        grid={visualGrids.modeled}
                        stations={visualGrids.stations}
                        symmetricScale={true}
                        detection={activeDetection}
                      />
                      <GravityPanelCanvas
                        canvasRef={canvasMisfitRef}
                        title="5. Residual Misfit (Data - Model)"
                        subtitle="البقايا بعد طرح الإقليمي + التجويف (يفترض أن تكون ضجيجاً أبيض)"
                        grid={visualGrids.misfit}
                        stations={visualGrids.stations}
                        symmetricScale={true}
                      />
                    </div>
                  </div>
                )}

                {/* Collapsible Verbatim Section 8.1 JSON */}
                <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowRawJson((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-bold text-slate-200"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Code2 className="w-4 h-4 text-amber-400" />
                      <span>عرض مخرجات JSON الخام المطابقة للبند 8.1 (مُنتَجة حتمياً دون LLM)</span>
                    </span>
                    <span className="text-amber-300">{showRawJson ? 'إخفاء' : 'إظهار'}</span>
                  </button>
                  {showRawJson && (
                    <pre
                      dir="ltr"
                      className="max-h-96 overflow-auto rounded-md bg-[#070B12] border border-[#1E2A3C] p-3 text-[11px] font-mono text-slate-300"
                    >
                      {JSON.stringify(
                        {
                          survey_id: result.survey_id,
                          pipeline_version: result.pipeline_version,
                          input_hash: result.input_hash,
                          config: result.config,
                          qc: result.qc,
                          detections: result.detections,
                          false_alarm_rate_per_km2: result.false_alarm_rate_per_km2,
                          false_alarm_ci95_per_km2: result.false_alarm_ci95_per_km2,
                          limitations: result.limitations,
                        },
                        null,
                        2
                      )}
                    </pre>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* ==================== SUB-TAB 3: QC LOG & SECTION 15 CHECKLIST ==================== */}
        {subTab === 'qc' && (
          <>
            {!result ? (
              <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-10 text-center text-xs text-slate-400">
                شغّل خط المعالجة أولاً لعرض مؤشرات الجودة وسجل التدقيق وقائمة التحقق قبل الإعلان.
              </div>
            ) : (
              <div className="space-y-5">
                {/* QC Metrics Grid */}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                  {[
                    {
                      label: 'الضجيج التجريبي σ',
                      value: `${(result.qc.sigma_mgal * 1000).toFixed(2)} µGal`,
                      sub: result.qc.sigma_source === 'repeat_stations' ? `من ${result.qc.repeat_pairs_used} مكررات` : 'ضجيج معلن (تحذير)',
                    },
                    {
                      label: 'بقايا الانجراف RMS',
                      value: `${(result.qc.drift_residual_rms_mgal * 1000).toFixed(2)} µGal`,
                      sub: `المعدل ${(result.qc.drift_rate_mgal_per_hr * 1000).toFixed(1)} µGal/س`,
                    },
                    {
                      label: 'نطاق تصحيح المدّ',
                      value: `${(result.qc.tidal_correction_range_mgal * 1000).toFixed(1)} µGal`,
                      sub: result.config.tidal_model === 'longman' ? 'Longman 1959' : 'معطّل',
                    },
                    {
                      label: 'محطات المسح الصالحة',
                      value: String(result.qc.survey_stations_count),
                      sub: `أساس: ${result.qc.base_readings_count} · مستبعد: ${result.qc.removed_stations}`,
                    },
                    {
                      label: 'التصحيح الطبوغرافي',
                      value: result.qc.terrain_correction_applied
                        ? `${(result.qc.terrain_correction_max_mgal * 1000).toFixed(1)} µGal`
                        : 'غير مرفق',
                      sub: `فرق الارتفاع ${(result.qc.bounds_m.max_elev - result.qc.bounds_m.min_elev).toFixed(2)} م`,
                    },
                    {
                      label: 'بصمة الإدخال SHA-256',
                      value: result.input_hash.slice(0, 12),
                      sub: `بذرة ${result.config.random_seed}`,
                    },
                  ].map((m, i) => (
                    <div
                      key={i}
                      className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-3 space-y-1"
                    >
                      <div className="text-[11px] text-slate-400">{m.label}</div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-100">
                        {m.value}
                      </div>
                      <div className="text-[10px] text-slate-500">{m.sub}</div>
                    </div>
                  ))}
                </div>

                {/* QC Warnings */}
                {result.qc.warnings.length > 0 && (
                  <div className="bg-amber-950/30 border border-amber-500/40 rounded-lg p-4 space-y-2">
                    <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      <span>تحذيرات الجودة (QC Warnings — {result.qc.warnings.length})</span>
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-xs text-amber-100/90">
                      {result.qc.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Section 15 Pre-Announcement Checklist */}
                <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
                    <ShieldCheck className="w-4 h-4 text-amber-400" />
                    <span>قائمة التحقق الإلزامية قبل إعلان أي نتيجة (SPEC.md البند 15)</span>
                  </div>
                  <div className="divide-y divide-[#182232]">
                    {result.checklist_status.map((item) => (
                      <div key={item.id} className="py-2.5 flex items-start gap-3 text-xs">
                        {item.passed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        )}
                        <div className="space-y-0.5">
                          <div className={item.passed ? 'text-slate-100 font-semibold' : 'text-amber-200 font-semibold'}>
                            {item.label_ar}
                          </div>
                          <div className="text-[11px] text-slate-400">{item.note_ar}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audit Log Table (qc_log) */}
                <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-100">
                      سجل التدقيق (<span className="font-mono text-amber-300">qc_log</span> — {result.qc_log.length} قيد)
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${result.survey_id.toLowerCase()}_qc_log.csv`,
                          exportQcLogCsv(result.qc_log),
                          'text/csv;charset=utf-8'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#162032] border border-[#26364F] text-xs text-slate-200"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تصدير qc_log.csv</span>
                    </button>
                  </div>
                  {result.qc_log.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      لا توجد محطات مكررة أو قرارات إزالة مسجّلة في هذا الملف.
                    </p>
                  ) : (
                    <div className="overflow-x-auto max-h-72 overflow-y-auto">
                      <table className="w-full text-xs text-right border-collapse">
                        <thead>
                          <tr className="border-b border-[#1E2A3C] text-[11px] text-slate-400">
                            <th className="py-1.5 px-2">المحطة</th>
                            <th className="py-1.5 px-2">المجموعة</th>
                            <th className="py-1.5 px-2">الإجراء</th>
                            <th className="py-1.5 px-2">الفرق (µGal)</th>
                            <th className="py-1.5 px-2">السبب</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#182232] text-[11px]">
                          {result.qc_log.map((entry, idx) => (
                            <tr key={idx}>
                              <td className="py-1.5 px-2 font-mono text-slate-200">{entry.station_id}</td>
                              <td className="py-1.5 px-2 font-mono text-slate-400">{entry.repeat_group}</td>
                              <td className="py-1.5 px-2">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-mono ${
                                    entry.action === 'removed'
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : 'bg-sky-500/15 text-sky-300'
                                  }`}
                                >
                                  {entry.action}
                                </span>
                              </td>
                              <td className="py-1.5 px-2 font-mono tabular-nums text-slate-300">
                                {entry.deviation_mgal !== undefined
                                  ? `${(entry.deviation_mgal * 1000).toFixed(2)}`
                                  : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-slate-300">{entry.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Limitations & Legal Notes (Sections 1 & 14) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-2">
                    <h3 className="text-xs font-bold text-slate-200">القيود والحدود الفيزيائية (البند 1 و 13)</h3>
                    <ul className="list-disc list-inside space-y-1.5 text-[11px] text-slate-400 leading-relaxed">
                      {result.limitations.map((l, i) => (
                        <li key={i}>{l}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-2">
                    <h3 className="text-xs font-bold text-slate-200">قيود قانونية وأمنية (البند 14)</h3>
                    <ul className="list-disc list-inside space-y-1.5 text-[11px] text-slate-400 leading-relaxed">
                      {result.legal_safety_notes.map((l, i) => (
                        <li key={i}>{l}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ==================== SUB-TAB 4: SYNTHETIC BENCHMARK (SECTION 6.2 & 6.3) ==================== */}
        {subTab === 'benchmark' && (
          <div className="space-y-5">
            <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-100">
                    اختبار الأداء المرجعي التركيبي (SPEC.md البند 6.2 و 6.3)
                  </h2>
                  <p className="text-xs text-slate-400">
                    يقيس نسبة الكشف، الإنذار الكاذب خارج العينة مع فاصل ثقة 95%، خطأ الموقع (الوسيط وP90)، خطأ العمق، وخطأ الكتلة عبر الأعماق ومستويات الضجيج والأشكال، ويعرض حالات النجاح والإخفاق بشفافية كاملة.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={benchRunning}
                  onClick={handleRunBenchmark}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-xs shrink-0"
                >
                  {benchRunning ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جاري تنفيذ تجارب المونت كارلو...</span>
                    </>
                  ) : (
                    <>
                      <BarChart3 className="w-4 h-4" />
                      <span>تشغيل Benchmark الآن</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">نصف القطر R (م)</span>
                  <input
                    type="number"
                    step="0.2"
                    min={1}
                    max={5}
                    dir="ltr"
                    value={benchReq.radius_m}
                    onChange={(e) =>
                      setBenchReq((p) => ({ ...p, radius_m: Number(e.target.value) || 2.0 }))
                    }
                    className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">تجارب الكشف / خلية</span>
                  <input
                    type="number"
                    min={15}
                    max={250}
                    step={15}
                    dir="ltr"
                    value={benchReq.detection_trials_per_cell}
                    onChange={(e) =>
                      setBenchReq((p) => ({
                        ...p,
                        detection_trials_per_cell: Number(e.target.value) || 60,
                      }))
                    }
                    className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">تجارب Null / ضجيج</span>
                  <input
                    type="number"
                    min={40}
                    max={500}
                    step={20}
                    dir="ltr"
                    value={benchReq.null_trials_per_noise}
                    onChange={(e) =>
                      setBenchReq((p) => ({
                        ...p,
                        null_trials_per_noise: Number(e.target.value) || 150,
                      }))
                    }
                    className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">تباعد المحطات (م)</span>
                  <input
                    type="number"
                    step="0.2"
                    min={1.5}
                    max={4}
                    dir="ltr"
                    value={benchReq.spacing_m}
                    onChange={(e) =>
                      setBenchReq((p) => ({ ...p, spacing_m: Number(e.target.value) || 2.4 }))
                    }
                    className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">طول الشبكة (م)</span>
                  <input
                    type="number"
                    min={16}
                    max={40}
                    dir="ltr"
                    value={benchReq.grid_size_m}
                    onChange={(e) =>
                      setBenchReq((p) => ({ ...p, grid_size_m: Number(e.target.value) || 24 }))
                    }
                    className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">البذرة (seed)</span>
                  <input
                    type="number"
                    dir="ltr"
                    value={benchReq.random_seed}
                    onChange={(e) =>
                      setBenchReq((p) => ({ ...p, random_seed: Number(e.target.value) || 20260415 }))
                    }
                    className="w-full bg-[#070B12] border border-[#1E2A3C] rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                </label>
              </div>
            </div>

            {benchError && (
              <div className="bg-rose-950/50 border border-rose-500/40 rounded-lg p-3 text-xs text-rose-200">
                {benchError}
              </div>
            )}

            {benchReport && (
              <div className="space-y-4">
                {/* Section 6.3 Acceptance Criteria Scorecard */}
                <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-100">
                      تقييم معايير القبول الفيزيائية
                    </h3>
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`px-2.5 py-0.5 rounded font-bold ${
                          benchReport.overall_passed
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                        }`}
                      >
                        {benchReport.overall_passed ? 'جميع المعايير مستوفاة' : 'استيفاء جزئي — راجع التفاصيل'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {benchReport.acceptance_checks.map((chk, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-md border text-xs flex items-start justify-between gap-3 ${
                          chk.passed
                            ? 'bg-emerald-950/20 border-emerald-500/30'
                            : 'bg-rose-950/20 border-rose-500/30'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold text-slate-100">{chk.criterion_ar}</div>
                          <div className="text-[11px] font-mono text-slate-400">
                            المستهدف: {chk.target} · المرصود: <strong className="text-slate-200">{chk.observed}</strong>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                            chk.passed ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {chk.passed ? 'مستوفى' : 'غير مستوفى'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Detailed Benchmark Table */}
                <div className="bg-[#0D1420] border border-[#1E2A3C] rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-100">
                      مصفوفة النتائج التفصيلية (الأعماق 4 / 8 / 12 / 15 م · الضجيج 5 / 10 µGal)
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `microgravity_benchmark_seed_${benchReport.random_seed}.json`,
                          JSON.stringify(benchReport, null, 2),
                          'application/json'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#162032] border border-[#26364F] text-xs text-slate-200"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تصدير JSON</span>
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right border-collapse">
                      <thead>
                        <tr className="border-b border-[#1E2A3C] text-[11px] text-slate-400">
                          <th className="py-2 px-2">الشكل</th>
                          <th className="py-2 px-2">العمق</th>
                          <th className="py-2 px-2">الضجيج</th>
                          <th className="py-2 px-2">ذروة الشذوذ (SNR)</th>
                          <th className="py-2 px-2">نسبة الكشف</th>
                          <th className="py-2 px-2">الإنذار الكاذب [95% CI]</th>
                          <th className="py-2 px-2">خطأ الموقع (وسيط / P90)</th>
                          <th className="py-2 px-2">خطأ العمق (وسيط)</th>
                          <th className="py-2 px-2">خطأ الكتلة (وسيط)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#182232] font-mono tabular-nums text-[11px]">
                        {benchReport.cells.map((cell, idx) => (
                          <tr key={idx} className="hover:bg-[#121B2B]">
                            <td className="py-2 px-2 font-sans text-slate-200">{cell.shape}</td>
                            <td className="py-2 px-2 text-slate-200">{cell.depth_m} م</td>
                            <td className="py-2 px-2 text-slate-300">{(cell.noise_mgal * 1000).toFixed(0)} µGal</td>
                            <td className="py-2 px-2 text-slate-300">
                              {(cell.peak_signal_mgal * 1000).toFixed(1)} µGal ({cell.snr_peak.toFixed(1)}×)
                            </td>
                            <td
                              className={`py-2 px-2 font-bold ${
                                cell.detection_rate_pct >= 80
                                  ? 'text-emerald-400'
                                  : cell.detection_rate_pct >= 40
                                    ? 'text-amber-300'
                                    : 'text-rose-400'
                              }`}
                            >
                              {cell.detection_rate_pct.toFixed(1)}% ({cell.detected_count}/{cell.trials})
                            </td>
                            <td className="py-2 px-2 text-sky-300">
                              {cell.empirical_far_pct.toFixed(1)}% [{cell.empirical_far_ci95_pct[0].toFixed(1)}–{cell.empirical_far_ci95_pct[1].toFixed(1)}%]
                            </td>
                            <td className="py-2 px-2 text-slate-200">
                              {cell.median_loc_error_m !== null
                                ? `${cell.median_loc_error_m.toFixed(2)} م / ${cell.p90_loc_error_m?.toFixed(2)} م`
                                : '—'}
                            </td>
                            <td className="py-2 px-2 text-slate-200">
                              {cell.median_depth_error_pct !== null
                                ? `${cell.median_depth_error_pct.toFixed(1)}%`
                                : '—'}
                            </td>
                            <td className="py-2 px-2 text-slate-300">
                              {cell.median_mass_error_pct !== null
                                ? `${cell.median_mass_error_pct.toFixed(1)}%`
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="pt-2 border-t border-[#1E2A3C] space-y-1 text-[11px] text-slate-400">
                    {benchReport.notes.map((n, i) => (
                      <p key={i}>• {n}</p>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
