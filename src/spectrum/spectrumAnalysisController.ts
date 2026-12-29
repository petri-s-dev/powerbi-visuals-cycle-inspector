import type * as d3 from "d3";
import type { ProcessingOptions, SpectrumBin } from "../analysis/fourier";
import type { AnalysisMode, CycleAnalysisInput } from "../analysis/cycleAnalysis";
import type { PreparationPolicy, SeriesDiagnostics } from "../analysis/preparation";
import type { RemovedCycle } from "../analysis/residualHistory";
import { ResidualLevel, signalVariation } from "../analysis/residualLevels";
import type { VisualFormattingSettingsModel } from "../settings";
import type { CycleInspector } from "../inspector/cycleInspector";
import type { InspectorOptions } from "../inspector/inspectorModel";
import type { FamilyNavigator } from "./familyNavigator";
import type { PeakDrawer } from "./peakDrawer";
import type { RenderContext } from "./chartRenderer";
import { SpectrumSession } from "./spectrumSession";
import type { ContextMenuSelectionId } from "../ui/contextMenu";

type DivSelection = d3.Selection<HTMLDivElement, unknown, null, undefined>;

export interface SpectrumAnalysisControllerOptions {
  root: DivSelection;
  inspector: CycleInspector;
  peakDrawer: PeakDrawer;
  familyNavigator: FamilyNavigator;
  getContext: () => RenderContext | null;
  getSettings: () => VisualFormattingSettingsModel;
  clearZoom: () => void;
  redraw: () => void;
}

interface PeakMetadata {
  diagnostics: SeriesDiagnostics[];
  policy: PreparationPolicy;
}

/**
 * Owns the spectrum session and keeps inspector, drawer and zoom state in sync
 * when residual or isolated levels are analyzed, restored or stepped back.
 */
export class SpectrumAnalysisController {
  private readonly session = new SpectrumSession();
  private readonly options: SpectrumAnalysisControllerOptions;
  private processingOptions: ProcessingOptions | null = null;
  private peakMetadata: PeakMetadata | null = null;
  private sourceSelectionIds: (ContextMenuSelectionId | null)[] = [];

  constructor(options: SpectrumAnalysisControllerOptions) {
    this.options = options;
  }

  public get residual(): ResidualLevel | null { return this.session.residual; }
  public get activeLevel(): ResidualLevel | null { return this.session.activeLevel; }
  public get levels(): ResidualLevel[] { return this.session.levels; }
  public get isolated(): ResidualLevel | null { return this.session.isolated; }
  public get originalAnalysis(): CycleAnalysisInput | null { return this.session.originalAnalysis; }
  public get compareOriginal(): boolean { return this.session.compareOriginal; }

  public setSourceSelectionIds(selectionIds: (ContextMenuSelectionId | null)[]): void {
    this.sourceSelectionIds = selectionIds;
  }

  public setInputs(options: ProcessingOptions, metadata: PeakMetadata): void {
    this.processingOptions = options;
    this.peakMetadata = metadata;
  }

  public setOriginal(analysis: CycleAnalysisInput, originalKey: string) {
    return this.session.setOriginal(analysis, originalKey);
  }

  public toggleCompareOriginal(): void {
    const comparingOriginal = this.session.toggleCompareOriginal();
    this.options.peakDrawer.setComparingOriginal(comparingOriginal);
    this.options.redraw();
  }

  public clear(): void {
    this.session.clear();
    this.processingOptions = null;
    this.peakMetadata = null;
    this.sourceSelectionIds = [];
  }

  /** Update the drawer for the active level after a new spectrum analysis. */
  public showActiveLevel(bins: SpectrumBin[], time: RenderContext["time"]): void {
    const active = this.activeLevel;
    this.options.peakDrawer.setResidualActive(active !== null, active?.label, active?.frequencies,
      this.basis(), this.levels.length, active?.cycles,
      this.isolated ? "isolated" : "residual");
    this.options.peakDrawer.setComparingOriginal(this.compareOriginal);
    this.updateDrawer(active?.bins ?? bins, time);
  }

  /** Keep inspector inputs aligned with the spectrum currently displayed. */
  public configureInspector(): void {
    if (!this.originalAnalysis) return;
    const original = this.originalAnalysis;
    const data: CycleAnalysisInput = {
      ...original,
      values: this.activeLevel?.values ?? original.values,
      bins: this.activeLevel?.bins ?? original.bins,
      level: this.levels.length,
      isolated: this.isolated !== null,
      originalVariation: signalVariation(original.values),
      removedCycles: this.residual?.cycles,
    };
    const rootNode = this.options.root.node();
    const viewportWidth = rootNode?.clientWidth
      || Number.parseFloat(this.options.root.style("width")) || undefined;
    const viewportHeight = rootNode?.clientHeight
      || Number.parseFloat(this.options.root.style("height")) || undefined;
    const spectrumSettings = this.options.getSettings().spectrumCard;
    const options: InspectorOptions = {
      selectionIds: this.activeLevel === null ? this.sourceSelectionIds : undefined,
      calendarSuggestions: spectrumSettings.calendarSuggestions.value,
      showZoomSlider: spectrumSettings.zoomSlider?.value !== false,
      viewportWidth,
      viewportHeight,
    };
    this.options.inspector.configure(data, options);
  }

  /** Recompute the displayed primary spectrum either after subtracting fitted waves
   * (residual) or from just the selected fitted waves (isolated, without level/trend). */
  public analyzeLevel(
    values: number[], mode: AnalysisMode, label: string, frequencies: number[], cycles: RemovedCycle[],
  ): string | null {
    const context = this.options.getContext();
    const processingOptions = this.processingOptions;
    const result = this.session.analyzeLevel({
      values, mode, label, frequencies, cycles, processingOptions,
      interval: context ? context.time.interval : null,
    });
    if (result.ok === false) return result.error;
    this.options.peakDrawer.setComparingOriginal(false);
    this.configureInspector();
    this.options.clearZoom();
    this.options.familyNavigator.clear();
    const active = result.activeLevel;
    this.options.peakDrawer.setResidualActive(true, active.label, active.frequencies,
      processingOptions!.logTransform ? "log1p of nonnegative values" : "prepared values",
      this.levels.length, active.cycles ?? [], mode);
    this.updateDrawer(result.bins, context!.time);
    this.options.redraw();
    return null;
  }

  public restoreOriginal(): void {
    this.session.restoreOriginal();
    this.options.peakDrawer.setComparingOriginal(false);
    this.refreshLevel();
  }

  public backOneLevel(): void {
    this.session.backOneLevel();
    this.refreshLevel();
  }

  private refreshLevel(): void {
    this.session.refreshLevel();
    this.options.clearZoom();
    this.options.familyNavigator.clear();
    this.configureInspector();
    const residual = this.residual;
    this.options.peakDrawer.setResidualActive(Boolean(residual), residual?.label, residual?.frequencies,
      this.basis(), this.levels.length, residual?.cycles);
    const context = this.options.getContext();
    if (context) this.updateDrawer(residual?.bins ?? context.bins, context.time);
    this.options.redraw();
  }

  private basis(): string {
    return this.processingOptions?.logTransform
      ? "log1p of nonnegative values"
      : "prepared values";
  }

  private updateDrawer(bins: SpectrumBin[], time: RenderContext["time"]): void {
    if (!this.peakMetadata) return;
    this.options.peakDrawer.update(bins, time,
      this.peakMetadata.diagnostics, this.peakMetadata.policy);
  }
}
