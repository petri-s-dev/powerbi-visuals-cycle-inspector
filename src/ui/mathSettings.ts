import * as d3 from "d3";
import type { VisualFormattingSettingsModel } from "../settings";
import type { TimeModelView } from "./timeModelSettings";
import { cycleRangeLabel, timeQuantity } from "../analysis/timeLabels";
import { renderSpectrumTuningGuide } from "./spectrumTuningGuide";
import { appendCloseIcon } from "./closeIcon";
import { effectiveWelchLength } from "../analysis/fourier";

type Change = (object: string, property: string, value: string | number | boolean) => void;
type Reset = () => void;

export interface MathView {
  timeModel: TimeModelView;
  spectrum?: { segmentLength: number; used: number; skipped: number };
}

/** Present shared calculation and display settings with optional technical details. */
export class MathSettings {
  private button: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private panel: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private open = false;
  private expanded = new Set<string>();
  private view: MathView | null = null;
  private settings: VisualFormattingSettingsModel | null = null;

  constructor(root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    private change: Change, private onOpen: () => void, private editTimeModel: () => void,
    private resetSettings: Reset,
    buttonHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root) {
    this.button = buttonHost.append("button").classed("fobi-math-button", true)
      .attr("type", "button").attr("aria-expanded", "false")
      .attr("title", "Change how the spectrum is calculated and displayed").text("Settings")
      .on("click", () => {
        this.open = !this.open;
        if (this.open) this.onOpen();
        this.render(this.open);
      });
    this.panel = root.append("div").classed("fobi-panel fobi-math-settings", true)
      .attr("role", "region").attr("aria-label", "Settings").style("display", "none")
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

  private render(focus = false): void {
    this.button.attr("aria-expanded", String(this.open));
    this.panel.style("display", this.open ? "block" : "none");
    if (!this.open || !this.settings || !this.view) return;
    const active = document.activeElement as HTMLElement | null;
    const key = active && this.panel.node()?.contains(active) ? active.dataset.key : undefined;
    this.panel.selectAll<HTMLDetailsElement, unknown>("details[data-section]").each((_, i, nodes) => {
      const details = nodes[i];
      if (details.open) this.expanded.add(details.dataset.section!);
      else this.expanded.delete(details.dataset.section!);
    });
    this.panel.selectAll("*").remove();
    const header = this.panel.append("div").classed("fobi-panel-header", true);
    const title = header.append("strong").attr("tabindex", "-1").text("Settings");
    const headerActions = header.append("div").classed("fobi-panel-header-actions", true);
    headerActions.append("button").attr("type", "button").classed("fobi-settings-reset", true)
      .text("Reset to defaults")
      .attr("title", "Restore all formatting settings to their defaults")
      .on("click", () => this.resetSettings());
    const closeButton = headerActions.append("button").attr("type", "button").classed("fobi-panel-close", true)
      .attr("aria-label", "Close settings").attr("title", "Close settings");
    appendCloseIcon(closeButton.node()!);
    closeButton.on("click", () => { this.close(); this.button.node()?.focus(); });
    const { timeModel, spectrum } = this.view;
    const proc = this.settings.processingCard;
    const display = this.settings.spectrumCard;
    type Section = d3.Selection<HTMLElement, unknown, null, undefined>;
    const section = (name: string, subtitle: string): Section => {
      const item = this.panel.append("section").classed("fobi-panel-section", true);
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
          this.change(object, property, (event.target as HTMLInputElement).checked));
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
          if (input.value !== "" && input.checkValidity() && Number.isFinite(next)) this.change(object, property, next);
          else input.value = String(value);
        });
      if (help) details(labelWrap, help);
    };
    this.panel.append("button").attr("type", "button").classed("fobi-settings-time-model-link", true)
      .attr("data-key", "edit-time-model")
      .text("Need to change time basis, repeats, or gaps? Open Time model →")
      .on("click", () => this.editTimeModel());

    const signal = section("Signal processing", "These settings change the values used to calculate the spectrum.");
    toggle(signal, "Compress large values (log1p)", "processing", "logTransform", proc.logTransform.value, {
      id: "log",
      label: "Help with log1p",
      content: "y = ln(1 + max(0, x)). This compresses large positive values and clips negatives to zero. Turn it off for signed signals.",
    });
    const detrendKey = "processing.detrendMode";
    const { row: detrend, labelWrap: detrendLabel } = fieldRow(signal, "Detrending", detrendKey);
    const mode = detrend.append("select").attr("id", detrendKey).attr("data-key", detrendKey);
    mode.selectAll("option").data([["linear", "Linear trend"], ["none", "None"], ["rolling", "Rolling mean"]])
      .enter().append("option").attr("value", (d) => d[0]).text((d) => d[1]);
    const currentMode = String(proc.detrendMode.value?.value ?? "linear");
    mode.property("value", currentMode).on("change", (event: Event) =>
      this.change("processing", "detrendMode", (event.target as HTMLSelectElement).value));
    details(detrendLabel, {
      id: "detrend",
      label: "Help with detrending",
      content: "Linear detrending subtracts a least-squares line; try it for a steady rise or fall. None retains the overall trend until each Welch segment is mean-removed. Rolling mean subtracts a centered local average and can weaken longer cycles.",
    });
    if (currentMode === "rolling")
      number(signal, "Rolling window (samples)", "processing", "detrendWindow", proc.detrendWindow.value, 3, 730, "1");

    const welch = section("Spectrum calculation", "Welch Segment Length balances long-cycle resolution and noise averaging.");
    renderSpectrumTuningGuide(welch.node()!, this.expanded);
    number(welch, "Welch Segment Length", "processing", "welchSegmentLength", proc.welchSegmentLength.value, 32, 512, "1", {
      id: "welch",
      label: "Help with Welch power",
      content: "Welch averages overlapping, mean-removed Hann-windowed FFT segments; incomplete segments are skipped. One-sided PSD[k] = c × Δt × |FFT[k]|² / Σw², where c = 2 for interior bins and 1 at DC and Nyquist. Overlapping segments are not independent; FFT lengths are rounded to powers of two and limited by available data.",
    });
    const requested = proc.welchSegmentLength.value;
    const effective = spectrum?.segmentLength ?? (timeModel.time ? effectiveWelchLength(requested, timeModel.time.count) : null);
    if (effective !== null)
      welch.append("p").classed("fobi-math-hint", true).text(
        `Requested ${requested} samples · effective ${effective} samples. FFT windows use powers of two, limited by available data.`);
    else welch.append("p").classed("fobi-math-hint", true)
      .text("FFT windows use powers of two and are limited by available data.");
    number(welch, "Window overlap (fraction)", "processing", "welchOverlap", proc.welchOverlap.value, 0, 0.9, "any");
    if (spectrum && timeModel.time) {
      const span = spectrum.segmentLength * timeModel.time.interval;
      welch.append("p").classed("fobi-math-badge", true).text(
        `Effective window · ${timeQuantity(span, timeModel.time.label)} · ${spectrum.used} usable segments · ${spectrum.skipped} skipped`);
      welch.append("p").text(`Cycles longer than ${timeQuantity(span / 2, timeModel.time.label)} have fewer than two repeats per window and limited resolution.`);
    } else welch.append("p").text("Effective window information appears when valid data is available.");
    welch.append("p").text("Set the shortest and longest cycles to search, in samples per cycle.");
    number(welch, "Minimum samples per cycle", "spectrum", "minPeriod", display.minPeriod.value, 1, 30, "1", {
      id: "peaks",
      label: "Help with peaks and families",
      content: "Frequency is k / (N × Δt), and period is 1 / frequency. Local maxima above 1.5 times median displayed-bin power are candidates. Period ratios within 6% of integers 2–6 group overtones. Boundary and poorly resolved candidates are marked uncertain; family power sums PSD × frequency spacing around its peaks.",
    });
    number(welch, "Maximum samples per cycle", "spectrum", "maxPeriod", display.maxPeriod.value, 2, 730, "1");
    if (timeModel.time)
      welch.append("p").classed("fobi-math-badge", true)
        .text(cycleRangeLabel(display.minPeriod.value, display.maxPeriod.value, timeModel.time));
    welch.append("p").text("The search range limits candidate periods shown. Resolution still depends on window length and noise.");
    const calendar = section("Calendar fitting", "Fit selected families at fixed-day periods when you choose a lock.");
    toggle(calendar, "Suggest fixed-day calendar fits", "spectrum", "calendarSuggestions", display.calendarSuggestions.value);
    calendar.append("p").text("Suggestions apply to calendar dates. Weekly and fortnightly periods are fixed days. Months, quarters and years use approximate fixed lengths. Locks remain explicit and leave the spectrum unchanged.");

    const chart = section("Chart display & scaling", "These options change how the chart is shown.");
    toggle(chart, "Normalize power", "spectrum", "normalizePower", display.normalizePower.value);
    chart.append("p").classed("fobi-math-hint", true).text("Show each series relative to its highest peak.");
    const scaleKey = "spectrum.powerScale";
    const { row: scaleRow, labelWrap: scaleLabel } = fieldRow(chart, "Power scale", scaleKey);
    const select = scaleRow.append("select").attr("id", scaleKey).attr("data-key", scaleKey);
    select.selectAll("option").data([["sqrt", "Square root"], ["linear", "Linear"], ["log", "Logarithmic (dB)"]])
      .enter().append("option").attr("value", (d) => d[0]).text((d) => d[1]);
    select.property("value", String(display.powerScale.value.value)).on("change", (event: Event) =>
      this.change("spectrum", "powerScale", (event.target as HTMLSelectElement).value));
    details(scaleLabel, {
      id: "chart",
      label: "Help with display scaling",
      content: "Relative power is 100 × PSD / maximum PSD for each series. Square-root and logarithmic scales change chart geometry. dB is 10 log10(P / reference), with a −60 dB floor. Comparison series are analyzed independently and normally use their own axis. Start with square root to see weaker peaks; check axis labels before comparing series.",
    });
    toggle(chart, "Logarithmic period axis", "spectrum", "logXAxis", display.logXAxis.value);
    chart.append("p").classed("fobi-math-hint", true).text("Show equal period ratios at equal distances.");
    toggle(chart, "Initially zoom to dominant family", "spectrum", "focusDominant", display.focusDominant.value);
    chart.append("p").classed("fobi-math-hint", true).text("Start with the strongest detected family.");
    toggle(chart, "Show zoom slider", "spectrum", "zoomSlider", display.zoomSlider.value);
    chart.append("p").classed("fobi-math-hint", true).text("Display an interactive range slider beneath the horizontal axis.");
    toggle(chart, "Color harmonics together", "spectrum", "colorHarmonics", display.colorHarmonics.value);
    chart.append("p").classed("fobi-math-hint", true).text("Give related peaks the same color.");
    number(chart, "Maximum power axis (0 = auto)", "spectrum", "maxPower", display.maxPower.value, 0, Number.MAX_SAFE_INTEGER, "any");
    if (key) Array.from(this.panel.node()?.querySelectorAll<HTMLElement>("[data-key]") ?? [])
      .find((element) => element.dataset.key === key)?.focus();
    else if (focus) title.node()?.focus();
  }
}
