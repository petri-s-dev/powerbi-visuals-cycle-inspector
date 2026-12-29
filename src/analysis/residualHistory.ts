/** Provenance for one component actually subtracted from a residual level. */
export interface RemovedCycle {
  frequency: number;
  detectedFrequency: number;
  basis: "detected" | "refined" | "calendar";
  calendarDays?: number;
}

/** Match identical fitted frequencies on the grid, allowing for floating-point noise. */
export function repeatsRemovedCycle(
  frequencies: number[], removed: RemovedCycle[], interval: number,
): boolean {
  return frequencies.some((frequency) => removed.some((cycle) =>
    Math.abs(frequency - cycle.frequency) * interval < 1e-8));
}

/** Compact provenance for the residual history and CSV export. */
export function removedCycleLabel(cycle: RemovedCycle): string {
  const basis = cycle.basis === "calendar" ? `fixed ${cycle.calendarDays} days` : cycle.basis;
  return `${basis} · fitted f=${Number(cycle.frequency.toPrecision(8))} · detected f=${Number(cycle.detectedFrequency.toPrecision(8))}`;
}
