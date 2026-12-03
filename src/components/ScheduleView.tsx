import React, { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import { computeJobEstimate } from '../pricing/engine';
import type { WebCatalogItem, WebJob } from '../types';
import {
  FENCE_TYPE_LABELS,
  JOB_STATUS_LABELS,
  formatDateShort,
  formatFeet,
  formatMoney,
  statusColorClass,
} from '../utils/format';

interface ScheduleViewProps {
  jobs: WebJob[];
  catalog: WebCatalogItem[];
  onSelectJob: (jobId: string) => void;
  onUpdateJob: (updated: WebJob) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  jobs,
  catalog,
  onSelectJob,
  onUpdateJob,
}) => {
  const now = new Date();
  const [monthCursor, setMonthCursor] = useState(
    () => new Date(now.getFullYear(), now.getMonth(), 1),
  );

  const enriched = useMemo(() => {
    return jobs.map((job) => {
      const est = computeJobEstimate(job, catalog);
      return {
        job,
        total: est.totals.grand_total,
        feet: est.linear_feet,
        material: job.runs[0] ? FENCE_TYPE_LABELS[job.runs[0].fenceType] : 'Fence',
      };
    });
  }, [jobs, catalog]);

  const scheduledJobs = useMemo(
    () =>
      enriched
        .filter((e) => Boolean(e.job.scheduledDate))
        .sort((a, b) => (a.job.scheduledDate ?? '').localeCompare(b.job.scheduledDate ?? '')),
    [enriched],
  );

  const unscheduledJobs = useMemo(
    () =>
      enriched.filter(
        (e) => !e.job.scheduledDate && e.job.status !== 'COMPLETED',
      ),
    [enriched],
  );

  const calendarDays = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: { iso: string | null; dayNum: number | null }[] = [];
    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({ iso: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ iso: null, dayNum: null });
    }
    return cells;
  }, [monthCursor]);

  const jobsByDate = useMemo(() => {
    const map = new Map<string, typeof enriched>();
    for (const item of scheduledJobs) {
      const d = item.job.scheduledDate;
      if (!d) continue;
      const list = map.get(d) ?? [];
      list.push(item);
      map.set(d, list);
    }
    return map;
  }, [scheduledJobs]);

  const todayIso = now.toISOString().slice(0, 10);

  const handleScheduleDateChange = (job: WebJob, newDate: string) => {
    onUpdateJob({
      ...job,
      scheduledDate: newDate || null,
      status:
        newDate && (job.status === 'DRAFT' || job.status === 'SENT' || job.status === 'ACCEPTED')
          ? 'SCHEDULED'
          : job.status,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
  };

  const handleCrewChange = (job: WebJob, crew: string) => {
    onUpdateJob({
      ...job,
      crewAssigned: crew,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
  };

  const monthLabel = monthCursor.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      {/* Monthly Install Calendar */}
      <div className="xl:col-span-2 bg-white border border-[#D7DEE8] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#D7DEE8] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#FF5A1F]" />
            <h2 className="font-display text-lg font-bold text-[#0F1826] uppercase tracking-wide">
              {monthLabel}
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1))
              }
              className="p-1.5 text-[#5A6577] hover:text-[#0F1826] hover:bg-[#EEF0F4] rounded"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1))}
              className="px-2.5 py-1 text-xs font-medium text-[#1E2A3D] hover:bg-[#EEF0F4] rounded"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() =>
                setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1))
              }
              className="p-1.5 text-[#5A6577] hover:text-[#0F1826] hover:bg-[#EEF0F4] rounded"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-[#D7DEE8] bg-[#F7F8FA]">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="py-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#5A6577] text-center"
            >
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 divide-x divide-y divide-[#E7ECF2]">
          {calendarDays.map((cell, idx) => {
            const dayJobs = cell.iso ? jobsByDate.get(cell.iso) ?? [] : [];
            const isToday = cell.iso === todayIso;
            return (
              <div
                key={idx}
                className={`min-h-[96px] p-1.5 ${
                  cell.iso ? 'bg-white' : 'bg-[#F7F8FA]/60'
                }`}
              >
                {cell.dayNum !== null && (
                  <div
                    className={`text-xs font-mono tabular-nums mb-1 px-1 ${
                      isToday
                        ? 'font-bold text-[#FF5A1F]'
                        : 'text-[#5A6577]'
                    }`}
                  >
                    {cell.dayNum}
                  </div>
                )}
                <div className="space-y-1">
                  {dayJobs.map(({ job, feet }) => (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => onSelectJob(job.id)}
                      className="w-full text-left px-1.5 py-1 rounded bg-[#1E2A3D] hover:bg-[#FF5A1F] text-white transition-colors"
                    >
                      <div className="text-[11px] font-semibold truncate">
                        {job.customerName}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-[#B8C4D4]">
                        {formatFeet(feet)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Column: Scheduled Dispatch + Ready to Schedule */}
      <div className="space-y-6">
        <div className="bg-white border border-[#D7DEE8] rounded-md">
          <div className="px-4 py-3 border-b border-[#D7DEE8]">
            <h3 className="font-display text-base font-bold text-[#0F1826] uppercase tracking-wide">
              Scheduled Installs ({scheduledJobs.length})
            </h3>
          </div>
          <div className="divide-y divide-[#E7ECF2]">
            {scheduledJobs.map(({ job, feet, total, material }) => (
              <div key={job.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectJob(job.id)}
                      className="text-sm font-semibold text-[#0F1826] hover:text-[#FF5A1F] text-left"
                    >
                      {job.customerName}
                    </button>
                    <div className="text-xs text-[#5A6577] mt-0.5">
                      {material} · <span className="font-mono tabular-nums">{formatFeet(feet)}</span> ·{' '}
                      <span className="font-mono tabular-nums">{formatMoney(total)}</span>
                    </div>
                  </div>
                  <span className={`text-xs font-semibold ${statusColorClass(job.status)}`}>
                    {JOB_STATUS_LABELS[job.status]}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={job.scheduledDate ?? ''}
                    onChange={(e) => handleScheduleDateChange(job, e.target.value)}
                    className="px-2 py-1 text-xs font-mono border border-[#D7DEE8] rounded bg-[#F7F8FA] focus:bg-white focus:outline-none focus:border-[#1E2A3D]"
                  />
                  <input
                    type="text"
                    value={job.crewAssigned}
                    onChange={(e) => handleCrewChange(job, e.target.value)}
                    placeholder="Assign crew..."
                    className="px-2 py-1 text-xs border border-[#D7DEE8] rounded bg-[#F7F8FA] focus:bg-white focus:outline-none focus:border-[#1E2A3D]"
                  />
                </div>
              </div>
            ))}
            {scheduledJobs.length === 0 && (
              <div className="p-6 text-center text-xs text-[#5A6577]">
                No installs scheduled yet. Pick a date on an open job below.
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#D7DEE8] rounded-md">
          <div className="px-4 py-3 border-b border-[#D7DEE8]">
            <h3 className="font-display text-base font-bold text-[#0F1826] uppercase tracking-wide">
              Unscheduled Queue ({unscheduledJobs.length})
            </h3>
          </div>
          <div className="divide-y divide-[#E7ECF2]">
            {unscheduledJobs.map(({ job, feet, total, material }) => (
              <div key={job.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectJob(job.id)}
                      className="text-sm font-semibold text-[#0F1826] hover:text-[#FF5A1F] inline-flex items-center gap-1"
                    >
                      {job.customerName}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <div className="text-xs text-[#5A6577] mt-0.5">
                      {JOB_STATUS_LABELS[job.status]} · {material} ·{' '}
                      <span className="font-mono tabular-nums">{formatFeet(feet)}</span> ·{' '}
                      <span className="font-mono tabular-nums">{formatMoney(total)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-medium text-[#5A6577] whitespace-nowrap">
                    Assign date:
                  </label>
                  <input
                    type="date"
                    value=""
                    onChange={(e) => handleScheduleDateChange(job, e.target.value)}
                    className="flex-1 px-2 py-1 text-xs font-mono border border-[#D7DEE8] rounded bg-[#F7F8FA] focus:bg-white focus:outline-none focus:border-[#1E2A3D]"
                  />
                </div>
              </div>
            ))}
            {unscheduledJobs.length === 0 && (
              <div className="p-6 text-center text-xs text-[#5A6577]">
                All active jobs have install dates assigned ({formatDateShort(todayIso)}).
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
