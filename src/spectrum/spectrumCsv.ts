import type { SpectrumBin } from "../analysis/fourier";
import type { PreparationPolicy, SeriesDiagnostics } from "../analysis/preparation";
import type { RemovedCycle } from "../analysis/residualHistory";
import { removedCycleLabel } from "../analysis/residualHistory";
import type { TimeModel } from "../analysis/timeModel";

export interface SpectrumCsvResidual {
  label: string;
  frequencies: number[];
  basis: string;
  cycles: RemovedCycle[];
  mode: "residual" | "isolated";
}

export interface SpectrumCsvInput {
  bins: SpectrumBin[];
  time?: TimeModel | null;
  diagnostics?: SeriesDiagnostics[];
  policy?: PreparationPolicy | null;
  residual?: SpectrumCsvResidual | null;
}

const csvText = (value: string) => `"${value.replace(/"/g, '""')}"`;

/** Serialize spectrum bins and their preparation context as CSV; null when there are no bins. */
export function buildSpectrumCsv(input: SpectrumCsvInput): string | null {
  if (input.bins.length === 0) return null;
  const { time, policy, residual } = input;
  const diagnostic = input.diagnostics?.[0];
  const rows = ["period,frequency,power,is_peak,harmonic_group,harmonic_order,time_unit,sample_interval,time_basis,time_clock,duplicate_policy,gap_policy,observed,expected,duplicate_rows,missing,filled,excluded,longest_gap,holidays,expected_interval_mode,expected_interval,expected_unit,max_interpolation_gap"];
  for (const bin of input.bins) {
    rows.push(
      `${bin.period},${bin.frequency},${bin.power},${bin.isPeak},${bin.harmonicGroup},${bin.harmonicOrder ?? ""},${csvText(time?.label ?? "")},${time?.interval ?? ""},${time?.basis ?? ""},${time?.clock ?? ""},${policy?.duplicates ?? ""},${policy?.gaps ?? ""},${diagnostic?.observed ?? ""},${diagnostic?.expected ?? ""},${diagnostic?.duplicateRows ?? ""},${diagnostic?.missing ?? ""},${diagnostic?.filled ?? ""},${diagnostic?.excluded ?? ""},${diagnostic?.longestGap ?? ""},${csvText(policy?.holidays ?? "")},${policy?.expectedIntervalMode ?? ""},${policy?.expectedInterval ?? ""},${policy?.expectedUnit ?? ""},${policy?.maxInterpolationGap ?? ""}`,
    );
  }
  if (residual) {
    const isolated = residual.mode === "isolated";
    rows[0] += isolated
      ? ",signal,fit_basis,kept_frequencies,time_origin,kept_cycle_fits"
      : ",signal,fit_basis,removed_frequencies,time_origin,removed_cycle_fits";
    const suffix = [
      csvText(`${isolated ? "isolated" : "residual"}: ${residual.label}`),
      csvText(residual.basis),
      csvText(residual.frequencies.join(";")),
      csvText(time?.origin ?? ""),
      csvText(residual.cycles.map(removedCycleLabel).join("; ")),
    ].join(",");
    for (let i = 1; i < rows.length; i++) rows[i] += `,${suffix}`;
  }
  return rows.join("\n");
}
