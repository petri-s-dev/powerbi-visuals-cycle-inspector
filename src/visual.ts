"use strict";

import powerbi from "powerbi-visuals-api";
import * as d3 from "d3";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";

import { computeUniformSpectrum, SpectrumBin, transformSamples, ProcessingOptions } from "./fourier";
import { VisualFormattingSettingsModel } from "./settings";
import {
  getRememberedVisualUpdate,
  rememberVisualUpdate,
  resolveDataViewUpdate,
  shouldRequestHostDataOnCreate,
  shouldRequestHostDataRefresh,
  shouldWaitForHostData,
} from "./dataViewLifecycle";
import { ChartRenderer, RenderContext } from "./chartRenderer";
import { AnalysisCache } from "./analysisCache";
import { VisualContextMenu } from "./contextMenu";
import type { ContextMenuSelectionId } from "./contextMenu";
import { PeakDrawer } from "./peakDrawer";
import type { PreparationPolicy } from "./preparation";
import { GuidedSetup } from "./guidedSetup";
import { MathSettings } from "./mathSettings";
import { analyzeVisualData } from "./visualAnalysis";
import { FamilyNavigator } from "./familyNavigator";
import {
  DragMode,
  ZOOM_STEP_FACTOR,
  ZoomDomain,
  ZoomHistory,
  ZoomScaleMode,
  clampZoomDomain,
  formatZoomRange,
  isFullDomain,
  isSameDomain,
  panZoomDomain,
  stepZoomDomain,
} from "./zoomHistory";
import { AnalysisMode, CycleInspector, InspectorData } from "./cycleInspector";
import { MAX_RESIDUAL_LEVELS, ResidualLevel, signalVariation } from "./residualLevels";
import { RemovedCycle, repeatsRemovedCycle } from "./residualHistory";
import { nextBinSelection, findSpectrumBinIndex } from "./binSelection";
import { FamilyTable, TableAction } from "./familyTable";
import { applyVisibilityAction } from "./familyVisibility";
import { singularTimeUnit, timeQuantity } from "./timeLabels";
import { applyThemeColors } from "./chartHelpers";
import { removeD3Listeners } from "./domLifecycle";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import VisualUpdateType = powerbi.VisualUpdateType;

const INITIAL_SETUP_FALLBACK_DELAY_MS = 1500;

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
  private guidedSetup: GuidedSetup;
  private mathSettings: MathSettings;
  private familyNavigator: FamilyNavigator;
  private inspector: CycleInspector;
  private familyTable: FamilyTable;
  private selectionStatus: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private selectedIndex: number | null = null;
  private frequencySpacing = 0;
  private levels: ResidualLevel[] = [];
  // Alternative display level showing only selected fitted oscillations; never part of the residual chain.
  private isolated: ResidualLevel | null = null;
  private originalInspectorData: InspectorData | null = null;
  private originalKey = "";
  private compareOriginal = false;
  private get residual(): ResidualLevel | null { return this.levels[this.levels.length - 1] ?? null; }
  private get activeLevel(): ResidualLevel | null { return this.isolated ?? this.residual; }
  private processingOptions: ProcessingOptions | null = null;
  private peakMetadata: { diagnostics: import("./preparation").SeriesDiagnostics[]; policy: PreparationPolicy } | null = null;
  private host: powerbi.extensibility.visual.IVisualHost;
  private contextMenu: VisualContextMenu;
  private analysisCache = new AnalysisCache<(ContextMenuSelectionId | null)[]>();
  private sourceSelectionIds: (ContextMenuSelectionId | null)[] = [];
  private lastOptions: VisualUpdateOptions | null = null;
  private retainedDataView: powerbi.DataView | null = null;
  private initialSetupTimer: ReturnType<typeof setTimeout> | null = null;
  private initialSetupFallbackOptions: VisualUpdateOptions | null = null;
  private localConfirmation = "";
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
    this.chrome = root.append("div").classed("fobi-chrome", true);
    const topRow = this.chrome.append("div").classed("fobi-chrome-row", true);
    const toolbarHost = topRow.append("div").classed("fobi-toolbar-host", true);
    const utilityGroup = topRow.append("div").classed("fobi-utility-group", true);
    const residualHost = this.chrome.append("div").classed("fobi-residual-host", true);
    const selectionRow = this.chrome.append("div").classed("fobi-selection-row", true);
    this.selectionStatus = selectionRow.append("div").classed("fobi-selection-status", true)
      .attr("role", "status").attr("aria-live", "polite");
    this.statusBanner = selectionRow.append("div").classed("fobi-status-banner", true);

    this.plotStage = root.append("div").classed("fobi-plot-stage", true);
    this.emptyMessage = this.plotStage.append("div").classed("fobi-empty-message fobi-loading", true)
      .attr("role", "status").attr("aria-live", "polite");
    this.showLoadingState();

    this.inspector = new CycleInspector(root, (values, mode, label, frequencies, cycles) =>
      this.analyzeLevel(values, mode, label, frequencies, cycles), {
      getDragMode: () => this.dragMode,
      setDragMode: (mode) => this.setDragMode(mode),
    }, (event, selectionId) => this.contextMenu.show(event, selectionId));
    this.familyNavigator = new FamilyNavigator();
    this.guidedSetup = new GuidedSetup(root, (object, property, value) => {
      if (this.destroyed) return;
      this.host.persistProperties({ merge: [{ objectName: object, selector: null, properties: { [property]: value } }] });
    }, (key) => {
      if (this.destroyed) return;
      this.localConfirmation = key;
      this.host.persistProperties({ merge: [{
        objectName: "setup", selector: null, properties: { confirmation: key },
      }] });
      if (this.lastOptions) this.update(this.lastOptions);
    }, () => {
      if (!this.destroyed) this.mathSettings.close();
    }, utilityGroup);
    this.mathSettings = new MathSettings(root, (object, property, value) => {
      if (this.destroyed) return;
      this.host.persistProperties({ merge: [{ objectName: object, selector: null, properties: { [property]: value } }] });
    }, () => {
      if (!this.destroyed) this.guidedSetup.close();
    }, () => {
      if (!this.destroyed) this.guidedSetup.show();
    }, () => {
      if (!this.destroyed) this.resetFormattingDefaults();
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
        this.compareOriginal = !this.compareOriginal;
        this.peakDrawer.setComparingOriginal(this.compareOriginal);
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
    // Reuse a retained update when the host recreates the container. Without one,
    // render Data Setup synchronously; delayed fallback is only needed after a loading update.
    if (rememberedUpdate) this.update(rememberedUpdate);
    else {
      try {
        this.showInitialDataSetup();
      } catch {
        this.showInitialSetupError();
      }
    }

    if (shouldRequestHostDataOnCreate(instanceId)) {
      try {
        this.host.refreshHostData();
      } catch {
        if (!rememberedUpdate) {
          this.emptyMessage.classed("fobi-loading", false)
            .text("Fobi could not request data from Power BI. Refresh the visual.");
        }
      }
    }
  }

  /** Show field-binding guidance when the host does not deliver a first data update. */
  private showInitialDataSetup(): void {
    if (this.destroyed) return;
    const analysis = analyzeVisualData(undefined, this.formattingSettings, this.localConfirmation);
    this.mathSettings.update({ setup: analysis.setup }, this.formattingSettings);
    this.guidedSetup.update(analysis.setup);
    if (analysis.kind === "blocked") this.showBlockedState(200, 150, analysis.message);
  }

  private showInitialSetupError(): void {
    try {
      this.emptyMessage.style("display", "block").classed("fobi-loading", false)
        .text("Fobi could not prepare Data Setup. Refresh the visual or check the field bindings.");
    } catch {
      // The host may detach the visual while the fallback is being rendered.
    }
  }

  private showLoadingState(): void {
    if (this.destroyed) return;
    this.emptyMessage.style("display", "flex").classed("fobi-loading", true).text("");
    const loadingCard = this.emptyMessage.append("div").classed("fobi-loading-card", true);
    loadingCard.append("span").classed("fobi-loading-indicator", true).attr("aria-hidden", "true");
    loadingCard.append("span").text("Loading visual data…");
  }

  private scheduleInitialSetupFallback(): void {
    const options = this.lastOptions;
    if (this.destroyed || !options) return;
    this.initialSetupFallbackOptions = options;
    if (this.initialSetupTimer !== null) return;
    this.initialSetupTimer = setTimeout(() => {
      this.initialSetupTimer = null;
      const fallbackOptions = this.initialSetupFallbackOptions;
      this.initialSetupFallbackOptions = null;
      if (this.destroyed || !fallbackOptions) return;
      this.renderInitialSetupFallback(fallbackOptions);
    }, INITIAL_SETUP_FALLBACK_DELAY_MS);
  }

  /** Render deferred setup in its own event cycle so exports cannot catch a partial transition. */
  private renderInitialSetupFallback(options: VisualUpdateOptions): void {
    this.events.renderingStarted(options);
    try {
      this.showInitialDataSetup();
      this.events.renderingFinished(options);
    } catch (error) {
      this.showInitialSetupError();
      this.events.renderingFailed(options, String(error));
    }
  }

  private clearInitialSetupFallback(): void {
    if (this.initialSetupTimer !== null) {
      clearTimeout(this.initialSetupTimer);
      this.initialSetupTimer = null;
    }
    this.initialSetupFallbackOptions = null;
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
    this.lastOptions = options;
    let width = 200;
    let height = 150;
    let phase = "update options";
    try {
      const dataViewUpdate = resolveDataViewUpdate(options, this.retainedDataView);
      this.retainedDataView = dataViewUpdate.retainedDataView;
      rememberVisualUpdate(this.host.instanceId, options, dataViewUpdate.dataView);
      const dataView = dataViewUpdate.dataView;
      const refreshHostData = shouldRequestHostDataRefresh(this.host.instanceId, options, dataView);
      const waitForHostData = shouldWaitForHostData(options, dataView);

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
        this.localConfirmation,
        {
          isDataUpdate: (options.type & VisualUpdateType.Data) !== 0,
          allowIdentityReuse: (options.type & VisualUpdateType.Data) === 0,
        },
        () => analyzeVisualData(dataView, this.formattingSettings, this.localConfirmation),
        (result) => result.kind === "ready"
          ? this.createSourceSelectionIds(dataView, result.primarySourceIndices)
          : [],
      );
      this.sourceSelectionIds = selectionIds;
      phase = "setup panel";
      if (analysis.kind === "blocked" && waitForHostData) {
        // Theme and high-contrast updates can arrive before the host supplies the DataView.
        // Close the setup panel so only the loading indicator shows while waiting for host data.
        this.guidedSetup.close();
        this.mathSettings.close();
        this.showLoadingState();
        this.scheduleInitialSetupFallback();
        if (refreshHostData) this.host.refreshHostData();
        this.events.renderingFinished(options);
        return;
      }

      this.clearInitialSetupFallback();
      this.mathSettings.update({ setup: analysis.setup, spectrum: analysis.kind === "ready" ? analysis.spectrumDetails : undefined }, this.formattingSettings);
      this.guidedSetup.update(analysis.setup);
      if (analysis.kind === "blocked") {
        this.showBlockedState(width, height, analysis.message);
        if (refreshHostData) this.host.refreshHostData();
        this.events.renderingFinished(options);
        return;
      }

      this.emptyMessage.style("display", "none");
      phase = "spectrum rendering";
      // Preserve confirmations saved by earlier versions when the grid is unchanged.
      const stored = dataView?.metadata?.objects?.setup?.confirmation;
      if (stored && stored !== analysis.setup.key) {
        this.host.persistProperties({ merge: [{ objectName: "setup", selector: null, properties: { confirmation: analysis.setup.key } }] });
      }
      // A style or theme update can omit metadata.objects; remember the confirmed grid locally too.
      this.localConfirmation = analysis.setup.key;
      const { time, primary, secondary, options: procOpts, warnings } = analysis;
      const secBins = secondary;
      const spec = this.formattingSettings.spectrumCard;
      const zoomConfigKey = JSON.stringify([
        time.label, time.interval,
        Math.max(2, spec.minPeriod.value || 2),
        Math.max(Math.max(2, spec.minPeriod.value || 2) + 1, spec.maxPeriod.value || 90),
        Boolean(spec.logXAxis?.value),
      ]);
      if (this.lastZoomConfigKey && zoomConfigKey !== this.lastZoomConfigKey) this.zoomHistory.clear();
      this.lastZoomConfigKey = zoomConfigKey;
      this.frequencySpacing = 1 / (analysis.effectiveSegmentLength * time.interval);
      this.processingOptions = procOpts;
      this.peakMetadata = { diagnostics: analysis.diagnostics, policy: analysis.policy };
      const inspectorData: InspectorData = {
        values: transformSamples(analysis.primaryValues, procOpts.logTransform),
        filledSlots: analysis.primaryFilledSlots,
        logTransform: procOpts.logTransform,
        bins: primary, time, policy: analysis.policy,
        segmentLength: analysis.effectiveSegmentLength,
        calendarSuggestions: spec.calendarSuggestions.value,
        showZoomSlider: spec.zoomSlider?.value !== false,
        basis: procOpts.logTransform ? "log1p of nonnegative values; negatives clipped" : "prepared values",
      };
      const originalKey = JSON.stringify([inspectorData.values, inspectorData.filledSlots,
        primary.map((b) => [b.frequency, b.power, b.harmonicGroup]), time, inspectorData.basis, analysis.policy]);
      if (originalKey !== this.originalKey) {
        this.selectedIndex = null;
        if (this.activeLevel) this.zoomHistory.clear();
        this.levels = [];
        this.isolated = null;
        this.compareOriginal = false;
      }
      this.originalKey = originalKey;
      this.originalInspectorData = inspectorData;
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
        const notes = this.statusBanner.append("details").property("open", notesOpen);
        notes.append("summary").text(`Analysis notes (${warnings.length})`);
        const content = notes.append("div").classed("fobi-status-notes", true);
        content.append("div").text("These notes do not block the analysis. Details are also available in Data Setup.");
        const list = content.append("ul");
        for (const warning of warnings) list.append("li").text(warning);
      }

      this.lastContext = {
        time,
        bins: primary,
        secondaryBins: secBins,
        primaryName: analysis.primaryName,
        secondaryName: analysis.secondaryName,
        width,
        height,
        settings: spec,
      };

      this.redraw();
      this.events.renderingFinished(options);
    } catch (error) {
      this.clearInitialSetupFallback();
      try {
        this.guidedSetup.close();
        this.mathSettings.close();
        this.statusBanner.style("display", "none");
        this.chartRenderer.showEmptyState(
          this.plotStage.node()?.clientWidth || width,
          this.plotStage.node()?.clientHeight || Math.max(80, height - 58),
          "",
        );
        this.emptyMessage.style("display", "block")
          .classed("fobi-loading", false)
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
    if (!this.lastContext) return null;
    const { settings, time } = this.lastContext;
    const min = Math.max(2, settings.minPeriod.value || 2);
    const max = Math.max(min + 1, settings.maxPeriod.value || 90);
    return [min * time.interval, max * time.interval];
  }

  private spectrumScaleMode(): ZoomScaleMode {
    return this.lastContext?.settings.logXAxis?.value ? "log" : "linear";
  }

  private spectrumMinSpan(bounds: ZoomDomain): number {
    if (!this.lastContext) return 1;
    return Math.max(this.lastContext.time.interval, (bounds[1] - bounds[0]) / 200);
  }

  private effectiveSpectrumDomain(bounds: ZoomDomain): ZoomDomain {
    return this.zoomHistory.current ?? this.lastContext?.familyView?.domain ?? bounds;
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
            timestampMode: "auto", unit: "days", sampleInterval: 1, intervalUnit: "days",
            customLabel: "units", customSeconds: 1,
          },
        },
        {
          objectName: "preparation", selector: null, properties: {
            timeBasis: "calendar", duplicates: "reject", gaps: "reject", holidays: "",
            expectedInterval: 0, expectedUnit: "days", maxInterpolationGap: 3,
          },
        },
        {
          objectName: "processing", selector: null, properties: {
            logTransform: true, detrendMode: "linear", detrendWindow: 14,
            welchSegmentLength: 128, welchOverlap: 0.5,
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

  private stepBackZoom(): void {
    if (!this.zoomHistory.canGoBack) return;
    this.zoomHistory.back();
    this.redraw();
  }

  /** Clear stale visual state whenever the current input cannot be displayed. */
  private showBlockedState(width: number, height: number, message: string): void {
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
    this.emptyMessage.style("display", "block").classed("fobi-loading", false).text(message);
  }

  private clearInspection(): void {
    this.inspector.clear();
    this.selectedIndex = null;
    this.familyTable.clear();
    this.levels = [];
    this.isolated = null;
    this.originalInspectorData = null;
    this.originalKey = "";
    this.compareOriginal = false;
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
    if (!this.processingOptions || !this.lastContext) return "The prepared signal is unavailable.";
    if (mode === "residual") {
      if (this.levels.length >= MAX_RESIDUAL_LEVELS) return "The maximum of three residual levels has been reached.";
      if (repeatsRemovedCycle(frequencies, this.residual?.cycles ?? [], this.lastContext.time.interval))
        return "A selected frequency has already been subtracted.";
    }
    // Isolated oscillations are already detrended and signed around zero; re-applying
    // log1p or detrending would distort or clip the reconstructed waves.
    const options = mode === "isolated"
      ? { ...this.processingOptions, logTransform: false, detrendMode: "none" as const }
      : { ...this.processingOptions, logTransform: false };
    const result = computeUniformSpectrum(values, options, this.lastContext.time.interval);
    if (!result.bins.length) return result.warnings.join(" ") || "No spectrum is available.";
    this.selectedIndex = null;
    if (mode === "residual") {
      const removed = [...(this.residual?.frequencies ?? []), ...frequencies];
      const history = [...(this.residual?.cycles ?? []), ...cycles];
      this.levels.push({ values, bins: result.bins, label: `Residual ${this.levels.length + 1} · after ${label}`, frequencies: removed, cycles: history });
    } else {
      this.isolated = { values, bins: result.bins, label, frequencies, cycles };
    }
    this.compareOriginal = false;
    this.peakDrawer.setComparingOriginal(false);
    this.configureInspector();
    this.zoomHistory.clear();
    this.familyNavigator.clear();
    const active = this.activeLevel!;
    this.peakDrawer.setResidualActive(true, active.label, active.frequencies,
      this.processingOptions.logTransform ? "log1p of nonnegative values" : "prepared values",
      this.levels.length, active.cycles ?? [], mode);
    this.updateDrawer(result.bins, this.lastContext.time);
    this.redraw();
    return null;
  }

  private restoreOriginal(): void {
    this.levels = [];
    this.compareOriginal = false;
    this.peakDrawer.setComparingOriginal(false);
    this.refreshLevel();
  }

  private backOneLevel(): void {
    this.levels.pop();
    this.refreshLevel();
  }

  private refreshLevel(): void {
    // Leaving an isolated view returns to the residual level it was derived from.
    this.isolated = null;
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
    const bins = this.activeLevel?.bins ?? this.lastContext.bins;
    const min = Math.max(2, settings.minPeriod.value || 2);
    const max = Math.max(min + 1, settings.maxPeriod.value || 90);
    const bounds: ZoomDomain = [min * time.interval, max * time.interval];
    const mode: ZoomScaleMode = settings.logXAxis?.value ? "log" : "linear";
    this.lastContext.familyView = this.familyNavigator.configure(
      bins, bounds, Boolean(settings.logXAxis?.value),
      time.label, !this.activeLevel && settings.focusDominant?.value !== false,
    );
    const effective = this.zoomHistory.current ?? this.lastContext.familyView.domain ?? bounds;
    const minSpan = Math.max(time.interval, (bounds[1] - bounds[0]) / 200);
    const zoomedOut = stepZoomDomain(effective, bounds, ZOOM_STEP_FACTOR, minSpan, mode, 0.5);
    const zoomedIn = stepZoomDomain(effective, bounds, 1 / ZOOM_STEP_FACTOR, minSpan, mode, 0.5);
    this.peakDrawer.setZoomState({
      canGoBack: this.zoomHistory.canGoBack,
      canReset: !isFullDomain(effective, bounds, mode),
      canZoomIn: !isSameDomain(effective, zoomedIn),
      canZoomOut: !isSameDomain(effective, zoomedOut),
      rangeLabel: formatZoomRange(effective, time.label),
      domain: effective,
      bounds,
      unit: time.label,
    });
    this.lastContext.selectedIndex = this.selectedIndex;
    // Measure after chrome text/banner updates so wrapped headers never overlap the SVG.
    const measuredW = this.plotStage.node()?.clientWidth || this.lastContext.width;
    this.familyTable.setWidth(Math.max(120, measuredW));
    this.updateSelectionDisplay();
    const chromeH = this.chrome.node()?.offsetHeight ?? 58;
    const measuredH = this.plotStage.node()?.clientHeight || Math.max(80, this.lastContext.height - chromeH);
    const renderCtx: RenderContext = {
      ...this.lastContext,
      width: Math.max(120, measuredW),
      height: Math.max(80, measuredH),
    };
    this.chartRenderer.render(this.activeLevel ? {
      ...renderCtx, bins, secondaryBins: this.compareOriginal && !this.isolated ? this.lastContext.bins : [],
      primaryName: this.activeLevel.label,
      secondaryName: this.compareOriginal && !this.isolated ? `Original · ${this.lastContext.primaryName}` : "",
      settings: { ...settings, normalizePower: { value: false } }, comparisonSameScale: true,
    } : renderCtx, this.zoomHistory.current, preserveSlider);
  }

  /** Release deferred work and interaction handles when Power BI removes this instance. */
  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearInitialSetupFallback();
    this.analysisCache.clear();
    this.contextMenu.dispose();
    this.chartRenderer.dispose();
    this.peakDrawer.dispose();
    this.inspector.dispose();
    removeD3Listeners(this.root);
    this.lastOptions = null;
  }

  public getFormattingModel(): powerbi.visuals.FormattingModel {
    return this.formattingSettingsService.buildFormattingModel(
      this.formattingSettings,
    );
  }
}

