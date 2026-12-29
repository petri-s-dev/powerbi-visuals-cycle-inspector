import * as d3 from "d3";
import type { ContextMenuHandler } from "../ui/contextMenu";
import type { AnalysisMode, CycleAnalysisInput } from "../analysis/cycleAnalysis";
import type { CycleFit } from "../analysis/cycleFit";
import type { ResolvedCycleFit } from "../analysis/cycleFitResolver";
import { familyWaves } from "../analysis/combinedCycles";
import type { RemovedCycle } from "../analysis/residualHistory";
import { deviationRange } from "../analysis/residualDiagnostics";
import type { TimeRange } from "../analysis/timeGrid";
import { renderTimePlot, RESIDUAL_SERIES_COLOR, TimePlotHandle } from "./inspectorTimePlot";
import { DragMode, ZoomHistory } from "../ui/zoomHistory";
import { removeD3Listeners } from "../ui/domLifecycle";
import { InspectorModel, InspectorOptions, InspectorView, inspectorLayoutIsSplit, TimeMode } from "./inspectorModel";
import { renderProfilePlot } from "./inspectorProfilePlot";
import { renderComponentTable } from "./inspectorComponentTable";
import { renderInspectorSummary } from "./inspectorSummary";
import { renderResidualDetails } from "./inspectorResidualDetails";

interface InspectorDragModeAccess {
  getDragMode: () => DragMode;
  setDragMode: (mode: DragMode) => void;
}

/**
 * Full-container Waveforms workspace. The header, chart/time navigation,
 * body and action footer are built once; renders replace the summary, main plot
 * and side component columns. The default layout stacks the summary strip and
 * full-height plot above the full-width component table; wide, tall containers
 * move the summary and components into a side rail.
 */
export class CycleInspector {
  private panel: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private body: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private summaryCol: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private mainCol: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private sideCol: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private closeButton: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private levelBadge: d3.Selection<HTMLSpanElement, unknown, null, undefined>;
  private viewProfileButton: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private viewTimeButton: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private timeModeGroup: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private signalButton: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private residualButton: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private profileHint: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private residualActionButton: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private isolateActionButton: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private actionStatus: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private model = new InspectorModel();
  private timeRange: TimeRange | null | undefined;
  private timeZoomHistory = new ZoomHistory();
  private timePlotHandle: TimePlotHandle | null = null;
  private methodOpen = false;
  private residualHelpOpen = false;
  private analyze: (values: number[], mode: AnalysisMode, label: string, frequencies: number[], cycles: RemovedCycle[]) => string | null;
  private dragModeAccess: InspectorDragModeAccess;
  private onContextMenu: ContextMenuHandler;
  private opener: HTMLElement | null = null;
  private disposed = false;

  constructor(
    root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    analyze: (values: number[], mode: AnalysisMode, label: string, frequencies: number[], cycles: RemovedCycle[]) => string | null,
    dragModeAccess: InspectorDragModeAccess,
    onContextMenu: ContextMenuHandler,
  ) {
    this.analyze = analyze;
    this.dragModeAccess = dragModeAccess;
    this.onContextMenu = onContextMenu;
    this.panel = root.append("div").classed("fobi-inspector", true).attr("role", "region")
      .attr("aria-label", "Waveforms").style("display", "none");

    const header = this.panel.append("div").classed("fobi-inspector-header", true);
    const title = header.append("div").classed("fobi-inspector-title", true);
    this.closeButton = title.append("button").attr("type", "button").classed("fobi-inspector-close", true)
      .attr("aria-label", "Back to spectrum").text("← Spectrum");
    title.append("strong").text("Waveforms");
    this.levelBadge = title.append("span").classed("fobi-inspector-level", true);

    const controls = header.append("div").classed("fobi-inspector-controls", true);
    const views = controls.append("div").classed("fobi-inspector-views", true)
      .attr("role", "group").attr("aria-label", "Chart");
    this.viewProfileButton = views.append("button").attr("type", "button")
      .attr("data-focus-key", "view-profile").text("Cycle profile");
    this.viewTimeButton = views.append("button").attr("type", "button")
      .attr("data-focus-key", "view-time").text("Time");

    this.timeModeGroup = controls.append("div").classed("fobi-inspector-time-modes", true)
      .attr("role", "group").attr("aria-label", "Time series");
    this.signalButton = this.timeModeGroup.append("button").attr("type", "button")
      .attr("data-focus-key", "time-mode-signal").text("Data vs fit");
    this.residualButton = this.timeModeGroup.append("button").attr("type", "button")
      .attr("data-focus-key", "time-mode-residual").text("Residual");

    // The disabled profile reason also lives in the button tooltip; keep it available to assistive tech.
    this.profileHint = controls.append("div").classed("fobi-visually-hidden", true)
      .attr("role", "status").attr("aria-live", "polite");

    this.body = this.panel.append("div").classed("fobi-inspector-body", true);
    const layout = this.body.append("div").classed("fobi-inspector-layout", true);
    this.summaryCol = layout.append("div").classed("fobi-inspector-summary-region", true);
    this.mainCol = layout.append("div").classed("fobi-inspector-main", true);
    this.sideCol = layout.append("div").classed("fobi-inspector-side", true);

    const footer = this.panel.append("div").classed("fobi-inspector-footer", true);
    const actions = footer.append("div").classed("fobi-inspector-actions", true);
    this.residualActionButton = actions.append("button").attr("type", "button")
      .classed("fobi-inspector-primary", true).attr("data-focus-key", "action-residual")
      .text("Residual → spectrum");
    this.isolateActionButton = actions.append("button").attr("type", "button")
      .classed("fobi-inspector-secondary-action", true).attr("data-focus-key", "action-isolated")
      .text("Selected waves → spectrum");
    this.actionStatus = footer.append("div")
      .classed("fobi-inspector-action-status fobi-inspector-action-empty", true)
      .attr("role", "status").attr("aria-live", "polite");

    this.closeButton.on("click", () => this.close());
    this.panel.on("keydown", (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); this.close(); }
    });
    this.viewProfileButton.on("click", () => this.selectView("profile"));
    this.viewTimeButton.on("click", () => this.selectView("time"));
    this.signalButton.on("click", () => this.selectTimeMode("signal"));
    this.residualButton.on("click", () => this.selectTimeMode("residual"));
    this.residualActionButton.on("click", () => this.runAnalysis("residual"));
    this.isolateActionButton.on("click", () => this.runAnalysis("isolated"));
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

  configure(data: CycleAnalysisInput, options: InspectorOptions = {}): boolean {
    if (this.disposed) return false;
    const previous = this.model.inspectorOptions;
    const wasOpen = this.isOpen();
    const changed = this.model.configure(data, options);
    const optionChanged = previous.calendarSuggestions !== options.calendarSuggestions ||
      previous.showZoomSlider !== options.showZoomSlider ||
      previous.selectionIds !== options.selectionIds ||
      previous.viewportWidth !== options.viewportWidth ||
      previous.viewportHeight !== options.viewportHeight;
    if (changed) {
      this.resetTimeState();
      this.methodOpen = false;
      this.residualHelpOpen = false;
      this.close(false);
    } else if (optionChanged && wasOpen) {
      this.refresh();
    }
    return changed;
  }

  clear(): void {
    if (this.disposed) return;
    this.model.clear();
    this.resetTimeState();
    this.methodOpen = false;
    this.residualHelpOpen = false;
    this.close(false);
  }

  private resetTimeState(): void {
    this.timePlotHandle?.dispose();
    this.timePlotHandle = null;
    this.timeRange = undefined;
    this.timeZoomHistory.clear();
  }

  private isOpen(): boolean {
    return this.panel.style("display") !== "none";
  }

  /** Open on one family's profile, or on the combined component set in Time view. */
  open(id: number | null): void {
    if (this.disposed || !this.model.analysis) return;
    if (id === null && this.model.allFamilies.length === 0) return;
    const opened = id === null ? this.model.openCombined() : this.model.openFamily(id);
    if (!opened) return;
    if (!this.isOpen()) this.opener = document.activeElement as HTMLElement | null;
    this.resetTimeState();
    this.methodOpen = false;
    this.residualHelpOpen = false;
    this.panel.node()?.parentElement?.classList.add("fobi-inspecting");
    this.panel.style("display", "flex");
    const bodyNode = this.body.node();
    if (bodyNode) bodyNode.scrollTop = 0;
    this.render();
    this.closeButton.node()?.focus();
  }

  close(restoreFocus = true): void {
    if (this.disposed) return;
    this.timePlotHandle?.dispose();
    this.timePlotHandle = null;
    this.summaryCol.selectAll("*").remove();
    this.mainCol.selectAll("*").remove();
    this.sideCol.selectAll("*").remove();
    this.panel.style("display", "none");
    this.panel.node()?.parentElement?.classList.remove("fobi-inspecting");
    if (restoreFocus && this.opener?.isConnected) this.opener.focus();
    this.opener = null;
  }

  private selectView(view: InspectorView): void {
    if (!this.model.setView(view)) { this.render(); return; }
    this.refresh(`view-${view}`);
  }

  private selectTimeMode(mode: TimeMode): void {
    this.model.setTimeMode(mode);
    this.refresh(`time-mode-${mode}`);
  }

  /** Re-render main/side while preserving body scroll, local table scroll and keyboard focus. */
  private refresh(focusKey?: string, focusSelector?: string): void {
    if (this.disposed) return;
    const bodyNode = this.body.node();
    const scrollTop = bodyNode?.scrollTop ?? 0;
    const scrolls = new Map<string, number>();
    this.panel.selectAll<HTMLElement, unknown>("[data-scroll-key]").each(function() {
      scrolls.set(this.dataset.scrollKey ?? "", this.scrollTop);
    });
    this.render();
    if (bodyNode) bodyNode.scrollTop = scrollTop;
    this.panel.selectAll<HTMLElement, unknown>("[data-scroll-key]").each(function() {
      const saved = scrolls.get(this.dataset.scrollKey ?? "");
      if (saved !== undefined) this.scrollTop = saved;
    });
    if (focusSelector) {
      this.panel.select<HTMLElement>(focusSelector).node()?.focus({ preventScroll: true });
    } else if (focusKey) {
      this.panel.selectAll<HTMLElement, unknown>("[data-focus-key]")
        .filter(function() { return this.dataset.focusKey === focusKey; })
        .node()?.focus({ preventScroll: true });
    }
  }

  private render(): void {
    if (this.disposed || !this.model.analysis) return;
    if (this.model.view === "profile" && !this.model.canShowProfile) this.model.setView("time");
    this.timePlotHandle?.dispose();
    this.timePlotHandle = null;
    this.summaryCol.selectAll("*").remove();
    this.mainCol.selectAll("*").remove();
    this.sideCol.selectAll("*").remove();
    const data = this.model.analysis;
    const highContrast = Boolean(this.panel.node()?.closest(".fobi-high-contrast"));
    const resolved = this.model.resolvedFit();
    this.updateShell();
    this.renderMain(data, resolved, highContrast);
    renderInspectorSummary(this.summaryCol, {
      model: this.model, resolved, methodOpen: this.methodOpen,
      onMethodToggle: (open) => { this.methodOpen = open; },
    });
    renderComponentTable(this.sideCol, this.model, resolved, (focusKey) => this.refresh(focusKey));
    if (this.model.view === "time" && this.model.timeMode === "residual") {
      renderResidualDetails(this.sideCol, {
        data, fit: resolved.fit,
        helpOpen: this.residualHelpOpen,
        onHelpToggle: (open) => { this.residualHelpOpen = open; },
        onSelectDeviation: (index) => this.selectDeviation(index),
      });
    }
  }

  private updateShell(): void {
    const data = this.model.analysis;
    if (!data) return;
    const split = inspectorLayoutIsSplit(this.model.inspectorOptions);
    this.panel.classed("fobi-inspector-split", split);
    this.updateMainHeight(split);
    this.levelBadge.text(data.isolated ? "Isolated waves" : data.level ? `Residual ${data.level}` : "Original")
      .attr("title", data.isolated
        ? "Isolated waves: spectrum of only the selected fitted oscillations, without level or trend"
        : data.level
          ? `Residual level ${data.level}: spectrum after subtracting the selected fitted cycles; level and trend are retained`
          : "Original spectrum and time-domain data");
    const canProfile = this.model.canShowProfile;
    const profileReason = this.model.profileUnavailableReason();
    this.viewProfileButton.property("disabled", !canProfile)
      .attr("aria-pressed", String(this.model.view === "profile"))
      .attr("title", canProfile ? "Cycle profile of the selected family" : profileReason);
    this.viewTimeButton.attr("aria-pressed", String(this.model.view === "time"))
      .attr("title", "Time-domain data, fit and residual");
    this.profileHint.text(canProfile ? "" : profileReason);
    this.timeModeGroup.style("display", this.model.view === "time" ? "inline-flex" : "none")
      .attr("aria-hidden", String(this.model.view !== "time"));
    this.signalButton.attr("aria-pressed", String(this.model.timeMode === "signal"))
      .attr("title", "Original data with the fitted waves over time");
    this.residualButton.attr("aria-pressed", String(this.model.timeMode === "residual"))
      .attr("title", "Original data minus the fitted waves; level and trend are retained");

    const residualState = this.model.actionState("residual");
    const isolateState = this.model.actionState("isolated");
    this.residualActionButton.property("disabled", !residualState.allowed)
      .attr("aria-disabled", String(!residualState.allowed))
      .attr("title", residualState.allowed ? "Subtract the selected fit and re-run the spectrum on the residual" : residualState.reason);
    this.isolateActionButton.property("disabled", !isolateState.allowed)
      .attr("aria-disabled", String(!isolateState.allowed))
      .attr("title", isolateState.allowed ? "Show a spectrum of only the selected fitted oscillations, without level or trend" : isolateState.reason);
    const status = this.model.analysisError || (!residualState.allowed ? residualState.reason : "") ||
      (!isolateState.allowed ? isolateState.reason : "");
    this.actionStatus
      .classed("fobi-inspector-action-error", Boolean(this.model.analysisError))
      .classed("fobi-inspector-action-empty", !status)
      .attr("title", status || null)
      .text(status);
  }

  /**
   * Give the plot a definite height so the component list below can expand naturally
   * instead of fighting the plot for a bounded flex slice. In the side-rail layout the
   * plot matches the visible body height while long component lists scroll the body.
   */
  private updateMainHeight(split: boolean): void {
    const bodyNode = this.body.node();
    const bodyInner = bodyNode ? bodyNode.clientHeight - 14 : 0;
    const viewportHeight = this.model.inspectorOptions.viewportHeight ?? 0;
    const available = bodyInner > 0 ? bodyInner : Math.max(0, viewportHeight - 130);
    if (available <= 0) {
      this.mainCol.style("height", null);
      return;
    }
    const height = split ? available : Math.max(280, Math.min(520, Math.round(available * 0.68)));
    this.mainCol.style("height", `${height}px`);
  }

  private renderMain(data: CycleAnalysisInput, resolved: ResolvedCycleFit, highContrast: boolean): void {
    const fit = resolved.fit;
    if (this.model.view === "profile") {
      if (fit.ok === false) {
        this.mainCol.append("p").attr("role", "status").text(fit.message);
        this.mainCol.append("div").classed("fobi-inspector-emptyplot", true)
          .text("Select at least one peak from a single family to show the cycle profile.");
        return;
      }
      const index = this.model.profileComponentIndex();
      const frequency = index === null ? null : fit.components[index]?.frequency ?? null;
      if (frequency === null) {
        this.mainCol.append("div").classed("fobi-inspector-emptyplot", true)
          .text("The selected family cannot show a cycle profile for this fit.");
        return;
      }
      const familyIds = this.model.selectedFamilyIds();
      const lockedDays = familyIds.length === 1 ? this.model.lockedDays(familyIds[0]) : null;
      renderProfilePlot(this.mainCol, {
        analysis: data, fit, frequency, weeklyLock: lockedDays === 7,
        container: this.panel.node(), isDisposed: () => this.disposed,
      });
      return;
    }
    this.renderTimeView(data, fit, resolved, highContrast);
  }

  private renderTimeView(
    data: CycleAnalysisInput,
    fit: CycleFit,
    resolved: ResolvedCycleFit,
    highContrast: boolean,
  ): void {
    const valid = fit.ok === true;
    const residual = this.model.timeMode === "residual";
    const chartBar = this.mainCol.append("div").classed("fobi-inspector-chart-bar", true);
    const legend = chartBar.append("div").classed("fobi-inspector-legend fobi-inspector-legend-row", true);
    const legendText = legend.append("span").classed("fobi-inspector-legend-text", true);
    if (highContrast) {
      legendText.text(residual ? "Solid: residual · Dashed: trend · Dotted: ±2 RMSE"
        : "Foreground: data · Selected: fitted waves");
    } else {
      // Swatches sample the rendered series instead of naming theme-dependent hues.
      const swatch = (color: string, label: string) => {
        const item = legendText.append("span").classed("fobi-legend-swatch-item", true);
        item.append("span").classed("fobi-legend-swatch", true).style("background", color);
        item.append("span").text(label);
      };
      swatch("var(--fobi-muted, #64748b)", residual ? "Original data" : "Data");
      swatch(RESIDUAL_SERIES_COLOR, residual ? "Residual" : "Fit");
      if (residual) legendText.append("span").text(" · Dashed: trend · Shading: ±2 RMSE");
    }
    if (!residual && this.model.showBand && valid) {
      legendText.append("span").text(" · Descriptive in-sample band");
    }

    // Overlay toggles stay in one shared row so mode changes cannot alter the plot-height budget.
    const overlays = chartBar.append("div").classed("fobi-time-controls fobi-chart-overlays", true);
    const toggle = (
      labelText: string,
      compactText: string | null,
      key: string,
      checked: boolean,
      change: (value: boolean) => void,
    ) => {
      const row = overlays.append("label");
      row.append("input").attr("type", "checkbox").attr("data-focus-key", key)
        .property("checked", checked)
        .property("disabled", !valid)
        .on("change", (event: Event) => {
          change((event.target as HTMLInputElement).checked);
          this.refresh(key);
        });
      if (compactText) {
        row.append("span").classed("fobi-toggle-full", true).text(labelText);
        row.append("span").classed("fobi-toggle-compact", true).text(compactText);
      } else {
        row.append("span").text(labelText);
      }
    };
    if (residual) {
      toggle("Original data", null, "show-original", this.model.showOriginal, (value) => this.model.setShowOriginal(value));
    } else {
      toggle("Show linear trend", "Trend", "show-trend", this.model.showTrend, (value) => this.model.setShowTrend(value));
      toggle("Show ±2 RMSE band", "±2 RMSE band", "show-band", this.model.showBand, (value) => this.model.setShowBand(value));
      toggle("Show individual family waves", "Family waves", "show-waves", this.model.showWaves, (value) => this.model.setShowWaves(value));
    }

    const period = valid ? Math.max(...fit.components.map((component) => 1 / component.frequency)) : data.time.interval;
    const emptyMessage = valid ? undefined
      : this.model.selectedCount === 0 ? "Select components to show the time view." : fit.message;
    this.timePlotHandle = renderTimePlot(
      this.mainCol,
      valid ? [data.values, residual ? fit.residual : fit.fitted] : [data.values, data.values],
      {
        time: data.time, defaultSpan: 10 * period,
        trend: valid && !residual && this.model.showTrend ? fit : null,
        bandRmse: valid && !residual && this.model.showBand ? fit.rmse : null,
        comparisonLabel: residual ? "Residual" : "Fit",
        yAxisLabel: data.logTransform ? "log1p(value)" : "Prepared value",
        showZoomSlider: this.model.inspectorOptions.showZoomSlider,
        selectionIds: this.model.inspectorOptions.selectionIds,
        onContextMenu: this.onContextMenu,
        history: this.timeZoomHistory,
        getDragMode: () => this.dragModeAccess.getDragMode(),
        setDragMode: (mode) => this.dragModeAccess.setDragMode(mode),
        waves: valid && !residual && this.model.showWaves
          ? familyWaves(fit.components, resolved.peaks, data.time.interval, data.values.length) : [],
        empty: valid ? undefined : { message: emptyMessage ?? "", waves: !residual && this.model.showWaves },
        residual: valid && residual ? {
          reference: fit, rmse: fit.rmse, showOriginal: this.model.showOriginal,
          selectedIndex: this.model.selectedDeviation,
        } : undefined,
      },
      this.timeRange,
      (range) => { this.timeRange = range; },
      chartBar,
    );
    if (!residual && this.model.showWaves) {
      const mainNode = this.mainCol.node();
      if (mainNode) {
        // Keep the primary plot at its normal height and let the wave strip extend the column below it.
        this.mainCol.style("height", `${Math.max(mainNode.clientHeight, Math.ceil(mainNode.scrollHeight))}px`);
      }
    }
  }

  private selectDeviation(index: number): void {
    const data = this.model.analysis;
    if (this.disposed || !data) return;
    this.model.selectDeviation(index);
    const total = (data.values.length - 1) * data.time.interval;
    const previousRange: TimeRange = this.timeRange ? [...this.timeRange] : [0, total];
    const nextRange = deviationRange(index, data.time.interval, data.values.length);
    this.timeZoomHistory.commit(previousRange, nextRange);
    this.timeRange = nextRange;
    this.refresh(undefined, ".fobi-residual-chart");
  }

  /** Hand either residual or isolated-wave values to the visual for re-analysis. */
  private runAnalysis(mode: AnalysisMode): void {
    if (this.disposed) return;
    const pending = this.model.analysisRequest(mode);
    if (pending.ok === false) {
      this.model.setAnalysisError(pending.reason);
      this.render();
      return;
    }
    const opener = this.opener;
    const error = this.analyze(pending.request.values, pending.request.mode, pending.request.label,
      pending.request.frequencies, pending.request.cycles);
    if (error) {
      this.model.setAnalysisError(error);
      this.render();
      this.panel.selectAll<HTMLElement, unknown>("[data-focus-key]")
        .filter(function() { return this.dataset.focusKey === `action-${mode === "residual" ? "residual" : "isolated"}`; })
        .node()?.focus({ preventScroll: true });
    } else {
      this.close(false);
      if (opener?.isConnected) opener.focus();
    }
  }
}
