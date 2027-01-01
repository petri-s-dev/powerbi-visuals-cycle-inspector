import { TIME_UNITS } from "./timeModel";
import type { PreparedSeries, TimeConfig, TimeModel } from "./timeModel";

export type ExpectedIntervalMode = "auto" | "manual";

export interface PreparationPolicy {
  duplicates: "reject" | "sum" | "mean" | "min" | "max";
  gaps: "reject" | "zero" | "interpolate" | "exclude";
  timeBasis: "calendar" | "business";
  holidays: string;
  expectedIntervalMode: ExpectedIntervalMode;
  expectedInterval: number; // Positive manual value in expectedUnit; ignored in auto mode
  expectedUnit: string;
  maxInterpolationGap: number; // Samples
}

export interface SeriesDiagnostics {
  name: string;
  received: number;
  observed: number;
  expected: number;
  duplicateRows: number;
  missing: number;
  longestGap: number;
  filled: number;
  excluded: number;
}

export type Preparation =
  | { ready: false; message: string; diagnostics?: SeriesDiagnostics[] }
  | { ready: true; time: TimeModel; series: { name: string; values: number[]; filledSlots: boolean[]; sourceIndices: (number | null)[] }[];
      diagnostics: SeriesDiagnostics[]; warnings: string[]; policy: PreparationPolicy };

export const DEFAULT_POLICY: PreparationPolicy = {
  duplicates: "reject", gaps: "reject", timeBasis: "calendar", holidays: "",
  expectedIntervalMode: "auto", expectedInterval: 1, expectedUnit: "days", maxInterpolationGap: 3,
};

/** Shared user-facing labels so the Format pane, Time model panel and messages use the same words. */
export const REPEATED_POSITION_LABELS: Record<PreparationPolicy["duplicates"], string> = {
  reject: "Stop and report", sum: "Sum", mean: "Average", min: "Minimum", max: "Maximum",
};

export const MISSING_SAMPLE_LABELS: Record<PreparationPolicy["gaps"], string> = {
  reject: "Stop and report", zero: "Fill with zero",
  interpolate: "Linear interpolation", exclude: "Skip incomplete segments",
};

const DAY = 86400000;
const MAX_SLOTS = 100000;

/** Validate, aggregate and align delivered observations on a single grid. */
export function prepareTimeSeries(
  input: PreparedSeries[],
  basis: TimeModel["basis"],
  config: TimeConfig,
  clock: TimeModel["clock"] = basis === "index" ? "index" : "elapsed",
  policy: PreparationPolicy = DEFAULT_POLICY,
): Preparation {
  const fail = (message: string, diagnostics?: SeriesDiagnostics[]): Preparation =>
    ({ ready: false, message, diagnostics });
  const unit = TIME_UNITS.find((u) => u.value === config.unit);
  if (!unit) return fail("Select a supported time unit.");
  let label = unit.value === "custom" ? config.customLabel.trim() : unit.value;
  if (!label || /[\r\n]/.test(label)) return fail("Enter a custom unit label.");
  let secondsPerUnit = unit.value === "samples" ? null
    : unit.value === "custom" ? (config.customSeconds === 0 ? null : config.customSeconds) : unit.seconds;
  if (basis === "timestamp" && unit.value === "custom" && secondsPerUnit === null)
    return fail("Enter seconds per custom unit to use timestamps.");
  if (secondsPerUnit !== null && (!Number.isFinite(secondsPerUnit) || secondsPerUnit <= 0))
    return fail("Enter a positive number of seconds per custom unit.");
  if (!input.length || input.some((s) => !s.observations.length))
    return fail("No observations were delivered.");
  if (!["reject", "sum", "mean", "min", "max"].includes(policy.duplicates) ||
      !["reject", "zero", "interpolate", "exclude"].includes(policy.gaps) ||
      !["calendar", "business"].includes(policy.timeBasis))
    return fail("Choose valid Data Preparation options.");
  if (!["auto", "manual"].includes(policy.expectedIntervalMode))
    return fail("Select a valid timestamp interval mode.");
  const manualInterval = policy.expectedIntervalMode === "manual";
  if (manualInterval && (!Number.isFinite(policy.expectedInterval) || policy.expectedInterval <= 0))
    return fail("Enter a positive timestamp interval for manual mode.");
  if (!Number.isSafeInteger(policy.maxInterpolationGap) || policy.maxInterpolationGap < 1)
    return fail("Maximum missing samples to interpolate must be a positive integer.");
  if (basis === "index" && (!Number.isFinite(config.sampleInterval) || config.sampleInterval <= 0))
    return fail("Enter a positive sample interval.");
  if (basis === "index" && manualInterval)
    return fail("Timestamp interval overrides apply to timestamps only. Index steps must be consecutive integers.");

  const business = policy.timeBasis === "business";
  if (business && (basis !== "timestamp" || clock !== "calendar"))
    return fail("Business days require calendar-date timestamps.");
  if (business && unit.value !== "days" && unit.value !== "samples")
    return fail("Business days use sessions. Select Days or Samples as the display unit.");
  if (business && manualInterval)
    return fail("Business days use one session per step. Choose Auto for the timestamp interval.");
  if (business) {
    label = "sessions";
    secondsPerUnit = null;
  }

  let min = Infinity;
  let max = -Infinity;
  for (const series of input) {
    for (const p of series.observations) {
      if (!Number.isFinite(p.position) || (!Number.isFinite(p.value) && !Number.isNaN(p.value)) ||
          (basis === "index" && !Number.isSafeInteger(p.position)))
        return fail("Use finite values and valid timestamps or integer sample indices.");
      if (clock === "calendar" && (!Number.isSafeInteger(p.position / DAY) || !Number.isFinite(new Date(p.position).getTime())))
        return fail("Calendar dates must be whole day ordinals.");
      min = Math.min(min, p.position);
      max = Math.max(max, p.position);
    }
  }

  const holidays = new Set<number>();
  const sessionPositions = new Map<number, number>();
  if (business) {
    const entries = policy.holidays.trim().split(/[\s,;]+/).filter(Boolean);
    for (const entry of entries) {
      const ms = Date.parse(entry + "T00:00:00Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entry) || !Number.isFinite(ms) ||
          new Date(ms).toISOString().slice(0, 10) !== entry)
        return fail("Enter holidays as valid YYYY-MM-DD dates separated by commas.");
      holidays.add(ms);
    }
    if ((max - min) / DAY > 200000) return fail("Calendar span is too large to prepare.");
    let session = 0;
    for (let day = min; day <= max; day += DAY) {
      const weekday = new Date(day).getUTCDay();
      if (weekday !== 0 && weekday !== 6 && !holidays.has(day)) sessionPositions.set(day, session++);
    }
  }

  const groups = input.map((series) => {
    const map = new Map<number, number[]>();
    const sources = new Map<number, number[]>();
    for (const p of series.observations) {
      const position = business ? sessionPositions.get(p.position) : p.position;
      if (position === undefined) continue;
      const values = map.get(position) ?? [];
      values.push(p.value);
      map.set(position, values);
      const sourceRows = sources.get(position) ?? [];
      if (p.sourceIndex !== undefined) sourceRows.push(p.sourceIndex);
      sources.set(position, sourceRows);
    }
    return { name: series.name, map, sources };
  });
  if (business && groups.some((g, i) => [...g.map.values()].reduce((n, v) => n + v.length, 0) !== input[i].observations.length))
    return fail("Observations fall on weekends or declared holidays. Correct the calendar or filter those rows explicitly.");

  const positions = [...new Set(groups.flatMap((g) => [...g.map.keys()]))].sort((a, b) => a - b);
  if (!positions.length) return fail("No valid time positions were delivered.");
  let step = basis === "index" || business ? 1 : Infinity;
  if (basis === "timestamp" && !business) {
    if (manualInterval) {
      const expectedUnit = TIME_UNITS.find((u) => u.value === policy.expectedUnit);
      const expectedSeconds = expectedUnit?.value === "custom" ? config.customSeconds : expectedUnit?.seconds;
      if (!expectedUnit || expectedUnit.value === "samples" || !expectedSeconds || !Number.isFinite(expectedSeconds) || expectedSeconds <= 0)
        return fail("Select a physical unit for the timestamp interval override.");
      step = policy.expectedInterval * expectedSeconds * 1000;
      if (clock === "calendar" && (step < DAY || Math.abs(step / DAY - Math.round(step / DAY)) > 1e-8))
        return fail("Calendar interval overrides must be whole days.");
    } else {
      for (let i = 1; i < positions.length; i++) step = Math.min(step, positions[i] - positions[i - 1]);
      if (clock === "calendar" && Number.isFinite(step)) {
        const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b);
        for (let i = 1; i < positions.length; i++) step = gcd(step, positions[i] - positions[i - 1]);
      }
    }
  }
  if (!Number.isFinite(step) || step <= 0) return fail("Cannot infer an interval from these timestamps.");
  const slot = (position: number) => (position - positions[0]) / step;
  for (const p of positions) {
    if (Math.abs(slot(p) - Math.round(slot(p))) > 1e-6)
      return fail("Positions do not align with the expected interval. Correct timestamps or set the interval explicitly.");
  }
  const count = Math.round(slot(positions[positions.length - 1])) + 1;
  if (!Number.isSafeInteger(count) || count > MAX_SLOTS)
    return fail("The requested grid exceeds 100,000 samples. Check the interval or filter the data.");

  let interval: number;
  if (business || unit.value === "samples") interval = 1;
  else if (basis === "index") {
    const sourceUnit = TIME_UNITS.find((u) => u.value === config.intervalUnit);
    if (!sourceUnit || sourceUnit.value === "samples") return fail("Select a physical interval unit.");
    const sourceSeconds = sourceUnit.value === "custom" ? config.customSeconds : sourceUnit.seconds;
    if (secondsPerUnit === null && sourceUnit.value === "custom" && sourceSeconds === 0)
      interval = config.sampleInterval;
    else {
      if (!secondsPerUnit || !Number.isFinite(sourceSeconds) || sourceSeconds <= 0)
        return fail("A conversion to seconds is required to convert between these units.");
      interval = config.sampleInterval * sourceSeconds / secondsPerUnit;
    }
  } else interval = (step / 1000) / secondsPerUnit;
  if (!Number.isFinite(interval) || interval <= 0) return fail("The sampling interval is invalid.");

  const diagnostics: SeriesDiagnostics[] = [];
  let aggregationOverflow = false;
  const series = groups.map((group) => {
    const values = Array<number>(count).fill(NaN);
    const filledSlots = Array<boolean>(count).fill(false);
    const sourceIndices = Array<number | null>(count).fill(null);
    const d: SeriesDiagnostics = { name: group.name, received: 0, observed: 0, expected: count,
      duplicateRows: 0, missing: 0, longestGap: 0, filled: 0, excluded: 0 };
    for (const [position, rows] of group.map) {
      d.received += rows.length;
      d.duplicateRows += rows.length - 1;
      const valid = rows.filter(Number.isFinite);
      if (!valid.length) continue;
      const sum = valid.reduce((a, b) => a + b, 0);
      const value = policy.duplicates === "mean" ? sum / valid.length
        : policy.duplicates === "min" ? valid.reduce((a, b) => Math.min(a, b))
        : policy.duplicates === "max" ? valid.reduce((a, b) => Math.max(a, b)) : sum;
      if (!Number.isFinite(value)) { aggregationOverflow = true; continue; }
      const index = Math.round(slot(position));
      values[index] = value;
      const sourceRows = group.sources.get(position) ?? [];
      // Aggregated and transformed points do not identify one source row safely.
      if (rows.length === 1 && sourceRows.length === 1 && Number.isFinite(value)) {
        sourceIndices[index] = sourceRows[0];
      }
      d.observed++;
    }
    for (let i = 0; i < count;) {
      if (Number.isFinite(values[i])) { i++; continue; }
      const start = i;
      while (i < count && !Number.isFinite(values[i])) i++;
      d.missing += i - start;
      d.longestGap = Math.max(d.longestGap, i - start);
    }
    diagnostics.push(d);
    return { name: group.name, values, filledSlots, sourceIndices };
  });
  if (aggregationOverflow) return fail("An aggregation exceeded the numeric range. Rescale the input values.");
  if (diagnostics.some((d) => d.observed < 8))
    return fail("At least 8 observed samples per series are required.", diagnostics);
  if (diagnostics.some((d) => d.duplicateRows > 0) && policy.duplicates === "reject")
    return fail("Repeated positions detected. In the Format pane, under Data Preparation, change Repeated Positions or aggregate upstream.", diagnostics);
  if (diagnostics.some((d) => d.missing > 0) && policy.gaps === "reject")
    return fail("Missing samples detected. In the Format pane, under Data Preparation, change Missing Samples or correct the data.", diagnostics);
  for (let s = 0; s < series.length; s++) {
    const values = series[s].values;
    const d = diagnostics[s];
    if (policy.gaps === "interpolate" && d.longestGap > policy.maxInterpolationGap)
      return fail("A run of missing samples exceeds the interpolation limit. Increase Maximum missing samples to interpolate or choose another option.", diagnostics);
    for (let i = 0; i < count;) {
      if (Number.isFinite(values[i])) { i++; continue; }
      const start = i;
      while (i < count && !Number.isFinite(values[i])) i++;
      if (policy.gaps === "zero") {
        for (let j = start; j < i; j++) { values[j] = 0; series[s].filledSlots[j] = true; }
        d.filled += i - start;
      } else if (policy.gaps === "interpolate") {
        if (start === 0 || i === count) return fail("Missing samples at the start or end cannot be interpolated. Choose another option.", diagnostics);
        for (let j = start; j < i; j++) {
          values[j] = values[start - 1] + (values[i] - values[start - 1]) * (j - start + 1) / (i - start + 1);
          series[s].filledSlots[j] = true;
        }
        d.filled += i - start;
      }
    }
  }
  // Exclude the same positions from every series for comparable Welch segments.
  if (policy.gaps === "exclude") {
    for (let i = 0; i < count; i++) {
      if (series.some((s) => !Number.isFinite(s.values[i]))) {
        for (let s = 0; s < series.length; s++) {
          series[s].values[i] = NaN;
          series[s].sourceIndices[i] = null;
          diagnostics[s].excluded++;
        }
      }
    }
  }
  if (count < 8 || series.some((s) => s.values.filter(Number.isFinite).length < 8))
    return fail("At least 8 usable samples per series are required.", diagnostics);
  const warnings: string[] = [];
  if (diagnostics.some((d) => d.duplicateRows > 0))
    warnings.push(`Repeated positions combined using ${REPEATED_POSITION_LABELS[policy.duplicates].toLowerCase()}.`);
  if (diagnostics.some((d) => d.filled > 0))
    warnings.push(policy.gaps === "zero" ? "Missing samples filled with zero." : "Missing samples filled by linear interpolation.");
  if (diagnostics.some((d) => d.excluded > 0))
    warnings.push("Incomplete segments containing missing samples were skipped.");
  if (business) warnings.push("Business sessions are consecutive; weekends and declared holidays are excluded.");
  const origin = basis === "index" ? `Index ${positions[0]}`
    : clock === "calendar" ? new Date(min).toISOString().slice(0, 10)
    : new Date(min).toISOString();
  return { ready: true, time: { label, interval, secondsPerUnit, basis,
    clock: business ? "session" : clock, count, origin }, series, diagnostics, warnings, policy };
}
