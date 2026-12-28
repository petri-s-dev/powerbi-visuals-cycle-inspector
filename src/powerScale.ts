import * as d3 from "d3";

export type PowerMode = "linear" | "sqrt" | "log";
export type PowerScale = d3.ScaleLinear<number, number> | d3.ScalePower<number, number> | d3.ScaleLogarithmic<number, number>;

/** Log mode shows power in dB relative to the visible reference, with a -60 dB floor. */
export function makePowerScale(mode: PowerMode, max: number, height: number): PowerScale {
  const reference = Math.max(max, 1e-300);
  if (mode === "log")
    return d3.scaleLog().domain([reference * 1e-6, reference * 1.15]).range([height, 0]).clamp(true);
  return (mode === "sqrt" ? d3.scaleSqrt() : d3.scaleLinear())
    .domain([0, Math.max(reference * 1.15, 1e-300)]).range([height, 0]);
}

export function decibelTicks(reference: number): number[] {
  return [-60, -45, -30, -15, 0].map((db) => reference * Math.pow(10, db / 10));
}

export function formatDecibels(value: number, reference: number): string {
  return value > 0 && reference > 0 ? `${Math.round(10 * Math.log10(value / reference))} dB` : "−∞ dB";
}
