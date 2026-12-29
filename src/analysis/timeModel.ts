/** Time units used for display and indexed sample intervals. */
export const TIME_UNITS = [
  { value: "days", displayName: "Days", seconds: 86400 },
  { value: "seconds", displayName: "Seconds", seconds: 1 },
  { value: "milliseconds", displayName: "Milliseconds", seconds: 0.001 },
  { value: "microseconds", displayName: "Microseconds", seconds: 0.000001 },
  { value: "minutes", displayName: "Minutes", seconds: 60 },
  { value: "hours", displayName: "Hours", seconds: 3600 },
  { value: "weeks", displayName: "Weeks", seconds: 604800 },
  { value: "samples", displayName: "Samples", seconds: 0 },
  { value: "custom", displayName: "Custom", seconds: 0 },
] as const;

export interface TimeConfig {
  unit: string;
  sampleInterval: number;
  intervalUnit: string;
  customLabel: string;
  customSeconds: number;
}

export interface TimeObservation {
  position: number;
  value: number;
  /** Original DataView category row, retained only for source-backed interactions. */
  sourceIndex?: number;
}

export interface PreparedSeries {
  name: string;
  observations: TimeObservation[];
}

export interface TimeModel {
  label: string;
  interval: number;
  secondsPerUnit: number | null;
  basis: "timestamp" | "index";
  clock: "calendar" | "elapsed" | "index" | "session";
  count: number;
  origin?: string;
}

export type TimeInputType = "auto" | TimeModel["basis"];

export { prepareTimeSeries } from "./preparation";
export type { Preparation, PreparationPolicy, SeriesDiagnostics } from "./preparation";
