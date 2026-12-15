import React, { useEffect, useMemo, useState } from 'react';
import { Compass, Pause, Play, RotateCcw, Sun } from 'lucide-react';
import type { DemGridData, GeoCoordinates } from '../types/geo';
import {
  buildHillshadeOverlayDataUrl,
  type CalibrationConfig,
  type HillshadeMode,
} from '../utils/precisionSuite';

interface HillshadeAzimuthPanelProps {
  dem: DemGridData | null;
  center: GeoCoordinates;
  calibration: CalibrationConfig;
  onChangeCalibration: (next: CalibrationConfig) => void;
}

const COMPASS_PRESETS: { deg: number; label: string; trenchHint: string }[] = [
  { deg: 0, label: 'ش', trenchHint: 'يكشف خنادق شرق–غرب' },
  { deg: 45, label: 'ش ق', trenchHint: 'يكشف بنى شمال غرب–جنوب شرق' },
  { deg: 90, label: 'ق', trenchHint: 'يكشف خنادق شمال–جنوب' },
  { deg: 135, label: 'ج ق', trenchHint: 'يكشف بنى شمال شرق–جنوب غرب' },
  { deg: 180, label: 'ج', trenchHint: 'يكشف جدران شرق–غرب (ظل شمالي)' },
  { deg: 225, label: 'ج غ', trenchHint: 'يكشف بنى شمال غرب–جنوب شرق' },
  { deg: 270, label: 'غ', trenchHint: 'يكشف خنادق شمال–جنوب' },
  { deg: 315, label: 'ش غ', trenchHint: 'الزاوية القياسية الأثرية (315°)' },
];

const COMPARE_AZIMUTHS: { deg: number; shortAr: string; axisAr: string }[] = [
  { deg: 45, shortAr: '45° ش ق', axisAr: 'محور NW-SE' },
  { deg: 135, shortAr: '135° ج ق', axisAr: 'محور NE-SW' },
  { deg: 225, shortAr: '225° ج غ', axisAr: 'عكس الظل' },
  { deg: 315, shortAr: '315° ش غ', axisAr: 'قياسي أثري' },
];

function azimuthToTrenchAxisAr(deg: number): string {
  const norm = ((deg % 180) + 180) % 180;
  if (norm < 22.5 || norm >= 157.5) return 'البنى والخنادق الممتدة شرق–غرب (E–W)';
  if (norm < 67.5) return 'الجدران والخنادق الممتدة شمال غرب–جنوب شرق (NW–SE)';
  if (norm < 112.5) return 'البنى والخنادق الممتدة شمال–جنوب (N–S)';
  return 'الجدران والخنادق الممتدة شمال شرق–جنوب غرب (NE–SW)';
}

export const HillshadeAzimuthPanel: React.FC<HillshadeAzimuthPanelProps> = ({
  dem,
  center,
  calibration,
  onChangeCalibration,
}) => {
  const [isSweeping, setIsSweeping] = useState(false);

  const zFactor = calibration.hillshadeZFactor ?? 2.8;
  const azDeg = ((calibration.hillshadeAzimuthDeg % 360) + 360) % 360;
  const altDeg = calibration.hillshadeAltitudeDeg;
  const opacityPct = Math.round(calibration.hillshadeOpacity * 100);

  // Stop auto-sweep if user switches away from directional mode or unmounts
  useEffect(() => {
    if (!isSweeping) return;
    const timer = window.setInterval(() => {
      onChangeCalibration({
        ...calibration,
        hillshadeMode: 'directional',
        hillshadeAzimuthDeg: (calibration.hillshadeAzimuthDeg + 15) % 360,
      });
    }, 450);
    return () => window.clearInterval(timer);
  }, [isSweeping, calibration, onChangeCalibration]);

  // Generate 4 mini oblique-angle thumbnails from real DEM so user can compare hidden linearities at a glance
  const comparisonThumbs = useMemo(() => {
    if (!dem || dem.points.length < 4) return [];
    return COMPARE_AZIMUTHS.map((item) => {
      const rendered = buildHillshadeOverlayDataUrl(dem, center, {
        mode: 'directional',
        azimuthDeg: item.deg,
        altitudeDeg: Math.min(26, altDeg),
        zExaggeration: zFactor,
        gridResolution: 48,
      });
      return {
        ...item,
        dataUrl: rendered?.dataUrl ?? null,
      };
    });
  }, [dem, center.lat, center.lng, altDeg, zFactor]);

  const setMode = (mode: HillshadeMode) => {
    if (mode !== 'directional') setIsSweeping(false);
    onChangeCalibration({ ...calibration, hillshadeMode: mode });
  };

  const setAzimuth = (deg: number) => {
    const clean = ((Math.round(deg) % 360) + 360) % 360;
    onChangeCalibration({
      ...calibration,
      hillshadeMode: 'directional',
      hillshadeAzimuthDeg: clean,
    });
  };

  // SVG sun vector geometry (0° = North/top, 90° = East/right)
  const rad = ((azDeg - 90) * Math.PI) / 180;
  const sunX = 50 + Math.cos(rad) * 35;
  const sunY = 50 + Math.sin(rad) * 35;
  const shadowX = 50 - Math.cos(rad) * 24;
  const shadowY = 50 - Math.sin(rad) * 24;

  return (
    <div
      className="mt-2 rounded-lg border border-amber-500/35 bg-[#0A0F17] p-2.5 text-right"
      dir="rtl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1E2A3C]">
        <div className="flex items-center gap-1.5">
          <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="text-[11px] font-bold text-slate-100">
            محلل زوايا ظلال التلال (Azimuth)
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (!isSweeping && calibration.hillshadeMode !== 'directional') {
                onChangeCalibration({ ...calibration, hillshadeMode: 'directional' });
              }
              setIsSweeping((p) => !p);
            }}
            className={`px-2 py-0.5 rounded border text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
              isSweeping
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-[#0F1622] border-[#1E2A3C] text-slate-300 hover:border-amber-500/50'
            }`}
            title="تدوير تلقائي بزاوية 360° لكشف الخنادق والبنى المخفية"
          >
            {isSweeping ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
            {isSweeping ? 'إيقاف المسح' : 'تدوير 360°'}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsSweeping(false);
              onChangeCalibration({
                ...calibration,
                hillshadeMode: 'directional',
                hillshadeAzimuthDeg: 315,
                hillshadeAltitudeDeg: 22,
                hillshadeZFactor: 2.8,
                hillshadeOpacity: 0.58,
              });
            }}
            className="p-1 rounded border border-[#1E2A3C] bg-[#0F1622] text-slate-400 hover:text-slate-200 cursor-pointer"
            title="إعادة ضبط الزاوية القياسية (315°)"
          >
            <RotateCcw className="w-2.5 h-2.5" />
          </button>
        </div>
      </div>

      {/* Mode Selector */}
      <div className="grid grid-cols-3 gap-1 mt-2">
        {(
          [
            { id: 'directional', label: 'زاوية موجهة' },
            { id: 'multi', label: 'متعدد (4 زوايا)' },
            { id: 'rgb_oblique', label: 'RGB مائل (3)' },
          ] as { id: HillshadeMode; label: string }[]
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={`py-1 px-1.5 rounded text-[10px] font-bold border transition cursor-pointer ${
              calibration.hillshadeMode === m.id
                ? 'bg-amber-500/20 border-amber-400/80 text-amber-200'
                : 'bg-[#0F1622] border-[#1E2A3C] text-slate-400 hover:text-slate-200'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Interactive 360° Sun Azimuth Dial + Axis Readout */}
      <div className="mt-2.5 flex items-center gap-2.5 bg-[#0F1622] border border-[#1E2A3C] rounded-lg p-2">
        <div className="relative w-24 h-24 shrink-0">
          <svg viewBox="0 0 100 100" className="w-full h-full select-none">
            {/* Outer compass ring */}
            <circle
              cx="50"
              cy="50"
              r="38"
              fill="#080C12"
              stroke="#1E2A3C"
              strokeWidth="1.5"
            />
            <circle
              cx="50"
              cy="50"
              r="22"
              fill="none"
              stroke="#1E2A3C"
              strokeWidth="0.8"
              strokeDasharray="2 2"
            />
            {/* Crosshair axes */}
            <line x1="50" y1="12" x2="50" y2="88" stroke="#1E2A3C" strokeWidth="0.7" />
            <line x1="12" y1="50" x2="88" y2="50" stroke="#1E2A3C" strokeWidth="0.7" />

            {/* Shadow cast direction (opposite sun) */}
            <line
              x1="50"
              y1="50"
              x2={shadowX}
              y2={shadowY}
              stroke="#64748b"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* Illumination sunbeam vector */}
            <line
              x1={sunX}
              y1={sunY}
              x2="50"
              y2="50"
              stroke="#fbbf24"
              strokeWidth="1.8"
              strokeDasharray="3 2"
            />
            {/* Sun dot */}
            <circle cx={sunX} cy={sunY} r="5.2" fill="#f59e0b" stroke="#fef3c7" strokeWidth="1.2" />
            {/* Center terrain dot */}
            <circle cx="50" cy="50" r="2.6" fill="#38bdf8" />

            {/* 8 Clickable Compass Presets */}
            {COMPASS_PRESETS.map((p) => {
              const pRad = ((p.deg - 90) * Math.PI) / 180;
              const px = 50 + Math.cos(pRad) * 44;
              const py = 50 + Math.sin(pRad) * 44;
              const isSelected =
                calibration.hillshadeMode === 'directional' &&
                Math.abs(((azDeg - p.deg + 540) % 360) - 180) <= 15;
              return (
                <g
                  key={p.deg}
                  onClick={() => {
                    setIsSweeping(false);
                    setAzimuth(p.deg);
                  }}
                  className="cursor-pointer"
                >
                  <circle
                    cx={px}
                    cy={py}
                    r="6"
                    fill="transparent"
                  />
                  <text
                    x={px}
                    y={py + 2.5}
                    textAnchor="middle"
                    fontSize="7"
                    fontWeight="700"
                    fill={isSelected ? '#fbbf24' : '#94a3b8'}
                  >
                    {p.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-slate-400">زاوية الإضاءة</span>
            <span className="font-mono tabular-nums font-bold text-amber-300">{azDeg}°</span>
          </div>
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-slate-400">زاوية الميل (الارتفاع)</span>
            <span className="font-mono tabular-nums font-bold text-sky-300">{altDeg}°</span>
          </div>
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-slate-400">تضخيم التضاريس Z</span>
            <span className="font-mono tabular-nums font-bold text-emerald-300">
              {zFactor.toFixed(1)}×
            </span>
          </div>
          <div className="pt-1 border-t border-[#1E2A3C] text-[9.5px] leading-snug text-slate-300">
            <Compass className="w-2.5 h-2.5 inline ml-1 text-amber-400" />
            {calibration.hillshadeMode === 'rgb_oblique'
              ? 'إضاءة RGB من 3 زوايا متعامدة لكشف الجدران والخنادق بجميع الاتجاهات معاً.'
              : calibration.hillshadeMode === 'multi'
              ? 'إضاءة USGS من 4 اتجاهات لإزالة الظلال العمياء وإبراز التلال والخنادق.'
              : `تُبرز هذه الزاوية: ${azimuthToTrenchAxisAr(azDeg)}.`}
          </div>
        </div>
      </div>

      {/* Precision Sliders */}
      <div className="mt-2.5 space-y-2">
        <div>
          <div className="flex items-center justify-between text-[10px] mb-0.5">
            <span className="text-slate-400">زاوية الإضاءة الشمسية (Azimuth 0°–360°)</span>
            <span className="font-mono tabular-nums text-amber-300">{azDeg}°</span>
          </div>
          <input
            type="range"
            min={0}
            max={355}
            step={5}
            value={azDeg}
            onChange={(e) => {
              setIsSweeping(false);
              setAzimuth(Number(e.target.value));
            }}
            className="w-full h-1.5 accent-amber-400 cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="flex items-center justify-between text-[10px] mb-0.5">
              <span className="text-slate-400">ارتفاع الشمس</span>
              <span className="font-mono tabular-nums text-sky-300">{altDeg}°</span>
            </div>
            <input
              type="range"
              min={8}
              max={65}
              step={1}
              value={altDeg}
              onChange={(e) =>
                onChangeCalibration({
                  ...calibration,
                  hillshadeAltitudeDeg: Number(e.target.value),
                })
              }
              className="w-full h-1.5 accent-sky-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-[10px] mb-0.5">
              <span className="text-slate-400">تضخيم Z</span>
              <span className="font-mono tabular-nums text-emerald-300">{zFactor.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={1}
              max={6}
              step={0.2}
              value={zFactor}
              onChange={(e) =>
                onChangeCalibration({
                  ...calibration,
                  hillshadeZFactor: Number(e.target.value),
                })
              }
              className="w-full h-1.5 accent-emerald-400 cursor-pointer"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-[10px] mb-0.5">
            <span className="text-slate-400">شفافية طبقة الظلال</span>
            <span className="font-mono tabular-nums text-slate-300">{opacityPct}%</span>
          </div>
          <input
            type="range"
            min={20}
            max={95}
            step={5}
            value={opacityPct}
            onChange={(e) =>
              onChangeCalibration({
                ...calibration,
                hillshadeOpacity: Number(e.target.value) / 100,
              })
            }
            className="w-full h-1.5 accent-slate-300 cursor-pointer"
          />
        </div>
      </div>

      {/* 4-Azimuth Visual Comparison Strip */}
      {comparisonThumbs.length > 0 && (
        <div className="mt-2.5 pt-2 border-t border-[#1E2A3C]">
          <div className="text-[10px] font-bold text-slate-300 mb-1.5">
            مقارنة سريعة لـ 4 زوايا إضاءة (انقر للتطبيق):
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {comparisonThumbs.map((thumb) => {
              const active =
                calibration.hillshadeMode === 'directional' &&
                Math.abs(azDeg - thumb.deg) <= 10;
              return (
                <button
                  key={thumb.deg}
                  type="button"
                  onClick={() => {
                    setIsSweeping(false);
                    setAzimuth(thumb.deg);
                  }}
                  className={`rounded border p-1 text-center transition cursor-pointer ${
                    active
                      ? 'border-amber-400 bg-amber-500/15'
                      : 'border-[#1E2A3C] bg-[#0F1622] hover:border-slate-500'
                  }`}
                >
                  {thumb.dataUrl ? (
                    <img
                      src={thumb.dataUrl}
                      alt={thumb.shortAr}
                      className="w-full aspect-square rounded object-cover bg-[#070B12]"
                    />
                  ) : (
                    <div className="w-full aspect-square rounded bg-[#070B12]" />
                  )}
                  <div className="mt-1 text-[9px] font-mono font-bold text-amber-200 leading-none">
                    {thumb.shortAr}
                  </div>
                  <div className="text-[8.5px] text-slate-400 truncate mt-0.5">
                    {thumb.axisAr}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
