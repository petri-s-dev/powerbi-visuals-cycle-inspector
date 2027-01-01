"use strict";

import powerbi from "powerbi-visuals-api";
import * as d3 from "d3";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";

import { SpectrumBin } from "./analysis/fourier";
import {
  CALCULATIONS_SPECTRUM_PROPERTIES,
  DISPLAY_SPECTRUM_PROPERTIES,
  VisualFormattingSettingsModel,
  formattingCardDefaults,
} from "./settings";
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
import { TimeModelSettings } from "./ui/timeModelSettings";
import { MathSettings } from "./ui/mathSettings";
import { ChartSettings } from "./ui/chartSettings";
import { analyzeVisualData } from "./analysis/visualAnalysis";
import { FamilyNavigator } from "./spectrum/familyNavigator";
import { DragMode } from "./ui/zoomHistory";
import { CycleInspector } from "./inspector/cycleInspector";
import { ResidualLevel } from "./analysis/residualLevels";
import {
  createSpectrumRenderContext,
  deriveSpectrumRedrawModel,
  deriveSpectrumUpdateViewModel,
  getSpectrumBounds,
} from "./spectrum/spectrumViewModel";
import { findSpectrumBinIndex } from "./spectrum/binLookup";
import { FamilyTable, TableAction } from "./spectrum/familyTable";
import { applyVisibilityAction } from "./spectrum/familyVisibility";
import { timeQuantity } from "./analysis/timeLabels";
import { applyThemeColors } from "./spectrum/chartHelpers";
import { removeD3Listeners } from "./ui/domLifecycle";
import { VisualChrome } from "./ui/visualChrome";
import { bindOverlayDismissal } from "./ui/overlayDismissal";
import { createSourceSelectionIds } from "./ui/sourceSelectionIds";
import { SpectrumZoomController } from "./spectrum/spectrumZoomController";
import { SpectrumAnalysisController } from "./spectrum/spectrumAnalysisController";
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
  private shell: VisualChrome;
  private chartRenderer: ChartRenderer;
  private peakDrawer: PeakDrawer;
  private timeModelSettings: TimeModelSettings;
  private mathSettings: MathSettings;
  private chartSettings: ChartSettings;
  private familyNavigator: FamilyNavigator;
  private inspector: CycleInspector;
  private familyTable: FamilyTable;
  private frequencySpacing = 0;
  private analysisState: SpectrumAnalysisController;
  private get activeLevel(): ResidualLevel | null { return this.analysisState.activeLevel; }
  // Alternative display level showing only selected fitted oscillations; never part of the residual chain.
  private get isolated(): ResidualLevel | null { return this.analysisState.isolated; }
  private get compareOriginal(): boolean { return this.analysisState.compareOriginal; }
  private host: powerbi.extensibility.visual.IVisualHost;
  private contextMenu: VisualContextMenu;
  private analysisCache = new AnalysisCache<(ContextMenuSelectionId | null)[]>();
  private retainedDataView: powerbi.DataView | null = null;
  private destroyed = false;

  private zoom: SpectrumZoomController;
  private lastZoomConfigKey = "";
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

    this.shell = new VisualChrome(root);
    this.zoom = new SpectrumZoomController({
      getContext: () => this.lastContext,
      redraw: (preserveSlider = false) => this.redraw(preserveSlider),
    });

    this.inspector = new CycleInspector(root, (values, mode, label, frequencies, cycles) =>
      this.analysisState.analyzeLevel(values, mode, label, frequencies, cycles), {
      getDragMode: () => this.zoom.dragMode,
      setDragMode: (mode) => this.setDragMode(mode),
    }, (event, selectionId) => this.contextMenu.show(event, selectionId));
    this.familyNavigator = new FamilyNavigator();
    this.timeModelSettings = new TimeModelSettings(root, (object, property, value) => {
      if (this.destroyed) return;
      this.host.persistProperties({ merge: [{ objectName: object, selector: null, properties: { [property]: value } }] });
    }, () => {
      if (!this.destroyed) { this.mathSettings.close(); this.chartSettings.close(); }
    }, this.shell.utilityGroup);
    this.mathSettings = new MathSettings(root, (object, properties) => {
      if (this.destroyed) return;
      this.host.persistProperties({ merge: [{ objectName: object, selector: null, properties }] });
    }, () => {
      if (!this.destroyed) { this.timeModelSettings.close(); this.chartSettings.close(); }
    }, () => {
      if (!this.destroyed) this.resetCalculationsDefaults();
    }, this.shell.utilityGroup);
    this.chartSettings = new ChartSettings(root, (object, properties) => {
      if (this.destroyed) return;
      this.host.persistProperties({ merge: [{ objectName: object, selector: null, properties }] });
    }, () => {
      if (!this.destroyed) { this.timeModelSettings.close(); this.mathSettings.close(); }
    }, () => {
      if (!this.destroyed) this.resetChartFormattingDefaults();
    }, this.shell.utilityGroup);

    this.peakDrawer = new PeakDrawer(root, {
      onBack: () => this.zoom.back(),
      onZoomStep: (factor) => this.zoom.zoomBy(factor),
      onFull: () => this.zoom.resetFull(),
      onDragMode: (mode) => this.setDragMode(mode),
      onApplyRange: (domain) => this.zoom.applyRange(domain),
      onOriginal: () => this.analysisState.restoreOriginal(),
      onTable: () => this.destroyed ? false : this.familyTable.toggle(),
      onCombined: () => {
        if (!this.destroyed) this.inspector.open(null);
      },
      onOvertones: () => {
        if (this.destroyed) return;
        const view = this.lastContext?.familyView;
        if (!view) return;
        applyVisibilityAction(view, { kind: "toggleOvertones" });
        this.redraw();
      },
      onBackLevel: () => this.analysisState.backOneLevel(),
      onCompare: () => {
        if (this.destroyed) return;
        this.analysisState.toggleCompareOriginal();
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
    }, this.shell.toolbarHost, this.shell.residualHost, this.shell.plotStage);
    this.peakDrawer.setDragMode(this.zoom.dragMode);

    this.chartRenderer = new ChartRenderer(this.shell.plotStage, options.host, {
      getDragMode: () => this.zoom.dragMode,
      onPreview: (domain) => this.zoom.preview(domain),
      onCommit: (previous, next) => this.zoom.commit(previous, next),
      onZoomStep: (factor) => this.zoom.zoomBy(factor),
      onPanStep: (fraction) => this.zoom.panBy(fraction),
      onReset: () => this.zoom.resetFull(),
      onBack: () => this.zoom.back(),
    }, (familyId) => {
      if (!this.destroyed) this.inspector.open(familyId);
    });
    this.familyTable = new FamilyTable(root, (action) => this.tableAction(action),
      (id) => this.chartRenderer.familyColor(id, this.lastContext?.settings.colorHarmonics.value !== false));
    this.familyTable.setOnClose(() => this.peakDrawer.setTableOpen(false));

    this.analysisState = new SpectrumAnalysisController({
      root,
      inspector: this.inspector,
      peakDrawer: this.peakDrawer,
      familyNavigator: this.familyNavigator,
      getContext: () => this.lastContext,
      getSettings: () => this.formattingSettings,
      clearZoom: () => this.zoom.clear(),
      redraw: () => this.redraw(),
    });
    bindOverlayDismissal(root, {
      cancelActiveDrag: () => this.chartRenderer.cancelActiveDrag(),
      familyTable: this.familyTable,
      peakDrawer: this.peakDrawer,
      closeNotes: () => this.shell.closeNotes(),
      closeNotesOutside: (target) => this.shell.closeNotesOutside(target),
    });
    // Keep plot shortcuts active from toolbar buttons, zoom controls and notes as well as the plot.
    root.on("keydown.fobiZoom", (event: KeyboardEvent) => {
      if (this.destroyed || this.inspector.isOpen()) return;
      const target = event.target as Element | null;
      if (target?.closest?.(".fobi-panel, .fobi-family-table, .fobi-range-popover, .fobi-export-menu")) return;
      this.chartRenderer.handleKeydown(event);
    });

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
          this.shell.showBlockedPlaceholder("Fobi could not request data from Power BI. Refresh the visual.");
        }
      }
    }
  }

  private get bins(): SpectrumBin[] { return this.activeLevel?.bins ?? this.lastContext?.bins ?? []; }

  private updateFamilyDisplay(): void {
    const view = this.lastContext?.familyView;
    this.peakDrawer.setFamilyCount(view?.index.families.length ?? 0);
    const hasOvertones = Boolean(view?.index.families.some((family) =>
      family.peaks.some((peak) => (peak.harmonicOrder ?? 1) > 1)));
    this.peakDrawer.setOvertonesState(!(view?.fundamentalsOnly ?? false), hasOvertones);
    if (view && this.lastContext) {
      this.familyTable.setScale(this.lastContext.time.label, this.frequencySpacing,
        Math.max(0, ...this.bins.map((item) => item.power)));
      this.familyTable.update(view);
    }
  }

  private tableAction(action: TableAction): void {
    const view = this.lastContext?.familyView;
    if (!view) return;
    if (action.kind === "inspect") {
      this.inspector.open(action.id);
      return;
    }
    if ("bin" in action) {
      // Power BI can supply new bin objects with unchanged values on an update.
      const index = findSpectrumBinIndex(this.bins, action.bin);
      if (index < 0 || !this.lastContext) return;
      this.familyTable.close();
      const pad = Math.max(this.lastContext.time.interval * 1.5, action.bin.period * 0.25);
      this.zoom.applyRange([Math.max(this.lastContext.time.interval * 1.5, action.bin.period - pad), action.bin.period + pad]);
      this.chartRenderer.focus();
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
          ? createSourceSelectionIds(this.host, dataView, result.primarySourceIndices)
          : [],
      );
      this.analysisState.setSourceSelectionIds(selectionIds);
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

      this.shell.showContent();
      phase = "spectrum rendering";
      const { time, primary, options: procOpts, warnings } = analysis;
      const spec = this.formattingSettings.spectrumCard;
      const viewModel = deriveSpectrumUpdateViewModel(analysis, spec);
      if (this.lastZoomConfigKey && viewModel.zoomConfigKey !== this.lastZoomConfigKey) this.zoom.clear();
      this.lastZoomConfigKey = viewModel.zoomConfigKey;
      this.frequencySpacing = viewModel.frequencySpacing;
      this.analysisState.setInputs(procOpts, { diagnostics: analysis.diagnostics, policy: analysis.policy });
      const originalUpdate = this.analysisState.setOriginal(viewModel.analysisData, viewModel.originalKey);
      if (originalUpdate.changed && originalUpdate.hadActiveLevel) this.zoom.clear();
      this.analysisState.configureInspector();
      this.analysisState.showActiveLevel(primary, time);
      const summary = `Interval: ${timeQuantity(Number(time.interval.toPrecision(4)), time.label)} • ${time.clock} • ${time.count} samples • Window: ${analysis.effectiveSegmentLength}`;
      this.shell.updateStatus(summary, warnings);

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
        markers: this.formattingSettings.markersCard,
      };

      this.redraw();
      this.events.renderingFinished(options);
    } catch (error) {
      try {
        this.shell.hideChrome();
        this.timeModelSettings.close();
        this.mathSettings.close();
        this.chartSettings.close();
        this.shell.hideStatus();
        const plotSize = this.shell.plotStageSize(width, height);
        this.chartRenderer.showEmptyState(plotSize.width, plotSize.height, "");
        this.shell.showErrorPlaceholder(
          "Fobi could not render during " + phase + ". Refresh the visual or adjust the data and formatting settings.",
        );
      } catch {
        // The host may detach the visual while the failure state is being rendered.
      }
      this.events.renderingFailed(options, String(error));
    }
  }

  private setDragMode(mode: DragMode): void {
    this.zoom.setDragMode(mode);
    this.peakDrawer.setDragMode(mode);
  }

  private resetCalculationsDefaults(): void {
    const defaults = new VisualFormattingSettingsModel();
    this.host.persistProperties({
      merge: [
        formattingCardDefaults(defaults.processingCard),
        formattingCardDefaults(defaults.spectrumCard, CALCULATIONS_SPECTRUM_PROPERTIES),
      ],
    });
  }

  private resetChartFormattingDefaults(): void {
    const defaults = new VisualFormattingSettingsModel();
    this.host.persistProperties({
      merge: [formattingCardDefaults(defaults.spectrumCard, DISPLAY_SPECTRUM_PROPERTIES)],
    });
  }

  /** Clear stale visual state whenever the current input cannot be displayed. */
  private showBlockedState(width: number, height: number, message: string): void {
    this.shell.hideChrome();
    this.clearInspection();
    this.peakDrawer.clear();
    this.familyTable.clear();
    this.familyNavigator.clear();
    this.zoom.clear();
    this.shell.hideStatus();
    this.lastContext = null;
    const plotSize = this.shell.plotStageSize(width, height);
    this.chartRenderer.showEmptyState(plotSize.width, plotSize.height, "");
    this.shell.showBlockedPlaceholder(message);
  }

  private clearInspection(): void {
    this.inspector.clear();
    this.familyTable.clear();
    this.analysisState.clear();
    this.peakDrawer.setResidualActive(false);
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
    const redrawModel = deriveSpectrumRedrawModel(this.lastContext, this.zoom.current);
    this.peakDrawer.setZoomState({
      canGoBack: this.zoom.canGoBack,
      canReset: redrawModel.canReset,
      canZoomIn: redrawModel.canZoomIn,
      canZoomOut: redrawModel.canZoomOut,
      rangeLabel: redrawModel.rangeLabel,
      domain: redrawModel.domain,
      bounds: redrawModel.bounds,
      unit: time.label,
    });
    // Measure after chrome text/banner updates so wrapped headers never overlap the SVG.
    const measuredWidth = this.shell.plotStage.node()?.clientWidth || this.lastContext.width;
    this.familyTable.setWidth(Math.max(120, measuredWidth));
    this.updateFamilyDisplay();
    const chromeHeight = this.shell.chrome.node()?.offsetHeight ?? 58;
    const measuredHeight = this.shell.plotStage.node()?.clientHeight
      || Math.max(80, this.lastContext.height - chromeHeight);
    const renderContext = createSpectrumRenderContext({
      context: this.lastContext,
      measuredWidth,
      measuredHeight,
      activeLevel: this.activeLevel,
      isolated: this.isolated !== null,
      compareOriginal: this.compareOriginal,
    });
    this.chartRenderer.render(renderContext, this.zoom.current, preserveSlider);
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
