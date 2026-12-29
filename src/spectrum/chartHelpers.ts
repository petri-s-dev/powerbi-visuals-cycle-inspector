import powerbi from "powerbi-visuals-api";
import * as d3 from "d3";
import { describePeak, SpectrumBin } from "../analysis/fourier";
import { PowerMode, PowerScale, decibelTicks, formatDecibels } from "./powerScale";
import { singularTimeUnit } from "../analysis/timeLabels";

import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;
import IColorPalette = powerbi.extensibility.IColorPalette;
import ISandboxExtendedColorPalette = powerbi.extensibility.ISandboxExtendedColorPalette;

export interface ThemeColors {
  neutralBar: string;
  primaryLine: string;
  secondaryLine: string;
  axisText: string;
  gridLine: string;
  crosshair: string;
  background: string;
  surface: string;
  muted: string;
  border: string;
  accent: string;
  selected: string;
  selectedBackground: string;
  highContrast: boolean;
  dark: boolean;
}

function relativeLuminance(color: string): number | null {
  const parsed = d3.color(color)?.rgb();
  if (!parsed || parsed.opacity === 0) return null;
  const channels = [parsed.r, parsed.g, parsed.b].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function isDarkColor(color: string): boolean {
  return (relativeLuminance(color) ?? 1) < 0.35;
}

function contrastRatio(first: string, second: string): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  if (firstLuminance === null || secondLuminance === null) return 0;
  return (Math.max(firstLuminance, secondLuminance) + 0.05)
    / (Math.min(firstLuminance, secondLuminance) + 0.05);
}

/** Custom report palettes do not guarantee that neutral tokens meet contrast targets,
 * so promote weak tokens to the next qualifying candidate (ultimately host foreground). */
function ensureContrast(candidates: string[], surface: string, fallback: string, minRatio: number): string {
  for (const candidate of candidates) {
    if (contrastRatio(candidate, surface) >= minRatio) return candidate;
  }
  return fallback;
}

export function resolveThemeColors(palette: IColorPalette): ThemeColors {
  const extPalette = palette as ISandboxExtendedColorPalette;
  if (extPalette.isHighContrast) {
    const foreground = extPalette.foreground.value;
    const background = extPalette.background.value;
    const foregroundSelected = extPalette.foregroundSelected.value;
    return {
      neutralBar: foreground,
      primaryLine: foreground,
      secondaryLine: foreground,
      axisText: foreground,
      gridLine: foreground,
      crosshair: foregroundSelected,
      background,
      surface: background,
      muted: foreground,
      border: foreground,
      accent: foreground,
      selected: foregroundSelected,
      selectedBackground: background,
      highContrast: true,
      dark: isDarkColor(background),
    };
  }
  const background = extPalette.background.value;
  const surface = d3.color(background)?.opacity === 0
    ? extPalette.backgroundLight.value : background;
  const foreground = extPalette.foreground.value;
  const dark = isDarkColor(surface);
  const muted = ensureContrast([extPalette.foregroundNeutralSecondary.value], surface, foreground, 4.5);
  const border = ensureContrast([extPalette.foregroundNeutralTertiary.value, muted], surface, foreground, 3);
  const accent = ensureContrast([extPalette.hyperlink.value], surface, foreground, 4.5);
  return {
    neutralBar: border,
    primaryLine: foreground,
    secondaryLine: ensureContrast(
      [extPalette.negative?.value ?? palette.getColor("secondary").value], surface, foreground, 3),
    axisText: foreground,
    gridLine: border,
    crosshair: muted,
    background,
    surface,
    muted,
    border,
    accent,
    selected: accent,
    selectedBackground: dark
      ? extPalette.backgroundLight.value
      : extPalette.selection?.value ?? palette.getColor("primary").value,
    highContrast: false,
    dark,
  };
}

/** Apply the current Power BI palette before any overlay or chart is rendered. */
export function applyThemeColors(element: HTMLElement, palette: IColorPalette): ThemeColors {
  const theme = resolveThemeColors(palette);
  element.classList.toggle("fobi-high-contrast", theme.highContrast);
  element.classList.toggle("fobi-dark-theme", theme.dark);
  element.style.setProperty("--fobi-surface", theme.surface);
  element.style.setProperty("--fobi-text", theme.axisText);
  element.style.setProperty("--fobi-muted", theme.muted);
  element.style.setProperty("--fobi-border", theme.border);
  element.style.setProperty("--fobi-grid", theme.gridLine);
  element.style.setProperty("--fobi-accent", theme.accent);
  element.style.setProperty("--fobi-selected", theme.selected);
  element.style.setProperty("--fobi-selected-bg", theme.selectedBackground);
  element.style.setProperty("--fobi-primary", theme.primaryLine);
  element.style.setProperty("--fobi-secondary", theme.secondaryLine);
  return theme;
}

export function computeBarWidth(
  bins: SpectrumBin[],
  index: number,
  xScale: d3.ScaleContinuousNumeric<number, number>,
  innerW: number,
): number {
  if (bins.length <= 1) return Math.min(24, innerW * 0.4);
  const currX = xScale(bins[index].period);
  const leftGap =
    index > 0
      ? currX - xScale(bins[index - 1].period)
      : xScale(bins[index + 1].period) - currX;
  const rightGap =
    index < bins.length - 1
      ? xScale(bins[index + 1].period) - currX
      : leftGap;
  const dist = Math.max(2, Math.min(leftGap, rightGap));
  return Math.max(2, Math.min(28, dist * 0.8));
}

export function buildTooltipItems(
  bin: SpectrumBin,
  isNormalized: boolean,
  secBin?: SpectrumBin,
  secondaryName?: string,
  unit = "days",
  family?: { id: number; color: string },
): VisualTooltipDataItem[] {
  const fmtPower = (p: number) =>
    isNormalized ? `${p.toFixed(1)}%` : p.toPrecision(4);

  const items: VisualTooltipDataItem[] = [];
  if (family) {
    items.push({ displayName: "Family", value: `#${family.id + 1}`, color: family.color });
  }
  items.push(
    {
      displayName: "Period",
      value: `${d3.format(".5~g")(bin.period)} ${unit}`,
    },
    {
      displayName: "Frequency",
      value: `${d3.format(".5~g")(bin.frequency)} cycles/${singularTimeUnit(unit)}`,
    },
    { displayName: isNormalized ? "Power" : "PSD", value: fmtPower(bin.power) },
  );

  if (secBin && secondaryName) {
    items.push({
      displayName: isNormalized ? "Comparison power" : "Comparison PSD",
      value: fmtPower(secBin.power),
    });
  }

  if (bin.isPeak) {
    items.push({ displayName: "Peak", value: describePeak(bin, unit) });
  }

  return items;
}

/** Derive axis tick counts from measured plot pixels so short/narrow canvases stay readable. */
export function axisTickCounts(innerW: number, innerH: number, useLogX = false): { x: number; y: number } {
  return {
    x: Math.max(2, Math.min(10, Math.floor(innerW / (useLogX ? 85 : 65)))),
    y: Math.max(2, Math.min(5, Math.floor(innerH / 35))),
  };
}

function truncateLegendLabel(name: string, maxPixels: number): string {
  if (name.length * 6.5 <= maxPixels) return name;
  return `${name.slice(0, Math.max(1, Math.floor((maxPixels - 13) / 6.5)))}…`;
}

export function renderAxesAndLegend(
  g: d3.Selection<SVGGElement, unknown, null, undefined>,
  xScale: d3.ScaleContinuousNumeric<number, number>,
  yScale: PowerScale,
  yScaleRight: PowerScale,
  innerW: number,
  innerH: number,
  xMin: number,
  xMax: number,
  useLogX: boolean,
  isNormalized: boolean,
  primaryName: string,
  secondaryName: string,
  theme: ThemeColors,
  powerMode: PowerMode = "linear",
  unit = "days",
  reference = 1,
  rightReference = 1,
  leftMargin = 56,
  rightMargin = 20,
): void {
  const { x: xTickCount, y: yTickCount } = axisTickCounts(innerW, innerH, useLogX);
  const xAxis = d3.axisBottom(xScale);
  if (useLogX) {
    const candidates = d3.ticks(Math.log10(xMin), Math.log10(xMax), xTickCount)
      .map((exponent) => Math.pow(10, exponent));
    xAxis
      .tickValues(candidates)
      .tickFormat(d3.format(".3~g"));
  } else {
    xAxis.ticks(xTickCount).tickFormat(d3.format(".3~g"));
  }

  const yTickFmt = isNormalized
    ? (d: d3.NumberValue) => `${d3.format(".3~g")(Number(d))}%`
    : d3.format(".2~s");

  g.append("g")
    .classed("fobi-axis", true)
    .attr("transform", `translate(0,${innerH})`)
    .call(xAxis);
  const yTicks = (scale: PowerScale) =>
    d3.range(yTickCount + 1).map((i) => scale.invert(scale.range()[0] + (scale.range()[1] - scale.range()[0]) * i / yTickCount));
  const leftAxis = d3.axisLeft(yScale).ticks(yTickCount).tickFormat(powerMode === "log"
    ? (d) => formatDecibels(Number(d), reference) : yTickFmt);
  if (powerMode === "sqrt") leftAxis.tickValues(yTicks(yScale));
  if (powerMode === "log") leftAxis.tickValues(decibelTicks(reference));
  g.append("g").classed("fobi-axis", true).call(leftAxis);

  const leftTitleOffset = Math.max(12, Math.min(42, leftMargin - 4));
  g.append("text")
    .classed("fobi-axis-title", true)
    .attr("x", innerW / 2)
    .attr("y", innerH + 36)
    .attr("text-anchor", "middle")
    .style("fill", theme.axisText)
    .text(`Cycle Period (${unit}${useLogX ? ", log scale" : ""})`);

  const leftLabel = isNormalized
    ? secondaryName
      ? `${primaryName} Relative Power`
      : "Relative Power"
    : secondaryName
      ? `${primaryName} PSD`
      : "PSD";

  const scaleLabel = powerMode === "log" ? "dB re view max" : powerMode === "sqrt" ? "sqrt scale" : "";
  const leftAxisLabel = scaleLabel
    ? `${leftLabel} (${scaleLabel}${isNormalized ? ", %" : ""})`
    : `${leftLabel}${isNormalized ? " (%)" : ""}`;
  g.append("text")
    .classed("fobi-axis-title", true)
    .attr("transform", "rotate(-90)")
    .attr("x", -innerH / 2)
    .attr("y", -leftTitleOffset)
    .attr("text-anchor", "middle")
    .style("fill", theme.axisText)
    .text(leftAxisLabel);

  if (secondaryName) {
    const rightAxis = d3.axisRight(yScaleRight).ticks(yTickCount).tickFormat(powerMode === "log"
      ? (d) => formatDecibels(Number(d), rightReference) : yTickFmt);
    if (powerMode === "sqrt") rightAxis.tickValues(yTicks(yScaleRight));
    if (powerMode === "log") rightAxis.tickValues(decibelTicks(rightReference));
    g.append("g").classed("fobi-axis", true)
      .attr("transform", `translate(${innerW},0)`).call(rightAxis);

    const rightTitleOffset = Math.max(12, Math.min(42, rightMargin - 4));
    g.append("text")
      .classed("fobi-axis-title", true)
      .attr("transform", "rotate(90)")
      .attr("x", innerH / 2)
      .attr("y", -innerW - rightTitleOffset)
      .attr("text-anchor", "middle")
      .style("fill", theme.secondaryLine)
      .text(`${isNormalized ? `${secondaryName} Relative Power` : `${secondaryName} PSD`}${scaleLabel ? ` (${scaleLabel}${isNormalized ? ", %" : ""})` : isNormalized ? " (%)" : ""}`);

    const legend = g.append("g").attr("transform", "translate(0, -14)");
    legend
      .append("line")
      .attr("x1", 0)
      .attr("x2", 16)
      .attr("y1", 0)
      .attr("y2", 0)
      .attr("stroke", theme.primaryLine)
      .attr("stroke-width", 2);
    const primaryLabel = truncateLegendLabel(primaryName, Math.max(24, innerW * 0.45));
    legend
      .append("text")
      .attr("x", 20)
      .attr("y", 4)
      .style("font-size", "11px")
      .style("fill", theme.axisText)
      .text(primaryLabel).append("title").text(primaryName);

    const offset = Math.min(Math.max(0, innerW - 40), primaryLabel.length * 6.5 + 36);
    legend
      .append("line")
      .attr("x1", offset)
      .attr("x2", offset + 16)
      .attr("y1", 0)
      .attr("y2", 0)
      .attr("stroke", theme.secondaryLine)
      .attr("stroke-width", 2)
      .attr("stroke-dasharray", "4,2");
    const secondaryLabel = truncateLegendLabel(secondaryName, Math.max(20, innerW - offset - 20));
    legend
      .append("text")
      .attr("x", offset + 20)
      .attr("y", 4)
      .style("font-size", "11px")
      .style("fill", theme.secondaryLine)
      .text(secondaryLabel).append("title").text(secondaryName);
  }
}
