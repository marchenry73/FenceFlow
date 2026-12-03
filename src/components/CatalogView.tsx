import React, { useMemo, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import { CONFIRMED_LABEL, isUnverifiedPrice } from '../data/seedCatalog';
import type { FenceType, MaterialCategory, MaterialRole, WebCatalogItem } from '../types';
import { FENCE_TYPE_LABELS, formatMoney } from '../utils/format';

interface CatalogViewProps {
  catalog: WebCatalogItem[];
  onUpdateCatalog: (updated: WebCatalogItem[]) => void;
}

type TypeFilter = 'ALL' | FenceType;

const TYPE_TABS: TypeFilter[] = [
  'ALL',
  'VINYL',
  'WOOD',
  'CHAIN_LINK',
  'ALUMINUM',
  'ORNAMENTAL_IRON',
  'SPLIT_RAIL',
  'COMPOSITE',
  'UNIVERSAL',
];

const CATEGORY_OPTIONS: MaterialCategory[] = [
  'PANEL',
  'POST',
  'CAP',
  'GATE',
  'HARDWARE',
  'CONCRETE',
  'PICKET',
  'RAIL',
  'FABRIC',
  'TRIM',
  'MISC',
];

const ROLE_OPTIONS: MaterialRole[] = [
  'PANEL',
  'GATE_PANEL',
  'LINE_POST',
  'END_POST',
  'CORNER_POST',
  'GATE_POST',
  'BLANK_POST',
  'POST_CAP',
  'HINGE_SET',
  'LATCH',
  'HANDLE',
  'BRACE',
  'STIFFENER',
  'TRIM',
  'CONCRETE_BAG',
  'HOLE_PLUG',
  'WOOD_PICKET',
  'WOOD_RAIL',
  'GATE_FRAME_KIT',
  'CHAIN_FABRIC',
  'TOP_RAIL',
  'TENSION_WIRE',
  'PRIVACY_SLAT',
  'NONE',
];

export const CatalogView: React.FC<CatalogViewProps> = ({ catalog, onUpdateCatalog }) => {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [search, setSearch] = useState('');
  const [onlyUnverified, setOnlyUnverified] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);

  // New material modal state
  const [newName, setNewName] = useState('');
  const [newFenceType, setNewFenceType] = useState<FenceType>('VINYL');
  const [newCategory, setNewCategory] = useState<MaterialCategory>('PANEL');
  const [newRole, setNewRole] = useState<MaterialRole>('PANEL');
  const [newUnit, setNewUnit] = useState('EA');
  const [newPrice, setNewPrice] = useState('45.00');
  const [newColor, setNewColor] = useState('White');
  const [newCoversFt, setNewCoversFt] = useState('6');
  const [newHeightFt, setNewHeightFt] = useState('6');

  const unverifiedCount = useMemo(
    () => catalog.filter((item) => item.isActive && isUnverifiedPrice(item.sourceDoc)).length,
    [catalog],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (typeFilter !== 'ALL' && item.fenceType !== typeFilter) return false;
      if (onlyUnverified && !isUnverifiedPrice(item.sourceDoc)) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.role.toLowerCase().includes(q) ||
        item.colorOrFinish.toLowerCase().includes(q) ||
        FENCE_TYPE_LABELS[item.fenceType].toLowerCase().includes(q)
      );
    });
  }, [catalog, typeFilter, search, onlyUnverified]);

  const handlePriceChange = (id: string, rawValue: string) => {
    const parsed = Number.parseFloat(rawValue);
    if (Number.isNaN(parsed) || parsed < 0) return;
    onUpdateCatalog(
      catalog.map((item) =>
        item.id === id
          ? {
              ...item,
              unitPrice: parsed,
              sourceDoc: CONFIRMED_LABEL,
            }
          : item,
      ),
    );
  };

  const handleConfirmSingle = (id: string) => {
    onUpdateCatalog(
      catalog.map((item) =>
        item.id === id ? { ...item, sourceDoc: CONFIRMED_LABEL } : item,
      ),
    );
  };

  const handleConfirmVisible = () => {
    const visibleIds = new Set(filtered.map((i) => i.id));
    onUpdateCatalog(
      catalog.map((item) =>
        visibleIds.has(item.id) ? { ...item, sourceDoc: CONFIRMED_LABEL } : item,
      ),
    );
  };

  const handleToggleActive = (id: string) => {
    onUpdateCatalog(
      catalog.map((item) =>
        item.id === id ? { ...item, isActive: !item.isActive } : item,
      ),
    );
  };

  const handleAddMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const priceNum = Math.max(0, Number.parseFloat(newPrice) || 0);
    const coversNum = newCoversFt.trim() ? Number.parseFloat(newCoversFt) : null;
    const heightNum = newHeightFt.trim() ? Number.parseFloat(newHeightFt) : null;

    const item: WebCatalogItem = {
      id: `cat-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: newCategory,
      role: newRole,
      fenceType: newFenceType,
      name: newName.trim(),
      unit: newUnit.trim() || 'EA',
      unitPrice: priceNum,
      taxable: true,
      coversFt: coversNum !== null && Number.isFinite(coversNum) ? coversNum : null,
      heightFt: heightNum !== null && Number.isFinite(heightNum) ? heightNum : null,
      colorOrFinish: newColor.trim(),
      isActive: true,
      sourceDoc: CONFIRMED_LABEL,
    };

    onUpdateCatalog([item, ...catalog]);
    setNewName('');
    setShowAddModal(false);
  };

  const visibleUnverifiedCount = filtered.filter((i) => isUnverifiedPrice(i.sourceDoc)).length;

  return (
    <div className="space-y-5">
      {/* Header Summary Bar */}
      <div className="bg-white border border-[#D7DEE8] rounded-md p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-[#0F1826]">
            {catalog.length} catalog SKUs ·{' '}
            <span className={unverifiedCount > 0 ? 'text-[#B23800]' : 'text-[#0E8C7B]'}>
              {unverifiedCount > 0
                ? `${unverifiedCount} starting prices pending supplier verification`
                : 'All active supplier prices confirmed'}
            </span>
          </div>
          <p className="text-xs text-[#5A6577] mt-0.5">
            Edits recalculate every open job estimate immediately through the live takeoff engine.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {visibleUnverifiedCount > 0 && (
            <button
              type="button"
              onClick={handleConfirmVisible}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#0E8C7B] text-[#0E8C7B] hover:bg-[#0E8C7B] hover:text-white rounded transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              Confirm {visibleUnverifiedCount} Visible
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#FF5A1F] hover:bg-[#B23800] text-white rounded transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Material
          </button>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white border border-[#D7DEE8] rounded-md">
        <div className="px-4 py-3 border-b border-[#D7DEE8] flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 xl:pb-0">
            {TYPE_TABS.map((ft) => {
              const active = typeFilter === ft;
              return (
                <button
                  key={ft}
                  type="button"
                  onClick={() => setTypeFilter(ft)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#1E2A3D] text-white'
                      : 'text-[#5A6577] hover:bg-[#EEF0F4] hover:text-[#0F1826]'
                  }`}
                >
                  {ft === 'ALL' ? 'All Systems' : FENCE_TYPE_LABELS[ft]}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-[#5A6577] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyUnverified}
                onChange={(e) => setOnlyUnverified(e.target.checked)}
                className="rounded border-[#D7DEE8] text-[#FF5A1F] focus:ring-[#FF5A1F]"
              />
              Needs verification only
            </label>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-[#5A6577] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search SKU, role, color..."
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#F7F8FA] border border-[#D7DEE8] rounded text-[#0F1826] placeholder-[#8C98AA] focus:outline-none focus:border-[#1E2A3D] focus:bg-white"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#D7DEE8] bg-[#F7F8FA] text-[11px] font-semibold uppercase tracking-wider text-[#5A6577]">
                <th className="py-2.5 px-4">Material Description</th>
                <th className="py-2.5 px-4">System · Role</th>
                <th className="py-2.5 px-4">Specs</th>
                <th className="py-2.5 px-4 text-right">Unit Price</th>
                <th className="py-2.5 px-4">Verification</th>
                <th className="py-2.5 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7ECF2] text-sm">
              {filtered.map((item) => {
                const unverified = isUnverifiedPrice(item.sourceDoc);
                return (
                  <tr
                    key={item.id}
                    className={`transition-colors ${
                      item.isActive ? 'hover:bg-[#F7F8FA]' : 'bg-[#F7F8FA]/60 opacity-60'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#0F1826]">{item.name}</div>
                      {item.colorOrFinish && (
                        <div className="text-xs text-[#5A6577] mt-0.5">{item.colorOrFinish}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#5A6577]">
                      <span className="font-medium text-[#1E2A3D]">
                        {FENCE_TYPE_LABELS[item.fenceType]}
                      </span>
                      <span className="mx-1.5 text-[#8C98AA]">·</span>
                      <span className="font-mono">{item.role}</span>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#5A6577]">
                      {item.unit}
                      {item.heightFt ? ` · ${item.heightFt}'H` : ''}
                      {item.coversFt ? ` · ${item.coversFt}'W` : ''}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <span className="text-xs text-[#5A6577]">$</span>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={item.unitPrice}
                          onChange={(e) => handlePriceChange(item.id, e.target.value)}
                          aria-label={`Unit price for ${item.name}`}
                          className="w-24 px-2 py-1 text-right text-sm font-mono tabular-nums border border-[#D7DEE8] rounded bg-white text-[#0F1826] focus:outline-none focus:border-[#1E2A3D]"
                        />
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {unverified ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[#B23800] font-medium">Starting price</span>
                          <button
                            type="button"
                            onClick={() => handleConfirmSingle(item.id)}
                            className="text-xs font-semibold text-[#0E8C7B] hover:underline"
                          >
                            Confirm
                          </button>
                        </div>
                      ) : (
                        <span className="text-[#0E8C7B] font-medium">Confirmed</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item.id)}
                        className={`text-xs font-medium hover:underline ${
                          item.isActive ? 'text-[#5A6577]' : 'text-[#FF5A1F]'
                        }`}
                      >
                        {item.isActive ? 'Active' : 'Archived'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-[#5A6577]">
                    No catalog items match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Material Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-[#090E17]/60 flex items-center justify-center p-4"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="bg-white border border-[#D7DEE8] rounded-md w-full max-w-lg shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#D7DEE8] flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[#0F1826] uppercase tracking-wide">
                Add Catalog Material
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 text-[#5A6577] hover:text-[#0F1826] rounded hover:bg-[#EEF0F4]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddMaterial} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                  Material Name *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Cedar Board-on-Board Picket 6'H"
                  className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded focus:outline-none focus:border-[#1E2A3D]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Fence System
                  </label>
                  <select
                    value={newFenceType}
                    onChange={(e) => setNewFenceType(e.target.value as FenceType)}
                    className="w-full px-2.5 py-2 text-sm border border-[#D7DEE8] rounded bg-white"
                  >
                    {TYPE_TABS.filter((t): t is FenceType => t !== 'ALL').map((ft) => (
                      <option key={ft} value={ft}>
                        {FENCE_TYPE_LABELS[ft]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Category
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as MaterialCategory)}
                    className="w-full px-2.5 py-2 text-sm border border-[#D7DEE8] rounded bg-white"
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Takeoff Role
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as MaterialRole)}
                    className="w-full px-2.5 py-2 text-sm border border-[#D7DEE8] rounded bg-white"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Unit Price ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">Unit</label>
                  <input
                    type="text"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="EA / FT / ROLL"
                    className="w-full px-2.5 py-2 text-sm border border-[#D7DEE8] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Covers (ft)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={newCoversFt}
                    onChange={(e) => setNewCoversFt(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                    Height (ft)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={newHeightFt}
                    onChange={(e) => setNewHeightFt(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm font-mono tabular-nums border border-[#D7DEE8] rounded"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E2A3D] mb-1">
                  Color / Finish (optional)
                </label>
                <input
                  type="text"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  placeholder="White, Tan, Black, Cedar..."
                  className="w-full px-3 py-2 text-sm border border-[#D7DEE8] rounded"
                />
              </div>

              <div className="pt-3 flex items-center justify-between border-t border-[#E7ECF2]">
                <span className="text-xs text-[#5A6577] font-mono tabular-nums">
                  Unit cost: {formatMoney(Number.parseFloat(newPrice) || 0)}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 text-sm font-medium text-[#5A6577] hover:text-[#0F1826] rounded hover:bg-[#EEF0F4]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-semibold bg-[#FF5A1F] hover:bg-[#B23800] text-white rounded"
                  >
                    Save Material
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
