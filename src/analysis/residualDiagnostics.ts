import type { CycleFit } from "./cycleFit";
import { clampTimeRange, TimeRange } from "../inspector/inspectorTime";

export interface ResidualDeviation {
  index: number;
  observed: number;
  expected: number;
  residual: number;
  error: number;
  rmseMultiple: number;
}

/** Rank full-fit errors on the prepared basis, excluding synthetic gap fills. */
export function largestDeviations(
  values: number[], fit: Extract<CycleFit, { ok: true }>, limit = 5, filledSlots?: boolean[],
): ResidualDeviation[] {
  let scale = 1;
  for (const value of values) if (Number.isFinite(value)) scale = Math.max(scale, Math.abs(value));
  if (!Number.isFinite(fit.rmse) || fit.rmse <= Number.EPSILON * scale * 32) return [];
  const top: ResidualDeviation[] = [];
  values.forEach((observed, index) => {
    if (filledSlots?.[index]) return;
    const expected = fit.fitted[index], residual = fit.residual[index];
    if (![observed, expected, residual].every(Number.isFinite)) return;
    const error = observed - expected;
    const entry = { index, observed, expected, residual, error, rmseMultiple: error / fit.rmse };
    if (!Number.isFinite(entry.rmseMultiple)) return;
    top.push(entry);
    top.sort((a, b) => Math.abs(b.error) - Math.abs(a.error) || a.index - b.index);
    if (top.length > limit) top.pop();
  });
  return top;
}

/** Center a readable window on a grid position, bounded by the delivered timeline. */
export function deviationRange(index: number, interval: number, count: number): TimeRange {
  const total = (count - 1) * interval;
  const span = Math.min(total, 14 * interval);
  return clampTimeRange(index * interval - span / 2, span, total, interval);
}
