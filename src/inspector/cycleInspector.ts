import * as d3 from "d3";
import type { ContextMenuHandler, ContextMenuSelectionId } from "../ui/contextMenu";
import type { SpectrumBin } from "../analysis/fourier";
import { fitCycles, selectedWave, CycleFit } from "../analysis/cycleFit";
import { refineFamily } from "../analysis/frequencyRefinement";
import { foldCycle, profileLift, profileMean } from "../analysis/cycleProfile";
import { calendarCandidate, timeDate, weeklyPeakLabel, TimeRange } from "./inspectorTime";
import { renderTimePlot, RESIDUAL_SERIES_COLOR, TimePlotHandle } from "./inspectorTimePlot";
import { DragMode, ZoomHistory } from "../spectrum/zoomHistory";
import type { TimeModel } from "../analysis/timeModel";
import type { PreparationPolicy } from "../analysis/preparation";
import { combinedFamilies, defaultCombinedSelection, familyWaves, fitFrequency, MAX_COMPONENTS, peakKey } from "../analysis/combinedCycles";
import { deviationRange, largestDeviations } from "../analysis/residualDiagnostics";
import { cycleVarianceShares, MAX_RESIDUAL_LEVELS } from "../analysis/residualLevels";
import { RemovedCycle, removedCycleLabel, repeatsRemovedCycle } from "../analysis/residualHistory";
import { singularTimeUnit, timeQuantity } from "../analysis/timeLabels";
import { removeD3Listeners } from "../ui/domLifecycle";

type View = "profile" | "time" | "residual";
/** What the inspector analyses: the opened family, or the user's set of components. */
type Scope = "family" | "set";
export interface InspectorData {
  values: number[]; // transformed, before detrending
  filledSlots?: boolean[]; // synthetic positions in the original prepared signal
  bins: SpectrumBin[];
  /** Source-row identities for the original time view; derived views leave this empty. */
  selectionIds?: (ContextMenuSelectionId | null)[];
  time: TimeModel;
  basis: string;
  logTransform: boolean;
  policy: PreparationPolicy;
  level?: number;
  originalVariation?: number;
  segmentLength?: number;
  calendarSuggestions?: boolean;
  showZoomSlider?: boolean;
  isolated?: boolean;
  removedCycles?: RemovedCycle[];
}

export interface InspectorDragModeAccess {
  getDragMode: () => DragMode;
  setDragMode: (mode: DragMode) => void;
}
/** Residual analysis subtracts the selected waves; wave isolation keeps only them. */
export type AnalysisMode = "residual" | "isolated";

export class CycleInspector {
  private panel: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private data: InspectorData | null = null;
  private key = "";
  private id: number | null = null;
  private view: View = "profile";
  private scope: Scope = "family";
  private editorOpen = false;
  private locks = new Map<number, number>();
  // The selection and calendar locks survive reopening and reset when the data changes.
  private selectedPeaks = new Set<string>();
  private hasSelection = false;
  private showWaves = false;
  private showOriginal = false;
  private selectedDeviation: number | null = null;
  private selectionMessage = "";
  private get lockedDays(): number | null { return this.id === null ? null : this.locks.get(this.id) ?? null; }
  private set lockedDays(days: number | null) {
    if (this.id === null) return;
    if (days === null) this.locks.delete(this.id); else this.locks.set(this.id, days);
  }
  private timeRange: TimeRange | null | undefined;
  private timeZoomHistory = new ZoomHistory();
  private timePlotHandle: TimePlotHandle | null = null;
  private showTrend = false;
  private showBand = false;
  // Unlocked fits refine by default so residual re-analysis removes off-bin cycles cleanly.
  private refine = true;
  private cache = new Map<string, CycleFit>();
  private analyze: (values: number[], mode: AnalysisMode, label: string, frequencies: number[], cycles: RemovedCycle[]) => string | null;
  private dragModeAccess: InspectorDragModeAccess;
  private onContextMenu: ContextMenuHandler | null;
  private opener: HTMLElement | null = null;
  private disposed = false;

  constructor(
    root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    analyze: (values: number[], mode: AnalysisMode, label: string, frequencies: number[], cycles: RemovedCycle[]) => string | null,
    dragModeAccess: InspectorDragModeAccess = { getDragMode: () => "zoom", setDragMode: () => {} },
    onContextMenu?: ContextMenuHandler,
  ) {
    this.analyze = analyze;
    this.dragModeAccess = dragModeAccess;
    this.onContextMenu = onContextMenu ?? null;
    this.panel = root.append("div").classed("fobi-inspector", true).attr("role", "region")
      .attr("aria-label", "Cycle inspector").style("display", "none");
  }

  /** Dispose the active time plot and prevent the detached panel from rendering again. */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.timePlotHandle?.dispose();
    this.timePlotHandle = null;
    removeD3Listeners(this.panel);
    this.panel.style("display", "none");
    this.panel.node()?.parentElement?.classList.remove("fobi-inspecting");
    this.opener = null;
  }

  configure(data: InspectorData): boolean {
    if (this.disposed) return false;
    const key = JSON.stringify([data.values, data.filledSlots, data.bins.map((b) => [b.frequency, b.power, b.harmonicGroup]),
      data.time, data.basis, data.policy, data.level, data.originalVariation, data.segmentLength,
      data.calendarSuggestions, data.isolated, data.removedCycles]);
    const changed = key !== this.key;
    if (changed) {
      this.key = key;
      this.resetChoices();
      this.close(false);
    }
    this.data = data;
    return changed;
  }

  clear(): void {
    if (this.disposed) return;
    this.data = null;
    this.key = "";
    this.resetChoices();
    this.close(false);
  }

  private resetChoices(): void {
    this.cache.clear();
    this.locks.clear();
    this.selectedPeaks.clear();
    this.hasSelection = false;
    this.timeZoomHistory.clear();
    this.timePlotHandle?.dispose();
    this.timePlotHandle = null;
  }

  /** Open on one family, or on the component set when no family is given. */
  open(id: number | null): void {
    if (this.disposed) return;
    const strongest = this.data ? combinedFamilies(this.data.bins, this.data.time)[0]?.id : undefined;
    // The family side of the scope switch still needs a family, so default to the strongest.
    const familyId = id ?? strongest;
    if (familyId === undefined || !this.data?.bins.some((b) => b.isPeak && b.harmonicGroup === familyId)) return;
    if (this.panel.style("display") === "none") this.opener = document.activeElement as HTMLElement | null;
    this.id = familyId;
    this.view = id === null ? "time" : "profile";
    this.scope = id === null ? "set" : "family";
    this.editorOpen = false;
    if (!this.hasSelection) {
      this.selectedPeaks = defaultCombinedSelection(combinedFamilies(this.data.bins, this.data.time), this.data.time);
      this.hasSelection = true;
    }
    this.showWaves = false;
    this.showOriginal = false;
    this.selectedDeviation = null;
    this.selectionMessage = "";
    this.timeRange = undefined;
    this.timeZoomHistory.clear();
    this.showTrend = false;
    this.showBand = false;
    this.refine = true;
    this.panel.node()?.parentElement?.classList.add("fobi-inspecting");
    this.panel.style("display", "block");
    this.render();
    this.panel.select<HTMLButtonElement>(".fobi-inspector-close").node()?.focus();
  }

  close(restoreFocus = true): void {
    if (this.disposed) return;
    this.timePlotHandle?.dispose();
    this.timePlotHandle = null;
    removeD3Listeners(this.panel);
    this.panel.style("display", "none");
    this.panel.node()?.parentElement?.classList.remove("fobi-inspecting");
    if (restoreFocus && this.opener?.isConnected) this.opener.focus();
    this.opener = null;
  }

  private peaks(kind: "family" | "combined"): SpectrumBin[] {
    const peaks = this.data?.bins.filter((b) => b.isPeak && b.harmonicGroup >= 0) ?? [];
    return kind === "family" ? peaks.filter((b) => b.harmonicGroup === this.id)
      : peaks.filter((p) => this.selectedPeaks.has(peakKey(p))).sort((a, b) => a.harmonicGroup - b.harmonicGroup ||
        (a.harmonicOrder ?? 99) - (b.harmonicOrder ?? 99));
  }

  /** Resolve fit frequencies for a component-set selection: each unlocked family group
   * refines a shared fundamental (with harmonics scaled by order), while calendar-locked
   * families keep their fixed-day harmonics and fall back to detected bins if refinement
   * cannot improve the fit. Refined frequencies prevent residual re-analysis from leaving
   * off-bin cycle energy behind. */
  private combinedFrequencies(peaks: SpectrumBin[]): number[] {
    const byFamily = new Map<number, SpectrumBin[]>();
    for (const peak of peaks) {
      const list = byFamily.get(peak.harmonicGroup) ?? [];
      list.push(peak);
      byFamily.set(peak.harmonicGroup, list);
    }
    const refined = new Map<string, number>();
    for (const [familyId, familyPeaks] of byFamily) {
      const locked = this.locks.get(familyId);
      if (locked || !this.data?.segmentLength) {
        for (const peak of familyPeaks) refined.set(peakKey(peak), fitFrequency(peak, locked, this.data!.time));
        continue;
      }
      const result = refineFamily(this.data.values, this.data.time.interval, familyPeaks, this.data.segmentLength);
      if (result.ok) familyPeaks.forEach((peak, i) => refined.set(peakKey(peak), result.components[i]?.frequency ?? fitFrequency(peak, undefined, this.data!.time)));
      else for (const peak of familyPeaks) refined.set(peakKey(peak), fitFrequency(peak, undefined, this.data!.time));
    }
    return peaks.map((peak) => refined.get(peakKey(peak)) ?? fitFrequency(peak, this.locks.get(peak.harmonicGroup), this.data!.time));
  }

  /** Joint fit for the current scope, cached by scope, frequency set and family refinement mode.
   * Combined selections refine unlocked families via combinedFrequencies; family fits refine when
   * this.refine is enabled and neither explicit nor current scope is calendar-locked. */
  private fit(kind: "family" | "combined", lockedDays: number | null = this.lockedDays): CycleFit {
    const peaks = this.peaks(kind);
    const frequencies = kind === "combined"
      ? this.combinedFrequencies(peaks)
      : peaks.map((p) => fitFrequency(p, lockedDays ?? undefined, this.data!.time));
    const refine = kind === "family" && this.refine && this.lockedDays === null && lockedDays === null;
    const key = `${kind}:${this.id}:${refine}:${frequencies.join(",")}`;
    const existing = this.cache.get(key);
    if (existing) return existing;
    const result = refine && this.data!.segmentLength
      ? refineFamily(this.data!.values, this.data!.time.interval, peaks, this.data!.segmentLength)
      : fitCycles(this.data!.values, this.data!.time.interval, frequencies);
    if (this.cache.size >= 3) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, result);
    return result;
  }

  private render(): void {
    if (this.disposed || !this.data) return;
    const data = this.data;
    const highContrast = Boolean(this.panel.node()?.closest(".fobi-high-contrast"));
    const family = this.peaks("family");
    this.timePlotHandle?.dispose();
    this.timePlotHandle = null;
    removeD3Listeners(this.panel);
    this.panel.selectAll("*").remove();
    const sticky = this.panel.append("div").classed("fobi-inspector-sticky", true);
    const header = sticky.append("div").classed("fobi-inspector-header", true);
    const title = header.append("div").classed("fobi-inspector-title", true);
    title.append("button").attr("type", "button").classed("fobi-inspector-close", true)
      .attr("aria-label", "Back to spectrum").text("← Spectrum").on("click", () => this.close());
    title.append("strong").text("Cycle inspector");
    title.append("span").classed("fobi-inspector-level", true)
      .text(data.isolated ? "Isolated waves" : data.level ? `Residual ${data.level}` : "Original");
    this.panel.on("keydown", (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); this.close(); } });

    const navRow = sticky.append("div").classed("fobi-inspector-nav", true);
    const scopes = navRow.append("div").classed("fobi-inspector-scope", true)
      .attr("role", "group").attr("aria-label", "Analyse");
    // Keep grouped labels stable so changing selection counts does not shift neighboring buttons.
    for (const [scope, name, title] of [
      ["family", `Family #${(this.id ?? 0) + 1}`, undefined],
      ["set", "Component set", `Component set (${this.selectedPeaks.size} selected)`],
    ] as [Scope, string, string | undefined][]) {
      scopes.append("button").attr("type", "button").attr("data-scope", scope)
        .attr("title", title).attr("aria-pressed", String(this.scope === scope)).text(name).on("click", () => {
          this.scope = scope;
          // A set has no single period to fold on.
          if (scope === "set" && this.view === "profile") this.view = "time";
          this.selectedDeviation = null;
          this.render();
          this.panel.select<HTMLButtonElement>(`[data-scope="${scope}"]`).node()?.focus();
        });
    }
    const tabs = navRow.append("div").classed("fobi-inspector-tabs", true)
      .attr("role", "group").attr("aria-label", "View");
    const views: [View, string][] = [["profile", "Cycle profile"], ["time", "Time view"], ["residual", "Residual"]];
    for (const [view, name] of views.filter(([v]) => v !== "profile" || this.scope === "family")) {
      tabs.append("button").attr("type", "button").attr("data-tab", view)
        .attr("aria-pressed", String(this.view === view))
        .text(name).on("click", () => {
          this.view = view;
          if (view !== "residual") this.selectedDeviation = null;
          this.render(); this.panel.node()!.scrollTop = 0; this.focusTab(name);
        });
    }

    const body = this.panel.append("div").classed("fobi-inspector-body", true);
    const layout = body.append("div").classed("fobi-inspector-layout", true);
    const mainCol = layout.append("div").classed("fobi-inspector-main", true);
    const sideCol = layout.append("div").classed("fobi-inspector-side", true);

    const kind = this.scope === "set" ? "combined" : "family";
    const fit = this.fit(kind);
    const summary = sideCol.append("section").classed("fobi-inspector-summary", true);
    if (fit.ok) {
      summary.append("div").classed("fobi-inspector-summary-head", true)
        .append("strong").text(`${kind === "combined" ? "Component set" : `Family #${(this.id ?? 0) + 1}`} · ${fit.count} usable samples`);
      const metrics = summary.append("div").classed("fobi-inspector-metrics", true);
      const metric = (label: string, value: string, note?: string) => {
        const item = metrics.append("div").classed("fobi-inspector-metric", true);
        item.append("div").classed("fobi-inspector-metric-label", true).text(label);
        item.append("div").classed("fobi-inspector-metric-value", true).text(value);
        if (note) item.append("div").classed("fobi-inspector-metric-note", true).text(note);
      };
      metric("Fit R²", fit.rSquared === null ? "n/a" : fit.rSquared.toFixed(3), "in-sample");
      metric("RMSE", d3.format(".4~g")(fit.rmse), `per ${singularTimeUnit(data.time.label)} basis`);
      metric("Trend", d3.format(".4~g")(fit.slope), `per ${singularTimeUnit(data.time.label)}`);
      metric("After trend", fit.cycleRSquared === null ? "n/a" : `${(100 * fit.cycleRSquared).toFixed(1)}%`, "variance explained");
      if (data.level) {
        const shares = cycleVarianceShares(data.values, fit, data.originalVariation ?? 0);
        const percent = (v: number | null) => v === null ? "n/a" : d3.format(".2%")(v);
        summary.append("div").classed("fobi-inspector-note", true)
          .text(`Cycle improvement: ${percent(shares.current)} of current variance · ${percent(shares.original)} of original.`);
      }
      if (this.view === "residual") {
        if ((data.level ?? 0) < MAX_RESIDUAL_LEVELS)
          summary.append("button").classed("fobi-inspector-secondary-action", true).attr("type", "button")
            .text("Re-run spectrum on residual →")
            .on("click", () => this.runAnalysis(fit, "residual", summary.node()!));
        summary.append("button").classed("fobi-inspector-secondary-action", true).attr("type", "button")
          .attr("title", "Show a spectrum of only the selected fitted oscillations, without level or trend")
          .text("Isolate selected waves →")
          .on("click", () => this.runAnalysis(fit, "isolated", summary.node()!));
      }
    }
    const fitDetails = summary.append("details");
    fitDetails.append("summary").text("Fit details");
    fitDetails.append("p").text(`Basis: ${data.basis}, before detrending. Time: ${data.time.clock}, ${timeQuantity(data.time.interval, data.time.label)} per step. Origin: ${data.time.origin ?? "first grid position"}. Gaps: ${data.policy.gaps}. Repeats: ${data.policy.duplicates}.`);
    fitDetails.append("p").text("Family assignments are estimates. Fits do not establish causation. Phase uses A cos(2πft + φ) from the origin.");
    fitDetails.append("p").text("The inspector jointly fits a linear trend and sine/cosine terms to prepared, optionally log-transformed values before detrending. The model is y(t) = b + mt + Σ[a cos(2πft) + c sin(2πft)]. Amplitude is √(a² + c²) and phase is atan2(−c, a). Fit R² includes trend. Cycle improvement compares squared error with a linear trend alone. RMSE is the square root of mean squared error.");
    fitDetails.append("p").text("Residual analysis removes fitted oscillations and repeats detrending and Welch estimation. Unlocked fits refine frequencies near the detected PSD peaks by default (family refinement can be toggled off; fixed-day locks override refinement), since subtracting only exact PSD bins can leave off-bin cycles in the residual. It records the frequencies subtracted, including fixed-day locks. New residual families receive fresh suggestions. Business sessions and indexed signals keep their own time interpretation.");
    fitDetails.append("p").text("Wave isolation instead reconstructs only the fitted oscillations, without the shared level or trend, and recomputes their spectrum. It is a reversible display and CSV view, not a transformation of the Power BI data model.");
    if (data.removedCycles?.length) {
      const history = fitDetails.append("ul").attr("aria-label", "Previously subtracted frequencies");
      for (const cycle of data.removedCycles) history.append("li").text(removedCycleLabel(cycle));
    }
    if (this.view === "residual") fitDetails.append("p").text("Residuals retain the fitted level and linear trend. Deviations are observed minus the full fit, measured in multiples of in-sample RMSE. The band is descriptive and does not establish an anomaly.");
    else {
      const list = fitDetails.append("ul");
      (kind === "combined" ? this.peaks("combined") : family).forEach((p, index) => {
        const frequency = fit.ok ? fit.components[index]?.frequency : undefined;
        list.append("li").text(
          `${p.harmonicOrder ?? "?"}× · detected ${d3.format(".4~g")(p.period)} ${data.time.label}${frequency ? ` · fit ${d3.format(".5~g")(1 / frequency)} ${data.time.label}` : ""} · PSD ${d3.format(".4~g")(p.power)}`);
      });
    }
    const fundamental = family.find((peak) => peak.harmonicOrder === 1);
    if (kind === "family" && fundamental && data.segmentLength) {
      const row = summary.append("label").classed("fobi-time-controls", true);
      row.append("input").attr("type", "checkbox").attr("data-refine", "true")
        .property("checked", this.refine && this.lockedDays === null).property("disabled", this.lockedDays !== null)
        .on("change", (event: Event) => {
          this.refine = (event.target as HTMLInputElement).checked;
          this.render();
          this.panel.select<HTMLInputElement>("[data-refine]").node()?.focus();
        });
      row.append("span").text("Refine shared family frequency");
      if (this.refine && this.lockedDays === null && fit.ok) {
        const index = family.indexOf(fundamental);
        const frequency = fit.components[index]?.frequency;
        if (frequency) summary.append("p").text(
          `Detected period ${d3.format(".6~g")(fundamental.period)} · fitted period ${d3.format(".6~g")(1 / frequency)} ${data.time.label}. PSD remains at the detected bins.`);
      }
    }
    const candidate = fundamental && data.calendarSuggestions !== false ? calendarCandidate(fundamental.period, data.time) : null;
    if (kind === "family" && candidate) {
      const controls = summary.append("div").classed("fobi-time-controls", true);
      const alreadyRemoved = repeatsRemovedCycle(
        family.map((peak) => fitFrequency(peak, candidate, data.time)), data.removedCycles ?? [], data.time.interval);
      controls.append("button").attr("type", "button").attr("aria-pressed", String(this.lockedDays === candidate))
        .property("disabled", alreadyRemoved && this.lockedDays !== candidate)
        .text(`Lock fit to ${candidate} days`).on("click", () => {
          this.lockedDays = this.lockedDays === candidate ? null : candidate;
          this.render();
          this.panel.select<HTMLButtonElement>(".fobi-inspector-summary .fobi-time-controls button").node()?.focus();
        });
      controls.append("span").text(alreadyRemoved ? "This fixed-day frequency was already subtracted." : this.lockedDays ? "Fixed-day fit · detected spectrum unchanged"
        : "Nearby fixed-day period · optional refit");
    }
    if (fit.ok === false) {
      mainCol.append("p").attr("role", "status").text(fit.message);
      if (this.scope === "set") {
        // Keep the editor and section layout visible so the panel doesn't jump while recovering from an empty/invalid selection.
        if (this.selectedPeaks.size === 0) this.editorOpen = true;
        mainCol.append("div").classed("fobi-inspector-emptyplot", true)
          .text("Select at least one component to show the plot.");
        sideCol.append("p").classed("fobi-inspector-note", true).text("Joint fit of the selected components, up to 12 peaks.");
        this.renderCombinedEditor(sideCol, fit);
        if (this.view === "residual") {
          const section = sideCol.append("section").classed("fobi-residual-details", true);
          section.append("strong").text("Largest deviations");
          section.append("p").text("Select at least one component to calculate residual deviations.");
        } else {
          sideCol.append("p").classed("fobi-inspector-note", true).text("Select at least one component to show component details.");
        }
      }
      return;
    }
    if (kind === "family" && this.lockedDays) {
      const detectedFit = this.fit("family", null);
      if (detectedFit.ok && detectedFit.rSquared !== null && fit.rSquared !== null)
        summary.append("div").text(`Fit comparison · FFT-bin R² ${detectedFit.rSquared.toFixed(3)} · fixed-day R² ${fit.rSquared.toFixed(3)} (in-sample).`);
    }
    if (kind === "family" && this.lockedDays === 7 && fundamental) {
      const index = family.indexOf(fundamental);
      const day = weeklyPeakLabel(fit.components[index]?.phase ?? null, data.time.origin);
      if (day) summary.append("div").text(`Fitted weekly fundamental peaks around ${day} (estimated).`);
    }
    if (this.view === "profile") {
      const index = family.findIndex((peak) => peak.harmonicOrder === 1);
      const frequency = fit.components[index >= 0 ? index : 0]?.frequency;
      if (frequency) this.drawProfile(mainCol, fit, frequency);
    } else {
      const residual = this.view === "residual";
      const legend = mainCol.append("div").classed("fobi-inspector-legend fobi-inspector-legend-row", true);
      const legendText = legend.append("span").classed("fobi-inspector-legend-text", true);
      if (highContrast) {
        legendText.text(residual ? "Solid: residual · Dashed: trend · Dotted: ±2 RMSE"
          : "Foreground: prepared · Selected: fitted curve");
      } else {
        // Swatches sample the rendered series instead of naming theme-dependent hues.
        const swatch = (color: string, label: string) => {
          const item = legendText.append("span").classed("fobi-legend-swatch-item", true);
          item.append("span").classed("fobi-legend-swatch", true).style("background", color);
          item.append("span").text(label);
        };
        swatch("var(--fobi-muted, #64748b)", residual ? "Original" : "Prepared");
        swatch(RESIDUAL_SERIES_COLOR, residual ? "Residual" : "Fitted");
        if (residual) legendText.append("span").text(" · Dashed: trend · Shading: ±2 RMSE");
      }
      if (residual) {
        const label = legend.append("label").classed("fobi-inline-toggle", true);
        label.append("input").attr("type", "checkbox").attr("data-residual-original", "true")
          .property("checked", this.showOriginal).on("change", (event: Event) => {
            this.showOriginal = (event.target as HTMLInputElement).checked;
            const scroll = this.panel.node()?.scrollTop ?? 0;
            this.render();
            this.panel.select<HTMLInputElement>("[data-residual-original]").node()?.focus({ preventScroll: true });
            this.panel.node()!.scrollTop = scroll;
          });
        label.append("span").text("Original signal");
      }
      if (!residual) {
        const controls = mainCol.append("div").classed("fobi-time-controls", true);
        for (const [label, key] of [["Show linear trend", "showTrend"], ["Show ±2 RMSE band", "showBand"]] as const) {
          const row = controls.append("label");
          row.append("input").attr("type", "checkbox").attr("data-toggle", key).property("checked", this[key])
            .on("change", (event: Event) => {
              this[key] = (event.target as HTMLInputElement).checked;
              this.render();
              this.panel.select<HTMLInputElement>(`[data-toggle="${key}"]`).node()?.focus();
            });
          row.append("span").text(label);
        }
        if (this.showBand) controls.append("span").text("Descriptive in-sample band");
      }
      const period = Math.max(...fit.components.map((c) => 1 / c.frequency));
      this.timePlotHandle = renderTimePlot(mainCol, [data.values, residual ? fit.residual : fit.fitted], {
        time: data.time, defaultSpan: 10 * period, trend: !residual && this.showTrend ? fit : null,
        bandRmse: !residual && this.showBand ? fit.rmse : null, comparisonLabel: residual ? "Residual" : "Fit",
        yAxisLabel: data.logTransform ? "log1p(value)" : "Prepared value",
        showZoomSlider: data.showZoomSlider,
        selectionIds: data.selectionIds,
        onContextMenu: this.onContextMenu ?? undefined,
        history: this.timeZoomHistory,
        getDragMode: () => this.dragModeAccess.getDragMode(),
        setDragMode: (mode) => this.dragModeAccess.setDragMode(mode),
        waves: kind === "combined" && this.showWaves && !residual
          ? familyWaves(fit.components, this.peaks("combined"), data.time.interval, data.values.length) : [],
        residual: residual ? { reference: fit, rmse: fit.rmse, showOriginal: this.showOriginal,
          selectedIndex: this.selectedDeviation } : undefined,
      }, this.timeRange, (range) => { this.timeRange = range; });
    }
    if (this.scope === "set") {
      sideCol.append("p").classed("fobi-inspector-note", true).text("Joint fit of the selected components, up to 12 peaks.");
      this.renderCombinedEditor(sideCol, fit);
    }
    if (this.view === "residual") {
      this.renderResidualDetails(sideCol, fit);
      return;
    }
    const tableWrap = sideCol.append("div").classed("fobi-inspector-table-scroll", true);
    const table = tableWrap.append("table").classed("fobi-inspector-table", true);
    const head = table.append("thead").append("tr");
    const unit = ({ days: "d", hours: "h", minutes: "min", seconds: "s", weeks: "wk", samples: "samples" } as Record<string, string>)[data.time.label.toLowerCase()]
      ?? data.time.label;
    for (const [index, name] of ["Period (" + unit + ")", "Freq. (1/" + unit + ")", "Role", "PSD", "Amplitude", "Phase (°)"].entries()) {
      const cell = head.append("th").text(name);
      if ([0, 1, 3, 4, 5].includes(index)) cell.classed("fobi-inspector-numeric-header", true);
    }
    const peaks = this.peaks(kind);
    const bodyRows = table.append("tbody");
    fit.components.forEach((c, i) => {
      const p = peaks[i];
      const row = bodyRows.append("tr");
      const role = p.harmonicOrder ? `${p.harmonicOrder}× · family ${p.harmonicGroup + 1}` : "Candidate";
      const values = [d3.format(".4~g")(1 / c.frequency), d3.format(".4~g")(c.frequency), role, d3.format(".4~g")(p.power),
        d3.format(".4~g")(c.amplitude), c.phase === null ? "Unavailable" : d3.format(".3~g")(c.phase * 180 / Math.PI)];
      values.forEach((value, index) => {
        row.append("td").classed("fobi-inspector-numeric", [0, 1, 3, 4, 5].includes(index)).text(value);
      });
    });
    if (kind === "family" && this.lockedDays) sideCol.append("p")
      .text("Period and frequency show the locked fit. PSD remains the power at the detected FFT bin.");
  }

  /** Provenance for the fit's actual component frequencies (refined or fixed-day locks,
   * not necessarily detected FFT bins), shared by residual subtraction and wave isolation. */
  private fitCyclesHistory(fit: Extract<CycleFit, { ok: true }>, kind: "family" | "combined"): RemovedCycle[] {
    const data = this.data!;
    const peaks = this.peaks(kind);
    return fit.components.map((component, index) => {
      const peak = peaks[index];
      const days = kind === "combined" ? this.locks.get(peak.harmonicGroup) : this.lockedDays ?? undefined;
      return {
        frequency: component.frequency,
        detectedFrequency: peak.frequency,
        basis: days ? "calendar" : Math.abs(component.frequency - peak.frequency) * data.time.interval > 1e-10
          ? "refined" : "detected",
        ...(days ? { calendarDays: days } : {}),
      };
    });
  }

  /** Hand either the residual (oscillations removed, level/trend retained) or the
   * reconstructed selected waves (oscillations only) to the visual for re-analysis. */
  private runAnalysis(fit: Extract<CycleFit, { ok: true }>, mode: AnalysisMode, reportTo: HTMLElement): void {
    if (this.disposed) return;
    const data = this.data!;
    const kind = this.scope === "set" ? "combined" : "family";
    const frequencies = fit.components.map((component) => component.frequency);
    const report = (message: string) => d3.select(reportTo).append("p").attr("role", "status").text(message);
    if (mode === "residual" && repeatsRemovedCycle(frequencies, data.removedCycles ?? [], data.time.interval)) {
      report("This fit includes a frequency already subtracted. Remove that component from the selection or return to an earlier level.");
      return;
    }
    const label = kind === "family" ? `family ${(this.id ?? 0) + 1}${this.lockedDays ? ` (${this.lockedDays} days)` : ""}` : "component set";
    const values = mode === "residual" ? fit.residual : selectedWave(fit, data.time.interval, data.values.length);
    const error = this.analyze(values, mode, label, frequencies, this.fitCyclesHistory(fit, kind));
    if (error) report(error); else this.close();
  }

  /** Show the largest full-model errors and navigate to their retained-level residuals. */
  private renderResidualDetails(host: d3.Selection<HTMLDivElement, unknown, null, undefined>, fit: Extract<CycleFit, { ok: true }>): void {
    const data = this.data!;
    const section = host.append("section").classed("fobi-residual-details", true);
    section.append("strong").text("Largest deviations");
    section.append("p").text("Ranked by absolute observed minus fitted error. Values use the prepared fit basis. Residuals retain the level and trend. Select a row to inspect it.");
    const filledCount = data.filledSlots?.filter(Boolean).length ?? 0;
    if (filledCount) section.append("p")
      .text(`${filledCount} filled slot${filledCount === 1 ? "" : "s"} excluded from this ranking. The fit and RMSE still include them.`);
    const deviations = largestDeviations(data.values, fit, 5, data.filledSlots);
    if (!deviations.length) section.append("p").text("No measurable deviations are available for this fit.");
    else {
      const table = section.append("div").classed("fobi-deviation-table-scroll", true)
        .append("table").classed("fobi-inspector-table fobi-deviation-table", true);
      const head = table.append("thead").append("tr");
      const columns: Array<[string, string]> = [
        ["Time", "Time of deviation"],
        ["Obs.", "Observed"],
        ["Exp.", "Expected"],
        ["Resid.", "Residual (level retained)"],
        ["Error", "Observed minus fitted error"],
        ["×RMSE", "Error divided by in-sample RMSE"],
      ];
      for (const [index, [label, title]] of columns.entries()) {
        const cell = head.append("th").text(label).attr("title", title);
        if (index > 0) cell.classed("fobi-inspector-numeric-header", true);
      }
      const body = table.append("tbody");
      for (const deviation of deviations) {
        const date = timeDate(deviation.index * data.time.interval, data.time);
        const timeLabel = date ? d3.utcFormat(data.time.clock === "calendar" ? "%b %d, %Y" : "%b %d, %Y %H:%M UTC")(date)
          : `${d3.format(".4~g")(deviation.index * data.time.interval)} ${data.time.label}`;
        const row = body.append("tr").classed("fobi-deviation-row", true).on("click", () => {
            this.selectedDeviation = deviation.index;
            const total = (data.values.length - 1) * data.time.interval;
            const previousRange: TimeRange = this.timeRange ? [...this.timeRange] : [0, total];
            const nextRange = deviationRange(deviation.index, data.time.interval, data.values.length);
            this.timeZoomHistory.commit(previousRange, nextRange);
            this.timeRange = nextRange;
            this.render();
            this.panel.select<SVGSVGElement>(".fobi-residual-chart").node()?.focus();
          });
        row.append("td").append("button").attr("type", "button").text(timeLabel)
          .attr("aria-label", `Inspect deviation at ${timeLabel}`);
        for (const value of [deviation.observed, deviation.expected, deviation.residual])
          row.append("td").classed("fobi-inspector-numeric", true).text(d3.format(".4~g")(value));
        row.append("td").classed("fobi-inspector-numeric", true).text(d3.format("+.4~g")(deviation.error));
        row.append("td").classed("fobi-inspector-numeric", true).text(`${d3.format("+.2f")(deviation.rmseMultiple)}×`);
      }
    }
    const help = section.append("details");
    help.append("summary").text("Reading the residual");
    help.append("p").text("Look for sharp deviations beyond the descriptive ±2 RMSE band and repeating patterns left in the signal. Investigate deviations in context. The band is not a prediction interval.");
    section.append("p").text("Re-running opens the next residual spectrum. Use Back One Level or Restore Original to return.");
    if ((data.level ?? 0) >= MAX_RESIDUAL_LEVELS) {
      section.append("p").text("The maximum of three residual levels has been reached.");
      return;
    }
  }

  /** Edit the same selection used by the combined fit and its residual. */
  private renderCombinedEditor(host: d3.Selection<HTMLDivElement, unknown, null, undefined>, fit: CycleFit): void {
    const data = this.data!;
    const families = combinedFamilies(data.bins, data.time).map((family) =>
      data.calendarSuggestions === false ? { ...family, lockDays: null } : family);
    const section = host.append("details").classed("fobi-combined-editor", true)
      .property("open", this.editorOpen);
    section.on("toggle", () => { this.editorOpen = section.property("open"); });
    section.append("summary").attr("data-editor-key", "editor")
      .text(`Choose components · ${this.selectedPeaks.size} / ${MAX_COMPONENTS}`);
    const actions = section.append("div").classed("fobi-time-controls", true);
    const refresh = (focus: string) => {
      const scrollTop = this.panel.node()?.scrollTop ?? 0;
      const tableScroll = this.panel.select<HTMLElement>(".fobi-combined-table-scroll").node()?.scrollTop ?? 0;
      this.selectedDeviation = null;
      this.render();
      const table = this.panel.select<HTMLElement>(".fobi-combined-table-scroll").node();
      if (table) table.scrollTop = tableScroll;
      this.panel.selectAll<HTMLElement, unknown>("[data-editor-key]").filter(function() { return this.dataset.editorKey === focus; }).node()?.focus({ preventScroll: true });
      if (this.panel.node()) this.panel.node()!.scrollTop = scrollTop;
    };
    const button = (label: string, key: string, action: () => void) => actions.append("button").attr("type", "button")
      .attr("data-editor-key", key).text(label).on("click", () => { action(); this.selectionMessage = ""; refresh(key); });
    button("Select strongest", "strongest", () => {
      this.selectedPeaks = new Set(families.flatMap((f) => f.peaks).sort((a, b) => b.power - a.power)
        .slice(0, MAX_COMPONENTS).map(peakKey));
    });
    button("Clear", "clear", () => this.selectedPeaks.clear());
    button("Restore defaults", "defaults", () => { this.selectedPeaks = defaultCombinedSelection(families, data.time); });
    if (this.view === "time") {
      const label = actions.append("label");
      label.append("input").attr("type", "checkbox").attr("data-editor-key", "waves").property("checked", this.showWaves)
        .on("change", (event: Event) => { this.showWaves = (event.target as HTMLInputElement).checked; refresh("waves"); });
      label.append("span").text("Show individual family waves");
    }
    const editorHelp = section.append("details").classed("fobi-inline-help", true);
    editorHelp.append("summary").text("How to use");
    editorHelp.append("p").text("Select families or individual peaks. Calendar locks refit each family at fixed-day harmonics. Fit metrics describe the delivered data; overlapping cycles can share explanatory power.");
    editorHelp.append("p").text("Peaks that align can reinforce one another. Compare Fit R² and RMSE as you add or remove peaks. Small in-sample improvements alone do not establish predictive value. Individual waves show each family's contribution without the shared trend or level.");
    if (this.selectionMessage) section.append("p").attr("role", "status").text(this.selectionMessage);
    const table = section.append("div").classed("fobi-combined-table-scroll", true)
      .append("table").classed("fobi-inspector-table", true);
    const head = table.append("thead").append("tr");
    const unit = ({ days: "d", hours: "h", minutes: "min", seconds: "s", weeks: "wk", samples: "samples" } as Record<string, string>)[data.time.label.toLowerCase()]
      ?? data.time.label;
    for (const [index, label] of ["", `Period / family (${unit})`, "PSD", "Amplitude", "Phase (°)"].entries()) {
      const cell = head.append("th").text(label);
      if (index === 0) cell.attr("aria-label", "Include component");
      if (index >= 2) cell.classed("fobi-inspector-numeric-header", true);
    }
    const body = table.append("tbody");
    const selected = this.peaks("combined");
    const checkbox = (cell: d3.Selection<HTMLTableCellElement, unknown, null, undefined>, key: string, label: string,
      checked: boolean, change: (checked: boolean) => void) => cell.append("input").attr("type", "checkbox")
      .attr("aria-label", label).attr("data-editor-key", key).property("checked", checked)
      .on("change", (event: Event) => { change((event.target as HTMLInputElement).checked); refresh(key); });
    for (const family of families) {
      const keys = family.peaks.map(peakKey);
      const count = keys.filter((key) => this.selectedPeaks.has(key)).length;
      const row = body.append("tr").classed("fobi-combined-family", true);
      const box = checkbox(row.append("td"), `family-${family.id}`, `Include family ${family.id + 1}`, count === keys.length, (checked) => {
        this.selectionMessage = "";
        if (checked && this.selectedPeaks.size + keys.length - count > MAX_COMPONENTS) {
          this.selectionMessage = "The fit is limited to 12 components. Deselect peaks first.";
          return;
        }
        for (const key of keys) if (checked) this.selectedPeaks.add(key); else this.selectedPeaks.delete(key);
      });
      box.property("indeterminate", count > 0 && count < keys.length);
      const name = row.append("td").attr("colspan", 4).text(`Family #${family.id + 1} · `);
      if (family.lockDays) {
        const locked = this.locks.get(family.id) === family.lockDays;
        const alreadyRemoved = repeatsRemovedCycle(
          family.peaks.map((peak) => fitFrequency(peak, family.lockDays!, data.time)),
          data.removedCycles ?? [], data.time.interval);
        name.append("button").attr("type", "button").classed("fobi-lock-toggle", true).attr("data-editor-key", `lock-${family.id}`)
          .property("disabled", alreadyRemoved && !locked)
          .attr("title", alreadyRemoved && !locked ? "A fixed-day component was already subtracted."
            : locked ? "Unlock the fixed-day fit for this family." : "Use the fixed-day period for this family.")
          .attr("aria-pressed", String(locked))
          .text(`${locked ? "🔒 Locked" : "🔓 Lock"} ${d3.format(".4~g")(family.lockDays)}d`)
          .on("click", () => {
            if (locked) this.locks.delete(family.id); else this.locks.set(family.id, family.lockDays!);
            refresh(`lock-${family.id}`);
          });
      }
      for (const peak of family.peaks) {
        const key = peakKey(peak), included = this.selectedPeaks.has(key);
        const row = body.append("tr");
        checkbox(row.append("td"), `peak-${key}`, `Include family ${family.id + 1}, ${peak.harmonicOrder ?? 1}×`, included, (checked) => {
          this.selectionMessage = "";
          if (checked && this.selectedPeaks.size >= MAX_COMPONENTS) this.selectionMessage = "The fit is limited to 12 components.";
          else if (checked) this.selectedPeaks.add(key); else this.selectedPeaks.delete(key);
        });
        const frequency = fitFrequency(peak, this.locks.get(family.id), data.time);
        row.append("td").text(`${peak.harmonicOrder ?? 1}× · ${d3.format(".5~g")(1 / frequency)}`);
        row.append("td").classed("fobi-inspector-numeric", true).text(d3.format(".3~g")(peak.power));
        const component = fit.ok && included ? fit.components[selected.findIndex((p) => peakKey(p) === key)] : null;
        row.append("td").classed("fobi-inspector-numeric", true).text(component ? d3.format(".4~g")(component.amplitude) : "—");
        row.append("td").classed("fobi-inspector-numeric", true).text(component?.phase != null ? d3.format(".3~g")(component.phase * 180 / Math.PI) : "—");
      }
    }
  }

  private focusTab(name: string): void {
    if (this.disposed) return;
    this.panel.selectAll<HTMLButtonElement, unknown>(".fobi-inspector-tabs button").each(function() {
      if (this.textContent === name) this.focus();
    });
  }

  private drawProfile(host: d3.Selection<HTMLDivElement, unknown, null, undefined>, fit: Extract<CycleFit, { ok: true }>, frequency: number): void {
    const data = this.data!;
    const weekly = this.lockedDays === 7 && /^\d{4}-\d{2}-\d{2}$/.test(data.time.origin ?? "");
    const bins = foldCycle(data.values, data.time.interval, frequency, fit, weekly ? 7 : 12);
    host.append("p").classed("fobi-inspector-note", true).text(`Typical cycle · ${d3.format(".4~g")(1 / frequency)} ${data.time.label}. Grouped by position within the cycle after removing the fitted slope (${data.basis}).`);
    host.append("div").classed("fobi-inspector-legend", true)
      .text("Bars: observed average · Whiskers: ±1 SD · Line: fitted average · Dashed: overall mean");
    const measuredWidth = host.node()?.clientWidth ?? this.panel.node()?.clientWidth;
    const width = measuredWidth ? Math.max(1, measuredWidth - 24) : 396;
    const height = 195;
    const left = width < 260 ? 38 : 58;
    const rightPad = width < 260 ? 4 : 8;
    const bottom = 35;
    const plotWidth = Math.max(1, width - left - rightPad);
    const svg = host.append("svg").attr("width", "100%").attr("viewBox", `0 0 ${width} ${height}`)
      .attr("role", "img").attr("aria-label", "Observed and fitted averages by position within the cycle");
    const valid = bins.filter((bin) => bin.count > 0);
    if (!valid.length) return;
    const mean = profileMean(bins)!;
    const extent = d3.extent(valid.flatMap((bin) => [bin.observed! - (bin.sd ?? 0), bin.observed! + (bin.sd ?? 0), bin.fitted!, mean])) as [number, number];
    if (extent[0] === extent[1]) { extent[0] -= 1; extent[1] += 1; }
    const x = d3.scaleLinear().domain([0, 1]).range([left, left + plotWidth]);
    const y = d3.scaleLinear().domain(extent).nice().range([height - bottom, 8]);
    const xTickCount = Math.max(2, Math.min(4, Math.floor(plotWidth / 70)));
    const yTickCount = Math.max(2, Math.min(4, Math.floor((height - bottom) / 35)));
    const axis = d3.axisBottom(x);
    if (weekly) {
      const originDay = new Date(data.time.origin + "T00:00:00Z").getUTCDay();
      const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const shownBins = plotWidth >= 180 ? bins
        : bins.filter((_, i) => i % Math.ceil(bins.length / Math.max(2, Math.floor(plotWidth / 28))) === 0);
      axis.tickValues(shownBins.map((bin) => bin.phase))
        .tickFormat((phase) => days[(originDay + Math.floor(Number(phase) * 7)) % 7]);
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
      const position = weekly ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][
        (new Date(data.time.origin + "T00:00:00Z").getUTCDay() + Math.floor(bin.phase * 7)) % 7]
        : `${d3.format(".0%")(bin.phase)} of cycle`;
      return `${position} · n=${bin.count} · Mean ${d3.format(".4~g")(bin.observed!)} · SD ${bin.sd === null ? "n/a" : d3.format(".4~g")(bin.sd)} · ${data.logTransform ? "expm1 level" : "Level"} ${Number.isFinite(level) ? d3.format(".4~g")(level) : "n/a"} · Lift ${lift === null ? "n/a" : d3.format("+.1f")(lift) + "%"}`;
    };

    const baseline = y(extent[0]);
    const barWidth = plotWidth / bins.length;
    const barFill = "var(--fobi-muted, #64748b)";
    const isDisposed = () => this.disposed;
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
    const whiskers = svg.append("g").attr("stroke", "var(--fobi-muted, #475569)").attr("stroke-width", 1).attr("pointer-events", "none");
    for (const bin of valid) if (bin.sd !== null) {
      const px = x(bin.phase), top = y(bin.observed! + bin.sd), foot = y(bin.observed! - bin.sd);
      whiskers.append("path").attr("d", `M${px},${top}V${foot}M${px - 3},${top}h6M${px - 3},${foot}h6`);
    }
    svg.append("line").attr("x1", x(0)).attr("x2", x(1)).attr("y1", y(mean)).attr("y2", y(mean))
      .attr("stroke", "var(--fobi-muted, #64748b)").attr("stroke-dasharray", "4,3").attr("pointer-events", "none");
    const line = d3.line<typeof bins[number]>()
      .x((bin) => x(bin.phase)).y((bin) => y(bin.fitted!));
    svg.append("path").datum(valid).attr("d", line).attr("fill", "none").attr("stroke", "var(--fobi-accent, #2563eb)").attr("stroke-width", 2).attr("pointer-events", "none");
    svg.selectAll("circle").data(valid).enter().append("circle").attr("cx", (bin) => x(bin.phase))
      .attr("cy", (bin) => y(bin.fitted!)).attr("r", 2.5).attr("fill", "var(--fobi-accent, #2563eb)").attr("pointer-events", "none");
    svg.append("text").attr("x", left + plotWidth / 2).attr("y", height - 2).attr("text-anchor", "middle")
      .attr("font-size", 10).text(weekly ? "Day of week" : "Position within cycle");
  }

}

