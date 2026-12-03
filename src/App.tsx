import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Package,
  CalendarDays,
  BarChart3,
  Settings,
  Plus,
  Menu,
  X,
} from 'lucide-react';
import {
  DEFAULT_COMPANY_SETTINGS,
  SEED_CATALOG,
  SEED_PRICING_TIERS,
} from './data/seedCatalog';
import { createSeedJobs } from './data/seedJobs';
import { JobsView } from './components/JobsView';
import { JobWorkspace } from './components/JobWorkspace';
import { CatalogView } from './components/CatalogView';
import { ScheduleView } from './components/ScheduleView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import type {
  CompanySettings,
  NavSection,
  PricingTier,
  WebCatalogItem,
  WebJob,
} from './types';

const STORAGE_KEYS = {
  jobs: 'fenceflow_web_v1_jobs',
  catalog: 'fenceflow_web_v1_catalog',
  tiers: 'fenceflow_web_v1_tiers',
  company: 'fenceflow_web_v1_company',
};

function loadStored<T>(key: string, fallback: () => T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback();
    return JSON.parse(raw) as T;
  } catch {
    return fallback();
  }
}

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'jobs', label: 'Jobs & Estimates', icon: Briefcase },
  { id: 'catalog', label: 'Material Catalog', icon: Package },
  { id: 'schedule', label: 'Install Schedule', icon: CalendarDays },
  { id: 'reports', label: 'Financial Reports', icon: BarChart3 },
  { id: 'settings', label: 'Office Settings', icon: Settings },
];

const SECTION_TITLES: Record<NavSection, string> = {
  jobs: 'Jobs & Estimates',
  catalog: 'Material Catalog',
  schedule: 'Install Schedule',
  reports: 'Financial Reports',
  settings: 'Office Settings',
};

export const App: React.FC = () => {
  const [jobs, setJobs] = useState<WebJob[]>(() => loadStored(STORAGE_KEYS.jobs, createSeedJobs));
  const [catalog, setCatalog] = useState<WebCatalogItem[]>(() =>
    loadStored(STORAGE_KEYS.catalog, () => SEED_CATALOG),
  );
  const [pricingTiers, setPricingTiers] = useState<PricingTier[]>(() =>
    loadStored(STORAGE_KEYS.tiers, () => SEED_PRICING_TIERS),
  );
  const [company, setCompany] = useState<CompanySettings>(() =>
    loadStored(STORAGE_KEYS.company, () => DEFAULT_COMPANY_SETTINGS),
  );

  const [section, setSection] = useState<NavSection>('jobs');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [showNewJobModal, setShowNewJobModal] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.jobs, JSON.stringify(jobs));
    } catch {
      // Ignore quota errors
    }
  }, [jobs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.catalog, JSON.stringify(catalog));
    } catch {
      // Ignore quota errors
    }
  }, [catalog]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.tiers, JSON.stringify(pricingTiers));
    } catch {
      // Ignore quota errors
    }
  }, [pricingTiers]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.company, JSON.stringify(company));
    } catch {
      // Ignore quota errors
    }
  }, [company]);

  const activeJob = useMemo(
    () => (selectedJobId ? jobs.find((j) => j.id === selectedJobId) ?? null : null),
    [jobs, selectedJobId],
  );

  const handleSelectNav = (next: NavSection) => {
    setSection(next);
    setSelectedJobId(null);
    setMobileNavOpen(false);
  };

  const handleOpenJob = (jobId: string) => {
    setSelectedJobId(jobId);
    setSection('jobs');
    setMobileNavOpen(false);
  };

  const handleCreateJob = (job: WebJob) => {
    setJobs((prev) => [job, ...prev]);
    setShowNewJobModal(false);
    setSection('jobs');
    setSelectedJobId(job.id);
  };

  const handleUpdateJob = (updated: WebJob) => {
    setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
  };

  const handleDeleteJob = (jobId: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
    if (selectedJobId === jobId) {
      setSelectedJobId(null);
    }
  };

  const handleResetDemoData = () => {
    const freshJobs = createSeedJobs();
    setJobs(freshJobs);
    setCatalog(SEED_CATALOG);
    setPricingTiers(SEED_PRICING_TIERS);
    setCompany(DEFAULT_COMPANY_SETTINGS);
    setSelectedJobId(null);
  };

  const handleTriggerNewJob = () => {
    setSelectedJobId(null);
    setSection('jobs');
    setShowNewJobModal(true);
    setMobileNavOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0F1826] text-white">
      {/* Brand Wordmark */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-[#1E2A3D]">
        <button
          type="button"
          onClick={() => handleSelectNav('jobs')}
          className="flex items-center gap-2.5 text-left"
        >
          <span className="w-7 h-7 rounded bg-[#FF5A1F] flex items-center justify-center font-display font-bold text-base text-white tracking-tight">
            FF
          </span>
          <div>
            <div className="font-display text-lg font-bold tracking-wide leading-none text-white">
              FENCEFLOW
            </div>
            <div className="text-[10px] uppercase tracking-widest text-[#8C98AA] mt-0.5">
              Web Office
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1 text-[#8C98AA] hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Action */}
      <div className="p-4">
        <button
          type="button"
          onClick={handleTriggerNewJob}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-[#FF5A1F] hover:bg-[#B23800] text-white text-sm font-semibold rounded transition-colors"
        >
          <Plus className="w-4 h-4" />
          New Job Estimate
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 space-y-1">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = section === id && !activeJob;
          const isJobsParent = id === 'jobs' && Boolean(activeJob);
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectNav(id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded text-sm font-medium transition-colors ${
                isActive || isJobsParent
                  ? 'bg-[#1E2A3D] text-white'
                  : 'text-[#B8C4D4] hover:bg-[#182334] hover:text-white'
              }`}
            >
              <Icon
                className={`w-4 h-4 ${
                  isActive || isJobsParent ? 'text-[#FF5A1F]' : 'text-[#8C98AA]'
                }`}
              />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Company Footer */}
      <div className="p-4 border-t border-[#1E2A3D] text-xs">
        <div className="font-semibold text-white truncate">{company.companyName}</div>
        <div className="text-[#8C98AA] mt-0.5 font-mono truncate">{company.licenseNumber}</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F8FA] text-[#0F1826]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 no-print sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-[#090E17]/60 no-print"
          onClick={() => setMobileNavOpen(false)}
        >
          <div className="w-64 h-full" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-14 bg-white border-b border-[#D7DEE8] px-4 lg:px-6 flex items-center justify-between sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-[#5A6577] hover:text-[#0F1826] rounded hover:bg-[#EEF0F4]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <h1 className="font-display text-xl font-bold text-[#0F1826] uppercase tracking-wide truncate">
                {activeJob ? activeJob.customerName : SECTION_TITLES[section]}
              </h1>
              {activeJob && (
                <span className="hidden sm:inline text-xs text-[#5A6577] truncate">
                  · {activeJob.address}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!activeJob && (
              <button
                type="button"
                onClick={handleTriggerNewJob}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#FF5A1F] hover:bg-[#B23800] text-white text-xs font-semibold rounded transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                New Job
              </button>
            )}
          </div>
        </header>

        {/* Viewport Workspace */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {activeJob ? (
            <JobWorkspace
              job={activeJob}
              catalog={catalog}
              pricingTiers={pricingTiers}
              company={company}
              onBack={() => setSelectedJobId(null)}
              onUpdateJob={handleUpdateJob}
              onDeleteJob={handleDeleteJob}
            />
          ) : section === 'jobs' ? (
            <JobsView
              jobs={jobs}
              catalog={catalog}
              pricingTiers={pricingTiers}
              company={company}
              onSelectJob={handleOpenJob}
              onCreateJob={handleCreateJob}
              showNewJobModal={showNewJobModal}
              onOpenNewJobModal={() => setShowNewJobModal(true)}
              onCloseNewJobModal={() => setShowNewJobModal(false)}
            />
          ) : section === 'catalog' ? (
            <CatalogView catalog={catalog} onUpdateCatalog={setCatalog} />
          ) : section === 'schedule' ? (
            <ScheduleView
              jobs={jobs}
              catalog={catalog}
              onSelectJob={handleOpenJob}
              onUpdateJob={handleUpdateJob}
            />
          ) : section === 'reports' ? (
            <ReportsView jobs={jobs} catalog={catalog} onSelectJob={handleOpenJob} />
          ) : (
            <SettingsView
              company={company}
              pricingTiers={pricingTiers}
              onUpdateCompany={setCompany}
              onUpdatePricingTiers={setPricingTiers}
              onResetDemoData={handleResetDemoData}
            />
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
