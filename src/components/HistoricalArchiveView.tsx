import { BookOpen, Clock, ExternalLink, Landmark, ScrollText } from 'lucide-react';
import type { HistoricalArchiveEntry, SiteAnalysisReport } from '../types/geo';

interface HistoricalArchiveViewProps {
  report: SiteAnalysisReport;
}

function ArchiveCard({
  entry,
  accentClass,
}: {
  entry: HistoricalArchiveEntry;
  accentClass: string;
}) {
  return (
    <article className="bg-[#0F1622] border border-[#223044] rounded-md p-6 flex flex-col justify-between space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1D2A3D] pb-3">
          <div>
            <p className={`text-xs font-semibold ${accentClass}`}>
              الأرشيف {entry.era} · {entry.periodLabel}
            </p>
            <h3 className="text-lg font-bold text-slate-100 mt-1">{entry.historicalName}</h3>
          </div>
          <span className="text-[11px] text-slate-400">{entry.archiveSource}</span>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">{entry.relevanceSummary}</p>

        {entry.recordedFeatures?.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <h4 className="text-xs font-semibold text-slate-400">المعالم والسجلات الموثقة:</h4>
            <ul className="space-y-1.5 text-xs text-slate-200">
              {entry.recordedFeatures.map((feat, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className={`mt-1.5 w-1.5 h-1.5 rounded-xs shrink-0 bg-amber-400`} />
                  <span className="leading-relaxed">{feat}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-[#1D2A3D] text-xs">
        <span className="text-slate-400 font-medium">أثر الحقبة على تغير الأرض: </span>
        <span className="text-slate-300 leading-relaxed">{entry.landChangeNotes}</span>
      </div>
    </article>
  );
}

export function HistoricalArchiveView({ report }: HistoricalArchiveViewProps) {
  const { historical, citations } = report;

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-10">
      {/* Header & Overview */}
      <section className="border-b border-[#223044] pb-6 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <p className="text-xs text-amber-400 font-medium mb-1">
              السجل التاريخي والأرشيف المقارن للموقع
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-100">
              التغيرات التاريخية والأرشيف العثماني والروماني — {report.locationName}
            </h1>
          </div>
          <div className="font-mono text-xs text-slate-400 tabular-nums" dir="ltr">
            {report.coordinates.lat.toFixed(5)}°N, {report.coordinates.lng.toFixed(5)}°E
          </div>
        </div>
        <p className="text-sm md:text-base text-slate-300 leading-relaxed max-w-4xl">
          {historical.overview}
        </p>
      </section>

      {/* Primary Featured Archives: Ottoman & Roman side-by-side */}
      <section className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <ScrollText className="w-4 h-4 text-amber-400" />
          <span>الربط المباشر مع الأرشيف العثماني والأرشيف الروماني</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          <ArchiveCard entry={historical.ottomanArchive} accentClass="text-amber-400" />
          <ArchiveCard entry={historical.romanArchive} accentClass="text-sky-400" />
        </div>
      </section>

      {/* Other Historical Eras (Islamic, Ancient, Nabataean, etc.) */}
      {historical.otherArchives?.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <Landmark className="w-4 h-4 text-emerald-400" />
            <span>سجلات الحقب التاريخية والحضارية الأخرى</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {historical.otherArchives.map((entry, idx) => (
              <ArchiveCard
                key={idx}
                entry={entry}
                accentClass={idx % 2 === 0 ? 'text-emerald-400' : 'text-orange-400'}
              />
            ))}
          </div>
        </section>
      )}

      {/* Historical Land-Use & Topographical Transformation Timeline */}
      {historical.landUseTimeline?.length > 0 && (
        <section className="bg-[#0F1622] border border-[#223044] rounded-md p-6 space-y-5">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400" />
            <span>الخط الزمني للتغيرات الطبوغرافية واستخدامات الأرض</span>
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {historical.landUseTimeline.map((step, idx) => (
              <div
                key={idx}
                className="pt-4 border-t border-[#26364F] space-y-2"
              >
                <div className="text-xs font-mono text-amber-400">
                  0{idx + 1}. {step.yearRange}
                </div>
                <h3 className="text-sm font-semibold text-slate-100">{step.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{step.landscapeChange}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Grounded Research Citations from Google Search */}
      {citations.length > 0 && (
        <section className="bg-[#0C121C] border border-[#223044] rounded-md p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-sky-400" />
            <span>المراجع والمصادر الجيولوجية والتاريخية الموثقة</span>
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {citations.map((c, idx) => (
              <a
                key={idx}
                href={c.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#0F1622] border border-[#1E2C42] hover:border-amber-500/60 rounded text-xs text-slate-300 hover:text-amber-300 transition-colors"
              >
                <span className="truncate">{c.title}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-500" />
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
