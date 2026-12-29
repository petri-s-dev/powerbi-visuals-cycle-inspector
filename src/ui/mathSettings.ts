import type * as d3 from "d3";
import type { VisualFormattingSettingsModel } from "../settings";
import type { TimeModelView } from "../analysis/timeModelView";
import { cycleRangeLabel, timeSpanLabel } from "../analysis/timeLabels";
import { renderSpectrumTuningGuide } from "./spectrumTuningGuide";
import {
  automaticWelchLength,
  isWelchSegmentLength,
  normalizeWelchOverlap,
  resolveWelchSegmentLength,
  welchSegmentChoices,
  welchSegmentCount,
} from "../analysis/welchSettings";
import type { SettingsChange, SettingsReset } from "./settingsChange";
import { SettingsForm } from "./settingsForm";
import { SettingsPanel } from "./settingsPanel";

export interface MathView {
  timeModel: TimeModelView;
  spectrum?: { segmentLength: number; used: number; skipped: number };
}

interface MathPanelState {
  view: MathView;
  settings: VisualFormattingSettingsModel;
}

interface WelchOption {
  value: string;
  label: string;
  disabled: boolean;
  title: string;
}

function segmentLabel(count: number): string {
  return `${count} segment${count === 1 ? "" : "s"}`;
}

function percentLabel(value: number): string {
  return `${Number((value * 100).toFixed(1))}%`;
}

/** Present signal processing, spectrum calculation, and cycle-fitting settings. */
export class MathSettings extends SettingsPanel<MathPanelState> {
  private readonly change: SettingsChange;

  constructor(root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    change: SettingsChange, onOpen: () => void, resetSettings: SettingsReset,
    buttonHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root) {
    super({
      root,
      buttonHost,
      buttonClass: "fobi-math-button",
      panelClass: "fobi-panel fobi-math-settings",
      label: "Calculations",
      buttonText: "Calculations",
      buttonTitle: "Change signal processing and spectrum calculation",
      closeLabel: "Close calculations",
      onOpen,
      reset: {
        text: "Reset calculation defaults",
        title: "Restore calculation settings to their defaults",
        onClick: () => resetSettings(),
      },
    });
    this.change = change;
  }

  update(view: MathView, settings: VisualFormattingSettingsModel): void {
    this.state = { view, settings };
    this.render();
  }

  protected renderBody(state: MathPanelState): void {
    const { timeModel, spectrum } = state.view;
    const proc = state.settings.processingCard;
    const display = state.settings.spectrumCard;
    const content = this.panel.append("div").classed("fobi-math-content", true);
    const form = new SettingsForm({
      change: this.change,
      expanded: this.expanded,
      selects: this.selects,
      container: this.container,
    });

    const signal = form.section(content, "Preparations", "These settings change the values used to calculate the spectrum.");
    form.toggle(signal, "Compress large values (log1p)", "processing", "logTransform", proc.logTransform.value, {
      help: {
        id: "log",
        label: "Help with log1p",
        content: "y = ln(1 + max(0, x)). This compresses large positive values and clips negatives to zero; spectra, fits and RMSE use the transformed values. Turn it off for signed signals. Profile levels can be shown back on the expm1 scale, which is not an arithmetic mean.",
      },
    });
    const detrendKey = "processing.detrendMode";
    const currentMode = String(proc.detrendMode.value?.value ?? "linear");
    form.select(signal, "Detrending", {
      id: detrendKey,
      dataKey: detrendKey,
      value: currentMode,
      options: [["linear", "Linear trend"], ["none", "None"], ["rolling", "Rolling mean"]]
        .map(([value, label]) => ({ value, label })),
      onChange: (value) => this.change("processing", { detrendMode: value }),
      ariaLabel: "Detrending",
    }, {
      id: "detrend",
      label: "Help with detrending",
      content: "Linear detrending subtracts a least-squares line; try it for a steady rise or fall. None retains the overall trend until each Welch segment is mean-removed. Rolling mean subtracts a centered local average, can weaken longer cycles, and treats edges differently from the interior.",
    });
    if (currentMode === "rolling")
      form.number(signal, "Rolling window (samples)", "processing", "detrendWindow", proc.detrendWindow.value, 3, 730, "1");

    const welch = form.section(content, "Spectrum calculation", "Choose a Welch window and the cycle range to search.");
    renderSpectrumTuningGuide(welch.node()!, this.expanded);
    const welchKey = "processing.welchSegmentLength";
    const time = timeModel.time;
    const sampleCount = time?.count ?? 0;
    const requested = proc.welchSegmentLength.value;
    const automatic = proc.welchSegmentLengthAuto?.value === true;
    const overlap = normalizeWelchOverlap(proc.welchOverlap.value);
    const requestedIsValid = isWelchSegmentLength(requested);
    const choices = welchSegmentChoices(sampleCount, overlap);
    const currentChoice = choices.find((choice) => choice.length === requested);
    const hasAvailableManualSelection = requestedIsValid && currentChoice?.available === true;
    const currentEffective = spectrum?.segmentLength
      ?? (time ? resolveWelchSegmentLength(requested, sampleCount, automatic, overlap) : null);
    const welchOptions: WelchOption[] = [];
    if (time && sampleCount >= 8) {
      const autoLength = automaticWelchLength(sampleCount, overlap);
      welchOptions.push({
        value: "auto",
        label: `Auto (recommended) · ${autoLength} samples · ${timeSpanLabel(autoLength, time)} · ${segmentLabel(welchSegmentCount(sampleCount, autoLength, overlap))}`,
        disabled: false,
        title: "Choose a window targeting about ten complete segments for the current data and overlap.",
      });
    } else {
      welchOptions.push({ value: "auto", label: "Auto", disabled: true, title: "Valid time data is required." });
    }
    for (const choice of choices) {
      const label = choice.available
        ? `${choice.length} samples${time ? ` · ${timeSpanLabel(choice.length, time)}` : ""} · ${segmentLabel(choice.segments)}`
        : `${choice.length} samples · requires ${choice.length} samples`;
      welchOptions.push({
        value: String(choice.length), label, disabled: !choice.available,
        title: choice.available
          ? `Complete segments before excluded slots: ${choice.segments}.`
          : `Requires at least ${choice.length} samples; the current dataset has ${sampleCount}.`,
      });
    }
    if (!automatic && !hasAvailableManualSelection) {
      const saved = Number.isFinite(requested) ? `${requested} samples` : "invalid value";
      const using = currentEffective !== null ? ` · using ${currentEffective} samples` : "";
      welchOptions.splice(1, 0, {
        value: "legacy", label: `Saved value: ${saved}${using}`, disabled: true,
        title: "The saved value is not available for the current data. Choose Auto or an available power of two.",
      });
    }
    const selectedValue = automatic ? "auto" : hasAvailableManualSelection ? String(requested) : "legacy";
    const welchSelect = form.select(welch, "Welch segment length", {
      id: welchKey,
      dataKey: welchKey,
      value: selectedValue,
      options: welchOptions,
      onChange: (value) => {
        if (value === "auto") {
          this.change("processing", { welchSegmentLengthAuto: true });
          return;
        }
        const length = Number(value);
        if (isWelchSegmentLength(length)) {
          this.change("processing", { welchSegmentLength: length, welchSegmentLengthAuto: false });
        } else {
          welchSelect.setValue(selectedValue);
        }
      },
      ariaLabel: "Welch segment length",
    }, {
      id: "welch",
      label: "Help with Welch power",
      content: "Welch averages overlapping, mean-removed Hann-windowed FFT segments. Auto targets about ten complete segments and uses the largest available radix-2 window when fewer than 32 samples are available. Manual choices are powers of two from 32 to 512 and unavailable choices are disabled. Each choice shows its real-world span and complete segment count; excluded slots can reduce the usable count. Overlapping segments are not independent, and fewer than three usable segments can be noisy.",
    });
    if (time && sampleCount >= 8 && currentEffective !== null) {
      const currentSpectrum = spectrum?.segmentLength === currentEffective ? spectrum : undefined;
      const complete = welchSegmentCount(sampleCount, currentEffective, overlap);
      const used = currentSpectrum?.used ?? complete;
      const skipped = currentSpectrum?.skipped ?? 0;
      welch.append("p").classed("fobi-math-badge", true).text(
        `Effective window · ${timeSpanLabel(currentEffective, time)} · ${used} ${currentSpectrum ? "usable" : "complete"} segment${used === 1 ? "" : "s"}${skipped ? ` · ${skipped} skipped` : ""}`,
      );
      welch.append("p").text(`Cycles longer than ${timeSpanLabel(currentEffective / 2, time)} have fewer than two repeats per window and limited resolution.`);
    } else welch.append("p").text("Effective window information appears when valid data is available.");

    const overlapKey = "processing.welchOverlap";
    const overlapOptions: Array<{ value: string; label: string }> = [
      { value: "0", label: "0% (none)" },
      { value: "0.25", label: "25%" },
      { value: "0.5", label: "50% (standard)" },
      { value: "0.75", label: "75%" },
      { value: "0.9", label: "90% (maximum)" },
    ];
    if (!overlapOptions.some((option) => Number(option.value) === overlap))
      overlapOptions.push({ value: String(overlap), label: `Custom · ${percentLabel(overlap)}` });
    form.select(welch, "Window overlap", {
      id: overlapKey,
      dataKey: overlapKey,
      value: String(overlap),
      options: overlapOptions,
      onChange: (value) => {
        const next = Number(value);
        if (Number.isFinite(next)) this.change("processing", { welchOverlap: next });
      },
      ariaLabel: "Window overlap",
    }, {
      id: "overlap",
      label: "Help with window overlap",
      content: "Choose 0%, 25%, 50%, 75%, or 90%. Fifty percent is standard for Hann windows. More overlap creates more segments but does not create independent information.",
    });

    welch.append("p").text("Set the shortest and longest cycles to search, in samples per cycle.");
    form.number(welch, "Minimum samples per cycle", "spectrum", "minPeriod", display.minPeriod.value, 1, 30, "1", {
      id: "peaks",
      label: "Help with peaks and families",
      content: "Frequency is k / (N × Δt), and period is 1 / frequency. Peaks are heuristic local maxima above 1.5 times median displayed-bin power; changing the range changes the median and boundary flags. Period ratios within 6% of integers 2–6 group overtones, longest period first. Boundary and poorly resolved candidates are marked uncertain; Nyquist candidates cannot be fitted because phase is unidentifiable. Family power sums PSD × frequency spacing around its peaks, not fitted variance. This is not a significance test.",
    });
    form.number(welch, "Maximum samples per cycle", "spectrum", "maxPeriod", display.maxPeriod.value, 2, 730, "1");
    if (time) welch.append("p").classed("fobi-math-badge", true)
      .text(cycleRangeLabel(display.minPeriod.value, display.maxPeriod.value, time));
    welch.append("p").text("The search range limits candidate periods shown. Resolution still depends on window length and noise.");

    const calendar = form.section(content, "Cycle fitting", "Optional fixed-day suggestions for fits in the Waveforms workspace.");
    form.toggle(calendar, "Suggest fixed-day calendar fits", "spectrum", "calendarSuggestions", display.calendarSuggestions.value);
    calendar.append("p").text("This affects fit suggestions only; it does not change the time model or spectrum. Weekly and fortnightly periods are fixed days. Months, quarters and years use approximate fixed lengths. Locks remain explicit and leave the spectrum unchanged.");
  }
}
