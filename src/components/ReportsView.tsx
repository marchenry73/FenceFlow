import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import { computeJobEstimate } from '../pricing/engine';
import type { FenceType, WebCatalogItem, WebJob } from '../types';
import {
  FENCE_TYPE_LABELS,
  JOB_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  formatDateShort,
  formatFeet,
  formatMoney,
} from '../utils/format';

interface ReportsViewProps {
  jobs: WebJob[];
  catalog: WebCatalogItem[];
  onSelectJob: (jobId: string) => void;
}

function escapeCsv(val: string | number): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ jobs, catalog, onSelectJob }) => {
  const rows = useMemo(() => {
    return jobs.map((job) => {
      const est = computeJobEstimate(job, catalog);
      const total = est.totals.grand_total;
      const paid = job.payments.reduce((acc, p) => acc + p.amount, 0);
      const balance = Math.max(0, total - paid);
      const feet = est.linear_feet;
      const materials = est.totals.materials_subtotal;
      const labor = est.totals.labor_cost + est.totals.gate_charge + est.totals.teardown_cost;
      const primaryType: FenceType = job.runs[0]?.fenceType ?? 'VINYL';
      return {
        job,
        total,
        paid,
        balance,
        feet,
        materials,
        labor,
        primaryType,
        perFoot: feet > 0 ? total / feet : 0,
      };
    });
  }, [jobs, catalog]);

  const summary = useMemo(() => {
    const totalQuoted = rows.reduce((s, r) => s + r.total, 0);
    const totalCollected = rows.reduce((s, r) => s + r.paid, 0);
    const totalBalance = rows.reduce((s, r) => s + r.balance, 0);
    const totalFeet = rows.reduce((s, r) => s + r.feet, 0);
    const avgPerFoot = totalFeet > 0 ? totalQuoted / totalFeet : 0;
    return { totalQuoted, totalCollected, totalBalance, totalFeet, avgPerFoot };
  }, [rows]);

  const byFenceType = useMemo(() => {
    const map = new Map<FenceType, { type: FenceType; value: number; feet: number; count: number }>();
    for (const r of rows) {
      const existing = map.get(r.primaryType) ?? {
        type: r.primaryType,
        value: 0,
        feet: 0,
        count: 0,
      };
      existing.value += r.total;
      existing.feet += r.feet;
      existing.count += 1;
      map.set(r.primaryType, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [rows]);

  const maxTypeValue = Math.max(...byFenceType.map((b) => b.value), 1);

  const handleExportCsv = () => {
    const headers = [
      'Customer',
      'Address',
      'Status',
      'Payment Status',
      'Scheduled Date',
      'Pricing Tier',
      'Primary Material',
      'Linear Feet',
      'Materials ($)',
      'Labor & Teardown ($)',
      'Grand Total ($)',
      'Collected ($)',
      'Balance Due ($)',
    ];
    const lines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.job.customerName,
          r.job.address,
          JOB_STATUS_LABELS[r.job.status],
          PAYMENT_STATUS_LABELS[r.job.paymentStatus],
          r.job.scheduledDate ?? '',
          r.job.pricingTierName,
          FENCE_TYPE_LABELS[r.primaryType],
          r.feet.toFixed(1),
          r.materials.toFixed(2),
          r.labor.toFixed(2),
          r.total.toFixed(2),
          r.paid.toFixed(2),
          r.balance.toFixed(2),
        ]
          .map(escapeCsv)
          .join(','),
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fenceflow-jobs-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Financial Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#D7DEE8] rounded-md p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[#5A6577]">
            Total Quoted
          </div>
          <div className="mt-1.5 font-display text-3xl font-bold text-[#0F1826] tabular-nums">
            {formatMoney(summary.totalQuoted)}
          </div>
          <div className="mt-1 text-xs text-[#5A6577] font-mono tabular-nums">
            {formatFeet(summary.totalFeet)} across {rows.length} jobs
          </div>
        </div>

        <div className="bg-white border border-[#D7DEE8] rounded-md p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[#5A6577]">
            Collected Revenue
          </div>
          <div className="mt-1.5 font-display text-3xl font-bold text-[#0E8C7B] tabular-nums">
            {formatMoney(summary.totalCollected)}
          </div>
          <div className="mt-1 text-xs text-[#5A6577] font-mono tabular-nums">
            {summary.totalQuoted > 0
              ? `${Math.round((summary.totalCollected / summary.totalQuoted) * 100)}% of quoted`
              : '0% of quoted'}
          </div>
        </div>

        <div className="bg-white border border-[#D7DEE8] rounded-md p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[#5A6577]">
            Accounts Receivable
          </div>
          <div className="mt-1.5 font-display text-3xl font-bold text-[#B23800] tabular-nums">
            {formatMoney(summary.totalBalance)}
          </div>
          <div className="mt-1 text-xs text-[#5A6577]">Remaining open balance</div>
        </div>

        <div className="bg-white border border-[#D7DEE8] rounded-md p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[#5A6577]">
            Blended Rate / LF
          </div>
          <div className="mt-1.5 font-display text-3xl font-bold text-[#0F1826] tabular-nums">
            {formatMoney(summary.avgPerFoot)}
          </div>
          <div className="mt-1 text-xs text-[#5A6577]">Materials + labor + tax</div>
        </div>
      </div>

      {/* Material System Breakdown */}
      <div className="bg-white border border-[#D7DEE8] rounded-md p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F1826] uppercase tracking-wide">
              Revenue by Fence System
            </h2>
            <p className="text-xs text-[#5A6577] mt-0.5">
              Distribution of quoted contract value and installed footage by primary material.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1E2A3D] hover:bg-[#0F1826] text-white rounded transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export Jobs CSV
          </button>
        </div>

        <div className="space-y-3.5">
          {byFenceType.map((entry, idx) => {
            const pct = Math.max(4, Math.round((entry.value / maxTypeValue) * 100));
            const barColor =
              idx === 0 ? 'bg-[#1E2A3D]' : idx === 1 ? 'bg-[#0E8C7B]' : 'bg-[#FF5A1F]';
            return (
              <div key={entry.type} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#0F1826]">
                    {FENCE_TYPE_LABELS[entry.type]}{' '}
                    <span className="font-normal text-[#5A6577]">
                      · {entry.count} {entry.count === 1 ? 'job' : 'jobs'} ·{' '}
                      <span className="font-mono tabular-nums">{formatFeet(entry.feet)}</span>
                    </span>
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#0F1826]">
                    {formatMoney(entry.value)}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#EEF0F4] rounded-sm overflow-hidden">
                  <div className={`h-full ${barColor} rounded-sm`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Job Financial Ledger */}
      <div className="bg-white border border-[#D7DEE8] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#D7DEE8]">
          <h2 className="font-display text-lg font-bold text-[#0F1826] uppercase tracking-wide">
            Job Financial Ledger
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#D7DEE8] bg-[#F7F8FA] text-[11px] font-semibold uppercase tracking-wider text-[#5A6577]">
                <th className="py-2.5 px-4">Job</th>
                <th className="py-2.5 px-4">Date · Stage</th>
                <th className="py-2.5 px-4 text-right">Footage</th>
                <th className="py-2.5 px-4 text-right">$/LF</th>
                <th className="py-2.5 px-4 text-right">Quoted</th>
                <th className="py-2.5 px-4 text-right">Collected</th>
                <th className="py-2.5 px-4 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7ECF2] text-sm">
              {rows.map((r) => (
                <tr
                  key={r.job.id}
                  onClick={() => onSelectJob(r.job.id)}
                  className="hover:bg-[#F7F8FA] cursor-pointer transition-colors"
                >
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#0F1826]">{r.job.customerName}</div>
                    <div className="text-xs text-[#5A6577]">
                      {FENCE_TYPE_LABELS[r.primaryType]} · {r.job.pricingTierName}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-[#5A6577]">
                    <span className="font-mono tabular-nums">
                      {formatDateShort(r.job.scheduledDate)}
                    </span>
                    <span className="mx-1.5 text-[#8C98AA]">·</span>
                    <span>{JOB_STATUS_LABELS[r.job.status]}</span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F1826]">
                    {formatFeet(r.feet)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#5A6577]">
                    {formatMoney(r.perFoot)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0F1826]">
                    {formatMoney(r.total)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0E8C7B]">
                    {formatMoney(r.paid)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F1826]">
                    {r.balance > 0.01 ? formatMoney(r.balance) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
