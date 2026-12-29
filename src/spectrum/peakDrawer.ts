import * as d3 from "d3";
import { SpectrumBin } from "../analysis/fourier";
import { TimeModel } from "../analysis/timeModel";
import type { PreparationPolicy, SeriesDiagnostics } from "../analysis/preparation";
import { RemovedCycle, removedCycleLabel } from "../analysis/residualHistory";
import type { DragMode, ZoomDomain } from "../ui/zoomHistory";
import { removeD3Listeners } from "../ui/domLifecycle";

export interface SpectrumZoomState {
  canGoBack: boolean;
  canReset: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  rangeLabel: string;
  domain: ZoomDomain;
  bounds: ZoomDomain;
  unit: string;
}

export interface ToolbarCallbacks {
  onBack: () => void;
  onZoomStep: (factor: number) => void;
  onFull: () => void;
  onDragMode: (mode: DragMode) => void;
  onApplyRange: (domain: ZoomDomain) => void;
  onOriginal: () => void;
  onTable: () => boolean;
  onCombined: () => void;
  onOvertones: () => void;
  onBackLevel: () => void;
  onCompare: () => void;
  /** Export CSV text via the host's file download API; resolves to success. */
  onDownload: (csv: string) => Promise<boolean>;
}

/** Toolbar above the spectrum plot hosting zoom/pan controls, table toggle and CSV export. */
export class PeakDrawer {
  private toolbar: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private resetZoomBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private zoomOutBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private zoomInBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private fullSpectrumBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private modeZoomBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private modePanBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private rangeBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private rangePopover: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private startInput: d3.Selection<HTMLInputElement, unknown, null, undefined>;
  private spanInput: d3.Selection<HTMLInputElement, unknown, null, undefined>;
  private popoverUnit: d3.Selection<HTMLSpanElement, unknown, null, undefined>;
  private tableToggleBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private combinedBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private overtonesBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private exportBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private exportMenu: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private copyCsvItem: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private downloadCsvItem: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private originalBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private backLevelBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private compareBtn: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private residualBanner: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private residualTrail: d3.Selection<HTMLSpanElement, unknown, null, undefined>;
  private toast: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private copyLabelTimer: ReturnType<typeof setTimeout> | undefined;
  private isOpen = false;
  private popoverOpen = false;
  private isExportMenuOpen = false;
  private zoomState: SpectrumZoomState | null = null;
  private currentBins: SpectrumBin[] = [];
  private time: TimeModel | null = null;
  private diagnostics: SeriesDiagnostics[] = [];
  private policy: PreparationPolicy | null = null;
  private residualInfo: { label: string; frequencies: number[]; basis: string; cycles: RemovedCycle[]; mode: "residual" | "isolated" } | null = null;
  private callbacks: ToolbarCallbacks;
  private disposed = false;

  constructor(
    root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    callbacks: ToolbarCallbacks,
    toolbarHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root,
    residualHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root,
    toastHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root,
  ) {
    this.callbacks = callbacks;
    const toolbar = this.toolbar = toolbarHost.append("div").classed("fobi-toolbar", true);

    const group = toolbar.append("div").classed("fobi-zoom-group", true)
      .attr("role", "group").attr("aria-label", "Spectrum zoom and pan");

    this.resetZoomBtn = group
      .append("button")
      .classed("fobi-btn", true)
      .attr("type", "button").property("disabled", true)
      .attr("aria-label", "Back to previous zoom view")
      .attr("title", "Back to previous view (Backspace / Alt+←)")
      .text("↶")
      .on("click", () => callbacks.onBack());

    this.zoomOutBtn = group
      .append("button")
      .classed("fobi-btn", true)
      .attr("type", "button").property("disabled", true)
      .attr("aria-label", "Zoom out")
      .attr("title", "Zoom out (−)")
      .text("−")
      .on("click", () => callbacks.onZoomStep(1.5));

    this.zoomInBtn = group
      .append("button")
      .classed("fobi-btn", true)
      .attr("type", "button").property("disabled", true)
      .attr("aria-label", "Zoom in")
      .attr("title", "Zoom in (+)")
      .text("+")
      .on("click", () => callbacks.onZoomStep(1 / 1.5));

    this.fullSpectrumBtn = group.append("button").attr("type", "button").classed("fobi-btn", true)
      .property("disabled", true).text("Full")
      .attr("title", "Show full spectrum range (Home / 0)")
      .on("click", () => callbacks.onFull());

    const modeGroup = group.append("div").classed("fobi-zoom-mode", true)
      .attr("role", "group").attr("aria-label", "Drag mode");
    this.modeZoomBtn = modeGroup.append("button").attr("type", "button").classed("fobi-btn", true)
      .attr("aria-label", "Zoom drag mode").attr("aria-pressed", "true")
      .attr("title", "Left-drag to box-zoom (Shift+drag pans)")
      .on("click", () => { this.setDragMode("zoom"); callbacks.onDragMode("zoom"); });
    const zoomIcon = this.modeZoomBtn.append("svg").attr("viewBox", "0 0 24 24").attr("aria-hidden", "true");
    zoomIcon.append("circle").attr("cx", 10).attr("cy", 10).attr("r", 6);
    zoomIcon.append("path").attr("d", "m14.5 14.5 5.5 5.5");
    this.modePanBtn = modeGroup.append("button").attr("type", "button").classed("fobi-btn", true)
      .attr("aria-label", "Pan drag mode").attr("aria-pressed", "false").attr("title", "Left-drag to pan")
      .on("click", () => { this.setDragMode("pan"); callbacks.onDragMode("pan"); });
    this.modePanBtn.append("svg").attr("viewBox", "0 0 24 24").attr("aria-hidden", "true")
      .append("path").attr("d", "M8 11V5a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v2-1a1.5 1.5 0 0 1 3 0v2-1a1.5 1.5 0 0 1 3 0v4c0 3-2 5-5 5h-3c-1.6 0-2.8-.7-3.8-2L5.5 15a1.5 1.5 0 0 1 2.2-2L9 14");

    this.rangeBtn = toolbar.append("button").attr("type", "button")
      .classed("fobi-range-btn", true).property("disabled", true)
      .attr("aria-expanded", "false")
      .attr("title", "Edit exact period range")
      .text("Range")
      .on("click", () => this.togglePopover());

    const actions = toolbar.append("div").classed("fobi-toolbar-actions", true);
    this.overtonesBtn = actions
      .append("button")
      .classed("fobi-btn", true)
      .attr("type", "button").property("disabled", true)
      .attr("aria-pressed", "true")
      .attr("aria-label", "Show overtones")
      .attr("title", "Show or hide overtone peaks for all families")
      .text("Overtones")
      .on("click", () => {
        if (!this.disposed) callbacks.onOvertones();
      });
    this.combinedBtn = actions
      .append("button")
      .classed("fobi-btn", true)
      .attr("type", "button").property("disabled", true)
      .attr("aria-label", "Open combined pattern breakdown")
      .attr("title", "Open Pattern breakdown for a combined set of families")
      .text("Combined cycles")
      .on("click", () => {
        if (!this.disposed) callbacks.onCombined();
      });
    this.tableToggleBtn = actions
      .append("button")
      .classed("fobi-btn", true)
      .attr("type", "button").property("disabled", true).attr("aria-expanded", "false")
      .attr("title", "List detected families; inspect, zoom to them or change what the chart shows")
      .text("Families")
      .on("click", () => {
        if (this.disposed) return;
        this.isOpen = callbacks.onTable();
        this.tableToggleBtn.classed("active", this.isOpen).attr("aria-expanded", String(this.isOpen));
      });

    const exportWrap = actions.append("div").classed("fobi-export-menu-wrap", true);
    this.exportBtn = exportWrap.append("button").attr("type", "button")
      .classed("fobi-btn fobi-export-btn", true)
      .attr("title", "Copy or download the current spectrum as CSV, including preparation details")
      .attr("aria-label", "Export spectrum CSV")
      .attr("aria-haspopup", "menu").attr("aria-expanded", "false")
      .text("Export ▾")
      .on("click", () => this.toggleExportMenu())
      .on("keydown", (event: KeyboardEvent) => {
        if (this.disposed) return;
        if (event.key === "ArrowDown" && !this.exportMenuOpen) {
          event.preventDefault();
          this.openExportMenu(true);
        }
      });

    this.exportMenu = exportWrap.append("div").classed("fobi-export-menu", true)
      .attr("role", "menu").attr("aria-label", "Export spectrum CSV")
      .style("display", "none")
      .on("keydown", (event: KeyboardEvent) => {
        if (this.disposed) return;
        if (event.key === "Escape") {
          event.stopPropagation();
          this.closeExportMenu(true);
        } else if (event.key === "Tab") {
          this.closeExportMenu(false);
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const items = [this.copyCsvItem.node(), this.downloadCsvItem.node()]
            .filter((node): node is HTMLButtonElement => Boolean(node));
          const current = items.indexOf(document.activeElement as HTMLButtonElement);
          const offset = event.key === "ArrowDown" ? 1 : -1;
          items[(current + offset + items.length) % items.length]?.focus();
        }
      });

    this.copyCsvItem = this.exportMenu.append("button").attr("type", "button")
      .classed("fobi-export-item", true).attr("role", "menuitem")
      .attr("title", "Copy spectrum bins with period, frequency, power, peak and harmonic labels, and data preparation details. Residual and isolated exports also include fit history.")
      .text("Copy CSV")
      .on("click", () => { this.closeExportMenu(false); this.copyBinsToClipboard(); });

    this.downloadCsvItem = this.exportMenu.append("button").attr("type", "button")
      .classed("fobi-export-item", true).attr("role", "menuitem")
      .attr("title", "Download the current spectrum as a CSV file. Requires host download permission.")
      .text("↓ Download CSV")
      .on("click", () => { this.closeExportMenu(false); this.downloadBinsToCsv(); });

    this.residualBanner = residualHost.append("div").classed("fobi-residual-banner", true)
      .attr("role", "status").attr("aria-live", "polite").style("display", "none");
    this.residualTrail = this.residualBanner.append("span").classed("fobi-residual-trail", true);
    const residualActions = this.residualBanner.append("div").classed("fobi-residual-actions", true);
    this.backLevelBtn = residualActions.append("button").classed("fobi-btn", true).attr("type", "button")
      .text("Back One Level").style("display", "none").on("click", callbacks.onBackLevel);
    this.compareBtn = residualActions.append("button").classed("fobi-btn", true).attr("type", "button")
      .text("Compare Original").style("display", "none").on("click", callbacks.onCompare);
    this.originalBtn = residualActions.append("button").classed("fobi-btn fobi-btn-accent", true).attr("type", "button")
      .text("Restore Original").style("display", "none").on("click", callbacks.onOriginal);

    this.rangePopover = root.append("div").classed("fobi-range-popover", true)
      .attr("role", "dialog").attr("aria-label", "Edit period range").style("display", "none")
      .on("keydown", (event: KeyboardEvent) => {
        if (this.disposed) return;
        if (event.key === "Escape") { event.stopPropagation(); this.closePopover(true); }
      });
    const row1 = this.rangePopover.append("label").text("Start ");
    this.startInput = row1.append("input").attr("type", "number").attr("step", "any");
    const row2 = this.rangePopover.append("label").text("Span ");
    this.spanInput = row2.append("input").attr("type", "number").attr("step", "any").attr("min", "0.0001");
    this.popoverUnit = this.rangePopover.append("span").classed("fobi-range-unit", true);
    const apply = () => {
      const start = Number(this.startInput.property("value"));
      const span = Number(this.spanInput.property("value"));
      if (Number.isFinite(start) && Number.isFinite(span) && span > 0) {
        callbacks.onApplyRange([start, start + span]);
      }
      this.closePopover(true);
    };
    this.rangePopover.append("button").attr("type", "button").classed("fobi-btn", true).text("Apply").on("click", apply);
    this.rangePopover.append("button").attr("type", "button").classed("fobi-btn", true).text("Close")
      .on("click", () => this.closePopover(true));
    this.startInput.on("keydown", (event: KeyboardEvent) => { if (event.key === "Enter") apply(); });
    this.spanInput.on("keydown", (event: KeyboardEvent) => { if (event.key === "Enter") apply(); });

    this.toast = toastHost.append("div").classed("fobi-toast", true)
      .attr("role", "status").attr("aria-live", "polite").style("display", "none");
  }

  /** Clear feedback timers and ignore late export completions after teardown. */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
      this.toastTimer = undefined;
    }
    if (this.copyLabelTimer !== undefined) {
      clearTimeout(this.copyLabelTimer);
      this.copyLabelTimer = undefined;
    }
    removeD3Listeners(this.toolbar);
    removeD3Listeners(this.rangePopover);
    removeD3Listeners(this.residualBanner);
    removeD3Listeners(this.toast);
  }

  public setDragMode(mode: DragMode): void {
    if (this.disposed) return;
    this.modeZoomBtn.attr("aria-pressed", String(mode === "zoom")).classed("active", mode === "zoom");
    this.modePanBtn.attr("aria-pressed", String(mode === "pan")).classed("active", mode === "pan");
  }

  public setZoomState(state: SpectrumZoomState): void {
    if (this.disposed) return;
    this.zoomState = state;
    this.resetZoomBtn.property("disabled", !state.canGoBack);
    this.zoomOutBtn.property("disabled", !state.canZoomOut);
    this.zoomInBtn.property("disabled", !state.canZoomIn);
    this.fullSpectrumBtn.property("disabled", !state.canReset);
    this.rangeBtn.property("disabled", false).text(state.rangeLabel);
    if (this.popoverOpen) this.syncPopoverInputs();
  }

  private syncPopoverInputs(): void {
    if (this.disposed || !this.zoomState) return;
    const fmt = (value: number) => String(Number(value.toPrecision(4)));
    this.startInput.property("value", fmt(this.zoomState.domain[0]));
    this.spanInput.property("value", fmt(this.zoomState.domain[1] - this.zoomState.domain[0]));
    this.popoverUnit.text(this.zoomState.unit);
  }

  private togglePopover(): void {
    if (this.disposed) return;
    this.popoverOpen = !this.popoverOpen;
    this.rangeBtn.attr("aria-expanded", String(this.popoverOpen));
    this.rangePopover.style("display", this.popoverOpen ? "flex" : "none");
    if (this.popoverOpen) {
      this.syncPopoverInputs();
      this.startInput.node()?.focus();
    }
  }

  public closePopover(restoreFocus = false): void {
    if (this.disposed || !this.popoverOpen) return;
    this.popoverOpen = false;
    this.rangeBtn.attr("aria-expanded", "false");
    this.rangePopover.style("display", "none");
    if (restoreFocus) this.rangeBtn.node()?.focus();
  }

  public containsRangePopover(target: EventTarget | null): boolean {
    return target instanceof Node && Boolean(this.rangePopover.node()?.contains(target));
  }

  public containsRangeButton(target: EventTarget | null): boolean {
    return target instanceof Node && Boolean(this.rangeBtn.node()?.contains(target));
  }

  public containsTableButton(target: EventTarget | null): boolean {
    return target instanceof Node && Boolean(this.tableToggleBtn.node()?.contains(target));
  }

  public containsExportMenu(target: EventTarget | null): boolean {
    return target instanceof Node && Boolean(this.exportMenu.node()?.contains(target));
  }

  public containsExportButton(target: EventTarget | null): boolean {
    return target instanceof Node && Boolean(this.exportBtn.node()?.contains(target));
  }

  public get exportMenuOpen(): boolean { return this.isExportMenuOpen; }

  private toggleExportMenu(): void {
    if (this.disposed) return;
    if (this.isExportMenuOpen) this.closeExportMenu(false);
    else this.openExportMenu(false);
  }

  private openExportMenu(focusFirstItem: boolean): void {
    if (this.disposed) return;
    this.isExportMenuOpen = true;
    this.exportMenu.style("display", "flex");
    this.exportBtn.attr("aria-expanded", "true");
    if (focusFirstItem) this.copyCsvItem.node()?.focus();
  }

  public closeExportMenu(restoreFocus = false): void {
    if (this.disposed || !this.isExportMenuOpen) return;
    this.isExportMenuOpen = false;
    this.exportMenu.style("display", "none");
    this.exportBtn.attr("aria-expanded", "false");
    if (restoreFocus) this.exportBtn.node()?.focus();
  }

  public get rangePopoverOpen(): boolean { return this.popoverOpen; }

  public setResidualActive(
    active: boolean, label = "", frequencies: number[] = [], basis = "", depth = 1,
    cycles: RemovedCycle[] = [], mode: "residual" | "isolated" = "residual",
  ): void {
    if (this.disposed) return;
    this.residualBanner.style("display", active ? "flex" : "none")
      .classed("fobi-isolated-banner", active && mode === "isolated");
    if (active) {
      const steps = ["Original", ...Array.from({ length: depth }, (_, i) => `Residual ${i + 1}`)];
      if (mode === "isolated") steps.push("Isolated waves");
      const trail = steps.join(" › ");
      this.residualTrail.text(label ? `${trail} · ${label.replace(/^Residual \d+\s*·\s*/i, "")}` : trail);
    } else {
      this.residualTrail.text("");
    }
    this.originalBtn.style("display", active ? "inline-block" : "none");
    // In isolated view, one underlying residual level can still be restored with Back One Level.
    this.backLevelBtn.style("display", active && (depth > 1 || (mode === "isolated" && depth > 0)) ? "inline-block" : "none");
    this.compareBtn.style("display", active && mode === "residual" ? "inline-block" : "none");
    this.residualInfo = active ? { label, frequencies, basis, cycles, mode } : null;
  }

  public setComparingOriginal(enabled: boolean): void {
    if (this.disposed) return;
    this.compareBtn.attr("aria-pressed", String(enabled)).classed("active", enabled);
  }

  public clear(): void {
    if (this.disposed) return;
    this.currentBins = [];
    this.time = null;
    this.diagnostics = [];
    this.policy = null;
    this.isOpen = false;
    this.zoomState = null;
    this.closePopover(false);
    this.closeExportMenu(false);
    this.tableToggleBtn.classed("active", false).property("disabled", true).attr("aria-expanded", "false");
    this.combinedBtn.property("disabled", true);
    this.overtonesBtn.classed("active", false).property("disabled", true)
      .attr("aria-pressed", "true").attr("aria-label", "Show overtones")
      .attr("title", "Show or hide overtone peaks for all families");
    this.resetZoomBtn.property("disabled", true);
    this.zoomOutBtn.property("disabled", true);
    this.zoomInBtn.property("disabled", true);
    this.fullSpectrumBtn.property("disabled", true);
    this.rangeBtn.property("disabled", true).text("Range");
    this.residualBanner.classed("fobi-isolated-banner", false);
    this.residualInfo = null;
  }

  public update(
    bins: SpectrumBin[],
    time: TimeModel,
    diagnostics: SeriesDiagnostics[],
    policy: PreparationPolicy,
  ): void {
    if (this.disposed) return;
    this.tableToggleBtn.property("disabled", false);
    this.combinedBtn.property("disabled", !bins.some((bin) => bin.isPeak && bin.harmonicGroup >= 0));
    this.currentBins = bins;
    this.time = time;
    this.diagnostics = diagnostics;
    this.policy = policy;
  }

  public setTableOpen(open: boolean): void {
    if (this.disposed) return;
    this.isOpen = open;
    this.tableToggleBtn.classed("active", open).attr("aria-expanded", String(open));
    if (!open) this.tableToggleBtn.node()?.focus();
  }

  public setFamilyCount(count: number): void {
    if (this.disposed) return;
    this.tableToggleBtn.text(`Families (${count})`);
  }

  public setOvertonesState(visible: boolean, enabled: boolean): void {
    if (this.disposed) return;
    this.overtonesBtn
      .property("disabled", !enabled)
      .classed("active", visible)
      .attr("aria-pressed", String(visible))
      .attr("aria-label", visible ? "Hide overtones" : "Show overtones")
      .attr("title", visible ? "Hide overtone peaks for all families" : "Show overtone peaks for all families");
  }

  /** Build CSV for the currently displayed primary spectrum; returns null when empty. */
  private buildCsv(): string | null {
    if (this.currentBins.length === 0) return null;
    const csvText = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = ["period,frequency,power,is_peak,harmonic_group,harmonic_order,time_unit,sample_interval,time_basis,time_clock,duplicate_policy,gap_policy,observed,expected,duplicate_rows,missing,filled,excluded,longest_gap,holidays,expected_interval_mode,expected_interval,expected_unit,max_interpolation_gap"];
    const d = this.diagnostics[0];
    this.currentBins.forEach((b) => {
      rows.push(
        `${b.period},${b.frequency},${b.power},${b.isPeak},${b.harmonicGroup},${b.harmonicOrder ?? ""},${csvText(this.time?.label ?? "")},${this.time?.interval ?? ""},${this.time?.basis ?? ""},${this.time?.clock ?? ""},${this.policy?.duplicates ?? ""},${this.policy?.gaps ?? ""},${d?.observed ?? ""},${d?.expected ?? ""},${d?.duplicateRows ?? ""},${d?.missing ?? ""},${d?.filled ?? ""},${d?.excluded ?? ""},${d?.longestGap ?? ""},${csvText(this.policy?.holidays ?? "")},${this.policy?.expectedIntervalMode ?? ""},${this.policy?.expectedInterval ?? ""},${this.policy?.expectedUnit ?? ""},${this.policy?.maxInterpolationGap ?? ""}`,
      );
    });
    if (this.residualInfo) {
      const info = this.residualInfo;
      const isolated = info.mode === "isolated";
      rows[0] += isolated
        ? ",signal,fit_basis,kept_frequencies,time_origin,kept_cycle_fits"
        : ",signal,fit_basis,removed_frequencies,time_origin,removed_cycle_fits";
      const suffix = [csvText(`${isolated ? "isolated" : "residual"}: ${info.label}`), csvText(info.basis),
        csvText(info.frequencies.join(";")), csvText(this.time?.origin ?? ""),
        csvText(info.cycles.map(removedCycleLabel).join("; "))].join(",");
      for (let i = 1; i < rows.length; i++) rows[i] += `,${suffix}`;
    }
    return rows.join("\n");
  }

  private async downloadBinsToCsv(): Promise<void> {
    if (this.disposed) return;
    const csv = this.buildCsv();
    if (!csv) {
      this.showToast("No data to download");
      return;
    }
    let downloaded = false;
    try {
      downloaded = await this.callbacks.onDownload(csv);
    } catch {
      downloaded = false;
    }
    if (this.disposed) return;
    this.showToast(downloaded ? "CSV downloaded" : "Download unavailable");
  }

  private async copyBinsToClipboard(): Promise<void> {
    if (this.disposed) return;
    const csv = this.buildCsv();
    if (!csv) {
      this.showToast("No data to copy");
      return;
    }
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(csv);
        copied = true;
      }
    } catch {
      // Embedded visuals may deny the Clipboard API.
    }
    if (this.disposed) return;

    if (!copied) {
      const textarea = document.createElement("textarea");
      textarea.value = csv;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      textarea.style.left = "-9999px";
      document.body.appendChild(textarea);
      try {
        textarea.focus();
        textarea.select();
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      } finally {
        textarea.remove();
        if (!this.disposed) this.exportBtn.node()?.focus();
      }
    }
    if (this.disposed) return;
    if (copied) {
      this.showToast("CSV copied");
      if (this.copyLabelTimer !== undefined) clearTimeout(this.copyLabelTimer);
      this.copyCsvItem.text("Copied ✓").attr("aria-label", "Spectrum CSV copied");
      this.copyLabelTimer = setTimeout(() => {
        this.copyLabelTimer = undefined;
        if (!this.disposed) {
          this.copyCsvItem.text("Copy CSV").attr("aria-label", "Copy spectrum CSV");
        }
      }, 1500);
    } else {
      this.showToast("Copy failed");
    }
  }

  private showToast(message: string): void {
    if (this.disposed) return;
    if (this.toastTimer !== undefined) clearTimeout(this.toastTimer);
    this.toast.text(message).style("display", "block");
    this.toastTimer = setTimeout(() => {
      this.toastTimer = undefined;
      if (!this.disposed) this.toast.style("display", "none");
    }, 1500);
  }
}
