import type { ContextMenuSelectionId } from "../ui/contextMenu";
import type { AnalysisMode, CycleAnalysisInput } from "../analysis/cycleAnalysis";
import { cycleAnalysisKey } from "../analysis/cycleAnalysis";
import type { CycleFit } from "../analysis/cycleFit";
import { selectedWave } from "../analysis/cycleFit";
import { CycleFitCache, ResolvedCycleFit } from "../analysis/cycleFitResolver";
import type { SpectrumBin } from "../analysis/fourier";
import {
  CombinedFamily,
  combinedFamilies,
  defaultCombinedSelection,
  fitFrequency,
  MAX_COMPONENTS,
  peakKey,
} from "../analysis/combinedCycles";
import { repeatsRemovedCycle } from "../analysis/residualHistory";
import type { RemovedCycle } from "../analysis/residualHistory";
import { MAX_RESIDUAL_LEVELS } from "../analysis/residualLevels";

export type InspectorView = "profile" | "time";
export type TimeMode = "signal" | "residual";

export const INSPECTOR_SPLIT_MIN_WIDTH = 840;
export const INSPECTOR_SPLIT_MIN_HEIGHT = 560;

/** Stacked plot/table is the default; the side rail is reserved for wide, tall containers. */
export function inspectorLayoutIsSplit(options: InspectorOptions): boolean {
  return (options.viewportWidth ?? 0) >= INSPECTOR_SPLIT_MIN_WIDTH &&
    (options.viewportHeight ?? 0) >= INSPECTOR_SPLIT_MIN_HEIGHT;
}

/** View-only inputs kept separate from analytical inputs. */
export interface InspectorOptions {
  calendarSuggestions?: boolean;
  showZoomSlider?: boolean;
  /** Original category-row identities for the source-backed time view. */
  selectionIds?: (ContextMenuSelectionId | null)[];
  /** Current visual dimensions; a change reflows the open inspector plots. */
  viewportWidth?: number;
  viewportHeight?: number;
}

export interface InspectorActionState {
  allowed: boolean;
  reason: string;
}

export interface InspectorAnalysisRequest {
  mode: AnalysisMode;
  label: string;
  frequencies: number[];
  cycles: RemovedCycle[];
  values: number[];
}

/**
 * DOM-free inspector state: one unified peak selection, per-family calendar locks,
 * unified refinement, chart/time mode and the resolved joint fit.
 */
export class InspectorModel {
  private data: CycleAnalysisInput | null = null;
  private options: InspectorOptions = {};
  private key = "";
  private families: CombinedFamily[] = [];
  private selection = new Set<string>();
  private hasSelection = false;
  private selectionCustom = false;
  private entry: "family" | "combined" | null = null;
  private locks = new Map<number, number>();
  private refineEnabled = true;
  private cache = new CycleFitCache();
  private currentView: InspectorView = "profile";
  private currentTimeMode: TimeMode = "signal";
  private wavesVisible = false;
  private originalVisible = false;
  private trendVisible = false;
  private bandVisible = false;
  private deviationIndex: number | null = null;
  private message = "";
  private error = "";

  public get analysis(): CycleAnalysisInput | null { return this.data; }
  public get inspectorOptions(): InspectorOptions { return this.options; }
  public get view(): InspectorView { return this.currentView; }
  public get timeMode(): TimeMode { return this.currentTimeMode; }
  public get refine(): boolean { return this.refineEnabled; }
  public get showWaves(): boolean { return this.wavesVisible; }
  public get showOriginal(): boolean { return this.originalVisible; }
  public get showTrend(): boolean { return this.trendVisible; }
  public get showBand(): boolean { return this.bandVisible; }
  public get selectedDeviation(): number | null { return this.deviationIndex; }
  public get selectionMessage(): string { return this.message; }
  public get analysisError(): string { return this.error; }
  public get allFamilies(): readonly CombinedFamily[] { return this.families; }
  public get selectedCount(): number { return this.selectedPeaks().length; }

  configure(data: CycleAnalysisInput, options: InspectorOptions = {}): boolean {
    const key = cycleAnalysisKey(data);
    const changed = key !== this.key;
    this.options = options;
    this.data = data;
    if (changed) {
      this.key = key;
      this.resetChoices();
    }
    this.families = combinedFamilies(data.bins, data.time);
    if (options.calendarSuggestions === false && this.locks.size > 0) {
      this.locks.clear();
      this.deviationIndex = null;
      this.message = "";
      this.error = "";
    }
    return changed;
  }

  clear(): void {
    this.data = null;
    this.options = {};
    this.key = "";
    this.families = [];
    this.resetChoices();
  }

  private resetChoices(): void {
    this.cache.clear();
    this.locks.clear();
    this.selection.clear();
    this.hasSelection = false;
    this.selectionCustom = false;
    this.entry = null;
    this.currentView = "profile";
    this.currentTimeMode = "signal";
    this.wavesVisible = false;
    this.originalVisible = false;
    this.trendVisible = false;
    this.bandVisible = false;
    this.deviationIndex = null;
    this.message = "";
    this.error = "";
    this.refineEnabled = true;
  }

  private resetEntryTransient(): void {
    this.wavesVisible = false;
    this.originalVisible = false;
    this.trendVisible = false;
    this.bandVisible = false;
    this.deviationIndex = null;
    this.message = "";
    this.error = "";
    this.refineEnabled = true;
  }

  /** Family entry selects the family's peaks and opens its cycle profile. */
  openFamily(familyId: number): boolean {
    if (!this.data) return false;
    const family = this.families.find((item) => item.id === familyId);
    if (!family?.peaks.length) return false;
    this.selection = new Set(family.peaks.map(peakKey));
    this.hasSelection = true;
    this.selectionCustom = false;
    this.entry = "family";
    this.currentView = "profile";
    this.currentTimeMode = "signal";
    this.resetEntryTransient();
    return true;
  }

  /** Combined entry keeps an edited selection, otherwise selects the default top families. */
  openCombined(): boolean {
    if (!this.data) return false;
    const preserve = this.hasSelection && (this.selectionCustom || this.entry === "combined");
    if (!preserve) {
      this.selection = defaultCombinedSelection(this.families, this.data.time);
      this.hasSelection = true;
    }
    this.selectionCustom = false;
    this.entry = "combined";
    this.currentView = "time";
    this.currentTimeMode = "signal";
    this.resetEntryTransient();
    return true;
  }

  setView(view: InspectorView): boolean {
    if (view === "profile" && !this.canShowProfile) return false;
    this.currentView = view;
    if (view === "profile") this.deviationIndex = null;
    return true;
  }

  setTimeMode(mode: TimeMode): void {
    this.currentTimeMode = mode;
    if (mode !== "residual") this.deviationIndex = null;
  }

  setRefine(enabled: boolean): void {
    this.refineEnabled = enabled;
    this.deviationIndex = null;
    this.message = "";
    this.error = "";
  }

  setShowWaves(visible: boolean): void { this.wavesVisible = visible; }
  setShowOriginal(visible: boolean): void { this.originalVisible = visible; }
  setShowTrend(visible: boolean): void { this.trendVisible = visible; }
  setShowBand(visible: boolean): void { this.bandVisible = visible; }
  selectDeviation(index: number | null): void { this.deviationIndex = index; }
  setAnalysisError(message: string): void { this.error = message; }

  setLock(familyId: number, days: number | null): void {
    if (days === null) this.locks.delete(familyId);
    else this.locks.set(familyId, days);
    this.deviationIndex = null;
    this.message = "";
    this.error = "";
  }

  /** All detected peaks in the current spectrum, excluding family-unassigned bins. */
  private allPeaks(): SpectrumBin[] {
    return this.data?.bins.filter((bin) => bin.isPeak && bin.harmonicGroup >= 0) ?? [];
  }

  selectedPeaks(): SpectrumBin[] {
    return this.allPeaks()
      .filter((peak) => this.selection.has(peakKey(peak)))
      .sort((a, b) => a.harmonicGroup - b.harmonicGroup ||
        (a.harmonicOrder ?? 99) - (b.harmonicOrder ?? 99) || b.power - a.power);
  }

  selectedFamilyIds(): number[] {
    return [...new Set(this.selectedPeaks().map((peak) => peak.harmonicGroup))];
  }

  /** Profile needs a non-empty selection within one detected family. */
  get canShowProfile(): boolean {
    return this.selectedCount > 0 && this.selectedFamilyIds().length === 1;
  }

  profileUnavailableReason(): string {
    if (this.selectedCount === 0) return "Select at least one peak to show the cycle profile.";
    if (this.selectedFamilyIds().length > 1) return "Cycle profile needs peaks from one family. Select a single family or use Time.";
    return "";
  }

  profileComponentIndex(): number | null {
    if (!this.canShowProfile) return null;
    const peaks = this.selectedPeaks();
    const fundamental = peaks.findIndex((peak) => peak.harmonicOrder === 1);
    return fundamental >= 0 ? fundamental : 0;
  }

  profileFrequency(): number | null {
    const resolved = this.resolvedFit();
    if (!resolved.fit.ok) return null;
    const index = this.profileComponentIndex();
    return index === null ? null : resolved.fit.components[index]?.frequency ?? null;
  }

  resolvedFit(): ResolvedCycleFit {
    const data = this.data!;
    return this.cache.resolve({
      values: data.values,
      time: data.time,
      segmentLength: data.segmentLength,
      peaks: this.selectedPeaks(),
      locks: this.locks,
      refine: this.refineEnabled,
    });
  }

  get fit(): CycleFit { return this.resolvedFit().fit; }

  family(familyId: number): CombinedFamily | undefined {
    return this.families.find((family) => family.id === familyId);
  }

  suggestedDays(familyId: number): number | null {
    if (this.options.calendarSuggestions === false) return null;
    return this.family(familyId)?.lockDays ?? null;
  }

  lockedDays(familyId: number): number | null {
    return this.locks.get(familyId) ?? null;
  }

  isSuggestedLocked(familyId: number): boolean {
    const suggested = this.suggestedDays(familyId);
    return suggested !== null && this.locks.get(familyId) === suggested;
  }

  lockRepeatsRemoved(familyId: number, days = this.suggestedDays(familyId)): boolean {
    if (days === null || !this.data) return false;
    const family = this.family(familyId);
    if (!family) return false;
    const frequencies = family.peaks.map((peak) => fitFrequency(peak, days, this.data!.time));
    return repeatsRemovedCycle(frequencies, this.data.removedCycles ?? [], this.data.time.interval);
  }

  toggleSuggestedLock(familyId: number): boolean {
    const days = this.suggestedDays(familyId);
    if (days === null) return false;
    if (this.locks.get(familyId) === days) {
      this.locks.delete(familyId);
      this.deviationIndex = null;
      this.message = "";
      this.error = "";
      return true;
    }
    if (this.lockRepeatsRemoved(familyId, days)) {
      this.message = "This fixed-day frequency was already subtracted.";
      return false;
    }
    this.locks.set(familyId, days);
    this.message = "";
    this.error = "";
    this.deviationIndex = null;
    return true;
  }

  setPeakSelected(key: string, checked: boolean): boolean {
    const peak = this.allPeaks().find((item) => peakKey(item) === key);
    if (!peak) return false;
    if (checked) {
      if (!this.selection.has(key) && this.selection.size >= MAX_COMPONENTS) {
        this.message = "The fit is limited to 12 components.";
        return false;
      }
      this.selection.add(key);
    } else this.selection.delete(key);
    this.hasSelection = true;
    this.selectionCustom = true;
    this.message = "";
    this.error = "";
    this.deviationIndex = null;
    return true;
  }

  setFamilySelected(familyId: number, checked: boolean): boolean {
    const family = this.family(familyId);
    if (!family) return false;
    const keys = family.peaks.map(peakKey);
    const selected = keys.filter((key) => this.selection.has(key)).length;
    if (checked && this.selection.size + keys.length - selected > MAX_COMPONENTS) {
      this.message = "The fit is limited to 12 components. Deselect peaks first.";
      return false;
    }
    for (const key of keys) if (checked) this.selection.add(key); else this.selection.delete(key);
    this.hasSelection = true;
    this.selectionCustom = true;
    this.message = "";
    this.error = "";
    this.deviationIndex = null;
    return true;
  }

  selectStrongest(): void {
    const strongest = this.families.flatMap((family) => family.peaks)
      .sort((a, b) => b.power - a.power).slice(0, MAX_COMPONENTS).map(peakKey);
    this.selection = new Set(strongest);
    this.hasSelection = true;
    this.selectionCustom = true;
    this.message = "";
    this.error = "";
    this.deviationIndex = null;
  }

  clearSelection(): void {
    this.selection.clear();
    this.hasSelection = true;
    this.selectionCustom = true;
    this.message = "";
    this.error = "";
    this.deviationIndex = null;
  }

  restoreDefaults(): void {
    if (!this.data) return;
    this.selection = defaultCombinedSelection(this.families, this.data.time);
    this.hasSelection = true;
    this.selectionCustom = false;
    this.message = "";
    this.error = "";
    this.deviationIndex = null;
  }

  actionState(mode: AnalysisMode): InspectorActionState {
    if (!this.data) return { allowed: false, reason: "No spectrum is available." };
    const fit = this.fit;
    if (fit.ok === false) return { allowed: false, reason: fit.message };
    if (mode === "residual") {
      if ((this.data.level ?? 0) >= MAX_RESIDUAL_LEVELS) {
        return { allowed: false, reason: "The maximum of three residual levels has been reached." };
      }
      const frequencies = fit.components.map((component) => component.frequency);
      if (repeatsRemovedCycle(frequencies, this.data.removedCycles ?? [], this.data.time.interval)) {
        return {
          allowed: false,
          reason: "This fit includes a frequency already subtracted. Remove that component from the selection or return to an earlier level.",
        };
      }
    }
    return { allowed: true, reason: "" };
  }

  selectionLabel(): string {
    const familyIds = this.selectedFamilyIds();
    if (familyIds.length !== 1) return "component set";
    const familyId = familyIds[0];
    const days = this.locks.get(familyId);
    return `family ${familyId + 1}${days !== undefined ? ` (${days} days)` : ""}`;
  }

  analysisRequest(mode: AnalysisMode): { ok: true; request: InspectorAnalysisRequest } | { ok: false; reason: string } {
    const state = this.actionState(mode);
    if (!state.allowed) return { ok: false, reason: state.reason };
    const data = this.data!;
    const resolved = this.resolvedFit();
    const fit = resolved.fit;
    if (fit.ok === false) return { ok: false, reason: fit.message };
    const frequencies = fit.components.map((component) => component.frequency);
    return {
      ok: true,
      request: {
        mode,
        label: this.selectionLabel(),
        frequencies,
        cycles: resolved.provenance,
        values: mode === "residual"
          ? fit.residual
          : selectedWave(fit, data.time.interval, data.values.length),
      },
    };
  }
}
