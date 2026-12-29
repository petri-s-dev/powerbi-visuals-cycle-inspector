import powerbi from "powerbi-visuals-api";
import * as d3 from "d3";
import { SpectrumBin } from "../analysis/fourier";
import { TimeModel } from "../analysis/timeModel";
import { FamilyView, isLobeVisible } from "./spectrumFamilies";
import { makePowerScale, decibelTicks, PowerMode } from "./powerScale";
import { DragMode, SparklinePoint, ZoomDomain, ZoomScaleMode, isFullDomain } from "./zoomHistory";
import {
  DEFAULT_SLIDER_THEME,
  PlotZoomHandle,
  ZoomSliderHandle,
  ZoomSliderTheme,
  attachPlotZoomInteractions,
  handleZoomKeydown,
  renderZoomSlider,
} from "./zoomControls";
import { removeD3Listeners } from "../ui/domLifecycle";
import {
  applyThemeColors,
  resolveThemeColors,
  computeBarWidth,
  buildTooltipItems,
  axisTickCounts,
  renderAxesAndLegend,
} from "./chartHelpers";

import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IColorPalette = powerbi.extensibility.IColorPalette;

export interface SpectrumDisplayConfig {
  minPeriod: { value: number };
  maxPeriod: { value: number };
  maxPower?: { value: number };
  logXAxis?: { value: boolean };
  normalizePower?: { value: boolean };
  powerScale?: { value: { value: string | number } };
  focusDominant?: { value: boolean };
  zoomSlider?: { value: boolean };
  colorHarmonics: { value: boolean };
}

export interface RenderContext {
  time: TimeModel;
  bins: SpectrumBin[];
  secondaryBins: SpectrumBin[];
  primaryName: string;
  secondaryName: string;
  width: number;
  height: number;
  settings: SpectrumDisplayConfig;
  familyView?: FamilyView;
  comparisonSameScale?: boolean;
  selectedIndex?: number | null;
}

export interface ChartZoomCallbacks {
  getDragMode: () => DragMode;
  onPreview: (domain: ZoomDomain) => void;
  onCommit: (previous: ZoomDomain, next: ZoomDomain) => void;
  onZoomStep: (factor: number) => void;
  onPanStep: (fraction: number) => void;
  onReset: () => void;
  onBack: () => void;
}

export class ChartRenderer {
  private host: IVisualHost;
  private colorPalette: IColorPalette;
  private svg: d3.Selection<SVGSVGElement, unknown, null, undefined>;
  private chartGroup: d3.Selection<SVGGElement, unknown, null, undefined>;
  private interactionGroup: d3.Selection<SVGGElement, unknown, null, undefined>;
  private sliderGroup: d3.Selection<SVGGElement, unknown, null, undefined>;
  private hint: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private hintTimer: ReturnType<typeof setTimeout> | undefined;
  private sliderHandle: ZoomSliderHandle | null = null;
  private sliderSignature = "";
  private interactionSignature = "";
  private currentDomainRef: ZoomDomain = [2, 90];
  private invertXRef: (px: number) => number = (px) => px;
  private snappedIndexRef: (event: MouseEvent) => number | null = () => null;
  private updateHoverRef: (event: PointerEvent) => void = () => {};
  private clearHoverRef: (event?: PointerEvent) => void = () => {};
  private plotZoom: PlotZoomHandle | null = null;
  private zoomCallbacks: ChartZoomCallbacks;
  private onBinSelect: (index: number | null, ensureSelected?: boolean) => void;
  private paintSelection: (index: number | null) => void = () => {};
  private disposed = false;
  private emptyState = false;

  constructor(
    root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    host: IVisualHost,
    zoomCallbacks: ChartZoomCallbacks,
    onBinSelect: (index: number | null, ensureSelected?: boolean) => void,
  ) {
    this.host = host;
    this.colorPalette = host.colorPalette;
    this.zoomCallbacks = zoomCallbacks;
    this.onBinSelect = onBinSelect;

    this.svg = root
      .append("svg")
      .classed("fobi-svg", true)
      .attr("role", "img")
      .attr("tabindex", "0")
      .attr("aria-label", "Fourier Periodicity Spectrum Chart");

    this.chartGroup = this.svg.append("g").classed("fobi-chart-group", true);
    // Keep interaction and slider overlays in sibling layers so live previews redraw without breaking pointer capture.
    this.interactionGroup = this.svg.append("g").classed("fobi-interaction-layer", true);
    this.sliderGroup = this.svg.append("g").classed("fobi-slider-layer", true);
    this.hint = root
      .append("div")
      .classed("fobi-zoom-hint", true)
      .attr("role", "status")
      .attr("aria-live", "polite")
      .style("display", "none");
  }

  /** Update local selection without replacing the plot interaction overlay. */
  public setSelection(index: number | null): void {
    if (!this.disposed) this.paintSelection(index);
  }
  public focus(): void {
    if (!this.disposed) this.svg.node()?.focus();
  }

  private clearInteractions(): void {
    this.plotZoom?.dispose();
    this.plotZoom = null;
    removeD3Listeners(this.interactionGroup);
    this.interactionGroup.selectAll("*").remove();
    this.interactionSignature = "";
  }

  /** Clear deferred feedback and detach plot interaction handles. */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.hintTimer !== undefined) {
      clearTimeout(this.hintTimer);
      this.hintTimer = undefined;
    }
    this.clearInteractions();
    this.sliderHandle?.dispose();
    this.sliderHandle = null;
    this.sliderGroup.selectAll("*").remove();
    removeD3Listeners(this.svg);
    this.updateHoverRef = () => {};
    this.clearHoverRef = () => {};
    this.paintSelection = () => {};
  }

  /** Cancel any in-progress zoom selection box; returns true when one was active. */
  public cancelActiveDrag(): boolean {
    return this.plotZoom?.cancelActiveDrag() ?? false;
  }

  /** Use the host palette consistently for plot marks and family controls. */
  public familyColor(id: number, colorHarmonics: boolean): string {
    const palette = this.colorPalette as powerbi.extensibility.ISandboxExtendedColorPalette;
    if (palette.isHighContrast) return palette.foreground.value;
    return this.colorPalette.getColor(colorHarmonics ? `harmonic-group-${id}` : "peak-default").value;
  }

  public showEmptyState(width: number, height: number, message: string): void {
    if (this.disposed) return;
    this.emptyState = true;
    this.clearInteractions();
    this.sliderHandle?.dispose();
    this.sliderGroup.selectAll("*").remove();
    removeD3Listeners(this.svg);
    this.sliderHandle = null;
    this.sliderSignature = "";
    this.updateHoverRef = () => {};
    this.clearHoverRef = () => {};
    this.paintSelection = () => {};
    this.svg.attr("width", width).attr("height", height);
    this.chartGroup.attr("transform", null);
    this.chartGroup.selectAll("*").remove();
    this.chartGroup
      .append("text")
      .classed("fobi-empty-text", true)
      .attr("x", width / 2)
      .attr("y", height / 2)
      .attr("text-anchor", "middle")
      .text(message);
  }

  private showHint(message: string): void {
    if (this.disposed) return;
    if (this.hintTimer !== undefined) clearTimeout(this.hintTimer);
    this.hint.text(message).style("display", "block");
    this.hintTimer = setTimeout(() => {
      this.hintTimer = undefined;
      if (!this.disposed) this.hint.style("display", "none");
    }, 1800);
  }

  private sliderTheme(): ZoomSliderTheme {
    const ext = this.colorPalette as powerbi.extensibility.ISandboxExtendedColorPalette;
    if (!ext.isHighContrast) return DEFAULT_SLIDER_THEME;
    return {
      track: ext.background.value,
      trackBorder: ext.foreground.value,
      thumb: "transparent",
      thumbBorder: ext.foreground.value,
      handle: ext.foreground.value,
      sparkline: ext.foreground.value,
      sparklineFill: "transparent",
    };
  }

  public render(ctx: RenderContext, zoomDomain: ZoomDomain | null, preserveSlider = false): void {
    if (this.disposed) return;
    this.emptyState = false;
    const { primaryName, secondaryName, width, height, settings, time, familyView } = ctx;
    const theme = applyThemeColors(this.svg.node()!.closest<HTMLElement>(".fobi-container")!, this.colorPalette);
    const familyInteractive = Boolean(familyView?.index.families.length);
    const isNormalized = Boolean(settings.normalizePower?.value) && !ctx.comparisonSameScale;

    const bins = this.prepareBins(ctx.bins, isNormalized);
    const secondaryBins = this.prepareBins(ctx.secondaryBins, isNormalized);
    const hasSecondary = secondaryBins.length > 0;

    const showSlider = settings.zoomSlider?.value !== false && height >= 120 && bins.length > 1;
    const sliderHeight = height < 190 ? 14 : 20;
    const sliderOffset = showSlider ? sliderHeight + 8 : 0;

    this.svg
      .attr("width", width)
      .attr("height", height)
      .style("background-color", theme.background);

    // Adapt axis gutters to measured SVG width so fixed margins never overrun narrow canvases.
    const margin = {
      top: hasSecondary ? 30 : 18,
      right: hasSecondary ? (width < 260 ? 30 : width < 380 ? 42 : 56) : (width < 260 ? 10 : 20),
      bottom: (height < 180 ? 36 : 44) + sliderOffset,
      left: width < 200 ? 30 : width < 320 ? 42 : 56,
    };
    const innerW = Math.max(1, width - margin.left - margin.right);
    const innerH = Math.max(25, height - margin.top - margin.bottom);
    const yTickCount = axisTickCounts(innerW, innerH).y;

    const baseMin = Math.max(2, settings.minPeriod.value || 2) * time.interval;
    const baseMax = Math.max(baseMin / time.interval + 1, settings.maxPeriod.value || 90) * time.interval;
    const bounds: ZoomDomain = [baseMin, baseMax];
    const domain = zoomDomain ?? familyView?.domain;
    const xMin = domain ? domain[0] : baseMin;
    const xMax = domain ? domain[1] : baseMax;
    const currentDomain: ZoomDomain = [xMin, xMax];
    const useLogX = Boolean(settings.logXAxis?.value);
    const scaleMode: ZoomScaleMode = useLogX ? "log" : "linear";
    const minSpan = Math.max(time.interval, (baseMax - baseMin) / 200);

    let keyboardIndices: number[] = [];
    let keyboardIndex = -1;
    this.svg.attr("aria-label", "Spectrum chart. Drag to zoom, Shift+drag to pan, Ctrl+scroll to zoom, arrows to select a bin, +/- to zoom, Escape to clear.")
      .on("keydown.select", (event: KeyboardEvent) => {
        if (this.disposed || this.emptyState) return;
        const handled = handleZoomKeydown(event, {
          cancelDrag: () => this.cancelActiveDrag(),
          zoomIn: () => this.zoomCallbacks.onZoomStep(1 / 1.5),
          zoomOut: () => this.zoomCallbacks.onZoomStep(1.5),
          panLeft: () => this.zoomCallbacks.onPanStep(-0.2),
          panRight: () => this.zoomCallbacks.onPanStep(0.2),
          reset: () => {
            if (!isFullDomain(currentDomain, bounds, scaleMode)) this.zoomCallbacks.onReset();
          },
          back: () => this.zoomCallbacks.onBack(),
        });
        if (handled) return;
        if (!keyboardIndices.length) return;
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          event.preventDefault();
          keyboardIndex = keyboardIndex < 0 ? 0
            : (keyboardIndex + (event.key === "ArrowRight" ? 1 : -1) + keyboardIndices.length) % keyboardIndices.length;
          const index = keyboardIndices[keyboardIndex];
          this.svg.attr("aria-label", `Period ${bins[index].period.toPrecision(4)} ${time.label}.`);
          this.onBinSelect(index, true);
        }
      })
      .on("click.clear", (event: MouseEvent) => {
        if (this.disposed || this.emptyState) return;
        if (event.button === 0 && !(event.target instanceof Element && event.target.closest(".fobi-plot-overlay"))) {
          this.onBinSelect(null);
        }
      });

    this.chartGroup.selectAll("*").remove();
    const g = this.chartGroup.attr(
      "transform",
      `translate(${margin.left},${margin.top})`,
    );
    const defs = g.append("defs");
    defs.append("clipPath")
      .attr("id", "fobi-plot-clip")
      .append("rect")
      .attr("width", innerW)
      .attr("height", innerH);

    const xScale: d3.ScaleContinuousNumeric<number, number> = useLogX
      ? d3.scaleLog().domain([xMin, xMax]).range([0, innerW])
      : d3.scaleLinear().domain([xMin, xMax]).range([0, innerW]);

    const owners = familyView?.index.owners ?? [];
    const familyFor = (index: number | null) => index === null ? null : owners[index]?.harmonicGroup ?? null;
    const isSelected = (i: number, index: number | null) => index !== null &&
      (i === index || (familyFor(index) !== null && owners[i]?.harmonicGroup === familyFor(index)));
    const shown = (i: number) => !familyView || isLobeVisible(owners[i] ?? null, familyView);
    const visibleBins = bins.filter((b, i) => shown(i) && b.period >= xMin && b.period <= xMax);
    const autoMax = d3.max(visibleBins, (d) => d.power) ?? 1;
    const cap = !isNormalized ? (settings.maxPower?.value ?? 0) : 0;
    const settingMode = settings.powerScale?.value?.value;
    const mode: PowerMode = settingMode === "log" || settingMode === "linear" ? settingMode : "sqrt";
    const comparisonMax = ctx.comparisonSameScale
      ? d3.max(secondaryBins.filter((b) => b.period >= xMin && b.period <= xMax), (b) => b.power) ?? 0 : 0;
    const reference = Math.max(ctx.comparisonSameScale ? Math.max(autoMax, comparisonMax)
      : mode !== "log" && isNormalized ? 105 / 1.15
      : cap > 0 && mode !== "log" ? cap / 1.15 : autoMax, 1e-300);
    const yScale = makePowerScale(mode, reference, innerH);
    const yMax = yScale.domain()[1];
    keyboardIndices = bins.map((_, i) => i).filter((i) => shown(i) && bins[i].period >= xMin && bins[i].period <= xMax);

    const visibleSec = secondaryBins.filter(
      (b) => b.period >= xMin && b.period <= xMax,
    );
    const secMax =
      d3.max(
        visibleSec.length > 0 ? visibleSec : secondaryBins,
        (d) => d.power,
      ) ?? 1;
    const rightReference = Math.max(isNormalized && mode !== "log" ? 105 / 1.15 : secMax, 1e-300);
    const yScaleRight = ctx.comparisonSameScale ? yScale : makePowerScale(mode, rightReference, innerH);

    const getColor = (bin: SpectrumBin): string => bin.harmonicGroup >= 0
      ? this.familyColor(bin.harmonicGroup, settings.colorHarmonics.value)
      : bin.isPeak ? this.familyColor(-1, false) : theme.neutralBar;

    g.append("g")
      .classed("fobi-grid", true)
      .call(
        d3
          .axisLeft(yScale)
          .ticks(yTickCount)
          .tickValues(mode === "log" ? decibelTicks(reference) : null)
          .tickSize(-innerW)
          .tickFormat(() => ""),
      );

    const plotArea = g.append("g").attr("clip-path", "url(#fobi-plot-clip)");
    const bars = plotArea
      .selectAll(".fobi-bar")
      .data(bins)
      .enter()
      .append("rect")
      .classed("fobi-bar", true)
      .attr(
        "x",
        (d, i) =>
          xScale(d.period) - computeBarWidth(bins, i, xScale, innerW) / 2,
      )
      .attr("y", (d) => yScale(d.power))
      .attr("width", (d, i) => computeBarWidth(bins, i, xScale, innerW))
      .attr("height", (d) => Math.max(0, innerH - yScale(d.power)))
      .attr("stroke", theme.highContrast ? theme.axisText : "none")
      .attr("stroke-width", theme.highContrast ? 2 : 0)
      .attr("fill-opacity", (d, i) => !shown(i) ? 0
        : theme.highContrast ? 1 : d.isPeak ? 0.85 : theme.dark && owners[i] ? 0.14 : 0.45)
      .attr("fill", (d, i) => theme.highContrast ? theme.background
        : owners[i] ? this.familyColor(owners[i]!.harmonicGroup, settings.colorHarmonics.value) : getColor(d));

    const lineFn = d3
      .line<SpectrumBin>()
      .defined((_, i) => shown(i))
      .x((d) => xScale(d.period))
      .y((d) => yScale(d.power))
      .curve(d3.curveMonotoneX);
    plotArea
      .append("path")
      .datum(bins)
      .classed("fobi-spectrum-line", true)
      .attr("fill", "none")
      .attr("stroke", theme.primaryLine)
      .attr("stroke-width", 1.5)
      .style("opacity", theme.highContrast ? 1 : 0.75)
      .attr("d", lineFn);

    if (hasSecondary) {
      const secLineFn = d3
        .line<SpectrumBin>()
        .x((d) => xScale(d.period))
        .y((d) => yScaleRight(d.power))
        .curve(d3.curveMonotoneX);
      plotArea
        .append("path")
        .datum(secondaryBins)
        .attr("fill", "none")
        .attr("stroke", theme.secondaryLine)
          .attr("stroke-width", theme.highContrast ? 3 : 2)
          .attr("stroke-dasharray", "5,3")
        .attr("d", secLineFn);
    }

    const peaks = bins.filter(
      (b, i) =>
        shown(i) &&
        b.isPeak &&
        b.period >= xMin &&
        b.period <= xMax &&
        b.power <= yMax,
    );
    const familyMarkerTypes: d3.SymbolType[] = [
      d3.symbolCircle, d3.symbolTriangle, d3.symbolSquare,
      d3.symbolDiamond, d3.symbolCross, d3.symbolStar,
    ];
    plotArea
      .selectAll(".fobi-peak-dot")
      .data(peaks)
      .enter()
      .append("path")
      .classed("fobi-peak-dot", true)
      .attr("transform", (d) => `translate(${xScale(d.period)},${yScale(d.power)})`)
      .attr("d", (d) => d3.symbol()
        .type(theme.highContrast && d.harmonicGroup >= 0
          ? familyMarkerTypes[d.harmonicGroup % familyMarkerTypes.length]
          : d.harmonicOrder && d.harmonicOrder > 1 ? d3.symbolDiamond : d3.symbolCircle)
        .size(d.harmonicOrder && d.harmonicOrder > 1 ? 76 : 64)())
      .attr("fill", theme.highContrast ? theme.background : (d) => getColor(d))
      .attr("stroke", theme.axisText)
      .attr("stroke-width", theme.highContrast ? 2 : 1.5);

    const zoomFactor = Math.max(1, (bounds[1] - bounds[0]) / (xMax - xMin));
    const labelLimit = Math.min(6, 2 + Math.floor(Math.log2(zoomFactor)));
    const topPeaks = [...peaks].sort((a, b) => b.power - a.power).slice(0, labelLimit);
    const labelObstacles = topPeaks.map((bin) => {
      const index = bins.indexOf(bin);
      return {
        bin,
        left: xScale(bin.period) - computeBarWidth(bins, index, xScale, innerW) / 2,
        right: xScale(bin.period) + computeBarWidth(bins, index, xScale, innerW) / 2,
        top: Math.max(0, yScale(bin.power)),
        bottom: innerH,
      };
    });
    const placedLabels: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    for (const bin of topPeaks) {
      const text = `${d3.format(".3~g")(bin.period)} ${time.label}`;
      const label = plotArea.append("text").datum(bin).classed("fobi-peak-label", true)
        .attr("text-anchor", "middle").attr("fill", theme.axisText).text(text);
      const node = label.node();
      const labelWidth = Math.max(16, node?.getComputedTextLength?.() || text.length * 6.5);
      const desiredX = xScale(bin.period);
      const desiredY = yScale(bin.power) - 8;
      let placement: { x: number; y: number; left: number; right: number; top: number; bottom: number } | null = null;
      for (const offsetX of [0, 14, -14, 28, -28, 42, -42]) {
        const x = Math.max(labelWidth / 2 + 4, Math.min(innerW - labelWidth / 2 - 4, desiredX + offsetX));
        for (const offsetY of [0, -14, -28, 14, 28, -42]) {
          const y = Math.max(12, Math.min(innerH - 3, desiredY + offsetY));
          const box = { left: x - labelWidth / 2 - 3, right: x + labelWidth / 2 + 3, top: y - 12, bottom: y + 3 };
          const overlapsLabel = placedLabels.some((placed) =>
            box.left < placed.right && box.right > placed.left && box.top < placed.bottom && box.bottom > placed.top);
          const overlapsTallerPeak = labelObstacles.some((obstacle) => obstacle.bin !== bin
            && obstacle.bin.power > bin.power
            && box.left < obstacle.right && box.right > obstacle.left
            && box.top < obstacle.bottom && box.bottom > obstacle.top);
          if (!overlapsLabel && !overlapsTallerPeak) {
            placement = { x, y, ...box };
            break;
          }
        }
        if (placement) break;
      }
      if (!placement) {
        label.remove();
        continue;
      }
      label.attr("x", placement.x).attr("y", placement.y);
      placedLabels.push(placement);
    }

    renderAxesAndLegend(
      g,
      xScale,
      yScale,
      yScaleRight,
      innerW,
      innerH,
      xMin,
      xMax,
      useLogX,
      isNormalized,
      primaryName,
      hasSecondary ? secondaryName : "",
      theme,
      mode,
      time.label,
      reference,
      ctx.comparisonSameScale ? reference : rightReference,
      margin.left,
      margin.right,
    );

    const highlight = plotArea.append("rect").classed("fobi-bin-highlight", true)
      .attr("pointer-events", "none").attr("fill", "none")
      .attr("stroke", theme.highContrast ? theme.crosshair : theme.axisText).attr("stroke-width", 2)
      .style("display", "none");
    const showHighlight = (index: number | null, target: typeof highlight) => {
      if (index === null || !bins[index] || !shown(index) || bins[index].period < xMin || bins[index].period > xMax) {
        target.style("display", "none");
        return;
      }
      const bin = bins[index];
      const barWidth = computeBarWidth(bins, index, xScale, innerW);
      const top = Math.min(innerH, Math.max(0, yScale(bin.power)));
      target.attr("x", xScale(bin.period) - barWidth / 2).attr("y", top)
        .attr("width", Math.max(1, barWidth)).attr("height", Math.max(1, innerH - top)).style("display", null);
    };
    this.paintSelection = (requestedIndex) => {
      const id = familyFor(requestedIndex);
      const index = id !== null && familyView?.hidden.has(id) ? null : requestedIndex;
      bars
        .attr("opacity", (d, i) => !shown(i) ? 0
          : theme.highContrast && index !== null && !isSelected(i, index) ? 0.4 : 1)
        .attr("fill-opacity", (d, i) => !shown(i) ? 0 :
          (theme.highContrast ? 1 : index !== null && !isSelected(i, index) ? 0.18 : 1)
            * (d.isPeak ? 0.85 : theme.dark && owners[i] ? 0.14 : 0.45));
      this.chartGroup.select(".fobi-spectrum-line").style("opacity",
        theme.highContrast ? (index !== null ? 0.4 : 1) : index !== null ? 0.25 : 0.75);
      const markSelected = (bin: SpectrumBin) => index !== null &&
        (familyFor(index) !== null ? bin.harmonicGroup === familyFor(index) : bin.period === bins[index].period);
      plotArea.selectAll<SVGPathElement, SpectrumBin>(".fobi-peak-dot")
        .attr("opacity", (bin) => theme.highContrast
          ? (index !== null && !markSelected(bin) ? 0.4 : 1)
          : index === null || markSelected(bin) ? 1 : 0.3)
        .attr("fill", (bin) => theme.highContrast && index !== null && markSelected(bin)
          ? theme.crosshair : theme.highContrast ? theme.background : getColor(bin));
      plotArea.selectAll<SVGTextElement, SpectrumBin>(".fobi-peak-label")
        .attr("fill-opacity", (bin) => theme.highContrast
          ? (index !== null && !markSelected(bin) ? 0.4 : 1)
          : index === null || markSelected(bin) ? 1 : 0.7)
        .attr("fill", (bin) => theme.highContrast && index !== null && markSelected(bin)
          ? theme.crosshair : theme.axisText)
        .attr("stroke-opacity", 1);
      showHighlight(index, highlight);
    };
    this.paintSelection(ctx.selectedIndex ?? null);
    const hoverHighlight = plotArea.append("rect").classed("fobi-bin-hover", true)
      .attr("pointer-events", "none").attr("fill", "none")
      .attr("stroke", theme.axisText).attr("stroke-width", 1)
      .style("display", "none");
    const crosshair = plotArea
      .append("line")
      .attr("y1", 0)
      .attr("y2", innerH)
      .attr("stroke", theme.crosshair)
      .attr("stroke-width", 1)
      .attr("stroke-dasharray", "3,3")
      .style("display", "none")
      .style("pointer-events", "none");

    const hoverIndices = keyboardIndices;
    const bisector = d3.bisector<SpectrumBin, number>((d) => d.period).center;
    const hoverBins = hoverIndices.map((i) => bins[i]);
    this.currentDomainRef = currentDomain;
    this.invertXRef = (px) => xScale.invert(px);
    this.snappedIndexRef = (event: MouseEvent): number | null => {
      if (!hoverBins.length) return null;
      const [px] = d3.pointer(event);
      return hoverIndices[bisector(hoverBins, xScale.invert(px))] ?? null;
    };
    let lastTooltipTouch = false;
    this.updateHoverRef = (event: PointerEvent) => {
      lastTooltipTouch = event.pointerType === "touch";
      const index = this.snappedIndexRef(event);
      showHighlight(index, hoverHighlight);
      const nearest = index === null ? undefined : bins[index];
      if (!nearest) return;
      const familyId = owners[index]?.harmonicGroup;
      hoverHighlight.attr("stroke", familyId === undefined ? theme.axisText
        : theme.highContrast ? theme.crosshair : this.familyColor(familyId, settings.colorHarmonics.value));
      const snapX = xScale(nearest.period);
      crosshair.attr("x1", snapX).attr("x2", snapX).style("display", "block");
      const secNearest = hasSecondary
        ? secondaryBins[bisector(secondaryBins, xScale.invert(d3.pointer(event)[0]))]
        : undefined;
      const family = familyId !== undefined && familyId >= 0
        ? { id: familyId, color: this.familyColor(familyId, settings.colorHarmonics.value) }
        : undefined;
      this.host.tooltipService.show({
        dataItems: buildTooltipItems(
          nearest,
          isNormalized,
          secNearest,
          secondaryName,
          time.label,
          family,
        ),
        identities: new Array<powerbi.visuals.ISelectionId>(),
        coordinates: new Array(event.clientX, event.clientY) as [
          number,
          number,
        ],
        isTouchEvent: lastTooltipTouch,
      });
    };
    this.clearHoverRef = (event?: PointerEvent) => {
      const isTouchEvent = event?.pointerType === "touch" || lastTooltipTouch;
      lastTooltipTouch = false;
      crosshair.style("display", "none");
      hoverHighlight.style("display", "none");
      this.host.tooltipService.hide({
        immediately: true,
        isTouchEvent,
      });
    };

    const nextInteractionSig = JSON.stringify([margin.left, margin.top, innerW, innerH, bounds, scaleMode, minSpan, familyInteractive]);
    this.interactionGroup.attr("transform", `translate(${margin.left},${margin.top})`);
    if (!preserveSlider || !this.plotZoom || nextInteractionSig !== this.interactionSignature) {
      this.clearInteractions();
      this.interactionSignature = nextInteractionSig;
      const overlay = this.interactionGroup
        .append("rect")
        .classed("fobi-plot-overlay", true)
        .classed("fobi-family-interactive", familyInteractive)
        .attr("width", innerW)
        .attr("height", innerH)
        .attr("fill", "transparent");

      const fmtPeriod = d3.format(".3~g");
      this.plotZoom = attachPlotZoomInteractions({
        overlay,
        plotLayer: this.interactionGroup,
        plotWidth: innerW,
        plotHeight: innerH,
        bounds,
        getCurrent: () => this.currentDomainRef,
        minSpan,
        mode: scaleMode,
        getDragMode: () => this.zoomCallbacks.getDragMode(),
        familyInteractive,
        invertX: (px) => this.invertXRef(px),
        formatValue: (value) => fmtPeriod(value),
        onPreview: (next) => this.zoomCallbacks.onPreview(next),
        onCommit: (prev, next) => this.zoomCallbacks.onCommit(prev, next),
        onReset: () => {
          if (!isFullDomain(this.currentDomainRef, bounds, scaleMode)) this.zoomCallbacks.onReset();
        },
        onClick: (event) => {
          event.stopPropagation();
          this.svg.node()?.focus();
          const index = this.snappedIndexRef(event);
          this.onBinSelect(index);
        },
        onHint: (msg) => this.showHint(msg),
      });

      overlay
        .on("pointermove.tooltip", (event: PointerEvent) => this.updateHoverRef(event))
        .on("pointerleave.tooltip", (event: PointerEvent) => this.clearHoverRef(event))
        .on("pointerup.tooltip", (event: PointerEvent) => {
          if (event.pointerType === "touch") this.clearHoverRef(event);
        })
        .on("pointercancel.tooltip", (event: PointerEvent) => {
          if (event.pointerType === "touch") this.clearHoverRef(event);
        })
        .on("contextmenu.tooltip", () => this.clearHoverRef());
    }

    // Render or update the persistent X-axis zoom slider below the axis title.
    if (!showSlider) {
      this.sliderHandle?.dispose();
      this.sliderGroup.selectAll("*").remove();
      this.sliderHandle = null;
      this.sliderSignature = "";
      return;
    }

    const sliderY = margin.top + innerH + 42;
    this.sliderGroup.attr("transform", `translate(${margin.left},${sliderY})`);
    const signature = JSON.stringify([
      innerW, sliderHeight, bounds, scaleMode, bins.length,
      bins[0]?.power, bins[bins.length - 1]?.power,
      Boolean(settings.colorHarmonics.value),
    ]);
    if (preserveSlider && this.sliderHandle && signature === this.sliderSignature) {
      this.sliderHandle.update(currentDomain);
    } else {
      this.sliderSignature = signature;
      this.sliderHandle?.dispose();
      this.sliderGroup.selectAll("*").remove();
      // Sqrt-scaled sparkline highlights smaller harmonic peaks inside the slider track.
      const sparkline: SparklinePoint[] = bins
        .map((bin, i) => ({ x: bin.period, y: shown(i) ? Math.sqrt(Math.max(0, bin.power)) : 0 }));
      this.sliderHandle = renderZoomSlider({
        parent: this.sliderGroup,
        width: innerW,
        height: sliderHeight,
        bounds,
        current: currentDomain,
        minSpan,
        mode: scaleMode,
        theme: this.sliderTheme(),
        sparkline,
        label: "Spectrum period zoom slider",
        onPreview: (next) => this.zoomCallbacks.onPreview(next),
        onCommit: (prev, next) => this.zoomCallbacks.onCommit(prev, next),
      });
    }
  }

  private prepareBins(bins: SpectrumBin[], normalize: boolean): SpectrumBin[] {
    if (!normalize || bins.length === 0) return bins;
    const maxP = d3.max(bins, (b) => b.power) || 1;
    return bins.map((b) => ({ ...b, power: (b.power / maxP) * 100 }));
  }
}
