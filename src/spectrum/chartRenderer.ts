import powerbi from "powerbi-visuals-api";
import * as d3 from "d3";
import { SpectrumBin } from "../analysis/fourier";
import { TimeModel } from "../analysis/timeModel";
import { FamilyView, isLobeVisible } from "./spectrumFamilies";
import { makePowerScale } from "./powerScale";
import { DragMode, SparklinePoint, ZoomDomain, ZoomScaleMode, isFullDomain } from "../ui/zoomHistory";
import {
  PlotZoomHandle,
  ZoomSliderHandle,
  ZoomSliderTheme,
  attachPlotZoomInteractions,
  handleZoomKeydown,
  renderZoomSlider,
} from "../ui/zoomControls";
import { removeD3Listeners } from "../ui/domLifecycle";
import {
  ThemeColors,
  applyThemeColors,
  buildTooltipItems,
  axisTickCounts,
  renderAxesAndLegend,
} from "./chartHelpers";
import {
  ChartMargin,
  PeakMarkerConfig,
  SpectrumDisplayConfig,
  computeChartGeometry,
  normalizeBins,
  resolveChartDomain,
  resolveChartPower,
  resolveMarkerOptions,
} from "./chartModel";
import { ChartMarksHandle, renderChartMarks } from "./chartMarks";

import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IColorPalette = powerbi.extensibility.IColorPalette;

export type { PeakMarkerConfig, SpectrumDisplayConfig } from "./chartModel";

export interface RenderContext {
  time: TimeModel;
  bins: SpectrumBin[];
  secondaryBins: SpectrumBin[];
  primaryName: string;
  secondaryName: string;
  width: number;
  height: number;
  settings: SpectrumDisplayConfig;
  markers?: PeakMarkerConfig;
  familyView?: FamilyView;
  comparisonSameScale?: boolean;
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

interface HoverBinding {
  bins: SpectrumBin[];
  secondaryBins: SpectrumBin[];
  owners: (SpectrumBin | null)[];
  xScale: d3.ScaleContinuousNumeric<number, number>;
  hoverableIndices: number[];
  hasSecondary: boolean;
  secondaryName: string;
  isNormalized: boolean;
  time: TimeModel;
  colorHarmonics: boolean;
  marks: ChartMarksHandle;
}

interface InteractionState {
  margin: ChartMargin;
  innerW: number;
  innerH: number;
  bounds: ZoomDomain;
  scaleMode: ZoomScaleMode;
  minSpan: number;
  familyInteractive: boolean;
  preserve: boolean;
}

interface SliderState {
  showSlider: boolean;
  marginLeft: number;
  marginTop: number;
  innerW: number;
  innerH: number;
  sliderHeight: number;
  bounds: ZoomDomain;
  currentDomain: ZoomDomain;
  scaleMode: ZoomScaleMode;
  minSpan: number;
  bins: SpectrumBin[];
  shown: (index: number) => boolean;
  theme: ThemeColors;
  colorHarmonics: boolean;
  preserve: boolean;
}

export class ChartRenderer {
  private host: IVisualHost;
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
  private ownersRef: (SpectrumBin | null)[] = [];
  private updateHoverRef: (event: PointerEvent) => void = () => {};
  private clearHoverRef: (event?: PointerEvent) => void = () => {};
  private plotZoom: PlotZoomHandle | null = null;
  private zoomCallbacks: ChartZoomCallbacks;
  private onFamilyInspect: (familyId: number) => void;
  private disposed = false;
  private emptyState = false;
  private keyState: { bounds: ZoomDomain; currentDomain: ZoomDomain; scaleMode: ZoomScaleMode } | null = null;

  constructor(
    root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    host: IVisualHost,
    zoomCallbacks: ChartZoomCallbacks,
    onFamilyInspect: (familyId: number) => void,
  ) {
    this.host = host;
    this.zoomCallbacks = zoomCallbacks;
    this.onFamilyInspect = onFamilyInspect;

    this.svg = root
      .append("svg")
      .classed("fobi-svg", true)
      .attr("role", "img")
      // Mouse clicks focus the plot programmatically; keeping it out of the tab order
      // lets Tab move between the visual's controls and escape without stopping on the chart.
      .attr("tabindex", "-1")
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

  public focus(): void {
    if (!this.disposed) this.svg.node()?.focus();
  }

  /** Apply the shared spectrum zoom/pan shortcuts; returns true when the event was handled. */
  public handleKeydown(event: KeyboardEvent): boolean {
    if (this.disposed || this.emptyState || !this.keyState) return false;
    const { bounds, currentDomain, scaleMode } = this.keyState;
    return handleZoomKeydown(event, {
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
  }

  /** Cancel any in-progress zoom selection box; returns true when one was active. */
  public cancelActiveDrag(): boolean {
    return this.plotZoom?.cancelActiveDrag() ?? false;
  }

  /** Read through the host because Power BI can replace the palette object on theme changes. */
  private get colorPalette(): IColorPalette {
    return this.host.colorPalette;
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
    this.keyState = null;
    this.clearInteractions();
    this.sliderHandle?.dispose();
    this.sliderGroup.selectAll("*").remove();
    removeD3Listeners(this.svg);
    this.sliderHandle = null;
    this.sliderSignature = "";
    this.updateHoverRef = () => {};
    this.clearHoverRef = () => {};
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

  private sliderTheme(theme: ThemeColors): ZoomSliderTheme {
    if (theme.highContrast) {
      return {
        track: theme.background,
        trackBorder: theme.axisText,
        thumb: "transparent",
        thumbBorder: theme.axisText,
        handle: theme.axisText,
        sparkline: theme.axisText,
        sparklineFill: "transparent",
      };
    }
    const tint = (color: string, weight: number) => d3.interpolateRgb(theme.surface, color)(weight);
    return {
      track: tint(theme.muted, 0.14),
      trackBorder: theme.border,
      thumb: tint(theme.accent, 0.4),
      thumbBorder: theme.accent,
      handle: theme.accent,
      sparkline: theme.muted,
      sparklineFill: tint(theme.muted, 0.12),
    };
  }

  public render(ctx: RenderContext, zoomDomain: ZoomDomain | null, preserveSlider = false): void {
    if (this.disposed) return;
    this.emptyState = false;
    const { primaryName, secondaryName, width, height, settings, time, familyView } = ctx;
    const theme = applyThemeColors(this.svg.node()!.closest<HTMLElement>(".fobi-container")!, this.colorPalette);
    const familyInteractive = Boolean(familyView?.index.families.length);
    const isNormalized = Boolean(settings.normalizePower?.value) && !ctx.comparisonSameScale;

    const bins = normalizeBins(ctx.bins, isNormalized);
    const secondaryBins = normalizeBins(ctx.secondaryBins, isNormalized);
    const hasSecondary = secondaryBins.length > 0;

    const geometry = computeChartGeometry(
      width,
      height,
      hasSecondary,
      bins.length,
      settings.zoomSlider?.value !== false,
    );
    const { showSlider, sliderHeight, margin, innerW, innerH } = geometry;

    this.svg
      .attr("width", width)
      .attr("height", height)
      .style("background-color", theme.background);

    const yTickCount = axisTickCounts(innerW, innerH).y;
    const domain = resolveChartDomain(time, settings, zoomDomain, familyView);
    const { bounds, xMin, xMax, currentDomain, useLogX, scaleMode, minSpan } = domain;
    this.keyState = { bounds, currentDomain, scaleMode };

    this.svg.attr("aria-label", "Spectrum chart. Drag to zoom, Shift+drag to pan, Ctrl+scroll to zoom, click a family to inspect its cycles, +/- to zoom.");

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
    this.ownersRef = owners;
    const shown = (i: number) => !familyView || isLobeVisible(owners[i] ?? null, familyView);
    const power = resolveChartPower({
      bins,
      secondaryBins,
      shown,
      xMin,
      xMax,
      isNormalized,
      settings,
      comparisonSameScale: Boolean(ctx.comparisonSameScale),
    });
    const yScale = makePowerScale(power.mode, power.reference, innerH);
    const yScaleRight = ctx.comparisonSameScale
      ? yScale
      : makePowerScale(power.mode, power.rightReference, innerH);
    const markerOptions = resolveMarkerOptions(ctx.markers);

    const marks = renderChartMarks({
      group: g,
      bins,
      secondaryBins,
      owners,
      shown,
      xScale,
      yScale,
      yScaleRight,
      innerW,
      innerH,
      xMin,
      xMax,
      bounds,
      peaks: power.peaks,
      time,
      theme,
      colorHarmonics: settings.colorHarmonics.value,
      familyColor: (id, enabled) => this.familyColor(id, enabled),
      markers: markerOptions,
      hasSecondary,
      yTickCount,
      powerMode: power.mode,
      reference: power.reference,
    });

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
      power.mode,
      time.label,
      power.reference,
      ctx.comparisonSameScale ? power.reference : power.rightReference,
      margin.left,
      margin.right,
    );

    this.currentDomainRef = currentDomain;
    this.invertXRef = (px) => xScale.invert(px);
    this.bindHover({
      bins,
      secondaryBins,
      owners,
      xScale,
      hoverableIndices: power.hoverableIndices,
      hasSecondary,
      secondaryName,
      isNormalized,
      time,
      colorHarmonics: settings.colorHarmonics.value,
      marks,
    });

    this.updateInteractions({
      margin,
      innerW,
      innerH,
      bounds,
      scaleMode,
      minSpan,
      familyInteractive,
      preserve: preserveSlider,
    });

    this.renderSlider({
      showSlider,
      marginLeft: margin.left,
      marginTop: margin.top,
      innerW,
      innerH,
      sliderHeight,
      bounds,
      currentDomain,
      scaleMode,
      minSpan,
      bins,
      shown,
      theme,
      colorHarmonics: settings.colorHarmonics.value,
      preserve: preserveSlider,
    });
  }

  /** Bind pointer-driven bin/family highlighting and tooltip feedback to the current marks. */
  private bindHover(binding: HoverBinding): void {
    const {
      bins,
      secondaryBins,
      owners,
      xScale,
      hoverableIndices,
      hasSecondary,
      secondaryName,
      isNormalized,
      time,
      colorHarmonics,
      marks,
    } = binding;
    const hoverIndices = hoverableIndices;
    const bisector = d3.bisector<SpectrumBin, number>((d) => d.period).center;
    const hoverBins = hoverIndices.map((i) => bins[i]);
    this.snappedIndexRef = (event: MouseEvent): number | null => {
      if (!hoverBins.length) return null;
      const [px] = d3.pointer(event);
      return hoverIndices[bisector(hoverBins, xScale.invert(px))] ?? null;
    };
    let lastTooltipTouch = false;
    this.updateHoverRef = (event: PointerEvent) => {
      lastTooltipTouch = event.pointerType === "touch";
      const index = this.snappedIndexRef(event);
      const familyId = index === null ? null : owners[index]?.harmonicGroup ?? null;
      const hoveredFamilyId = familyId !== null && familyId >= 0 ? familyId : null;
      marks.highlightFamily(hoveredFamilyId);
      marks.showBinHighlight(hoveredFamilyId === null ? index : null);
      const nearest = index === null ? undefined : bins[index];
      if (!nearest) {
        marks.hideCrosshair();
        return;
      }
      marks.showCrosshair(nearest.period);
      const secNearest = hasSecondary
        ? secondaryBins[bisector(secondaryBins, xScale.invert(d3.pointer(event)[0]))]
        : undefined;
      const family = hoveredFamilyId !== null
        ? { id: hoveredFamilyId, color: this.familyColor(hoveredFamilyId, colorHarmonics) }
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
      marks.highlightFamily(null);
      marks.showBinHighlight(null);
      marks.hideCrosshair();
      this.host.tooltipService.hide({
        immediately: true,
        isTouchEvent,
      });
    };
  }

  /** Rebuild the transparent plot overlay only when its geometry or zoom contract changes. */
  private updateInteractions(state: InteractionState): void {
    const { margin, innerW, innerH, bounds, scaleMode, minSpan, familyInteractive, preserve } = state;
    const nextInteractionSig = JSON.stringify([margin.left, margin.top, innerW, innerH, bounds, scaleMode, minSpan, familyInteractive]);
    this.interactionGroup.attr("transform", `translate(${margin.left},${margin.top})`);
    if (!preserve || !this.plotZoom || nextInteractionSig !== this.interactionSignature) {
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
        onClick: (event) => {
          event.stopPropagation();
          this.svg.node()?.focus();
          const index = this.snappedIndexRef(event);
          const familyId = index === null ? undefined : this.ownersRef[index]?.harmonicGroup;
          if (familyId !== undefined && familyId >= 0) this.onFamilyInspect(familyId);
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
  }

  /** Render or update the persistent period zoom slider below the X-axis title. */
  private renderSlider(state: SliderState): void {
    const {
      showSlider,
      marginLeft,
      marginTop,
      innerW,
      innerH,
      sliderHeight,
      bounds,
      currentDomain,
      scaleMode,
      minSpan,
      bins,
      shown,
      theme,
      colorHarmonics,
      preserve,
    } = state;
    if (!showSlider) {
      this.sliderHandle?.dispose();
      this.sliderGroup.selectAll("*").remove();
      this.sliderHandle = null;
      this.sliderSignature = "";
      return;
    }

    const sliderY = marginTop + innerH + 42;
    this.sliderGroup.attr("transform", `translate(${marginLeft},${sliderY})`);
    const signature = JSON.stringify([
      innerW, sliderHeight, bounds, scaleMode, bins.length,
      bins[0]?.power, bins[bins.length - 1]?.power,
      colorHarmonics,
    ]);
    if (preserve && this.sliderHandle && signature === this.sliderSignature) {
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
        theme: this.sliderTheme(theme),
        sparkline,
        label: "Spectrum period zoom slider",
        onPreview: (next) => this.zoomCallbacks.onPreview(next),
        onCommit: (prev, next) => this.zoomCallbacks.onCommit(prev, next),
      });
    }
  }
}
