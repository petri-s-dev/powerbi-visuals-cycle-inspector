import type { TimeModel } from "./timeModel";

const singularUnits: Record<string, string> = {
  days: "day", hours: "hour", minutes: "minute", seconds: "second",
  milliseconds: "millisecond", microseconds: "microsecond", weeks: "week",
  samples: "sample", sessions: "session",
};

const shortUnits: Record<string, string> = {
  days: "d", hours: "h", minutes: "min", seconds: "s", milliseconds: "ms",
  microseconds: "µs", weeks: "wk", samples: "samples",
};

/** Return the singular display form for known time units. */
export function singularTimeUnit(unit: string): string {
  return singularUnits[unit.toLowerCase()] ?? unit;
}

/** Return a compact axis/table unit abbreviation for known time units. */
export function shortTimeUnit(unit: string): string {
  return shortUnits[unit.toLowerCase()] ?? unit;
}

/** Format a quantity with the appropriate singular form for known time units. */
export function timeQuantity(value: number, unit: string): string {
  const number = Number(value.toPrecision(6));
  return `${number} ${Math.abs(number) === 1 ? singularTimeUnit(unit) : unit}`;
}

/** Express a sample count as a span on the current time grid. */
export function timeSpanLabel(samples: number, time: TimeModel): string {
  const value = samples * time.interval;
  if (time.clock === "session") return timeQuantity(value, "sessions");
  // Convert whole days from smaller physical units when that reads more naturally.
  const seconds = time.secondsPerUnit === null ? null : value * time.secondsPerUnit;
  if (seconds !== null && time.label !== "days" && time.label !== "weeks" &&
      seconds >= 86400 && Math.abs(seconds / 86400 - Math.round(seconds / 86400)) < 1e-8)
    return timeQuantity(Math.round(seconds / 86400), "days");
  return timeQuantity(value, time.label);
}

/** Express a sample-count range on the current time grid for display. */
export function cycleRangeLabel(min: number, max: number, time: TimeModel): string {
  return `Search range · ${timeSpanLabel(min, time)} to ${timeSpanLabel(max, time)}`;
}
