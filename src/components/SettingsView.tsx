import React, { useState } from 'react';
import { RotateCcw, Check } from 'lucide-react';
import type { CompanySettings, PricingTier } from '../types';

interface SettingsViewProps {
  company: CompanySettings;
  pricingTiers: PricingTier[];
  onUpdateCompany: (updated: CompanySettings) => void;
  onUpdatePricingTiers: (updated: PricingTier[]) => void;
  onResetDemoData: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  company,
  pricingTiers,
  onUpdateCompany,
  onUpdatePricingTiers,
  onResetDemoData,
}) => {
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const flashSaved = () => {
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const updateField = <K extends keyof CompanySettings>(key: K, value: CompanySettings[K]) => {
    onUpdateCompany({ ...company, [key]: value });
    flashSaved();
  };

  const updateTier = (id: string, patch: Partial<PricingTier>) => {
    onUpdatePricingTiers(
      pricingTiers.map((tier) => (tier.id === id ? { ...tier, ...patch } : tier)),
    );
    flashSaved();
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Company Profile */}
      <div className="bg-white border border-[#D7DEE8] rounded-md">
        <div className="px-5 py-4 border-b border-[#D7DEE8] flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F1826] uppercase tracking-wide">
              Company Profile &amp; Quote Defaults
            </h2>
            <p className="text-xs text-[#5A6577] mt-0.5">
              Printed on customer proposals and applied automatically to new fence estimates.
            </p>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E8C7B]">
              <Check className="w-3.5 h-3.5" />
              Saved
            </span>
          )}
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                Company Name
              </label>
              <input
                type="text"
                value={company.companyName}
                onChange={(e) => updateField('companyName', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                Contractor License #
              </label>
              <input
                type="text"
                value={company.licenseNumber}
                onChange={(e) => updateField('licenseNumber', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">Phone</label>
              <input
                type="tel"
                value={company.phone}
                onChange={(e) => updateField('phone', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">Email</label>
              <input
                type="email"
                value={company.email}
                onChange={(e) => updateField('email', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
              Office Address
            </label>
            <input
              type="text"
              value={company.address}
              onChange={(e) => updateField('address', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
            />
          </div>

          <div className="pt-3 border-t border-[#E7ECF2] grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                Tax Rate (%)
              </label>
              <input
                type="number"
                step="0.05"
                min={0}
                value={company.defaultTaxRatePercent}
                onChange={(e) =>
                  updateField('defaultTaxRatePercent', Number.parseFloat(e.target.value) || 0)
                }
                className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                Waste (%)
              </label>
              <input
                type="number"
                step="1"
                min={0}
                value={company.defaultWastePercent}
                onChange={(e) =>
                  updateField('defaultWastePercent', Number.parseFloat(e.target.value) || 0)
                }
                className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                Deposit (%)
              </label>
              <input
                type="number"
                step="5"
                min={0}
                max={100}
                value={company.defaultDepositPercent}
                onChange={(e) =>
                  updateField('defaultDepositPercent', Number.parseFloat(e.target.value) || 0)
                }
                className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                Gate $/LF
              </label>
              <input
                type="number"
                step="1"
                min={0}
                value={company.defaultGateRatePerFt}
                onChange={(e) =>
                  updateField('defaultGateRatePerFt', Number.parseFloat(e.target.value) || 0)
                }
                className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                Min Job ($)
              </label>
              <input
                type="number"
                step="25"
                min={0}
                value={company.defaultMinimumJobCharge}
                onChange={(e) =>
                  updateField('defaultMinimumJobCharge', Number.parseFloat(e.target.value) || 0)
                }
                className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Pricing Tiers */}
      <div className="bg-white border border-[#D7DEE8] rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D7DEE8]">
          <h2 className="font-display text-lg font-bold text-[#0F1826] uppercase tracking-wide">
            Pricing Tiers
          </h2>
          <p className="text-xs text-[#5A6577] mt-0.5">
            Preset labor, markup, and customer discount profiles available inside every estimate.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#D7DEE8] bg-[#F7F8FA] text-[11px] font-semibold uppercase tracking-wider text-[#5A6577]">
                <th className="py-2.5 px-4">Tier Name</th>
                <th className="py-2.5 px-4 text-right">Labor ($/LF)</th>
                <th className="py-2.5 px-4 text-right">Material Markup (%)</th>
                <th className="py-2.5 px-4 text-right">Discount (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7ECF2] text-sm">
              {pricingTiers.map((tier) => (
                <tr key={tier.id}>
                  <td className="py-3 px-4 font-semibold text-[#0F1826]">{tier.name}</td>
                  <td className="py-3 px-4 text-right">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={tier.laborRatePerFt}
                      onChange={(e) =>
                        updateTier(tier.id, {
                          laborRatePerFt: Number.parseFloat(e.target.value) || 0,
                        })
                      }
                      className="w-24 px-2 py-1 text-right font-mono tabular-nums border border-[#D7DEE8] rounded"
                    />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <input
                      type="number"
                      step="1"
                      min={0}
                      value={tier.markupPercent}
                      onChange={(e) =>
                        updateTier(tier.id, {
                          markupPercent: Number.parseFloat(e.target.value) || 0,
                        })
                      }
                      className="w-24 px-2 py-1 text-right font-mono tabular-nums border border-[#D7DEE8] rounded"
                    />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <input
                      type="number"
                      step="1"
                      min={0}
                      max={100}
                      value={tier.discountPercent}
                      onChange={(e) =>
                        updateTier(tier.id, {
                          discountPercent: Number.parseFloat(e.target.value) || 0,
                        })
                      }
                      className="w-24 px-2 py-1 text-right font-mono tabular-nums border border-[#D7DEE8] rounded"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Workspace Data Reset */}
      <div className="bg-white border border-[#D7DEE8] rounded-md p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#0F1826]">Reset Local Demo Workspace</h3>
          <p className="text-xs text-[#5A6577] mt-0.5">
            Restore the 5 sample fence jobs, starting catalog prices, and company defaults in this
            browser.
          </p>
        </div>

        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#D7DEE8] text-[#1E2A3D] hover:border-[#E5484D] hover:text-[#E5484D] rounded transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Demo Data
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="px-3 py-1.5 text-xs font-medium text-[#5A6577] hover:bg-[#EEF0F4] rounded"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onResetDemoData();
                setConfirmReset(false);
              }}
              className="px-3.5 py-1.5 text-xs font-semibold bg-[#E5484D] hover:bg-[#C53030] text-white rounded"
            >
              Confirm Reset
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
