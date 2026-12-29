import * as d3 from "d3";
import type { ContextMenuHandler, ContextMenuSelectionId } from "../ui/contextMenu";
import { clampTimeRange, timeDate, TimeRange } from "../analysis/timeGrid";
import type { TimeModel } from "../analysis/timeModel";
import {
  DragMode,
  SparklinePoint,
  ZOOM_STEP_FACTOR,
  ZoomDomain,
  ZoomHistory,
  formatZoomRange,
  isFullDomain,
  isSameDomain,
  panZoomDomain,
  stepZoomDomain,
} from "../ui/zoomHistory";
import { removeD3Listeners } from "../ui/domLifecycle";
import {
  attachPlotZoomInteractions,
  handleZoomKeydown,
  renderZoomSlider,
  ZoomSliderHandle,
} from "../ui/zoomControls";

export interface TimePlotOptions {
  time: TimeModel;
  defaultSpan: number;
  trend: { intercept: number; slope: number } | null;
  bandRmse: number | null;
  comparisonLabel: string;
  yAxisLabel?: string;
  showZoomSlider?: boolean;
  /** Original category-row identities, when the displayed values are source-backed. */
  selectionIds?: (ContextMenuSelectionId | null)[];
  onContextMenu?: ContextMenuHandler;
  history: ZoomHistory;
  getDragMode: () => DragMode;
  setDragMode: (mode: DragMode) => void;
  waves?: { id: number; values: number[] }[];
  /** Render the chart chrome and empty plot when no valid fit is available. */
  empty?: {
    message: string;
    /** Keep the wave strip space so clearing the selection cannot resize the view. */
    waves?: boolean;
  };
  residual?: {
    reference: { intercept: number; slope: number };
    rmse: number;
    showOriginal: boolean;
    selectedIndex: number | null;
  };
}

export interface TimePlotHandle {
  dispose: () => void;
}

/**
 * Render the time-domain comparison with the shared zoom/pan grammar:
 * box-zoom drag, Shift+drag or Pan mode, Ctrl+wheel zoom, Shift+wheel pan,
 * Power BI-style X-axis zoom slider with sparkline, keyboard shortcuts, and history.
 */
/** Shared color for the primary comparison/residual series in non-high-contrast themes. */
export const RESIDUAL_SERIES_COLOR = "var(--fobi-accent, #2563eb)";

export function renderTimePlot(
  panel: d3.Selection<HTMLDivElement, unknown, null, undefined>,
  series: number[][],
  options: TimePlotOptions,
  range: TimeRange | null | undefined,
  onRange: (range: TimeRange | null) => void,
  toolbarHost: d3.Selection<HTMLDivElement, unknown, null, undefined>,
): TimePlotHandle {
  const { interval, label: unit } = options.time;
  const total = (series[0].length - 1) * interval;
  if (total <= 0) return { dispose: () => {} };
  let disposed = false;

  const bounds: ZoomDomain = [0, total];
  const minSpan = Math.min(total, 2 * interval);
  const defaultSpan = Math.min(total, Math.max(minSpan, options.defaultSpan));
  const defaultRange: TimeRange = [total - defaultSpan, total];
  const hasDates = timeDate(0, options.time) !== null;
  const isCalendarDates = options.time.clock === "calendar" && Boolean(options.time.origin) && Boolean(options.time.secondsPerUnit);
  const showSlider = options.showZoomSlider !== false;
  const empty = Boolean(options.empty);

  const reference = options.residual?.reference ?? options.trend;
  let min = Infinity;
  let max = -Infinity;
  for (const values of options.residual && !options.residual.showOriginal ? series.slice(1) : series)
    for (const v of values) if (Number.isFinite(v)) { min = Math.min(min, v); max = Math.max(max, v); }
  if (options.bandRmse !== null) { min -= 2 * options.bandRmse; max += 2 * options.bandRmse; }
  if (reference) {
    const end = reference.intercept + reference.slope * total;
    const spread = options.residual ? 2 * options.residual.rmse : 0;
    min = Math.min(min, reference.intercept - spread, end - spread);
    max = Math.max(max, reference.intercept + spread, end + spread);
  }
  if (empty && (!Number.isFinite(min) || !Number.isFinite(max))) { min = -1; max = 1; }
  // Validate before creating controls so invalid data cannot leave handlers behind.
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { dispose: () => {} };

  // Use real pixel width (no viewBox floor) so tick text never shrinks in narrow panels.
  const measuredWidth = panel.node()?.clientWidth;
  const width = measuredWidth ? Math.max(1, measuredWidth - 24) : 396;
  // 16px keeps the slider sparkline (renderZoomSlider hides it below 16) while saving vertical room.
  const sliderHeight = 16;
  const sliderOffset = showSlider ? sliderHeight + 2 : 0;
  const left = width < 260 ? 38 : 58;
  const rightPad = width < 260 ? 4 : 8;
  const plotWidth = Math.max(1, width - left - rightPad);
  const xTickCount = Math.max(2, Math.min(4, Math.floor(plotWidth / 70)));
  const highContrast = Boolean(panel.node()?.closest(".fobi-high-contrast"));

  const controls = toolbarHost.append("div").classed("fobi-time-controls fobi-zoom-group fobi-plot-toolbar", true)
    .attr("role", "group").attr("aria-label", "Time view zoom and pan");

  const backBtn = controls.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("aria-label", "Back to previous time view")
    .attr("title", "Back to previous view (Backspace / Alt+←)")
    .text("↶");
  const zoomOutBtn = controls.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("aria-label", "Zoom out").attr("title", "Zoom out (−)").text("−");
  const zoomInBtn = controls.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("aria-label", "Zoom in").attr("title", "Zoom in (+)").text("+");
  const defaultBtn = controls.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("title", "Return to the opening 10-cycle window").text("Default");

  if (hasDates && options.time.secondsPerUnit) {
    for (const [label, days] of [["30d", 30], ["90d", 90], ["1y", 365.25]] as [string, number][]) {
      controls.append("button").attr("type", "button").classed("fobi-btn", true).text(label).on("click", () => {
        const span = Math.min(total, days * 86400 / options.time.secondsPerUnit!);
        commitRange([total - span, total]);
      });
    }
  }
  const allBtn = controls.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("title", "Show full timeline (Home / 0)").text("All");

  const modeGroup = controls.append("div").classed("fobi-zoom-mode", true)
    .attr("role", "group").attr("aria-label", "Drag mode");
  const modeZoomBtn = modeGroup.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("aria-label", "Box zoom drag mode")
    .attr("title", "Box zoom (drag). Shift+drag pans.");
  const zoomIcon = modeZoomBtn.append("svg").attr("viewBox", "0 0 16 16").attr("aria-hidden", "true");
  zoomIcon.append("circle").attr("cx", 6.5).attr("cy", 6.5).attr("r", 3.5);
  zoomIcon.append("line").attr("x1", 9.2).attr("y1", 9.2).attr("x2", 13).attr("y2", 13);
  const modePanBtn = modeGroup.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("aria-label", "Pan drag mode")
    .attr("title", "Pan (drag)");
  modePanBtn.append("svg").attr("viewBox", "0 0 16 16").attr("aria-hidden", "true")
    .append("path").attr("d", "M6 2.5a1 1 0 0 1 2 0V7h1a1 1 0 0 1 1 1v1h1a1 1 0 0 1 1 1l-1 2.5a3 3 0 0 1-2.8 2H7a3 3 0 0 1-2.4-1.2L3 11a1 1 0 0 1 1.5-1.3L5 10V5a1 1 0 0 1 1-1z");

  const syncModeButtons = (mode: DragMode) => {
    if (disposed) return;
    modeZoomBtn.attr("aria-pressed", String(mode === "zoom")).classed("active", mode === "zoom");
    modePanBtn.attr("aria-pressed", String(mode === "pan")).classed("active", mode === "pan");
  };
  syncModeButtons(options.getDragMode());
  modeZoomBtn.on("click", () => {
    if (disposed) return;
    options.setDragMode("zoom");
    syncModeButtons("zoom");
  });
  modePanBtn.on("click", () => {
    if (disposed) return;
    options.setDragMode("pan");
    syncModeButtons("pan");
  });

  const rangeBtn = controls.append("button").attr("type", "button")
    .classed("fobi-btn fobi-range-btn", true).attr("aria-expanded", "false")
    .attr("title", "Edit exact start and span");

  const popover = panel.append("div").classed("fobi-range-popover fobi-range-popover-inline", true)
    .attr("role", "dialog").attr("aria-label", "Edit time range").style("display", "none");
  const startLabel = popover.append("label").text(isCalendarDates ? "Start date " : `Start (${unit}) `);
  const startInput = startLabel.append("input")
    .attr("type", isCalendarDates ? "date" : "number")
    .attr("step", isCalendarDates ? null : "any");
  const lengthLabel = popover.append("label").text(`Span (${unit}) `);
  const lengthInput = lengthLabel.append("input").attr("type", "number")
    .attr("min", String(minSpan)).attr("step", "any");
  const applyBtn = popover.append("button").attr("type", "button").classed("fobi-btn", true).text("Apply");
  const closePopoverBtn = popover.append("button").attr("type", "button").classed("fobi-btn", true).text("Close");

  let popoverOpen = false;
  const setPopoverOpen = (open: boolean, restoreFocus = false) => {
    if (disposed) return;
    popoverOpen = open;
    rangeBtn.attr("aria-expanded", String(open));
    popover.style("display", open ? "flex" : "none");
    if (open) {
      syncPopoverFields();
      startInput.node()?.focus();
    } else if (restoreFocus) {
      rangeBtn.node()?.focus();
    }
  };
  rangeBtn.on("click", () => setPopoverOpen(!popoverOpen));
  closePopoverBtn.on("click", () => setPopoverOpen(false, true));
  popover.on("keydown", (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.stopPropagation(); setPopoverOpen(false, true); }
  });

  const hint = panel.append("div").classed("fobi-zoom-hint fobi-zoom-hint-inline", true)
    .attr("role", "status").attr("aria-live", "polite").style("display", "none");

  // Fill the available plot stage after toolbar chrome; 30px covers margins and the hover line.
  const hostNode = panel.node();
  const usedHeight = hostNode
    ? Array.from(hostNode.children).reduce((total, child) => total + (child as HTMLElement).offsetHeight, 0)
    : 0;
  const availableHeight = hostNode?.clientHeight
    ? hostNode.clientHeight - usedHeight - 30
    : 0;
  const height = Math.max(150 + sliderOffset, Math.floor(availableHeight));
  const bottom = 33 + sliderOffset;
  const plotHeight = height - bottom;
  const yTickCount = plotHeight < 110 ? 3 : 4;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  const showHint = (message: string) => {
    if (disposed) return;
    if (hintTimer !== undefined) clearTimeout(hintTimer);
    hint.text(message).style("display", "block");
    hintTimer = setTimeout(() => {
      hintTimer = undefined;
      if (!disposed) hint.style("display", "none");
    }, 1800);
  };

  const svgWrap = panel.append("div").classed("fobi-time-svg-wrap", true);
  // Explicit pixel height keeps the rendered SVG height equal to the measured plot budget.
  const svg = svgWrap.append("svg").attr("width", "100%").attr("height", height)
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("role", "img").attr("tabindex", "0")
    .attr("aria-label", "Time-domain comparison. Drag to zoom, Shift+drag to pan, Ctrl+scroll to zoom, +/- to zoom, Home for all.");
  if (options.residual) svg.classed("fobi-residual-chart", true)
    .attr("aria-label", "Residual time view with retained trend and descriptive RMSE band. Drag to zoom, Shift+drag to pan, Ctrl+scroll to zoom.");
  if (options.empty) svg.attr("aria-label", `${options.empty.message} Time-domain chart.`);

  const plot = svg.append("g").attr("transform", `translate(${left},0)`);
  const clip = plot.append("svg").attr("width", plotWidth).attr("height", plotHeight).style("overflow", "hidden");
  const band = !empty && (options.bandRmse !== null || options.residual) ? clip.append("path")
    .classed("fobi-rmse-band", true)
    .attr("fill", options.residual ? "var(--fobi-secondary, #e11d48)" : "var(--fobi-primary, #1e293b)").attr("opacity", 0.15) : null;
  const bandBounds = !empty && highContrast && (options.bandRmse !== null || options.residual)
    ? [-1, 1].map(() => clip.append("path").classed("fobi-rmse-bound", true)
      .attr("fill", "none").attr("stroke", "var(--fobi-text, #334155)")
      .attr("stroke-width", 1).attr("stroke-dasharray", "2,3").attr("pointer-events", "none"))
    : [];
  const paths = empty ? [] : series.map((_, i) => {
    const path = clip.append("path").attr("fill", "none")
      .attr("stroke", highContrast
        ? options.residual ? "var(--fobi-text, #334155)" : i ? "var(--fobi-selected, #2563eb)" : "var(--fobi-text, #334155)"
        : i ? RESIDUAL_SERIES_COLOR : "var(--fobi-muted, #64748b)")
      .attr("stroke-width", i ? 2 : 1)
      .attr("opacity", highContrast ? 1 : i ? 1 : options.residual ? 0.25 : 0.55)
      .style("display", !i && options.residual && !options.residual.showOriginal ? "none" : null);
    if (highContrast && options.residual && i === 0) path.attr("stroke-dasharray", "2,3");
    return path;
  });
  const trendPath = !empty && reference ? clip.append("path").attr("fill", "none")
    .attr("stroke", highContrast ? "var(--fobi-text, #334155)"
      : options.residual ? "var(--fobi-muted, #475569)" : "var(--fobi-secondary, #e11d48)")
    .attr("stroke-dasharray", "5,3") : null;
  const dots = clip.append("g");
  const selected = !empty && options.residual ? clip.append("circle").attr("r", 5).attr("fill", "none")
    .attr("stroke", "var(--fobi-selected, var(--fobi-accent, #2563eb))").attr("stroke-width", 2).style("display", "none") : null;
  const xAxis = plot.append("g").attr("transform", `translate(0,${plotHeight})`);

  const wavePaths: d3.Selection<SVGPathElement, unknown, null, undefined>[] = [];
  let waveY: d3.ScaleLinear<number, number> | null = null;

  if (min === max) { min -= 1; max += 1; }
  const y = d3.scaleLinear().domain([min, max]).nice().range([plotHeight, 6]);
  svg.append("g").attr("transform", `translate(${left},0)`).call(d3.axisLeft(y).ticks(yTickCount).tickFormat(d3.format(".2~g")));
  if (options.yAxisLabel) {
    svg.append("text")
      .attr("transform", "rotate(-90)")
      .attr("x", -(plotHeight / 2))
      .attr("y", 12)
      .attr("text-anchor", "middle")
      .attr("font-size", 10)
      .attr("fill", "var(--fobi-muted, #475569)")
      .text(options.yAxisLabel);
  }
  svg.append("text").attr("x", left + plotWidth / 2).attr("y", plotHeight + 29).attr("text-anchor", "middle")
    .attr("font-size", 10).text(hasDates ? "Date" : `Time from origin (${unit})`);
  if (empty && options.empty?.message) {
    svg.append("text").classed("fobi-inspector-empty-message", true)
      .attr("x", left + plotWidth / 2).attr("y", 6 + (plotHeight - 6) / 2)
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .attr("font-size", 11).attr("fill", "var(--fobi-muted, #475569)")
      .text(options.empty.message);
  }

  const hover = panel.append("div").classed("fobi-inspector-hover", true).style("visibility", "hidden")
    .text("\u00a0");
  if (options.waves?.length || options.empty?.waves) {
    const waves = panel.append("div").classed("fobi-inspector-waves", true);
    waves.append("p").classed("fobi-inspector-legend", true)
      .text("Individual family contributions · centered on zero, excluding trend and level");
    const colors = d3.schemeTableau10;
    const waveDashes = ["", "5,3", "2,3", "7,2,1,2", "1,2"];
    const legend = waves.append("div").classed("fobi-inspector-legend", true);
    const waveSvg = waves.append("svg").attr("width", "100%").attr("height", 100)
      .attr("viewBox", `0 0 ${width} 100`)
      .attr("role", "img").attr("aria-label", options.waves?.length
        ? "Individual family wave contributions" : "Individual family waves unavailable until components are selected");
    const wavePlot = waveSvg.append("g").attr("transform", `translate(${left},0)`);
    const waveClip = wavePlot.append("svg").attr("width", plotWidth).attr("height", 85).style("overflow", "hidden");
    let magnitude = 0;
    for (const wave of options.waves ?? []) for (const v of wave.values) if (Number.isFinite(v)) magnitude = Math.max(magnitude, Math.abs(v));
    waveY = d3.scaleLinear().domain([-(magnitude || 1), magnitude || 1]).nice().range([82, 3]);
    waveSvg.append("g").attr("transform", `translate(${left},0)`).call(d3.axisLeft(waveY).ticks(plotHeight < 110 ? 2 : 3).tickFormat(d3.format(".2~g")));
    waveClip.append("line").attr("x2", plotWidth).attr("y1", waveY(0)).attr("y2", waveY(0))
      .attr("stroke", "var(--fobi-border, #94a3b8)").attr("stroke-dasharray", "3,3");
    if (!options.waves?.length) {
      legend.append("span").text("\u00a0");
      waveSvg.append("text").attr("x", left + plotWidth / 2).attr("y", 46)
        .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
        .attr("font-size", 11).attr("fill", "var(--fobi-muted, #475569)")
        .text("Select components to show family waves");
    } else for (const wave of options.waves) {
      const color = highContrast ? "var(--fobi-text, #334155)" : colors[wave.id % colors.length];
      const dash = waveDashes[wave.id % waveDashes.length];
      legend.append("span").style("color", color).style("margin-right", "12px")
        .text(highContrast ? `Family ${wave.id + 1}${dash ? ` · ${dash}` : " · solid"}` : `● Family ${wave.id + 1}`);
      const path = waveClip.append("path").attr("fill", "none").attr("stroke", color).attr("stroke-width", 1.4);
      if (highContrast && dash) path.attr("stroke-dasharray", dash);
      wavePaths.push(path);
    }
  }
  const marker = plot.append("line").attr("y1", 0).attr("y2", plotHeight).attr("stroke", "var(--fobi-muted, #64748b)")
    .attr("stroke-dasharray", "3,2").style("display", "none").attr("pointer-events", "none");
  const overlay = plot.append("rect").classed("fobi-plot-overlay", true)
    .attr("width", plotWidth).attr("height", plotHeight).attr("fill", "transparent");

  let current: TimeRange = range === undefined
    ? defaultRange
    : clampTimeRange(range?.[0] ?? 0, (range?.[1] ?? total) - (range?.[0] ?? 0), total, interval);
  let visibleScale = d3.scaleLinear().domain(current).range([0, plotWidth]);

  const formatShortDate = (value: number): string | null => {
    const date = timeDate(value, options.time);
    if (!date) return null;
    const showTime = (current[1] - current[0]) * (options.time.secondsPerUnit ?? 86400) < 86400 * 2;
    return d3.utcFormat(showTime ? "%b %d %H:%M" : "%b %d, %Y")(date);
  };

  const syncPopoverFields = () => {
    if (disposed) return;
    if (isCalendarDates) {
      const startDate = timeDate(current[0], options.time);
      startInput.property("value", startDate ? startDate.toISOString().slice(0, 10) : "");
    } else {
      const precision = interval >= 1 && Number.isInteger(interval) ? 0 : 1;
      const value = interval < 0.1 ? Number(current[0].toPrecision(4)) : Number(current[0].toFixed(precision));
      startInput.property("value", String(value));
    }
    const span = current[1] - current[0];
    const spanPrecision = interval >= 1 && Number.isInteger(interval) ? 0 : 1;
    const formattedSpan = interval < 0.1 ? Number(span.toPrecision(4)) : Number(span.toFixed(spanPrecision));
    lengthInput.property("value", String(formattedSpan));
  };

  let sliderHandle: ZoomSliderHandle | null = null;

  const paintView = (next: TimeRange) => {
    if (disposed) return;
    current = clampTimeRange(next[0], next[1] - next[0], total, interval);
    const x = d3.scaleLinear().domain(current).range([0, plotWidth]);
    visibleScale = x;
    marker.style("display", "none");
    hover.style("visibility", "hidden").text("\u00a0");

    const zoomedOut = stepZoomDomain(current, bounds, ZOOM_STEP_FACTOR, minSpan, "linear", 0.5);
    const zoomedIn = stepZoomDomain(current, bounds, 1 / ZOOM_STEP_FACTOR, minSpan, "linear", 0.5);
    backBtn.property("disabled", !options.history.canGoBack);
    zoomOutBtn.property("disabled", isSameDomain(current, zoomedOut));
    zoomInBtn.property("disabled", isSameDomain(current, zoomedIn));
    defaultBtn.property("disabled", isSameDomain(current, defaultRange));
    allBtn.property("disabled", isFullDomain(current, bounds, "linear"));
    rangeBtn.text(formatZoomRange(current, unit, hasDates ? formatShortDate : undefined));
    if (popoverOpen) syncPopoverFields();

    xAxis.call(d3.axisBottom(x).ticks(xTickCount).tickFormat((v) => {
      const date = formatShortDate(Number(v));
      return date ?? d3.format(".3~g")(Number(v));
    }));

    const first = Math.max(0, Math.floor(current[0] / interval) - 1);
    const last = Math.min(series[0].length - 1, Math.ceil(current[1] / interval) + 1);
    const stride = Math.max(1, Math.ceil((last - first + 1) / 500));
    if (options.residual) {
      const { reference: ref, rmse } = options.residual;
      if (band) {
        const area = d3.area<number>().x((t) => x(t))
          .y0((t) => y(ref.intercept + ref.slope * t - 2 * rmse))
          .y1((t) => y(ref.intercept + ref.slope * t + 2 * rmse));
        band.attr("d", area([current[0], current[1]]));
      } else if (bandBounds.length) {
        const line = d3.line<[number, number]>();
        bandBounds.forEach((bound, i) => {
          const sign = i === 0 ? -1 : 1;
          bound.attr("d", line([
            [current[0], y(ref.intercept + ref.slope * current[0] + sign * 2 * rmse)],
            [current[1], y(ref.intercept + ref.slope * current[1] + sign * 2 * rmse)],
          ]));
        });
      }
    }
    if (selected && options.residual?.selectedIndex != null) {
      const i = options.residual.selectedIndex;
      const value = series[1][i];
      selected.style("display", Number.isFinite(value) ? null : "none")
        .attr("cx", x(i * interval)).attr("cy", y(value));
    }
    if (waveY && options.waves?.length) {
      const scale = waveY;
      options.waves.forEach((wave, j) => {
        const points: { i: number; v: number }[] = [];
        for (let i = first; i <= last; i += stride) points.push({ i, v: wave.values[i] });
        wavePaths[j].datum(points).attr("d", d3.line<typeof points[number]>()
          .defined((p) => Number.isFinite(p.v)).x((p) => x(p.i * interval)).y((p) => scale(p.v)));
      });
    }
    if (!empty) {
      series.forEach((values, s) => {
        const points: { i: number; v: number }[] = [];
        // Retain extrema and gaps when reducing long timelines to screen-sized paths.
        for (let from = first; from <= last; from += stride) {
          let low = -1;
          let high = -1;
          for (let i = from; i <= Math.min(last, from + stride - 1); i++) {
            if (!Number.isFinite(values[i])) { points.push({ i, v: NaN }); continue; }
            if (low < 0 || values[i] < values[low]) low = i;
            if (high < 0 || values[i] > values[high]) high = i;
          }
          for (const i of [...new Set([low, high])]) if (i >= 0) points.push({ i, v: values[i] });
        }
        points.sort((a, b) => a.i - b.i);
        const line = d3.line<typeof points[number]>().defined((p) => Number.isFinite(p.v))
          .x((p) => x(p.i * interval)).y((p) => y(p.v));
        paths[s].datum(points).attr("d", line);
        if (s === 1 && band && options.bandRmse !== null && !options.residual) {
          const spread = 2 * options.bandRmse;
          const area = d3.area<typeof points[number]>().defined((p) => Number.isFinite(p.v))
            .x((p) => x(p.i * interval)).y0((p) => y(p.v - spread)).y1((p) => y(p.v + spread));
          band.datum(points).attr("d", area);
        } else if (s === 1 && bandBounds.length && options.bandRmse !== null && !options.residual) {
          const spread = 2 * options.bandRmse;
          bandBounds.forEach((bound, i) => {
            const sign = i === 0 ? -1 : 1;
            bound.datum(points).attr("d", d3.line<typeof points[number]>()
              .defined((p) => Number.isFinite(p.v))
              .x((p) => x(p.i * interval)).y((p) => y(p.v + sign * spread)));
          });
        }
      });
      dots.selectAll("*").remove();
      if (!options.residual && current[1] - current[0] <= interval * 150) {
        for (let i = Math.max(0, Math.ceil(current[0] / interval)); i <= Math.min(series[0].length - 1, Math.floor(current[1] / interval)); i++)
          if (Number.isFinite(series[0][i])) dots.append("circle").attr("cx", x(i * interval)).attr("cy", y(series[0][i]))
            .attr("r", 2).attr("fill", "var(--fobi-muted, #64748b)").attr("opacity", 0.65);
      }
      if (trendPath && reference) {
        const trend = reference;
        trendPath.attr("d", d3.line<[number, number]>()([[x(current[0]), y(trend.intercept + trend.slope * current[0])],
          [x(current[1]), y(trend.intercept + trend.slope * current[1])]]));
      }
    }
    sliderHandle?.update(current);
    onRange(isFullDomain(current, bounds, "linear") ? null : [...current]);
  };

  const commitRange = (requested: TimeRange) => {
    if (disposed) return;
    const next = clampTimeRange(requested[0], requested[1] - requested[0], total, interval);
    if (isSameDomain(current, next)) return;
    options.history.commit([...current], next);
    paintView(next);
  };

  const stepBack = () => {
    if (disposed || !options.history.canGoBack) return;
    options.history.back();
    const target = options.history.current ?? defaultRange;
    paintView(target);
  };

  if (showSlider) {
    const sliderGroup = svg.append("g")
      .attr("transform", `translate(${left},${plotHeight + 33})`);
    const sparkSeries = options.residual ? series[1] : series[0];
    const sparkline: SparklinePoint[] = sparkSeries.map((v, i) => ({ x: i * interval, y: v }));
    const themeRoot = panel.node()?.closest<HTMLElement>(".fobi-container") ?? panel.node();
    const themeStyles = themeRoot ? getComputedStyle(themeRoot) : null;
    const cssColor = (name: string, fallback: string): string => themeStyles?.getPropertyValue(name).trim() || fallback;
    const surface = cssColor("--fobi-surface", "#ffffff");
    const muted = cssColor("--fobi-muted", "#64748b");
    const accent = cssColor("--fobi-accent", "#2563eb");
    const selected = cssColor("--fobi-selected", accent);
    // Blend from the surface token so track, sparkline and selected range stay distinct in any palette.
    const tint = (color: string, weight: number) => d3.interpolateRgb(surface, color)(weight);
    sliderHandle = renderZoomSlider({
      parent: sliderGroup,
      width: plotWidth,
      height: sliderHeight,
      bounds,
      current,
      minSpan,
      mode: "linear",
      theme: highContrast ? {
        track: surface,
        trackBorder: cssColor("--fobi-text", "#334155"),
        thumb: surface,
        thumbBorder: selected,
        thumbBorderWidth: 2,
        handle: selected,
        sparkline: cssColor("--fobi-text", "#334155"),
        sparklineFill: "transparent",
      } : {
        track: tint(muted, 0.14),
        trackBorder: cssColor("--fobi-border", "#64748b"),
        thumb: tint(accent, 0.4),
        thumbBorder: accent,
        handle: accent,
        sparkline: muted,
        sparklineFill: tint(muted, 0.12),
      },
      sparkline,
      label: "Time range zoom slider",
      onPreview: (next) => paintView(next),
      onCommit: (prev, next) => {
        options.history.commit(prev, next);
        paintView(next);
      },
    });
  }

  const plotZoom = attachPlotZoomInteractions({
    overlay,
    plotLayer: plot,
    plotWidth,
    plotHeight,
    bounds,
    getCurrent: () => current,
    minSpan,
    mode: "linear",
    getDragMode: () => options.getDragMode(),
    invertX: (px) => visibleScale.invert(px),
    formatValue: (value) => formatShortDate(value) ?? d3.format(".3~g")(value),
    onPreview: (next) => paintView(next),
    onCommit: (prev, next) => {
      options.history.commit(prev, next);
      paintView(next);
    },
    onHint: showHint,
  });

  const indexAtEvent = (event: MouseEvent): number => {
    const [px] = d3.pointer(event, overlay.node());
    return Math.max(0, Math.min(series[0].length - 1, Math.round(visibleScale.invert(px) / interval)));
  };
  overlay.on("contextmenu.inspect", (event: MouseEvent) => {
    if (empty) return;
    const index = indexAtEvent(event);
    const selectionId = options.selectionIds?.[index];
    if (!selectionId || !options.onContextMenu) return;
    const primaryValue = series[0][index];
    const [, py] = d3.pointer(event, overlay.node());
    // The overlay also covers fitted paths; only the primary source-backed mark gets a row identity.
    if (!Number.isFinite(primaryValue) || Math.abs(py - y(primaryValue)) > 12) return;
    event.preventDefault();
    event.stopPropagation();
    options.onContextMenu(event, selectionId);
  });
  overlay.on("pointermove.inspect", (event: PointerEvent) => {
    if (empty) return;
    const index = indexAtEvent(event);
    const offset = index * interval;
    const date = timeDate(offset, options.time);
    const values = series.map((vals) => Number.isFinite(vals[index]) ? d3.format(".4~g")(vals[index]) : "missing");
    marker.attr("x1", visibleScale(offset)).attr("x2", visibleScale(offset)).style("display", null);
    hover.style("visibility", "visible").text(`${date ? d3.utcFormat("%a, %b %d, %Y %H:%M UTC")(date) + " · " : ""}${d3.format(".4~g")(offset)} ${unit} from origin · Prepared ${values[0]} · ${options.comparisonLabel} ${values[1]}`);
  }).on("pointerleave.inspect", () => { marker.style("display", "none"); hover.style("visibility", "hidden").text("\u00a0"); });

  svg.on("keydown.zoompan", (event: KeyboardEvent) => {
    handleZoomKeydown(event, {
      cancelDrag: () => plotZoom.cancelActiveDrag(),
      zoomIn: () => commitRange(stepZoomDomain(current, bounds, 1 / ZOOM_STEP_FACTOR, minSpan, "linear", 0.5)),
      zoomOut: () => commitRange(stepZoomDomain(current, bounds, ZOOM_STEP_FACTOR, minSpan, "linear", 0.5)),
      panLeft: () => commitRange(panZoomDomain(current, bounds, -0.2, "linear")),
      panRight: () => commitRange(panZoomDomain(current, bounds, 0.2, "linear")),
      reset: () => commitRange(bounds),
      back: stepBack,
    });
  });

  const applyFromPopover = () => {
    const span = Number(lengthInput.property("value"));
    const effectiveSpan = Number.isFinite(span) && span > 0 ? span : current[1] - current[0];
    let startOffset = current[0];
    if (isCalendarDates && options.time.origin && options.time.secondsPerUnit) {
      const text = String(startInput.property("value") || "");
      const parsed = new Date(`${text}T00:00:00Z`);
      const origin = new Date(`${options.time.origin.slice(0, 10)}T00:00:00Z`);
      if (Number.isFinite(parsed.getTime()) && Number.isFinite(origin.getTime())) {
        startOffset = (parsed.getTime() - origin.getTime()) / (options.time.secondsPerUnit * 1000);
      }
    } else {
      const numeric = Number(startInput.property("value"));
      if (Number.isFinite(numeric)) startOffset = numeric;
    }
    commitRange([startOffset, startOffset + effectiveSpan]);
    setPopoverOpen(false, true);
  };
  applyBtn.on("click", applyFromPopover);
  startInput.on("keydown", (event: KeyboardEvent) => { if (event.key === "Enter") applyFromPopover(); });
  lengthInput.on("keydown", (event: KeyboardEvent) => { if (event.key === "Enter") applyFromPopover(); });

  backBtn.on("click", stepBack);
  zoomOutBtn.on("click", () => commitRange(stepZoomDomain(current, bounds, ZOOM_STEP_FACTOR, minSpan, "linear", 0.5)));
  zoomInBtn.on("click", () => commitRange(stepZoomDomain(current, bounds, 1 / ZOOM_STEP_FACTOR, minSpan, "linear", 0.5)));
  defaultBtn.on("click", () => commitRange(defaultRange));
  allBtn.on("click", () => commitRange(bounds));

  paintView(current);

  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      plotZoom.dispose();
      sliderHandle?.dispose();
      sliderHandle = null;
      if (hintTimer !== undefined) {
        clearTimeout(hintTimer);
        hintTimer = undefined;
      }
      removeD3Listeners(panel);
    },
  };
}
