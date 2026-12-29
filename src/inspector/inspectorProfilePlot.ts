import * as d3 from "d3";
import type { CycleAnalysisInput } from "../analysis/cycleAnalysis";
import type { CycleFit } from "../analysis/cycleFit";
import { foldCycle, profileLift, profileMean } from "../analysis/cycleProfile";

export interface ProfilePlotOptions {
  analysis: CycleAnalysisInput;
  fit: Extract<CycleFit, { ok: true }>;
  frequency: number;
  /** Use weekday labels when the profile is locked to a seven-day cycle. */
  weeklyLock: boolean;
  container: HTMLElement | null;
  isDisposed: () => boolean;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Render the folded cycle profile with observed bins, SD whiskers and the fitted average. */
export function renderProfilePlot(
  host: d3.Selection<HTMLDivElement, unknown, null, undefined>,
  options: ProfilePlotOptions,
): void {
  const { analysis: data, fit, frequency, isDisposed } = options;
  const weekly = options.weeklyLock && /^\d{4}-\d{2}-\d{2}$/.test(data.time.origin ?? "");
  const bins = foldCycle(data.values, data.time.interval, frequency, fit, weekly ? 7 : 12);
  host.append("p").classed("fobi-inspector-note", true)
    .text(`Typical cycle · ${d3.format(".4~g")(1 / frequency)} ${data.time.label}. Grouped by position within the cycle after removing the fitted slope (${data.basis}).`);
  host.append("div").classed("fobi-inspector-legend", true)
    .text("Bars: observed average · Whiskers: ±1 SD · Line: fitted average · Dashed: overall mean");
  const hostNode = host.node();
  const measuredWidth = hostNode?.clientWidth ?? options.container?.clientWidth;
  const width = measuredWidth ? Math.max(1, measuredWidth - 24) : 396;
  // Fill the stacked plot stage; the 32px reserve covers the hover line and margins.
  const usedHeight = hostNode
    ? Array.from(hostNode.children).reduce((total, child) => total + (child as HTMLElement).offsetHeight, 0)
    : 0;
  const availableHeight = hostNode?.clientHeight ? hostNode.clientHeight - usedHeight - 32 : 0;
  const height = Math.max(160, Math.floor(availableHeight));
  const left = width < 260 ? 38 : 58;
  const rightPad = width < 260 ? 4 : 8;
  const bottom = 31;
  const plotWidth = Math.max(1, width - left - rightPad);
  const svg = host.append("svg").attr("width", "100%").attr("height", height)
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("role", "img").attr("aria-label", "Observed and fitted averages by position within the cycle");
  const valid = bins.filter((bin) => bin.count > 0);
  if (!valid.length) return;
  const mean = profileMean(bins)!;
  const extent = d3.extent(valid.flatMap((bin) => [
    bin.observed! - (bin.sd ?? 0), bin.observed! + (bin.sd ?? 0), bin.fitted!, mean,
  ])) as [number, number];
  if (extent[0] === extent[1]) { extent[0] -= 1; extent[1] += 1; }
  const x = d3.scaleLinear().domain([0, 1]).range([left, left + plotWidth]);
  const y = d3.scaleLinear().domain(extent).nice().range([height - bottom, 6]);
  const xTickCount = Math.max(2, Math.min(4, Math.floor(plotWidth / 70)));
  const yTickCount = Math.max(2, Math.min(4, Math.floor((height - bottom) / 35)));
  const axis = d3.axisBottom(x);
  const originDay = weekly ? new Date(data.time.origin + "T00:00:00Z").getUTCDay() : 0;
  if (weekly) {
    const shownBins = plotWidth >= 180 ? bins
      : bins.filter((_, i) => i % Math.ceil(bins.length / Math.max(2, Math.floor(plotWidth / 28))) === 0);
    axis.tickValues(shownBins.map((bin) => bin.phase))
      .tickFormat((phase) => WEEKDAYS[(originDay + Math.floor(Number(phase) * 7)) % 7]);
  } else axis.ticks(xTickCount).tickFormat(d3.format(".0%"));
  svg.append("g").attr("transform", `translate(0,${height - bottom})`).call(axis).attr("font-size", 9);
  svg.append("g").attr("transform", `translate(${left},0)`).call(d3.axisLeft(y).ticks(yTickCount).tickFormat(d3.format(".2~g")));
  svg.append("text")
    .attr("transform", "rotate(-90)")
    .attr("x", -((height - bottom) / 2))
    .attr("y", -Math.max(8, Math.min(26, left - 8)))
    .attr("text-anchor", "middle")
    .attr("font-size", 10)
    .attr("fill", "var(--fobi-muted, #475569)")
    .text(data.logTransform ? "log1p(value)" : "Prepared value");

  const hover = host.append("div").classed("fobi-inspector-hover", true).style("visibility", "hidden").text("\u00a0");
  const describeBin = (bin: typeof valid[number]) => {
    const lift = profileLift(bin.observed!, mean, data.logTransform);
    const level = data.logTransform ? Math.expm1(bin.observed!) : bin.observed!;
    const position = weekly ? DAY_NAMES[(originDay + Math.floor(bin.phase * 7)) % 7]
      : `${d3.format(".0%")(bin.phase)} of cycle`;
    return `${position} · n=${bin.count} · Mean ${d3.format(".4~g")(bin.observed!)} · SD ${bin.sd === null ? "n/a" : d3.format(".4~g")(bin.sd)} · ${data.logTransform ? "expm1 level" : "Level"} ${Number.isFinite(level) ? d3.format(".4~g")(level) : "n/a"} · Lift ${lift === null ? "n/a" : d3.format("+.1f")(lift) + "%"}`;
  };

  const baseline = y(extent[0]);
  const barWidth = plotWidth / bins.length;
  const barFill = "var(--fobi-muted, #64748b)";
  const emphasize = function(this: SVGRectElement, _event: Event, bin: typeof valid[number]) {
    if (isDisposed()) return;
    d3.select(this).attr("stroke", "var(--fobi-text, #1e293b)").attr("fill", barFill);
    hover.style("visibility", "visible").text(describeBin(bin));
  };
  const reset = function(this: SVGRectElement) {
    if (isDisposed()) return;
    d3.select(this).attr("stroke", "transparent").attr("fill", barFill);
    hover.style("visibility", "hidden").text("\u00a0");
  };
  svg.selectAll("rect").data(valid).enter().append("rect")
    .classed("fobi-profile-bar fobi-profile-observed-mark", true)
    .attr("x", (bin) => x(bin.phase) - barWidth * 0.4).attr("width", Math.max(1, barWidth * 0.8))
    .attr("y", (bin) => y(bin.observed!)).attr("height", (bin) => baseline - y(bin.observed!))
    .attr("fill", barFill).attr("fill-opacity", 0.45)
    .attr("stroke", "transparent").attr("stroke-width", 1.5)
    .attr("tabindex", 0).attr("role", "img")
    .attr("aria-label", describeBin)
    .style("cursor", "pointer")
    .on("pointerenter", emphasize).on("focus", emphasize)
    .on("pointerleave", reset).on("blur", reset);
  const whiskers = svg.append("g").attr("stroke", "var(--fobi-muted, #475569)")
    .attr("stroke-width", 1).attr("pointer-events", "none");
  for (const bin of valid) if (bin.sd !== null) {
    const px = x(bin.phase), top = y(bin.observed! + bin.sd), foot = y(bin.observed! - bin.sd);
    whiskers.append("path").attr("class", "fobi-profile-whisker")
      .attr("d", `M${px},${top}V${foot}M${px - 3},${top}h6M${px - 3},${foot}h6`);
  }
  svg.append("line").attr("class", "fobi-profile-mean")
    .attr("x1", x(0)).attr("x2", x(1)).attr("y1", y(mean)).attr("y2", y(mean))
    .attr("stroke", "var(--fobi-muted, #64748b)").attr("stroke-dasharray", "4,3").attr("pointer-events", "none");
  const line = d3.line<typeof bins[number]>().x((bin) => x(bin.phase)).y((bin) => y(bin.fitted!));
  svg.append("path").datum(valid).attr("class", "fobi-profile-line").attr("d", line)
    .attr("fill", "none").attr("stroke", "var(--fobi-accent, #2563eb)")
    .attr("stroke-width", 2).attr("pointer-events", "none");
  svg.selectAll("circle").data(valid).enter().append("circle")
    .classed("fobi-profile-point", true)
    .attr("cx", (bin) => x(bin.phase)).attr("cy", (bin) => y(bin.fitted!))
    .attr("r", 2.5).attr("fill", "var(--fobi-accent, #2563eb)").attr("pointer-events", "none");
  svg.append("text").attr("x", left + plotWidth / 2).attr("y", height - 2).attr("text-anchor", "middle")
    .attr("font-size", 10).text(weekly ? "Day of week" : "Position within cycle");
}
