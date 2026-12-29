"use strict";

import powerbi from "powerbi-visuals-api";
import * as d3 from "d3";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";

import { SpectrumBin, ProcessingOptions } from "./analysis/fourier";
import { VisualFormattingSettingsModel } from "./settings";
import {
  getRememberedVisualUpdate,
  rememberVisualUpdate,
  resolveDataViewUpdate,
  shouldRequestHostDataOnCreate,
  shouldRequestHostDataRefresh,
} from "./analysis/dataViewLifecycle";
import { ChartRenderer, RenderContext } from "./spectrum/chartRenderer";
import { AnalysisCache } from "./analysis/analysisCache";
import { VisualContextMenu } from "./ui/contextMenu";
import type { ContextMenuSelectionId } from "./ui/contextMenu";
import { PeakDrawer } from "./spectrum/peakDrawer";
import type { PreparationPolicy } from "./analysis/preparation";
import { TimeModelSettings } from "./ui/timeModelSettings";
import { MathSettings } from "./ui/mathSettings";
import { ChartSettings } from "./ui/chartSettings";
import { analyzeVisualData } from "./analysis/visualAnalysis";
import { FamilyNavigator } from "./spectrum/familyNavigator";
import {
  DragMode,
  ZoomDomain,
  ZoomHistory,
  ZoomScaleMode,
  clampZoomDomain,
  isFullDomain,
  isSameDomain,
  panZoomDomain,
  stepZoomDomain,
} from "./spectrum/zoomHistory";
import { AnalysisMode, CycleInspector, InspectorData } from "./inspector/cycleInspector";
import { ResidualLevel, signalVariation } from "./analysis/residualLevels";
import { SpectrumSession } from "./spectrum/spectrumSession";
import {
  createSpectrumRenderContext,
  deriveSpectrumRedrawModel,
  deriveSpectrumUpdateViewModel,
  getEffectiveSpectrumDomain,
  getSpectrumBounds,
  getSpectrumMinSpan,
  getSpectrumScaleMode,
} from "./spectrum/spectrumViewModel";
import type { RemovedCycle } from "./analysis/residualHistory";
import { nextBinSelection, findSpectrumBinIndex } from "./spectrum/binSelection";
import { FamilyTable, TableAction } from "./spectrum/familyTable";
import { applyVisibilityAction } from "./spectrum/familyVisibility";
import { singularTimeUnit, timeQuantity } from "./analysis/timeLabels";
import { applyThemeColors } from "./spectrum/chartHelpers";
import { removeD3Listeners } from "./ui/domLifecycle";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import VisualUpdateType = powerbi.VisualUpdateType;

/** Power BI lifecycle and interaction coordinator for the spectrum visual. */
export class Visual implements IVisual {
  private events: IVisualEventService;
  private formattingSettings = new VisualFormattingSettingsModel();
  private formattingSettingsService: FormattingSettingsService;
  private root: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private chrome: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private plotStage: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private statusBanner: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private emptyMessage: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private chartRenderer: ChartRenderer;
  private peakDrawer: PeakDrawer;
  private timeModelSettings: TimeModelSettings;
  private mathSettings: MathSettings;
  private chartSettings: ChartSettings;
  private familyNavigator: FamilyNavigator;
  private inspector: CycleInspector;
  private familyTable: FamilyTable;
  private selectionStatus: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private selectedIndex: number | null = null;
  private frequencySpacing = 0;
  private session = new SpectrumSession();
  private get residual(): ResidualLevel | null { return this.session.residual; }
  private get activeLevel(): ResidualLevel | null { return this.session.activeLevel; }
  private get levels(): ResidualLevel[] { return this.session.levels; }
  // Alternative display level showing only selected fitted oscillations; never part of the residual chain.
  private get isolated(): ResidualLevel | null { return this.session.isolated; }
  private get originalInspectorData(): InspectorData | null { return this.session.originalInspectorData; }
  private get compareOriginal(): boolean { return this.session.compareOriginal; }
  private processingOptions: ProcessingOptions | null = null;
  private peakMetadata: { diagnostics: import("./analysis/preparation").SeriesDiagnostics[]; policy: PreparationPolicy } | null = null;
  private host: powerbi.extensibility.visual.IVisualHost;
  private contextMenu: VisualContextMenu;
  private analysisCache = new AnalysisCache<(ContextMenuSelectionId | null)[]>();
  private sourceSelectionIds: (ContextMenuSelectionId | null)[] = [];
  private retainedDataView: powerbi.DataView | null = null;
  private destroyed = false;

  private zoomHistory = new ZoomHistory();
  private lastZoomConfigKey = "";
  private dragMode: DragMode = "zoom";
  private lastContext: RenderContext | null = null;

  constructor(options: VisualConstructorOptions) {
    this.host = options.host;
    this.events = options.host.eventService;
    this.formattingSettingsService = new FormattingSettingsService();
    const instanceId = this.host.instanceId;
    const rememberedUpdate = getRememberedVisualUpdate(instanceId);
    this.retainedDataView = rememberedUpdate?.dataViews?.[0] ?? null;

    const root = d3
      .select(options.element)
      .append("div")
      .classed("fobi-container", true);
    this.root = root;
    const selectionManager = this.host.createSelectionManager();
    this.contextMenu = new VisualContextMenu(root.node()!, selectionManager);
    try {
      applyThemeColors(root.node()!, this.host.colorPalette);
    } catch {
      // The stylesheet's default theme remains usable if the host palette is incomplete.
    }

    root.on("keydown.selection", (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (this.chartRenderer.cancelActiveDrag()) {
          event.stopPropagation();
          return;
        }
        if (this.selectedIndex !== null) {
          this.selectBin(null);
          this.chartRenderer.focus();
        }
      }
    });
    root.on("click.dismissOverlays", (event: MouseEvent) => {
      const target = event.target;
      if (this.familyTable.isOpen
        && !this.familyTable.contains(target)
        && !this.peakDrawer.containsTableButton(target)) {
        this.familyTable.close();
      }
      if (this.peakDrawer.rangePopoverOpen
        && !this.peakDrawer.containsRangePopover(target)
        && !this.peakDrawer.containsRangeButton(target)) {
        this.peakDrawer.closePopover(false);
      }
      if (this.peakDrawer.exportMenuOpen
        && !this.peakDrawer.containsExportMenu(target)
        && !this.peakDrawer.containsExportButton(target)) {
        this.peakDrawer.closeExportMenu(false);
      }
      const details = this.statusBanner.select<HTMLDetailsElement>("details").node();
      if (details?.open && target instanceof Node && !details.contains(target)) {
        details.open = false;
      }
    });
    root.on("click.clearSelection", (event: MouseEvent) => {
      if (event.target === root.node() || event.target === this.plotStage.node()) this.selectBin(null);
    });

    // Flex column header auto-measures wrapped toolbars/notes so the plot stage never collides with top chrome.
    this.chrome = root.append("div").classed("fobi-chrome", true).style("display", "none");
    const topRow = this.chrome.append("div").classed("fobi-chrome-row", true);
    const toolbarHost = topRow.append("div").classed("fobi-toolbar-host", true);
    const utilityGroup = topRow.append("div").classed("fobi-utility-group", true);
    const residualHost = this.chrome.append("div").classed("fobi-residual-host", true);
    const selectionRow = this.chrome.append("div").classed("fobi-selection-row", true);
    this.selectionStatus = selectionRow.append("div").classed("fobi-selection-status", true)
      .attr("role", "status").attr("aria-live", "polite");
    this.statusBanner = selectionRow.append("div").classed("fobi-status-banner", true);

    this.plotStage = root.append("div").classed("fobi-plot-stage", true);
    this.emptyMessage = this.plotStage.append("div").classed("fobi-empty-message", true)
      .attr("role", "status").attr("aria-live", "polite").style("display", "none");

    this.inspector = new CycleInspector(root, (values, mode, label, frequencies, cycles) =>
      this.analyzeLevel(values, mode, label, frequencies, cycles), {
      getDragMode: () => this.dragMode,
      setDragMode: (mode) => this.setDragMode(mode),
    }, (event, selectionId) => this.contextMenu.show(event, selectionId));
    this.familyNavigator = new FamilyNavigator();
    this.timeModelSettings = new TimeModelSettings(root, (object, property, value) => {
      if (this.destroyed) return;
      this.host.persistProperties({ merge: [{ objectName: object, selector: null, properties: { [property]: value } }] });
    }, () => {
      if (!this.destroyed) { this.mathSettings.close(); this.chartSettings.close(); }
    }, utilityGroup);
    this.mathSettings = new MathSettings(root, (object, properties) => {
      if (this.destroyed) return;
      this.host.persistProperties({ merge: [{ objectName: object, selector: null, properties }] });
    }, () => {
      if (!this.destroyed) { this.timeModelSettings.close(); this.chartSettings.close(); }
    }, () => {
      if (!this.destroyed) this.resetFormattingDefaults();
    }, utilityGroup);
    this.chartSettings = new ChartSettings(root, (object, properties) => {
      if (this.destroyed) return;
      this.host.persistProperties({ merge: [{ objectName: object, selector: null, properties }] });
    }, () => {
      if (!this.destroyed) { this.timeModelSettings.close(); this.mathSettings.close(); }
    }, () => {
      if (!this.destroyed) this.resetChartFormattingDefaults();
    }, utilityGroup);

    this.peakDrawer = new PeakDrawer(root, {
      onBack: () => this.stepBackZoom(),
      onZoomStep: (factor) => this.zoomSpectrumBy(factor),
      onFull: () => this.resetFullSpectrum(),
      onDragMode: (mode) => this.setDragMode(mode),
      onApplyRange: (domain) => this.applySpectrumRange(domain),
      onOriginal: () => this.restoreOriginal(),
      onTable: () => this.destroyed ? false : this.familyTable.toggle(),
      onBackLevel: () => this.backOneLevel(),
      onCompare: () => {
        if (this.destroyed) return;
        const comparingOriginal = this.session.toggleCompareOriginal();
        this.peakDrawer.setComparingOriginal(comparingOriginal);
        this.redraw();
      },
      onDownload: async (csv: string) => {
        if (this.destroyed) return false;
        const service = this.host.downloadService;
        if (!service) return false;
        try {
          const status = await service.exportStatus();
          if (this.destroyed || status !== powerbi.PrivilegeStatus.Allowed) return false;
          return await service.exportVisualsContent(csv, "fobi-spectrum.csv", "text/csv", "Fobi Spectrum CSV");
        } catch {
          return false;
        }
      },
    }, toolbarHost, residualHost, this.plotStage);
    this.peakDrawer.setDragMode(this.dragMode);

    this.chartRenderer = new ChartRenderer(this.plotStage, options.host, {
      getDragMode: () => this.dragMode,
      onPreview: (domain) => this.previewSpectrumZoom(domain),
      onCommit: (previous, next) => this.commitSpectrumZoom(previous, next),
      onZoomStep: (factor) => this.zoomSpectrumBy(factor),
      onPanStep: (fraction) => this.panSpectrumBy(fraction),
      onReset: () => this.resetFullSpectrum(),
      onBack: () => this.stepBackZoom(),
    }, (index, ensureSelected = false) => {
      this.selectBin(index, ensureSelected);
    });
    this.familyTable = new FamilyTable(root, (action) => this.tableAction(action),
      (id) => this.chartRenderer.familyColor(id, this.lastContext?.settings.colorHarmonics.value !== false));
    this.familyTable.setOnClose(() => this.peakDrawer.setTableOpen(false));
    // Reuse a retained update when the host recreates the container. Otherwise show
    // a neutral placeholder until Power BI supplies fields; Time model stays manual.
    if (rememberedUpdate) this.update(rememberedUpdate);
    else {
      let message = "Add Time or Index and one Values field.";
      try {
        const initial = analyzeVisualData(undefined, this.formattingSettings);
        this.mathSettings.update({ timeModel: initial.timeModel }, this.formattingSettings);
        this.chartSettings.update(this.formattingSettings);
        this.timeModelSettings.update(initial.timeModel);
        if (initial.kind === "blocked") message = initial.message;
      } catch {
        // Keep the placeholder usable if the host supplies incomplete settings.
      }
      this.showBlockedState(200, 150, message);
    }

    if (shouldRequestHostDataOnCreate(instanceId)) {
      try {
        this.host.refreshHostData();
      } catch {
        if (!rememberedUpdate) {
          this.emptyMessage.style("display", "flex").classed("fobi-placeholder", true)
            .text("Fobi could not request data from Power BI. Refresh the visual.");
        }
      }
    }
  }

  private get bins(): SpectrumBin[] { return this.activeLevel?.bins ?? this.lastContext?.bins ?? []; }

  private familyAt(index: number | null): number | null {
    return index === null ? null : this.lastContext?.familyView?.index.owners[index]?.harmonicGroup ?? null;
  }

  /** Select a family locally when a bin belongs to a detected peak lobe. */
  private selectBin(index: number | null, ensureSelected = false): void {
    const currentFamily = this.familyAt(this.selectedIndex);
    const requestedFamily = this.familyAt(index);
    const sameFamily = currentFamily !== null && currentFamily === requestedFamily;
    this.selectedIndex = sameFamily && !ensureSelected ? null
      : nextBinSelection(this.selectedIndex, index, ensureSelected);
    this.chartRenderer.setSelection(this.selectedIndex);
    this.updateSelectionDisplay();
  }

  private updateSelectionDisplay(): void {
    const view = this.lastContext?.familyView;
    const id = this.familyAt(this.selectedIndex);
    const family = view?.index.families.find((item) => item.id === id);
    this.selectionStatus.text("");
    this.peakDrawer.setFamilyCount(view?.index.families.length ?? 0);
    if (family && this.lastContext) {
      this.selectionStatus.append("span").classed("fobi-swatch", true)
        .style("background-color", this.chartRenderer.familyColor(family.id, this.lastContext.settings.colorHarmonics.value));
      this.selectionStatus.append("span").text(`Family #${family.id + 1} · ${Number((1 / family.fundamental).toPrecision(4))} cycles/${singularTimeUnit(this.lastContext.time.label)} · ${Number(family.fundamental.toPrecision(4))} ${this.lastContext.time.label}${family.uncertain ? " ?" : ""}${view?.hidden.has(family.id) ? " · hidden" : ""}`);
    } else if (this.selectedIndex !== null && this.bins[this.selectedIndex]) {
      this.selectionStatus.text(`Selected bin · ${Number(this.bins[this.selectedIndex].period.toPrecision(4))} ${this.lastContext?.time.label ?? ""}`);
    } else if (view?.index.families.length) {
      this.selectionStatus.append("span").classed("fobi-family-cue", true).attr("aria-hidden", "true");
      this.selectionStatus.append("span").classed("fobi-selection-hint", true)
        .text(this.root.node()?.classList.contains("fobi-high-contrast")
          ? "Click a marked family to inspect" : "Click a colored family to inspect");
    } else {
      this.selectionStatus.text("No peak families detected");
    }
    if (view?.index.families.length) this.selectionStatus.append("button").attr("type", "button")
      .classed("fobi-selection-link", true).text(family ? `Inspect family #${family.id + 1}` : "Inspect combined set")
      .attr("title", family ? `Open Cycle inspector for family ${family.id + 1}` : "Open Cycle inspector for a combined set of families")
      .on("click", () => this.inspector.open(family?.id ?? null));
    if (view && this.lastContext) {
      this.familyTable.setScale(this.lastContext.time.label, this.frequencySpacing,
        Math.max(0, ...this.bins.map((item) => item.power)));
      this.familyTable.update(view, id);
    }
  }

  private tableAction(action: TableAction): void {
    const view = this.lastContext?.familyView;
    if (!view) return;
    if ("id" in action && action.kind === "inspect") {
      this.inspector.open(action.id);
      return;
    }
    if ("bin" in action) {
      // Power BI can supply new bin objects with unchanged values on an update.
      const index = findSpectrumBinIndex(this.bins, action.bin);
      if (index < 0) return;
      this.selectBin(index, action.kind === "zoom");
      if (action.kind === "zoom" && this.lastContext) {
        this.familyTable.close();
        const pad = Math.max(this.lastContext.time.interval * 1.5, action.bin.period * 0.25);
        this.applySpectrumRange([Math.max(this.lastContext.time.interval * 1.5, action.bin.period - pad), action.bin.period + pad]);
        this.chartRenderer.focus();
      }
      return;
    }
    applyVisibilityAction(view, action);
    this.redraw();
  }

  public update(options: VisualUpdateOptions): void {
    this.events.renderingStarted(options);
    if (this.destroyed) {
      this.events.renderingFinished(options);
      return;
    }
    let width = 200;
    let height = 150;
    let phase = "update options";
    try {
      const dataViewUpdate = resolveDataViewUpdate(options, this.retainedDataView);
      this.retainedDataView = dataViewUpdate.retainedDataView;
      rememberVisualUpdate(this.host.instanceId, options, dataViewUpdate.dataView);
      const dataView = dataViewUpdate.dataView;
      const refreshHostData = shouldRequestHostDataRefresh(this.host.instanceId, options, dataView);

      width = Math.max(200, options.viewport.width);
      height = Math.max(150, options.viewport.height);
      // The host may not give the visual element a definite CSS height.
      this.root.style("width", width + "px").style("height", height + "px");
      phase = "theme colors";
      applyThemeColors(this.root.node()!, this.host.colorPalette);
      phase = "formatting settings";
      this.formattingSettings =
        this.formattingSettingsService.populateFormattingSettingsModel(
          VisualFormattingSettingsModel,
          dataView,
        );

      this.root.classed("fobi-compact", width < 500);
      phase = "data analysis";
      const { analysis, selectionIds } = this.analysisCache.resolve(
        dataView,
        this.formattingSettings,
        {
          isDataUpdate: (options.type & VisualUpdateType.Data) !== 0,
          allowIdentityReuse: (options.type & VisualUpdateType.Data) === 0,
        },
        () => analyzeVisualData(dataView, this.formattingSettings),
        (result) => result.kind === "ready"
          ? this.createSourceSelectionIds(dataView, result.primarySourceIndices)
          : [],
      );
      this.sourceSelectionIds = selectionIds;
      phase = "time model panel";
      this.mathSettings.update({ timeModel: analysis.timeModel, spectrum: analysis.kind === "ready" ? analysis.spectrumDetails : undefined }, this.formattingSettings);
      this.chartSettings.update(this.formattingSettings);
      this.timeModelSettings.update(analysis.timeModel);
      if (analysis.kind === "blocked") {
        this.showBlockedState(width, height, analysis.message);
        if (refreshHostData) this.host.refreshHostData();
        this.events.renderingFinished(options);
        return;
      }

      this.chrome.style("display", "flex");
      this.emptyMessage.classed("fobi-placeholder", false).style("display", "none");
      phase = "spectrum rendering";
      const { time, primary, options: procOpts, warnings } = analysis;
      const spec = this.formattingSettings.spectrumCard;
      const viewModel = deriveSpectrumUpdateViewModel(analysis, spec);
      if (this.lastZoomConfigKey && viewModel.zoomConfigKey !== this.lastZoomConfigKey) this.zoomHistory.clear();
      this.lastZoomConfigKey = viewModel.zoomConfigKey;
      this.frequencySpacing = viewModel.frequencySpacing;
      this.processingOptions = procOpts;
      this.peakMetadata = { diagnostics: analysis.diagnostics, policy: analysis.policy };
      const originalUpdate = this.session.setOriginal(viewModel.inspectorData, viewModel.originalKey);
      if (originalUpdate.changed) {
        this.selectedIndex = null;
        if (originalUpdate.hadActiveLevel) this.zoomHistory.clear();
      }
      this.configureInspector();
      this.peakDrawer.setResidualActive(this.activeLevel !== null, this.activeLevel?.label, this.activeLevel?.frequencies,
        procOpts.logTransform ? "log1p of nonnegative values" : "prepared values", this.levels.length, this.activeLevel?.cycles,
        this.isolated ? "isolated" : "residual");
      this.peakDrawer.setComparingOriginal(this.compareOriginal);
      this.updateDrawer(this.activeLevel?.bins ?? primary, time);
      const summary = `Interval: ${timeQuantity(Number(time.interval.toPrecision(4)), time.label)} • ${time.clock} • ${time.count} samples • Window: ${analysis.effectiveSegmentLength}`;
      // d3's property getter throws on an empty selection, and the banner has no notes until warnings appear.
      const notesOpen = this.statusBanner.select<HTMLDetailsElement>("details").node()?.open === true;
      this.statusBanner.selectAll("*").remove();
      this.statusBanner.text("").style("display", "inline-flex")
        .attr("title", summary)
        .classed("has-notes", warnings.length > 0)
        .append("span").classed("fobi-status-summary", true).text(summary);
      if (warnings.length) {
        const notes = this.statusBanner.append("details").classed("fobi-analysis-notes", true).property("open", notesOpen);
        notes.append("summary").text(`Analysis notes (${warnings.length})`);
        const content = notes.append("div").classed("fobi-status-notes", true);
        content.append("div").text("These notes do not block the analysis.");
        const list = content.append("ul");
        for (const warning of warnings) list.append("li").text(warning);
      }

      this.lastContext = {
        time,
        bins: primary,
        // Residual/original comparison is derived later from the original primary context.
        secondaryBins: [],
        primaryName: analysis.primaryName,
        secondaryName: "",
        width,
        height,
        settings: spec,
      };

      this.redraw();
      this.events.renderingFinished(options);
    } catch (error) {
      try {
        this.chrome.style("display", "none");
        this.timeModelSettings.close();
        this.mathSettings.close();
        this.chartSettings.close();
        this.statusBanner.style("display", "none");
        this.chartRenderer.showEmptyState(
          this.plotStage.node()?.clientWidth || width,
          this.plotStage.node()?.clientHeight || Math.max(80, height - 58),
          "",
        );
        this.emptyMessage.style("display", "block")
          .classed("fobi-placeholder", false)
          .text("Fobi could not render during " + phase + ". Refresh the visual or adjust the data and formatting settings.");
      } catch {
        // The host may detach the visual while the failure state is being rendered.
      }
      this.events.renderingFailed(options, String(error));
    }
  }

  private setDragMode(mode: DragMode): void {
    this.dragMode = mode;
    this.peakDrawer.setDragMode(mode);
  }

  private spectrumBounds(): ZoomDomain | null {
    return this.lastContext ? getSpectrumBounds(this.lastContext) : null;
  }

  private spectrumScaleMode(): ZoomScaleMode {
    return this.lastContext ? getSpectrumScaleMode(this.lastContext) : "linear";
  }

  private spectrumMinSpan(bounds: ZoomDomain): number {
    return this.lastContext ? getSpectrumMinSpan(this.lastContext, bounds) : 1;
  }

  private effectiveSpectrumDomain(bounds: ZoomDomain): ZoomDomain {
    return this.lastContext
      ? getEffectiveSpectrumDomain(this.lastContext, this.zoomHistory.current, bounds)
      : bounds;
  }

  private previewSpectrumZoom(domain: ZoomDomain): void {
    this.zoomHistory.current = [...domain];
    this.redraw(true);
  }

  private commitSpectrumZoom(previous: ZoomDomain, next: ZoomDomain): void {
    const bounds = this.spectrumBounds();
    if (!bounds) return;
    const clamped = clampZoomDomain(next, bounds, this.spectrumMinSpan(bounds), this.spectrumScaleMode());
    const storedPrevious = this.lastContext?.familyView?.domain &&
      isSameDomain(previous, this.lastContext.familyView.domain) &&
      !this.zoomHistory.canGoBack ? null : previous;
    this.zoomHistory.commit(storedPrevious, clamped);
    this.redraw(true);
  }

  private applySpectrumRange(domain: ZoomDomain): void {
    const bounds = this.spectrumBounds();
    if (!bounds) return;
    const mode = this.spectrumScaleMode();
    const clamped = clampZoomDomain(domain, bounds, this.spectrumMinSpan(bounds), mode);
    if (isSameDomain(this.effectiveSpectrumDomain(bounds), clamped)) return;
    this.zoomHistory.zoom(clamped);
    this.redraw();
  }

  private zoomSpectrumBy(factor: number): void {
    const bounds = this.spectrumBounds();
    if (!bounds) return;
    const mode = this.spectrumScaleMode();
    const current = this.effectiveSpectrumDomain(bounds);
    const next = stepZoomDomain(current, bounds, factor, this.spectrumMinSpan(bounds), mode, 0.5);
    if (!isSameDomain(current, next)) {
      this.zoomHistory.zoom(next);
      this.redraw();
    }
  }

  private panSpectrumBy(fraction: number): void {
    const bounds = this.spectrumBounds();
    if (!bounds) return;
    const mode = this.spectrumScaleMode();
    const current = this.effectiveSpectrumDomain(bounds);
    const next = panZoomDomain(current, bounds, fraction, mode);
    if (!isSameDomain(current, next)) {
      this.zoomHistory.zoom(next);
      this.redraw();
    }
  }

  private resetFullSpectrum(): void {
    const bounds = this.spectrumBounds();
    if (!bounds) return;
    const mode = this.spectrumScaleMode();
    const current = this.effectiveSpectrumDomain(bounds);
    if (isFullDomain(current, bounds, mode)) return;
    this.zoomHistory.zoom(bounds);
    this.redraw();
  }

  private resetFormattingDefaults(): void {
    this.host.persistProperties({
      merge: [
        {
          objectName: "time", selector: null, properties: {
            inputType: "auto", timestampMode: "auto", unit: "days", sampleInterval: 1, intervalUnit: "days",
            customLabel: "units", customSeconds: 1,
          },
        },
        {
          objectName: "preparation", selector: null, properties: {
            timeBasis: "calendar", duplicates: "reject", gaps: "reject", holidays: "",
            expectedIntervalMode: "auto", expectedInterval: 1, expectedUnit: "days", maxInterpolationGap: 3,
          },
        },
        {
          objectName: "processing", selector: null, properties: {
            logTransform: true, detrendMode: "linear", detrendWindow: 14,
            welchSegmentLengthAuto: false, welchSegmentLength: 128, welchOverlap: 0.5,
          },
        },
        {
          objectName: "spectrum", selector: null, properties: {
            normalizePower: false, maxPower: 0, powerScale: "sqrt", focusDominant: true,
            zoomSlider: true, logXAxis: false, minPeriod: 2, maxPeriod: 90,
            colorHarmonics: true, calendarSuggestions: true,
          },
        },
      ],
    });
  }

  private resetChartFormattingDefaults(): void {
    this.host.persistProperties({
      merge: [{
        objectName: "spectrum", selector: null, properties: {
          normalizePower: false, maxPower: 0, powerScale: "sqrt", focusDominant: true,
          zoomSlider: true, logXAxis: false, colorHarmonics: true,
        },
      }],
    });
  }

  private stepBackZoom(): void {
    if (!this.zoomHistory.canGoBack) return;
    this.zoomHistory.back();
    this.redraw();
  }

  /** Clear stale visual state whenever the current input cannot be displayed. */
  private showBlockedState(width: number, height: number, message: string): void {
    this.chrome.style("display", "none");
    this.clearInspection();
    this.peakDrawer.clear();
    this.familyTable.clear();
    this.familyNavigator.clear();
    this.zoomHistory.clear();
    this.statusBanner.style("display", "none");
    this.lastContext = null;
    this.chartRenderer.showEmptyState(
      this.plotStage.node()?.clientWidth || width,
      this.plotStage.node()?.clientHeight || Math.max(80, height - 58),
      "",
    );
    this.emptyMessage.style("display", "flex").classed("fobi-placeholder", true).text(message);
  }

  private clearInspection(): void {
    this.inspector.clear();
    this.selectedIndex = null;
    this.familyTable.clear();
    this.session.clear();
    this.processingOptions = null;
    this.peakMetadata = null;
    this.sourceSelectionIds = [];
    this.peakDrawer.setResidualActive(false);
  }

  private updateDrawer(bins: SpectrumBin[], time: RenderContext["time"]): void {
    if (!this.peakMetadata) return;
    this.peakDrawer.update(bins, time,
      this.peakMetadata.diagnostics, this.peakMetadata.policy);
  }

  /** Build host identities only for prepared slots with one unambiguous source row. */
  private createSourceSelectionIds(
    dataView: powerbi.DataView | undefined,
    sourceIndices: (number | null)[] | undefined,
  ): (ContextMenuSelectionId | null)[] {
    const indices = sourceIndices ?? [];
    const category = dataView?.categorical?.categories?.[0];
    const valueColumns = dataView?.categorical?.values;
    const valueColumn = valueColumns?.[0];
    if (!category || typeof this.host.createSelectionIdBuilder !== "function") {
      return indices.map(() => null);
    }
    return indices.map((sourceIndex) => {
      if (sourceIndex === null || sourceIndex < 0 || sourceIndex >= category.values.length) return null;
      try {
        const builder = this.host.createSelectionIdBuilder().withCategory(category, sourceIndex);
        if (valueColumns && valueColumn) builder.withSeries(valueColumns, valueColumn);
        return builder.createSelectionId();
      } catch {
        // Retain a category identity when a host cannot serialize the value-series portion.
        try {
          return this.host.createSelectionIdBuilder().withCategory(category, sourceIndex).createSelectionId();
        } catch {
          return null;
        }
      }
    });
  }

  /** Keep inspector inputs aligned with the spectrum currently displayed. */
  private configureInspector(): void {
    if (!this.originalInspectorData) return;
    const original = this.originalInspectorData;
    this.inspector.configure({
      ...original,
      values: this.activeLevel?.values ?? original.values,
      bins: this.activeLevel?.bins ?? original.bins,
      selectionIds: this.activeLevel === null ? this.sourceSelectionIds : undefined,
      level: this.levels.length,
      isolated: this.isolated !== null,
      originalVariation: signalVariation(original.values),
      removedCycles: this.residual?.cycles,
    });
  }

  /** Recompute the displayed primary spectrum either after subtracting fitted waves
   * (residual) or from just the selected fitted waves (isolated, without level/trend). */
  private analyzeLevel(
    values: number[], mode: AnalysisMode, label: string, frequencies: number[], cycles: RemovedCycle[],
  ): string | null {
    const context = this.lastContext;
    const processingOptions = this.processingOptions;
    const result = this.session.analyzeLevel({
      values, mode, label, frequencies, cycles, processingOptions,
      interval: context ? context.time.interval : null,
    });
    if (result.ok === false) return result.error;
    this.selectedIndex = null;
    this.peakDrawer.setComparingOriginal(false);
    this.configureInspector();
    this.zoomHistory.clear();
    this.familyNavigator.clear();
    const active = result.activeLevel;
    this.peakDrawer.setResidualActive(true, active.label, active.frequencies,
      processingOptions!.logTransform ? "log1p of nonnegative values" : "prepared values",
      this.levels.length, active.cycles ?? [], mode);
    this.updateDrawer(result.bins, context!.time);
    this.redraw();
    return null;
  }

  private restoreOriginal(): void {
    this.session.restoreOriginal();
    this.peakDrawer.setComparingOriginal(false);
    this.refreshLevel();
  }

  private backOneLevel(): void {
    this.session.backOneLevel();
    this.refreshLevel();
  }

  private refreshLevel(): void {
    this.session.refreshLevel();
    this.selectedIndex = null;
    this.zoomHistory.clear();
    this.familyNavigator.clear();
    this.configureInspector();
    this.peakDrawer.setResidualActive(Boolean(this.residual), this.residual?.label, this.residual?.frequencies,
      this.processingOptions?.logTransform ? "log1p of nonnegative values" : "prepared values", this.levels.length, this.residual?.cycles);
    if (this.lastContext) this.updateDrawer(this.residual?.bins ?? this.lastContext.bins, this.lastContext.time);
    this.redraw();
  }

  private redraw(preserveSlider = false): void {
    if (this.destroyed || !this.lastContext) return;
    const { settings, time } = this.lastContext;
    const displayBins = this.activeLevel?.bins ?? this.lastContext.bins;
    const bounds = getSpectrumBounds(this.lastContext);
    this.lastContext.familyView = this.familyNavigator.configure(
      displayBins, bounds, Boolean(settings.logXAxis?.value),
      time.label, !this.activeLevel && settings.focusDominant?.value !== false,
    );
    const redrawModel = deriveSpectrumRedrawModel(this.lastContext, this.zoomHistory.current);
    this.peakDrawer.setZoomState({
      canGoBack: this.zoomHistory.canGoBack,
      canReset: redrawModel.canReset,
      canZoomIn: redrawModel.canZoomIn,
      canZoomOut: redrawModel.canZoomOut,
      rangeLabel: redrawModel.rangeLabel,
      domain: redrawModel.domain,
      bounds: redrawModel.bounds,
      unit: time.label,
    });
    this.lastContext.selectedIndex = this.selectedIndex;
    // Measure after chrome text/banner updates so wrapped headers never overlap the SVG.
    const measuredWidth = this.plotStage.node()?.clientWidth || this.lastContext.width;
    this.familyTable.setWidth(Math.max(120, measuredWidth));
    this.updateSelectionDisplay();
    const chromeHeight = this.chrome.node()?.offsetHeight ?? 58;
    const measuredHeight = this.plotStage.node()?.clientHeight
      || Math.max(80, this.lastContext.height - chromeHeight);
    const renderContext = createSpectrumRenderContext({
      context: this.lastContext,
      measuredWidth,
      measuredHeight,
      activeLevel: this.activeLevel,
      isolated: this.isolated !== null,
      compareOriginal: this.compareOriginal,
    });
    this.chartRenderer.render(renderContext, this.zoomHistory.current, preserveSlider);
  }

  /** Release deferred work and interaction handles when Power BI removes this instance. */
  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.analysisCache.clear();
    this.timeModelSettings.dispose();
    this.mathSettings.dispose();
    this.chartSettings.dispose();
    this.contextMenu.dispose();
    this.chartRenderer.dispose();
    this.peakDrawer.dispose();
    this.inspector.dispose();
    removeD3Listeners(this.root);
  }

  public getFormattingModel(): powerbi.visuals.FormattingModel {
    return this.formattingSettingsService.buildFormattingModel(
      this.formattingSettings,
    );
  }
}

