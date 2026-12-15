import { Download, FolderOpen, Trash2, X } from 'lucide-react';
import type { SiteAnalysisReport } from '../types/geo';

interface SavedReportsDrawerProps {
  open: boolean;
  reports: SiteAnalysisReport[];
  activeReportId: string | null;
  onClose: () => void;
  onLoadReport: (report: SiteAnalysisReport) => void;
  onDeleteReport: (id: string) => void;
  onExportReport: (report: SiteAnalysisReport) => void;
}

export function SavedReportsDrawer({
  open,
  reports,
  activeReportId,
  onClose,
  onLoadReport,
  onDeleteReport,
  onExportReport,
}: SavedReportsDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#0F1622] border-r border-[#223044] h-full flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#223044] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              سجل المسوحات الجيولوجية المحفوظة ({reports.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {reports.length === 0 ? (
            <div className="text-center py-12 px-4 text-xs text-slate-400 space-y-2">
              <p>لا توجد تقارير محفوظة حتى الآن.</p>
              <p className="text-slate-500">
                يتم حفظ كل مسح فضائي جديد تلقائياً هنا لتتمكن من العودة إليه ومقارنته أو تصديره.
              </p>
            </div>
          ) : (
            reports.map((rep) => {
              const isActive = rep.id === activeReportId;
              const dateStr = new Date(rep.timestamp).toLocaleDateString('ar-EG', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              });
              return (
                <div
                  key={rep.id}
                  className={`p-3.5 rounded-md border transition-colors ${
                    isActive
                      ? 'bg-[#162133] border-amber-500/60'
                      : 'bg-[#0B1019] border-[#1F2C40] hover:border-[#324766]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onLoadReport(rep);
                      onClose();
                    }}
                    className="w-full text-right space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {rep.locationName}
                      </span>
                      <span className="text-[11px] text-slate-500 shrink-0">{dateStr}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {rep.regionName} · {rep.countryName}
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400 pt-1 tabular-nums">
                      <span dir="ltr">
                        {rep.coordinates.lat.toFixed(4)}, {rep.coordinates.lng.toFixed(4)}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-amber-400">{rep.dem.centerElevation} م</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-sky-400">رطوبة {rep.moisture.deepMoisturePct}%</span>
                    </div>
                  </button>

                  <div className="flex items-center justify-end gap-2 mt-3 pt-2 border-t border-[#1A2434]">
                    <button
                      type="button"
                      onClick={() => onExportReport(rep)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-slate-300 hover:text-amber-300 bg-[#141E2E] rounded transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      <span>تصدير JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteReport(rep.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-rose-400 hover:text-rose-300 bg-[#141E2E] rounded transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
