import { computeUniformSpectrum } from "../analysis/fourier";
import type { ProcessingOptions, SpectrumBin } from "../analysis/fourier";
import type { AnalysisMode, CycleAnalysisInput } from "../analysis/cycleAnalysis";
import { MAX_RESIDUAL_LEVELS } from "../analysis/residualLevels";
import type { ResidualLevel } from "../analysis/residualLevels";
import { repeatsRemovedCycle } from "../analysis/residualHistory";
import type { RemovedCycle } from "../analysis/residualHistory";

export interface SpectrumSessionAnalysisInput {
  values: number[];
  mode: AnalysisMode;
  label: string;
  frequencies: number[];
  cycles: RemovedCycle[];
  processingOptions: ProcessingOptions | null;
  interval: number | null;
}

export type SpectrumSessionAnalysisResult =
  | { ok: false; error: string }
  | { ok: true; bins: SpectrumBin[]; activeLevel: ResidualLevel };

export interface OriginalSpectrumUpdate {
  changed: boolean;
  hadActiveLevel: boolean;
}

/**
 * Owns the local original/residual/isolated analytical state.
 * DOM rendering and Power BI host interactions remain with the visual coordinator.
 */
export class SpectrumSession {
  private levelHistory: ResidualLevel[] = [];
  private isolatedLevel: ResidualLevel | null = null;
  private originalData: CycleAnalysisInput | null = null;
  private originalSignature = "";
  private comparingOriginal = false;

  public get levels(): ResidualLevel[] { return this.levelHistory; }
  public get isolated(): ResidualLevel | null { return this.isolatedLevel; }
  public get originalAnalysis(): CycleAnalysisInput | null { return this.originalData; }
  public get compareOriginal(): boolean { return this.comparingOriginal; }
  public get residual(): ResidualLevel | null {
    return this.levelHistory[this.levelHistory.length - 1] ?? null;
  }
  public get activeLevel(): ResidualLevel | null {
    return this.isolatedLevel ?? this.residual;
  }

  /** Replace the original inputs and report whether selection and zoom must reset. */
  public setOriginal(analysis: CycleAnalysisInput, originalKey: string): OriginalSpectrumUpdate {
    const changed = originalKey !== this.originalSignature;
    const hadActiveLevel = changed && this.activeLevel !== null;
    if (changed) {
      this.levelHistory = [];
      this.isolatedLevel = null;
      this.comparingOriginal = false;
    }
    this.originalSignature = originalKey;
    this.originalData = analysis;
    return { changed, hadActiveLevel };
  }

  /** Clear derived state when the current input cannot be displayed. */
  public clear(): void {
    this.levelHistory = [];
    this.isolatedLevel = null;
    this.originalData = null;
    this.originalSignature = "";
    this.comparingOriginal = false;
  }

  /** Recompute a residual or isolated spectrum without changing any UI state. */
  public analyzeLevel(input: SpectrumSessionAnalysisInput): SpectrumSessionAnalysisResult {
    const { values, mode, label, frequencies, cycles, processingOptions, interval } = input;
    if (!processingOptions || interval === null) {
      return { ok: false, error: "The prepared signal is unavailable." };
    }
    if (mode === "residual") {
      if (this.levelHistory.length >= MAX_RESIDUAL_LEVELS) {
        return { ok: false, error: "The maximum of three residual levels has been reached." };
      }
      if (repeatsRemovedCycle(frequencies, this.residual?.cycles ?? [], interval)) {
        return { ok: false, error: "A selected frequency has already been subtracted." };
      }
    }

    // Isolated waves are already detrended and signed around zero; reapplying either
    // transformation would clip or distort the reconstructed signal.
    const options: ProcessingOptions = mode === "isolated"
      ? { ...processingOptions, logTransform: false, detrendMode: "none" }
      : { ...processingOptions, logTransform: false };
    const result = computeUniformSpectrum(values, options, interval);
    if (!result.bins.length) {
      return { ok: false, error: result.warnings.join(" ") || "No spectrum is available." };
    }

    if (mode === "residual") {
      const removed = [...(this.residual?.frequencies ?? []), ...frequencies];
      const history = [...(this.residual?.cycles ?? []), ...cycles];
      this.levelHistory.push({
        values,
        bins: result.bins,
        label: `Residual ${this.levelHistory.length + 1} · after ${label}`,
        frequencies: removed,
        cycles: history,
      });
    } else {
      this.isolatedLevel = { values, bins: result.bins, label, frequencies, cycles };
    }
    this.comparingOriginal = false;
    return { ok: true, bins: result.bins, activeLevel: this.activeLevel! };
  }

  /** Reset the residual chain while leaving the isolated-view cleanup to refreshLevel. */
  public restoreOriginal(): void {
    this.levelHistory = [];
    this.comparingOriginal = false;
  }

  public backOneLevel(): void {
    this.levelHistory.pop();
  }

  /** Leaving an isolated view returns to the residual level it was derived from. */
  public refreshLevel(): void {
    this.isolatedLevel = null;
  }

  public toggleCompareOriginal(): boolean {
    this.comparingOriginal = !this.comparingOriginal;
    return this.comparingOriginal;
  }
}
