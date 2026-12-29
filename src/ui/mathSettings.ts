import * as d3 from "d3";
import type { VisualFormattingSettingsModel } from "../settings";
import type { TimeModelView } from "./timeModelSettings";
import { cycleRangeLabel, timeSpanLabel } from "../analysis/timeLabels";
import { renderSpectrumTuningGuide } from "./spectrumTuningGuide";
import { appendCloseIcon } from "./closeIcon";
import {
  automaticWelchLength,
  isWelchSegmentLength,
  normalizeWelchOverlap,
  resolveWelchSegmentLength,
  welchSegmentChoices,
  welchSegmentCount,
} from "../analysis/welchSettings";
import type { SettingsChange, SettingsReset } from "./settingsChange";
import { FobiSelect } from "./fobiSelect";

export interface MathView {
  timeModel: TimeModelView;
  spectrum?: { segmentLength: number; used: number; skipped: number };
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
export class MathSettings {
  private button: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private panel: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private open = false;
  private expanded = new Set<string>();
  private view: MathView | null = null;
  private settings: VisualFormattingSettingsModel | null = null;
  private container: HTMLElement;
  private selects: FobiSelect[] = [];

  constructor(root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    private change: SettingsChange, private onOpen: () => void, private resetSettings: SettingsReset,
    buttonHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root) {
    this.container = root.node()!;
    this.button = buttonHost.append("button").classed("fobi-math-button", true)
      .attr("type", "button").attr("aria-expanded", "false")
      .attr("title", "Change signal processing and spectrum calculation").text("Calculations")
      .on("click", () => {
        this.open = !this.open;
        if (this.open) this.onOpen();
        this.render(this.open);
      });
    this.panel = root.append("div").classed("fobi-panel fobi-math-settings", true)
      .attr("role", "region").attr("aria-label", "Calculations").style("display", "none")
      .on("keydown", (event: KeyboardEvent) => {
        if (event.key === "Escape") { event.stopPropagation(); this.close(); this.button.node()?.focus(); }
      });
  }

  update(view: MathView, settings: VisualFormattingSettingsModel): void {
    this.view = view;
    this.settings = settings;
    this.render();
  }

  close(): void { this.open = false; this.render(); }

  public dispose(): void {
    this.disposeSelects();
  }

  private disposeSelects(): void {
    this.selects.forEach((select) => select.dispose());
    this.selects = [];
  }

  private render(focus = false): void {
    this.button.attr("aria-expanded", String(this.open));
    this.panel.style("display", this.open ? "block" : "none");
    const active = document.activeElement as HTMLElement | null;
    const key = active && this.panel.node()?.contains(active) ? active.dataset.key : undefined;
    this.disposeSelects();
    if (!this.open || !this.settings || !this.view) return;
    this.panel.selectAll<HTMLDetailsElement, unknown>("details[data-section]").each((_, i, nodes) => {
      const details = nodes[i];
      if (details.open) this.expanded.add(details.dataset.section!);
      else this.expanded.delete(details.dataset.section!);
    });
    this.panel.selectAll("*").remove();
    const header = this.panel.append("div").classed("fobi-panel-header", true);
    const title = header.append("strong").attr("tabindex", "-1").text("Calculations");
    const headerActions = header.append("div").classed("fobi-panel-header-actions", true);
    headerActions.append("button").attr("type", "button").classed("fobi-settings-reset", true)
      .text("Reset calculation defaults")
      .attr("title", "Restore calculation settings to their defaults")
      .on("click", () => this.resetSettings());
    const closeButton = headerActions.append("button").attr("type", "button").classed("fobi-panel-close", true)
      .attr("aria-label", "Close calculations").attr("title", "Close calculations");
    appendCloseIcon(closeButton.node()!);
    closeButton.on("click", () => { this.close(); this.button.node()?.focus(); });
    const { timeModel, spectrum } = this.view;
    const proc = this.settings.processingCard;
    const display = this.settings.spectrumCard;
    const content = this.panel.append("div").classed("fobi-math-content", true);
    type Section = d3.Selection<HTMLElement, unknown, null, undefined>;
    const section = (name: string, subtitle: string): Section => {
      const item = content.append("section").classed("fobi-panel-section", true);
      item.append("h3").text(name);
      item.append("p").classed("fobi-math-subtitle", true).text(subtitle);
      return item as Section;
    };
    type HelpParent = Section | d3.Selection<HTMLDivElement, unknown, null, undefined>;
    type Help = { id: string; label: string; content: string };
    const details = (parent: HelpParent, help: Help) => {
      const disclosure = parent.append("details").classed("fobi-math-help", true)
        .attr("data-section", help.id).property("open", this.expanded.has(help.id));
      disclosure.append("summary").attr("data-key", "help-" + help.id)
        .attr("aria-label", help.label).attr("title", help.label).text("?");
      disclosure.append("p").text(help.content);
    };
    const toggle = (parent: Section, label: string, object: string, property: string, value: boolean, help?: Help) => {
      const control = parent.append("div").classed("fobi-math-toggle-row", true);
      const row = control.append("label").classed("fobi-math-toggle", true);
      row.append("input").attr("type", "checkbox").attr("data-key", object + "." + property)
        .property("checked", value).on("change", (event: Event) =>
          this.change(object, { [property]: (event.target as HTMLInputElement).checked }));
      row.append("span").text(label);
      if (help) details(control, help);
    };
    const fieldRow = (parent: Section, label: string, key: string) => {
      const row = parent.append("div").classed("fobi-math-field", true);
      const labelWrap = row.append("div").classed("fobi-math-field-label", true);
      labelWrap.append("label").attr("for", key).text(label);
      return { row, labelWrap };
    };
    const number = (parent: Section, label: string, object: string, property: string,
      value: number, min: number, max: number, step: string, help?: Help) => {
      const key = object + "." + property;
      const { row, labelWrap } = fieldRow(parent, label, key);
      row.append("input").attr("id", key).attr("type", "number")
        .attr("data-key", key).attr("min", min).attr("max", max).attr("step", step)
        .property("value", String(value)).on("change", (event: Event) => {
          const input = event.target as HTMLInputElement;
          const next = Number(input.value);
          if (input.value !== "" && input.checkValidity() && Number.isFinite(next)) this.change(object, { [property]: next });
          else input.value = String(value);
        });
      if (help) details(labelWrap, help);
    };

    const signal = section("Preparations", "These settings change the values used to calculate the spectrum.");
    toggle(signal, "Compress large values (log1p)", "processing", "logTransform", proc.logTransform.value, {
      id: "log",
      label: "Help with log1p",
      content: "y = ln(1 + max(0, x)). This compresses large positive values and clips negatives to zero; spectra, fits and RMSE use the transformed values. Turn it off for signed signals. Profile levels can be shown back on the expm1 scale, which is not an arithmetic mean.",
    });
    const detrendKey = "processing.detrendMode";
    const { row: detrend, labelWrap: detrendLabel } = fieldRow(signal, "Detrending", detrendKey);
    const currentMode = String(proc.detrendMode.value?.value ?? "linear");
    this.selects.push(new FobiSelect(detrend, {
      id: detrendKey,
      dataKey: detrendKey,
      value: currentMode,
      options: [["linear", "Linear trend"], ["none", "None"], ["rolling", "Rolling mean"]]
        .map(([value, label]) => ({ value, label })),
      onChange: (value) => this.change("processing", { detrendMode: value }),
      container: this.container,
      ariaLabel: "Detrending",
    }));
    details(detrendLabel, {
      id: "detrend",
      label: "Help with detrending",
      content: "Linear detrending subtracts a least-squares line; try it for a steady rise or fall. None retains the overall trend until each Welch segment is mean-removed. Rolling mean subtracts a centered local average, can weaken longer cycles, and treats edges differently from the interior.",
    });
    if (currentMode === "rolling")
      number(signal, "Rolling window (samples)", "processing", "detrendWindow", proc.detrendWindow.value, 3, 730, "1");

    const welch = section("Spectrum calculation", "Choose a Welch window and the cycle range to search.");
    renderSpectrumTuningGuide(welch.node()!, this.expanded);
    const welchKey = "processing.welchSegmentLength";
    const { row: welchRow, labelWrap: welchLabel } = fieldRow(welch, "Welch segment length", welchKey);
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
    const welchSelect = new FobiSelect(welchRow, {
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
      container: this.container,
      ariaLabel: "Welch segment length",
    });
    this.selects.push(welchSelect);
    details(welchLabel, {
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
    const { row: overlapRow, labelWrap: overlapLabel } = fieldRow(welch, "Window overlap", overlapKey);
    const overlapOptions: Array<{ value: string; label: string }> = [
      { value: "0", label: "0% (none)" },
      { value: "0.25", label: "25%" },
      { value: "0.5", label: "50% (standard)" },
      { value: "0.75", label: "75%" },
      { value: "0.9", label: "90% (maximum)" },
    ];
    if (!overlapOptions.some((option) => Number(option.value) === overlap))
      overlapOptions.push({ value: String(overlap), label: `Custom · ${percentLabel(overlap)}` });
    this.selects.push(new FobiSelect(overlapRow, {
      id: overlapKey,
      dataKey: overlapKey,
      value: String(overlap),
      options: overlapOptions,
      onChange: (value) => {
        const next = Number(value);
        if (Number.isFinite(next)) this.change("processing", { welchOverlap: next });
      },
      container: this.container,
      ariaLabel: "Window overlap",
    }));
    details(overlapLabel, {
      id: "overlap",
      label: "Help with window overlap",
      content: "Choose 0%, 25%, 50%, 75%, or 90%. Fifty percent is standard for Hann windows. More overlap creates more segments but does not create independent information.",
    });

    welch.append("p").text("Set the shortest and longest cycles to search, in samples per cycle.");
    number(welch, "Minimum samples per cycle", "spectrum", "minPeriod", display.minPeriod.value, 1, 30, "1", {
      id: "peaks",
      label: "Help with peaks and families",
      content: "Frequency is k / (N × Δt), and period is 1 / frequency. Peaks are heuristic local maxima above 1.5 times median displayed-bin power; changing the range changes the median and boundary flags. Period ratios within 6% of integers 2–6 group overtones, longest period first. Boundary and poorly resolved candidates are marked uncertain; Nyquist candidates cannot be fitted because phase is unidentifiable. Family power sums PSD × frequency spacing around its peaks, not fitted variance. This is not a significance test.",
    });
    number(welch, "Maximum samples per cycle", "spectrum", "maxPeriod", display.maxPeriod.value, 2, 730, "1");
    if (time) welch.append("p").classed("fobi-math-badge", true)
      .text(cycleRangeLabel(display.minPeriod.value, display.maxPeriod.value, time));
    welch.append("p").text("The search range limits candidate periods shown. Resolution still depends on window length and noise.");

    const calendar = section("Cycle fitting", "Optional fixed-day suggestions for fits in the Waveforms workspace.");
    toggle(calendar, "Suggest fixed-day calendar fits", "spectrum", "calendarSuggestions", display.calendarSuggestions.value);
    calendar.append("p").text("This affects fit suggestions only; it does not change the time model or spectrum. Weekly and fortnightly periods are fixed days. Months, quarters and years use approximate fixed lengths. Locks remain explicit and leave the spectrum unchanged.");

    if (key) Array.from(this.panel.node()?.querySelectorAll<HTMLElement>("[data-key]") ?? [])
      .find((element) => element.dataset.key === key)?.focus();
    else if (focus) title.node()?.focus();
  }
}
