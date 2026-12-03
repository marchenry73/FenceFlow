import type { CompanySettings, PricingTier, WebCatalogItem } from '../types';

export const SEEDED_LABEL = 'Starting price — verify with your supplier';
export const CONFIRMED_LABEL = 'Confirmed';

export function isUnverifiedPrice(sourceDoc: string): boolean {
  return (
    sourceDoc === SEEDED_LABEL ||
    sourceDoc.startsWith('Placeholder') ||
    sourceDoc.startsWith('Imported —')
  );
}

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  companyName: 'FenceFlow Contracting',
  phone: '(555) 234-8910',
  email: 'office@fenceflow.example',
  address: '1420 Industrial Pkwy, Suite B, Sample City, TX 75001',
  licenseNumber: 'TX-FNC-48219',
  defaultTaxRatePercent: 8.25,
  defaultWastePercent: 5,
  defaultDepositPercent: 20,
  defaultGateRatePerFt: 20,
  defaultConcreteBagsPerPost: 1,
  defaultMinimumJobCharge: 750,
};

export const SEED_PRICING_TIERS: PricingTier[] = [
  { id: 'tier-residential', name: 'Residential', laborRatePerFt: 9.0, markupPercent: 15.0, discountPercent: 0 },
  { id: 'tier-commercial', name: 'Commercial', laborRatePerFt: 11.0, markupPercent: 20.0, discountPercent: 0 },
  { id: 'tier-family', name: 'Family', laborRatePerFt: 8.0, markupPercent: 15.0, discountPercent: 10.0 },
  { id: 'tier-nonprofit', name: 'Church / Nonprofit', laborRatePerFt: 8.0, markupPercent: 10.0, discountPercent: 15.0 },
  { id: 'tier-military', name: 'Military / Veteran', laborRatePerFt: 8.0, markupPercent: 15.0, discountPercent: 10.0 },
];

export const SEED_CATALOG: WebCatalogItem[] = [
  // Universal
  { id: 'cat-univ-concrete', category: 'CONCRETE', role: 'CONCRETE_BAG', fenceType: 'UNIVERSAL', name: 'Concrete Mix 60lb Bag', unit: 'EA', unitPrice: 4.75, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-univ-plug', category: 'MISC', role: 'HOLE_PLUG', fenceType: 'UNIVERSAL', name: '5/8" Hole Plug, White', unit: 'EA', unitPrice: 0.15, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-univ-handle', category: 'HARDWARE', role: 'HANDLE', fenceType: 'UNIVERSAL', name: '7" SS Gate Handle', unit: 'EA', unitPrice: 5.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },

  // Vinyl
  { id: 'cat-vin-p6w', category: 'PANEL', role: 'PANEL', fenceType: 'VINYL', name: "Panel T&G Vinyl Privacy 6'H x 6'W - White", unit: 'EA', unitPrice: 52.35, taxable: true, coversFt: 6, heightFt: 6, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-p8w', category: 'PANEL', role: 'PANEL', fenceType: 'VINYL', name: "Panel T&G Vinyl Privacy 6'H x 8'W - White", unit: 'EA', unitPrice: 71.4, taxable: true, coversFt: 8, heightFt: 6, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-lpw', category: 'POST', role: 'LINE_POST', fenceType: 'VINYL', name: '5"x5" Co-Ex Line Post, White', unit: 'EA', unitPrice: 16.56, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-epw', category: 'POST', role: 'END_POST', fenceType: 'VINYL', name: '5"x5" Co-Ex End Post, White', unit: 'EA', unitPrice: 16.56, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-cpw', category: 'POST', role: 'CORNER_POST', fenceType: 'VINYL', name: '5"x5" Co-Ex Corner Post, White', unit: 'EA', unitPrice: 16.56, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-gpw', category: 'POST', role: 'GATE_POST', fenceType: 'VINYL', name: '5"x5" Co-Ex Gate Post, White', unit: 'EA', unitPrice: 16.56, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-capw', category: 'CAP', role: 'POST_CAP', fenceType: 'VINYL', name: '5" External Pyramid PVC Post Cap, White', unit: 'EA', unitPrice: 0.74, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-g5w', category: 'GATE', role: 'GATE_PANEL', fenceType: 'VINYL', name: "Regular PVC Gate 6'H x 5'W, White", unit: 'EA', unitPrice: 145.05, taxable: true, coversFt: 5, heightFt: 6, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-hinge', category: 'HARDWARE', role: 'HINGE_SET', fenceType: 'VINYL', name: 'Self-Closing Hinge Set (pair)', unit: 'SET', unitPrice: 32.25, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-latch', category: 'HARDWARE', role: 'LATCH', fenceType: 'VINYL', name: 'Two-Way Gate Latch', unit: 'EA', unitPrice: 25.87, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-brace', category: 'HARDWARE', role: 'BRACE', fenceType: 'VINYL', name: "Gate Support Brace, 8'", unit: 'EA', unitPrice: 6.5, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-stiff', category: 'HARDWARE', role: 'STIFFENER', fenceType: 'VINYL', name: "5\" Econo Stiffener x 8'(H)", unit: 'EA', unitPrice: 52.75, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-trim', category: 'TRIM', role: 'TRIM', fenceType: 'VINYL', name: '7/8 x 1-1/2 x 62 1/4 Trim U-Channel, White', unit: 'EA', unitPrice: 2.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'White', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-p6t', category: 'PANEL', role: 'PANEL', fenceType: 'VINYL', name: "Panel T&G Vinyl Privacy 6'H x 6'W - Tan", unit: 'EA', unitPrice: 54.5, taxable: true, coversFt: 6, heightFt: 6, colorOrFinish: 'Tan', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-p6g', category: 'PANEL', role: 'PANEL', fenceType: 'VINYL', name: "Panel T&G Vinyl Privacy 6'H x 6'W - Gray", unit: 'EA', unitPrice: 54.5, taxable: true, coversFt: 6, heightFt: 6, colorOrFinish: 'Gray', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-p8t', category: 'PANEL', role: 'PANEL', fenceType: 'VINYL', name: "Panel T&G Vinyl Privacy 6'H x 8'W - Tan", unit: 'EA', unitPrice: 73.9, taxable: true, coversFt: 8, heightFt: 6, colorOrFinish: 'Tan', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-lpt', category: 'POST', role: 'LINE_POST', fenceType: 'VINYL', name: '5"x5" Co-Ex Line Post, Tan', unit: 'EA', unitPrice: 17.25, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'Tan', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-vin-lpg', category: 'POST', role: 'LINE_POST', fenceType: 'VINYL', name: '5"x5" Co-Ex Line Post, Gray', unit: 'EA', unitPrice: 17.25, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'Gray', isActive: true, sourceDoc: SEEDED_LABEL },

  // Wood
  { id: 'cat-wood-picket', category: 'PICKET', role: 'WOOD_PICKET', fenceType: 'WOOD', name: "6' Dog-Ear Wood Picket, Pressure-Treated Pine", unit: 'EA', unitPrice: 3.25, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'Cedar/Pine', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-rail', category: 'RAIL', role: 'WOOD_RAIL', fenceType: 'WOOD', name: "2x4x8' Pressure-Treated Rail", unit: 'EA', unitPrice: 6.5, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-lp', category: 'POST', role: 'LINE_POST', fenceType: 'WOOD', name: "4x4x8' Pressure-Treated Post", unit: 'EA', unitPrice: 9.5, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-ep', category: 'POST', role: 'END_POST', fenceType: 'WOOD', name: "4x4x8' Pressure-Treated End Post", unit: 'EA', unitPrice: 9.5, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-cp', category: 'POST', role: 'CORNER_POST', fenceType: 'WOOD', name: "4x4x8' Pressure-Treated Corner Post", unit: 'EA', unitPrice: 9.5, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-gp', category: 'POST', role: 'GATE_POST', fenceType: 'WOOD', name: "4x4x8' Pressure-Treated Gate Post", unit: 'EA', unitPrice: 9.5, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-cap', category: 'CAP', role: 'POST_CAP', fenceType: 'WOOD', name: '4x4 Wood Post Cap', unit: 'EA', unitPrice: 2.25, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-gate', category: 'GATE', role: 'GATE_FRAME_KIT', fenceType: 'WOOD', name: "Wood Gate Frame Kit, Steel-Reinforced (up to 4'W)", unit: 'EA', unitPrice: 65.0, taxable: true, coversFt: 4, heightFt: 6, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-hinge', category: 'HARDWARE', role: 'HINGE_SET', fenceType: 'WOOD', name: 'Heavy-Duty T-Hinge Pair', unit: 'PAIR', unitPrice: 14.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-wood-latch', category: 'HARDWARE', role: 'LATCH', fenceType: 'WOOD', name: 'Wood Gate Latch', unit: 'EA', unitPrice: 9.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },

  // Chain Link
  { id: 'cat-cl-f4', category: 'FABRIC', role: 'CHAIN_FABRIC', fenceType: 'CHAIN_LINK', name: "Galvanized Chain Link Fabric, 4' (per LF)", unit: 'LF', unitPrice: 3.1, taxable: true, coversFt: 4, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-f6', category: 'FABRIC', role: 'CHAIN_FABRIC', fenceType: 'CHAIN_LINK', name: "Galvanized Chain Link Fabric, 6' (per LF)", unit: 'LF', unitPrice: 4.35, taxable: true, coversFt: 6, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-f8', category: 'FABRIC', role: 'CHAIN_FABRIC', fenceType: 'CHAIN_LINK', name: "Galvanized Chain Link Fabric, 8' (per LF)", unit: 'LF', unitPrice: 5.6, taxable: true, coversFt: 8, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-top', category: 'RAIL', role: 'TOP_RAIL', fenceType: 'CHAIN_LINK', name: '1-3/8" Top Rail (per LF)', unit: 'LF', unitPrice: 2.1, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-wire', category: 'MISC', role: 'TENSION_WIRE', fenceType: 'CHAIN_LINK', name: '7-Gauge Bottom Tension Wire (per LF)', unit: 'LF', unitPrice: 0.55, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-lp', category: 'POST', role: 'LINE_POST', fenceType: 'CHAIN_LINK', name: "1-5/8\" Galvanized Line Post, 8'", unit: 'EA', unitPrice: 11.5, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-ep', category: 'POST', role: 'END_POST', fenceType: 'CHAIN_LINK', name: "2\" Galvanized Terminal Post, 8'", unit: 'EA', unitPrice: 19.75, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-cp', category: 'POST', role: 'CORNER_POST', fenceType: 'CHAIN_LINK', name: "2\" Galvanized Corner Post, 8'", unit: 'EA', unitPrice: 19.75, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-gp', category: 'POST', role: 'GATE_POST', fenceType: 'CHAIN_LINK', name: "2\" Galvanized Gate Post, 8'", unit: 'EA', unitPrice: 19.75, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-cap', category: 'CAP', role: 'POST_CAP', fenceType: 'CHAIN_LINK', name: 'Line Post Cap', unit: 'EA', unitPrice: 1.1, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-tb', category: 'HARDWARE', role: 'TENSION_BAND', fenceType: 'CHAIN_LINK', name: 'Tension Band', unit: 'EA', unitPrice: 1.05, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-bb', category: 'HARDWARE', role: 'BRACE_BAND', fenceType: 'CHAIN_LINK', name: 'Brace Band', unit: 'EA', unitPrice: 1.35, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-re', category: 'HARDWARE', role: 'RAIL_END', fenceType: 'CHAIN_LINK', name: 'Rail End Cup', unit: 'EA', unitPrice: 1.6, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-bwa', category: 'HARDWARE', role: 'BARBED_WIRE_ARM', fenceType: 'CHAIN_LINK', name: '3-Strand Barbed Wire Arm', unit: 'EA', unitPrice: 8.75, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-slat', category: 'FABRIC', role: 'PRIVACY_SLAT', fenceType: 'CHAIN_LINK', name: 'Privacy Slats (per LF)', unit: 'LF', unitPrice: 2.9, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-gate', category: 'GATE', role: 'GATE_FRAME_KIT', fenceType: 'CHAIN_LINK', name: "Chain Link Walk Gate Frame, 4'W, Galvanized", unit: 'EA', unitPrice: 85.0, taxable: true, coversFt: 4, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-hinge', category: 'HARDWARE', role: 'HINGE_SET', fenceType: 'CHAIN_LINK', name: 'Chain Link Gate Hinge Set', unit: 'SET', unitPrice: 12.5, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-cl-latch', category: 'HARDWARE', role: 'LATCH', fenceType: 'CHAIN_LINK', name: 'Chain Link Fork Latch', unit: 'EA', unitPrice: 9.75, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Galvanized', isActive: true, sourceDoc: SEEDED_LABEL },

  // Aluminum
  { id: 'cat-alu-p6b', category: 'PANEL', role: 'PANEL', fenceType: 'ALUMINUM', name: "Aluminum Fence Panel 6'H x 6'W, Rackable, Black", unit: 'EA', unitPrice: 95.0, taxable: true, coversFt: 6, heightFt: 6, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-p8b', category: 'PANEL', role: 'PANEL', fenceType: 'ALUMINUM', name: "Aluminum Fence Panel 6'H x 8'W, Rackable, Black", unit: 'EA', unitPrice: 118.0, taxable: true, coversFt: 8, heightFt: 6, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-p4b', category: 'PANEL', role: 'PANEL', fenceType: 'ALUMINUM', name: "Aluminum Pool Panel 4'H x 6'W, Rackable, Black", unit: 'EA', unitPrice: 78.0, taxable: true, coversFt: 6, heightFt: 4, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-lpb', category: 'POST', role: 'LINE_POST', fenceType: 'ALUMINUM', name: "3\" Aluminum Post, 6', Black", unit: 'EA', unitPrice: 22.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-epb', category: 'POST', role: 'END_POST', fenceType: 'ALUMINUM', name: "3\" Aluminum End Post, 6', Black", unit: 'EA', unitPrice: 22.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-cpb', category: 'POST', role: 'CORNER_POST', fenceType: 'ALUMINUM', name: "3\" Aluminum Corner Post, 6', Black", unit: 'EA', unitPrice: 22.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-gpb', category: 'POST', role: 'GATE_POST', fenceType: 'ALUMINUM', name: "3\" Aluminum Gate Post, 6', Black", unit: 'EA', unitPrice: 22.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-cap', category: 'CAP', role: 'POST_CAP', fenceType: 'ALUMINUM', name: 'Aluminum Post Cap, Flat, Black', unit: 'EA', unitPrice: 3.5, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-gate', category: 'GATE', role: 'GATE_PANEL', fenceType: 'ALUMINUM', name: "Aluminum Walk Gate 6'H x 4'W, Black", unit: 'EA', unitPrice: 175.0, taxable: true, coversFt: 4, heightFt: 6, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-hinge', category: 'HARDWARE', role: 'HINGE_SET', fenceType: 'ALUMINUM', name: 'Aluminum Gate Hinge Set, Self-Closing', unit: 'SET', unitPrice: 28.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-alu-latch', category: 'HARDWARE', role: 'LATCH', fenceType: 'ALUMINUM', name: 'Aluminum Gate Latch, Self-Latching', unit: 'EA', unitPrice: 22.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },

  // Ornamental Iron
  { id: 'cat-iron-p4', category: 'PANEL', role: 'PANEL', fenceType: 'ORNAMENTAL_IRON', name: "Ornamental Steel Panel 4'H x 6'W, Black", unit: 'EA', unitPrice: 135.0, taxable: true, coversFt: 6, heightFt: 4, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-p6', category: 'PANEL', role: 'PANEL', fenceType: 'ORNAMENTAL_IRON', name: "Ornamental Steel Panel 6'H x 6'W, Black", unit: 'EA', unitPrice: 175.0, taxable: true, coversFt: 6, heightFt: 6, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-lp', category: 'POST', role: 'LINE_POST', fenceType: 'ORNAMENTAL_IRON', name: "4\"x4\" Steel Post, 6', Black", unit: 'EA', unitPrice: 32.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-ep', category: 'POST', role: 'END_POST', fenceType: 'ORNAMENTAL_IRON', name: "4\"x4\" Steel End Post, 6', Black", unit: 'EA', unitPrice: 32.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-cp', category: 'POST', role: 'CORNER_POST', fenceType: 'ORNAMENTAL_IRON', name: "4\"x4\" Steel Corner Post, 6', Black", unit: 'EA', unitPrice: 32.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-gp', category: 'POST', role: 'GATE_POST', fenceType: 'ORNAMENTAL_IRON', name: "4\"x4\" Steel Gate Post, 6', Black", unit: 'EA', unitPrice: 32.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-cap', category: 'CAP', role: 'POST_CAP', fenceType: 'ORNAMENTAL_IRON', name: 'Ornamental Post Cap, Black', unit: 'EA', unitPrice: 6.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-gate', category: 'GATE', role: 'GATE_PANEL', fenceType: 'ORNAMENTAL_IRON', name: "Ornamental Steel Walk Gate 4'H x 4'W, Black", unit: 'EA', unitPrice: 210.0, taxable: true, coversFt: 4, heightFt: 4, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-hinge', category: 'HARDWARE', role: 'HINGE_SET', fenceType: 'ORNAMENTAL_IRON', name: 'Heavy Iron Gate Hinge Set', unit: 'SET', unitPrice: 24.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-iron-latch', category: 'HARDWARE', role: 'LATCH', fenceType: 'ORNAMENTAL_IRON', name: 'Self-Latching Iron Gate Latch', unit: 'EA', unitPrice: 19.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },

  // Split Rail
  { id: 'cat-sr-rail', category: 'RAIL', role: 'WOOD_RAIL', fenceType: 'SPLIT_RAIL', name: "8' Round Wood Split Rail", unit: 'EA', unitPrice: 9.5, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-sr-lp', category: 'POST', role: 'LINE_POST', fenceType: 'SPLIT_RAIL', name: "5\" Round Wood Post, 7'", unit: 'EA', unitPrice: 14.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-sr-ep', category: 'POST', role: 'END_POST', fenceType: 'SPLIT_RAIL', name: "5\" Round Wood End Post, 7'", unit: 'EA', unitPrice: 14.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-sr-cp', category: 'POST', role: 'CORNER_POST', fenceType: 'SPLIT_RAIL', name: "5\" Round Wood Corner Post, 7'", unit: 'EA', unitPrice: 14.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-sr-gp', category: 'POST', role: 'GATE_POST', fenceType: 'SPLIT_RAIL', name: "5\" Round Wood Gate Post, 7'", unit: 'EA', unitPrice: 14.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-sr-gate', category: 'GATE', role: 'GATE_FRAME_KIT', fenceType: 'SPLIT_RAIL', name: "Split-Rail Gate Frame Kit, 10'W", unit: 'EA', unitPrice: 95.0, taxable: true, coversFt: 10, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-sr-hinge', category: 'HARDWARE', role: 'HINGE_SET', fenceType: 'SPLIT_RAIL', name: 'Split-Rail Gate Hinge Set', unit: 'SET', unitPrice: 12.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-sr-latch', category: 'HARDWARE', role: 'LATCH', fenceType: 'SPLIT_RAIL', name: 'Split-Rail Gate Latch', unit: 'EA', unitPrice: 7.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: '', isActive: true, sourceDoc: SEEDED_LABEL },

  // Composite
  { id: 'cat-comp-picket', category: 'PICKET', role: 'WOOD_PICKET', fenceType: 'COMPOSITE', name: "6' Composite Privacy Board", unit: 'EA', unitPrice: 9.75, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'Espresso', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-rail', category: 'RAIL', role: 'WOOD_RAIL', fenceType: 'COMPOSITE', name: "Composite Rail, 8'", unit: 'EA', unitPrice: 16.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Espresso', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-lp', category: 'POST', role: 'LINE_POST', fenceType: 'COMPOSITE', name: "4x4 Composite Post w/ Aluminum Insert, 8'", unit: 'EA', unitPrice: 28.0, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'Espresso', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-ep', category: 'POST', role: 'END_POST', fenceType: 'COMPOSITE', name: "4x4 Composite End Post w/ Aluminum Insert, 8'", unit: 'EA', unitPrice: 28.0, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'Espresso', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-cp', category: 'POST', role: 'CORNER_POST', fenceType: 'COMPOSITE', name: "4x4 Composite Corner Post w/ Aluminum Insert, 8'", unit: 'EA', unitPrice: 28.0, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'Espresso', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-gp', category: 'POST', role: 'GATE_POST', fenceType: 'COMPOSITE', name: "4x4 Composite Gate Post w/ Aluminum Insert, 8'", unit: 'EA', unitPrice: 28.0, taxable: true, coversFt: null, heightFt: 6, colorOrFinish: 'Espresso', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-cap', category: 'CAP', role: 'POST_CAP', fenceType: 'COMPOSITE', name: 'Composite Post Cap', unit: 'EA', unitPrice: 5.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Espresso', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-gate', category: 'GATE', role: 'GATE_FRAME_KIT', fenceType: 'COMPOSITE', name: "Composite Gate Frame Kit (up to 4'W)", unit: 'EA', unitPrice: 145.0, taxable: true, coversFt: 4, heightFt: 6, colorOrFinish: 'Espresso', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-hinge', category: 'HARDWARE', role: 'HINGE_SET', fenceType: 'COMPOSITE', name: 'Composite Gate Hinge Set', unit: 'SET', unitPrice: 18.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
  { id: 'cat-comp-latch', category: 'HARDWARE', role: 'LATCH', fenceType: 'COMPOSITE', name: 'Composite Gate Latch', unit: 'EA', unitPrice: 14.0, taxable: true, coversFt: null, heightFt: null, colorOrFinish: 'Black', isActive: true, sourceDoc: SEEDED_LABEL },
];
