/* THE COLOURS A COMPANY CAN BUILD A FENCE IN, and what each one cannot cover.

   The office's copy of ui/runs/RunColourOptions.kt on the phone. Same rules,
   same order; tests/a537 runs the phone's own cases against this file.

   A colour is not a property of a fence here, it is a property of CATALOG
   ROWS, and a company may stock tan panels and no tan corner post. Pricing
   falls back to another colour for such a part, so the gap has to be shown
   where the colour is chosen. A part counts as missing only when the company
   stocks that part in some colour: concrete has none, so no colour lacks it.

   Pure: no page, no network. `catalog` is material_items rows. */

const lower = (s) => String(s ?? '').toLowerCase();
const colourOf = (row) => String(row.color_or_finish ?? '');

/** Every colour stocked for `fenceType`, the one covering most parts first:
    { colour, panelPrice (null when there is no priced panel), missingRoles }. */
export function colourOptions(catalog, fenceType) {
  const rows = (catalog || []).filter((r) =>
    r && !r.deleted_at && r.is_active !== false && r.fence_type === fenceType);
  const colourful = new Set(rows.filter((r) => colourOf(r).trim()).map((r) => r.role));

  const names = new Map();   // one paint, one entry: "Tan" and "tan" are the same
  for (const r of rows) {
    const name = colourOf(r).trim();
    if (name && !names.has(lower(name))) names.set(lower(name), name);
  }

  return [...names.values()].map((colour) => {
    const mine = rows.filter((r) => lower(colourOf(r)) === lower(colour));
    const covered = new Set(mine.map((r) => r.role));
    const panels = mine.filter((r) => r.role === 'PANEL' && Number(r.unit_price) > 0)
      .map((r) => Number(r.unit_price));
    return {
      colour,
      panelPrice: panels.length ? Math.min(...panels) : null,
      missingRoles: [...colourful].filter((role) => !covered.has(role)).sort(),
      covers: [...colourful].filter((role) => covered.has(role)).length,
    };
  }).sort((a, b) => b.covers - a.covers
    // Two colours with no panel price come out NaN here, so the name decides.
    || (a.panelPrice ?? Infinity) - (b.panelPrice ?? Infinity)
    || (lower(a.colour) < lower(b.colour) ? -1 : 1));
}

/** The stocked colour somebody typed, whatever its case or spacing, or null. */
export function matchColour(options, typed) {
  const t = lower(typed).trim();
  return t ? (options || []).find((o) => lower(o.colour) === t) || null : null;
}
