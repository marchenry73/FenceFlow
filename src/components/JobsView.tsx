import React, { useMemo, useState } from 'react';
import { Plus, Search, ArrowRight, X } from 'lucide-react';
import { computeJobEstimate } from '../pricing/engine';
import { createDefaultRun } from '../data/seedJobs';
import type {
  CompanySettings,
  FenceType,
  JobStatus,
  PricingTier,
  WebCatalogItem,
  WebJob,
} from '../types';
import {
  FENCE_TYPE_LABELS,
  JOB_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  formatDateShort,
  formatFeet,
  formatMoney,
  paymentColorClass,
  statusColorClass,
} from '../utils/format';

interface JobsViewProps {
  jobs: WebJob[];
  catalog: WebCatalogItem[];
  pricingTiers: PricingTier[];
  company: CompanySettings;
  onSelectJob: (jobId: string) => void;
  onCreateJob: (job: WebJob) => void;
  showNewJobModal: boolean;
  onOpenNewJobModal: () => void;
  onCloseNewJobModal: () => void;
}

type StatusFilter = 'ALL' | JobStatus;

const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'ALL', label: 'All Jobs' },
  { key: 'DRAFT', label: 'Draft' },
  { key: 'SENT', label: 'Quoted' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'SCHEDULED', label: 'Scheduled' },
  { key: 'IN_PROGRESS', label: 'In Progress' },
  { key: 'COMPLETED', label: 'Completed' },
];

const INITIAL_FENCE_TYPES: FenceType[] = [
  'VINYL',
  'WOOD',
  'CHAIN_LINK',
  'ALUMINUM',
  'ORNAMENTAL_IRON',
  'SPLIT_RAIL',
  'COMPOSITE',
];

export const JobsView: React.FC<JobsViewProps> = ({
  jobs,
  catalog,
  pricingTiers,
  company,
  onSelectJob,
  onCreateJob,
  showNewJobModal,
  onOpenNewJobModal,
  onCloseNewJobModal,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  // New job modal form state
  const [customerName, setCustomerName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [tierId, setTierId] = useState(pricingTiers[0]?.id ?? '');
  const [fenceType, setFenceType] = useState<FenceType>('VINYL');
  const [linearFeet, setLinearFeet] = useState('150');
  const [formError, setFormError] = useState('');

  const jobMetrics = useMemo(() => {
    return jobs.map((job) => {
      const estimate = computeJobEstimate(job, catalog);
      const paid = job.payments.reduce((acc, p) => acc + p.amount, 0);
      const totalFeet = estimate.linear_feet;
      const primaryFence = job.runs[0]?.fenceType ?? 'VINYL';
      const fenceTypes = Array.from(new Set(job.runs.map((r) => FENCE_TYPE_LABELS[r.fenceType])));
      return {
        job,
        estimate,
        total: estimate.totals.grand_total,
        paid,
        balance: Math.max(0, estimate.totals.grand_total - paid),
        totalFeet,
        primaryFence,
        fenceSummary: fenceTypes.length > 0 ? fenceTypes.join(' + ') : 'No runs',
      };
    });
  }, [jobs, catalog]);

  const kpis = useMemo(() => {
    const openStatuses: JobStatus[] = ['DRAFT', 'SENT', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS'];
    const openJobs = jobMetrics.filter((m) => openStatuses.includes(m.job.status));
    const openPipeline = openJobs.reduce((sum, m) => sum + m.total, 0);
    const totalQuoted = jobMetrics.reduce((sum, m) => sum + m.total, 0);
    const scheduledFeet = jobMetrics
      .filter((m) => m.job.status === 'SCHEDULED' || m.job.status === 'IN_PROGRESS')
      .reduce((sum, m) => sum + m.totalFeet, 0);
    const collectedRevenue = jobMetrics.reduce((sum, m) => sum + m.paid, 0);

    return {
      openCount: openJobs.length,
      openPipeline,
      totalQuoted,
      scheduledFeet,
      collectedRevenue,
    };
  }, [jobMetrics]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      ALL: jobs.length,
      DRAFT: 0,
      SENT: 0,
      ACCEPTED: 0,
      SCHEDULED: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
    };
    for (const j of jobs) {
      counts[j.status] += 1;
    }
    return counts;
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobMetrics.filter(({ job, fenceSummary }) => {
      if (statusFilter !== 'ALL' && job.status !== statusFilter) return false;
      if (!q) return true;
      return (
        job.customerName.toLowerCase().includes(q) ||
        job.address.toLowerCase().includes(q) ||
        job.phone.toLowerCase().includes(q) ||
        job.crewAssigned.toLowerCase().includes(q) ||
        fenceSummary.toLowerCase().includes(q)
      );
    });
  }, [jobMetrics, search, statusFilter]);

  const resetModalForm = () => {
    setCustomerName('');
    setAddress('');
    setPhone('');
    setEmail('');
    setTierId(pricingTiers[0]?.id ?? '');
    setFenceType('VINYL');
    setLinearFeet('150');
    setFormError('');
  };

  const handleCloseModal = () => {
    resetModalForm();
    onCloseNewJobModal();
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setFormError('Customer name is required.');
      return;
    }
    const selectedTier = pricingTiers.find((t) => t.id === tierId) ?? pricingTiers[0];
    const feetNum = Math.max(10, Number.parseFloat(linearFeet) || 120);
    const run = createDefaultRun(0, fenceType);
    run.manualLinearFeet = feetNum;
    run.manualCornerCount = 2;

    const today = new Date().toISOString().slice(0, 10);
    const newJob: WebJob = {
      id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customerName: customerName.trim(),
      address: address.trim() || 'Address pending site visit',
      phone: phone.trim(),
      email: email.trim(),
      notes: '',
      status: 'DRAFT',
      paymentStatus: 'UNPAID',
      createdAt: today,
      updatedAt: today,
      scheduledDate: null,
      estimatedDays: feetNum > 220 ? 2 : 1,
      crewAssigned: '',
      calibrationPixelsPerFoot: 6,
      pricingTierName: selectedTier?.name ?? 'Residential',
      taxRatePercent: company.defaultTaxRatePercent,
      markupPercent: selectedTier?.markupPercent ?? 15,
      discountPercent: selectedTier?.discountPercent ?? 0,
      laborRatePerFt: selectedTier?.laborRatePerFt ?? 9,
      laborFlatFee: 0,
      minimumJobCharge: company.defaultMinimumJobCharge,
      minimumLaborCharge: 0,
      wastePercent: company.defaultWastePercent,
      gateRatePerFt: company.defaultGateRatePerFt,
      trashHaulFee: 0,
      teardownEnabled: false,
      teardownFlatFee: 0,
      teardownRatePerFt: 0,
      teardownFeet: 0,
      depositPercent: company.defaultDepositPercent,
      runs: [run],
      extraItems: [],
      payments: [],
    };

    resetModalForm();
    onCreateJob(newJob);
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#D7DEE8] rounded-md p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[#5A6577]">
            Open Pipeline
          </div>
          <div className="mt-1.5 font-display text-3xl font-bold text-[#0F1826] tabular-nums">
            {formatMoney(kpis.openPipeline)}
          </div>
          <div className="mt-1 text-xs text-[#5A6577]">
            {kpis.openCount} active {kpis.openCount === 1 ? 'job' : 'jobs'}
          </div>
        </div>

        <div className="bg-white border border-[#D7DEE8] rounded-md p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[#5A6577]">
            Total Quoted Value
          </div>
          <div className="mt-1.5 font-display text-3xl font-bold text-[#0F1826] tabular-nums">
            {formatMoney(kpis.totalQuoted)}
          </div>
          <div className="mt-1 text-xs text-[#5A6577]">
            {jobs.length} total estimates
          </div>
        </div>

        <div className="bg-white border border-[#D7DEE8] rounded-md p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[#5A6577]">
            Scheduled Footage
          </div>
          <div className="mt-1.5 font-display text-3xl font-bold text-[#0F1826] tabular-nums">
            {formatFeet(kpis.scheduledFeet)}
          </div>
          <div className="mt-1 text-xs text-[#5A6577]">
            Assigned to active install crews
          </div>
        </div>

        <div className="bg-white border border-[#D7DEE8] rounded-md p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-[#5A6577]">
            Collected Revenue
          </div>
          <div className="mt-1.5 font-display text-3xl font-bold text-[#0E8C7B] tabular-nums">
            {formatMoney(kpis.collectedRevenue)}
          </div>
          <div className="mt-1 text-xs text-[#5A6577]">
            Deposits &amp; final payments logged
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-[#D7DEE8] rounded-md">
        <div className="px-4 py-3 border-b border-[#D7DEE8] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#1E2A3D] text-white'
                      : 'text-[#5A6577] hover:bg-[#EEF0F4] hover:text-[#0F1826]'
                  }`}
                >
                  {tab.label}
                  <span
                    className={`ml-1.5 font-mono tabular-nums ${
                      active ? 'text-[#B8C4D4]' : 'text-[#8C98AA]'
                    }`}
                  >
                    {statusCounts[tab.key]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-[#5A6577] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, address, material..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#F7F8FA] border border-[#D7DEE8] rounded text-[#0F1826] placeholder-[#8C98AA] focus:outline-none focus:border-[#1E2A3D] focus:bg-white"
            />
          </div>
        </div>

        {/* Jobs Table */}
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#0F1826]">No jobs match this filter.</p>
            <p className="mt-1 text-xs text-[#5A6577]">
              Adjust your search query or start a new fence estimate.
            </p>
            <button
              type="button"
              onClick={onOpenNewJobModal}
              className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-[#FF5A1F] hover:bg-[#B23800] text-white rounded transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Job
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#D7DEE8] bg-[#F7F8FA] text-[11px] font-semibold uppercase tracking-wider text-[#5A6577]">
                  <th className="py-2.5 px-4">Customer &amp; Site</th>
                  <th className="py-2.5 px-4">Fence Scope</th>
                  <th className="py-2.5 px-4">Stage &amp; Schedule</th>
                  <th className="py-2.5 px-4 text-right">Footage</th>
                  <th className="py-2.5 px-4 text-right">Estimate</th>
                  <th className="py-2.5 px-4 text-right">Balance</th>
                  <th className="py-2.5 px-4 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7ECF2] text-sm">
                {filtered.map(({ job, total, balance, totalFeet, fenceSummary }) => (
                  <tr
                    key={job.id}
                    onClick={() => onSelectJob(job.id)}
                    className="hover:bg-[#F7F8FA] cursor-pointer transition-colors group"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[#0F1826] group-hover:text-[#FF5A1F] transition-colors">
                        {job.customerName}
                      </div>
                      <div className="text-xs text-[#5A6577] mt-0.5 truncate max-w-xs">
                        {job.address}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-sm text-[#0F1826] font-medium">{fenceSummary}</div>
                      <div className="text-xs text-[#5A6577] mt-0.5">
                        {job.pricingTierName} · {job.runs.length}{' '}
                        {job.runs.length === 1 ? 'run' : 'runs'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-xs font-semibold flex items-center gap-1.5">
                        <span className={statusColorClass(job.status)}>
                          {JOB_STATUS_LABELS[job.status]}
                        </span>
                        <span className="text-[#8C98AA]">·</span>
                        <span className={paymentColorClass(job.paymentStatus)}>
                          {PAYMENT_STATUS_LABELS[job.paymentStatus]}
                        </span>
                      </div>
                      <div className="text-xs text-[#5A6577] mt-0.5 font-mono tabular-nums">
                        {formatDateShort(job.scheduledDate)}
                        {job.crewAssigned ? ` · ${job.crewAssigned}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#0F1826]">
                      {formatFeet(totalFeet)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0F1826]">
                      {formatMoney(total)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#5A6577]">
                      {balance > 0.01 ? formatMoney(balance) : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <ArrowRight className="w-4 h-4 text-[#8C98AA] group-hover:text-[#FF5A1F] inline-block transition-colors" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* New Job Modal */}
      {showNewJobModal && (
        <div
          className="fixed inset-0 z-50 bg-[#090E17]/60 flex items-center justify-center p-4"
          onClick={handleCloseModal}
        >
          <div
            className="bg-white border border-[#D7DEE8] rounded-md w-full max-w-lg shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#D7DEE8] flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-[#0F1826] uppercase tracking-wide">
                  New Fence Job
                </h2>
                <p className="text-xs text-[#5A6577] mt-0.5">
                  Create a customer record and launch directly into the live estimator.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className="p-1.5 text-[#5A6577] hover:text-[#0F1826] rounded hover:bg-[#EEF0F4]"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4">
              {formError && (
                <div className="px-3 py-2 text-xs text-[#E5484D] bg-[#FEF2F2] border border-[#FECACA] rounded">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Jordan Alvarez"
                  className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                  Property Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="412 Oak Ridge Ln, Sample City, TX 75001"
                  className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(555) 014-3320"
                    className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-[#E7ECF2]">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Pricing Tier
                  </label>
                  <select
                    value={tierId}
                    onChange={(e) => setTierId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-[#D7DEE8] rounded bg-white focus:outline-none focus:border-[#1E2A3D]"
                  >
                    {pricingTiers.map((tier) => (
                      <option key={tier.id} value={tier.id}>
                        {tier.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Initial Material
                  </label>
                  <select
                    value={fenceType}
                    onChange={(e) => setFenceType(e.target.value as FenceType)}
                    className="w-full px-2.5 py-2 text-sm border border-[#D7DEE8] rounded bg-white focus:outline-none focus:border-[#1E2A3D]"
                  >
                    {INITIAL_FENCE_TYPES.map((ft) => (
                      <option key={ft} value={ft}>
                        {FENCE_TYPE_LABELS[ft]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Est. Linear Feet
                  </label>
                  <input
                    type="number"
                    min={10}
                    step={1}
                    value={linearFeet}
                    onChange={(e) => setLinearFeet(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#E7ECF2]">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-2 text-sm font-medium text-[#5A6577] hover:text-[#0F1826] rounded hover:bg-[#EEF0F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold bg-[#FF5A1F] hover:bg-[#B23800] text-white rounded transition-colors"
                >
                  Create &amp; Open Estimate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
