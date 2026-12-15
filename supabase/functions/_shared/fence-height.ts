/**
 * How tall a fence is, for anybody who READS it: the quote page, the approval
 * email, the letter to the association.
 *
 * Chain link keeps its height in fabric_height_ft and every other type in
 * panel_height_ft, which is never empty (it starts at 6). Asking for the panel
 * first therefore told a customer 6 ft for a 4 ft chain link fence.
 *
 * Words only. The pricing engine has its own rules about which catalog row fits
 * a height and does not use this. The phone's copy is FenceRun.shownHeightFt.
 *
 * Returns 0 when neither column holds a height.
 */
export function shownHeightFt(
  run: { fence_type?: unknown; panel_height_ft?: unknown; fabric_height_ft?: unknown },
): number {
  const usable = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const panel = usable(run.panel_height_ft);
  const fabric = usable(run.fabric_height_ft);
  return run.fence_type === "CHAIN_LINK" ? fabric || panel : panel || fabric;
}
