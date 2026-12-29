import * as d3 from "d3";
import { SpectrumBin } from "../analysis/fourier";
import { TimeModel } from "../analysis/timeModel";
import { PowerMode, PowerScale, decibelTicks } from "./powerScale";
import { ZoomDomain } from "../ui/zoomHistory";
import {
  MarkerOptions,
  computeFamilyHoverSpan,
  placePeakLabel,
  selectLabelPeaks,
} from "./chartModel";
import { ThemeColors, computeBarWidth } from "./chartHelpers";

export interface ChartMarksOptions {
  group: d3.Selection<SVGGElement, unknown, null, undefined>;
  bins: SpectrumBin[];
  secondaryBins: SpectrumBin[];
  owners: (SpectrumBin | null)[];
  shown: (index: number) => boolean;
  xScale: d3.ScaleContinuousNumeric<number, number>;
  yScale: PowerScale;
  yScaleRight: PowerScale;
  innerW: number;
  innerH: number;
  xMin: number;
  xMax: number;
  bounds: ZoomDomain;
  peaks: SpectrumBin[];
  time: TimeModel;
  theme: ThemeColors;
  colorHarmonics: boolean;
  familyColor: (id: number, colorHarmonics: boolean) => string;
  markers: MarkerOptions;
  hasSecondary: boolean;
  yTickCount: number;
  powerMode: PowerMode;
  reference: number;
}

export interface ChartMarksHandle {
  highlightFamily(familyId: number | null): void;
  showBinHighlight(index: number | null): void;
  showCrosshair(period: number): void;
  hideCrosshair(): void;
}

/** Render the plot's grid, bars, lines, peak markers/labels and hover highlights. */
export function renderChartMarks(options: ChartMarksOptions): ChartMarksHandle {
  const {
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
    peaks,
    time,
    theme,
    colorHarmonics,
    familyColor,
    markers,
    hasSecondary,
    yTickCount,
    powerMode,
    reference,
  } = options;

  const getColor = (bin: SpectrumBin): string => bin.harmonicGroup >= 0
    ? familyColor(bin.harmonicGroup, colorHarmonics)
    : bin.isPeak ? familyColor(-1, false) : theme.neutralBar;

  g.append("g")
    .classed("fobi-grid", true)
    .call(
      d3
        .axisLeft(yScale)
        .ticks(yTickCount)
        .tickValues(powerMode === "log" ? decibelTicks(reference) : null)
        .tickSize(-innerW)
        .tickFormat(() => ""),
    );

  const plotArea = g.append("g").attr("clip-path", "url(#fobi-plot-clip)");
  const familyHoverBand = plotArea.append("rect").classed("fobi-family-hover-band", true)
    .attr("pointer-events", "none").attr("fill", "none").style("display", "none");
  const barOpacity = (bin: SpectrumBin, i: number) => !shown(i) ? 0
    : theme.highContrast ? 1 : bin.isPeak ? 0.85 : theme.dark && owners[i] ? 0.14 : 0.45;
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
    .attr("fill-opacity", (d, i) => barOpacity(d, i))
    .attr("fill", (d, i) => theme.highContrast ? theme.background
      : owners[i] ? familyColor(owners[i]!.harmonicGroup, colorHarmonics) : getColor(d));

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

  const markerShow = markers.show;
  const markerLift = markers.lift;
  const markerArea = markers.area;
  const familyMarkerTypes: d3.SymbolType[] = [
    d3.symbolCircle, d3.symbolTriangle, d3.symbolSquare,
    d3.symbolDiamond, d3.symbolCross, d3.symbolStar,
  ];
  plotArea
    .selectAll(".fobi-peak-dot")
    .data(markerShow ? peaks : [])
    .enter()
    .append("path")
    .classed("fobi-peak-dot", true)
    .attr("transform", (d) => `translate(${xScale(d.period)},${yScale(d.power) - markerLift})`)
    .attr("d", (d) => d3.symbol()
      .type(theme.highContrast && d.harmonicGroup >= 0
        ? familyMarkerTypes[d.harmonicGroup % familyMarkerTypes.length]
        : d.harmonicOrder && d.harmonicOrder > 1 ? d3.symbolDiamond : d3.symbolCircle)
      .size(markerArea * (d.harmonicOrder && d.harmonicOrder > 1 ? 1.1875 : 1))())
    .attr("fill", theme.highContrast ? theme.background : (d) => getColor(d))
    .attr("stroke", theme.highContrast ? theme.axisText : "#ffffff")
    .attr("stroke-width", theme.highContrast ? 2 : 1.5);

  const topPeaks = selectLabelPeaks(peaks, bounds, xMin, xMax);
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
    const desiredY = yScale(bin.power) - 8 - (markerShow ? markerLift : 0);
    const placement = placePeakLabel({
      desiredX,
      desiredY,
      labelWidth,
      innerW,
      innerH,
      placed: placedLabels,
      obstacles: labelObstacles.filter((obstacle) =>
        obstacle.bin !== bin && obstacle.bin.power > bin.power),
    });
    if (!placement) {
      label.remove();
      continue;
    }
    label.attr("x", placement.x).attr("y", placement.y);
    placedLabels.push(placement);
  }

  const hoverHighlight = plotArea.append("rect").classed("fobi-bin-hover", true)
    .attr("pointer-events", "none").attr("fill", "none")
    .attr("stroke", theme.axisText).attr("stroke-width", 1)
    .style("display", "none");
  const showBinHighlight = (index: number | null) => {
    if (index === null || !bins[index] || !shown(index) || bins[index].period < xMin || bins[index].period > xMax) {
      hoverHighlight.style("display", "none");
      return;
    }
    const bin = bins[index];
    const barWidth = computeBarWidth(bins, index, xScale, innerW);
    const top = Math.min(innerH, Math.max(0, yScale(bin.power)));
    hoverHighlight.attr("x", xScale(bin.period) - barWidth / 2).attr("y", top)
      .attr("width", Math.max(1, barWidth)).attr("height", Math.max(1, innerH - top)).style("display", null);
  };
  let hoveredFamily: number | null = null;
  const highlightFamily = (familyId: number | null) => {
    if (hoveredFamily === familyId) return;
    hoveredFamily = familyId;
    if (familyId === null) {
      familyHoverBand.style("display", "none");
      bars.attr("fill-opacity", (d, i) => barOpacity(d, i));
      return;
    }
    const span = computeFamilyHoverSpan(
      bins,
      owners,
      familyId,
      xMin,
      xMax,
      shown,
      (period) => xScale(period),
      (index) => computeBarWidth(bins, index, xScale, innerW),
    );
    if (!span) {
      familyHoverBand.style("display", "none");
      bars.attr("fill-opacity", (d, i) => barOpacity(d, i));
      return;
    }
    const bandLeft = Math.max(0, span.left - 2);
    const bandRight = Math.min(innerW, span.right + 2);
    const color = familyColor(familyId, colorHarmonics);
    familyHoverBand
      .attr("x", bandLeft)
      .attr("y", 0)
      .attr("width", Math.max(1, bandRight - bandLeft))
      .attr("height", innerH)
      .attr("fill", theme.highContrast ? "none" : color)
      .attr("fill-opacity", theme.highContrast ? 0 : 0.14)
      .attr("stroke", theme.highContrast ? theme.crosshair : color)
      .attr("stroke-width", theme.highContrast ? 2 : 1.5)
      .attr("stroke-dasharray", theme.highContrast ? "5,3" : null)
      .style("display", null);
    bars.attr("fill-opacity", (d, i) => !shown(i) ? 0
      : owners[i]?.harmonicGroup === familyId ? 1 : barOpacity(d, i));
  };
  const crosshair = plotArea
    .append("line")
    .attr("y1", 0)
    .attr("y2", innerH)
    .attr("stroke", theme.crosshair)
    .attr("stroke-width", 1)
    .attr("stroke-dasharray", "3,3")
    .style("display", "none")
    .style("pointer-events", "none");

  return {
    highlightFamily,
    showBinHighlight,
    showCrosshair: (period: number) => {
      const snapX = xScale(period);
      crosshair.attr("x1", snapX).attr("x2", snapX).style("display", "block");
    },
    hideCrosshair: () => {
      crosshair.style("display", "none");
    },
  };
}
