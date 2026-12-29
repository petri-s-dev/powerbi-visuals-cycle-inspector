import * as d3 from "d3";
import { TIME_UNITS } from "../analysis/timeModel";
import type { TimeConfig, TimeModel, TimeInputType } from "../analysis/timeModel";
import type { PreparationPolicy, SeriesDiagnostics } from "../analysis/preparation";
import { renderTimeModelHealth } from "./timeModelSummary";
import { appendCloseIcon } from "./closeIcon";
import { timeQuantity } from "../analysis/timeLabels";
import { FobiSelect } from "./fobiSelect";

export interface TimeModelView {
  error?: string;
  inputType: TimeInputType;
  basis?: TimeModel["basis"];
  config: TimeConfig;
  policy: PreparationPolicy;
  clockMode: string;
  time?: TimeModel;
  diagnostics?: SeriesDiagnostics[];
  warnings?: string[];
}

type Change = (object: string, property: string, value: string | number) => void;

/** Time model controls edit the same properties used by the Power BI format pane. */
export class TimeModelSettings {
  private button: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private panel: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private open = false;
  private advancedOpen = false;
  private helpOpen = new Set<string>();
  private state: TimeModelView | null = null;
  private change: Change;
  private container: HTMLElement;
  private selects: FobiSelect[] = [];

  constructor(root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    change: Change, private onOpen: () => void = () => {},
    buttonHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root) {
    this.change = change;
    this.container = root.node()!;
    this.button = buttonHost.append("button").classed("fobi-time-model-button", true)
      .attr("type", "button").attr("aria-expanded", "false").text("Time model")
      .on("click", () => { this.open = !this.open; if (this.open) this.onOpen(); this.render(true); });
    this.panel = root.append("div").classed("fobi-panel fobi-time-model-panel", true)
      .attr("role", "region").attr("aria-label", "Time model").style("display", "none")
      .on("keydown", (event: KeyboardEvent) => {
        if (event.key === "Escape") { event.stopPropagation(); this.open = false; this.render(); this.button.node()?.focus(); }
      });
  }

  update(state: TimeModelView): void {
    this.state = state;
    const hasWarnings = Boolean(state.warnings?.length);
    this.button.classed("has-warnings", hasWarnings)
      .attr("title", [
        hasWarnings ? `${state.warnings!.length} analysis warning${state.warnings!.length === 1 ? "" : "s"}` : "",
        "Open time model and preparation details",
      ].filter(Boolean).join(" "));
    this.render();
  }

  close(): void {
    this.open = false;
    this.render();
  }

  /** Open the shared time model panel from another settings view. */
  show(): void {
    this.open = true;
    this.onOpen();
    this.render(true);
  }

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
    if (!this.open || !this.state) return;
    const s = this.state;
    this.panel.selectAll("*").remove();
    const header = this.panel.append("div").classed("fobi-panel-header", true);
    header.append("strong").attr("tabindex", "-1").text("Time model");
    const closeButton = header.append("button").attr("type", "button").attr("aria-label", "Close time model")
      .attr("title", "Close time model").classed("fobi-panel-close", true);
    appendCloseIcon(closeButton.node()!);
    closeButton.on("click", () => { this.open = false; this.render(); this.button.node()?.focus(); });
    const settings = this.panel.append("section").classed("fobi-panel-section", true);
    settings.append("h3").text("Time and data rules");
    const controls = settings.append("div").classed("fobi-time-model-controls", true);
    const help = (parent: d3.Selection<HTMLDivElement, unknown, null, undefined>, key: string, description: string) => {
      const details = parent.append("details").classed("fobi-time-model-help", true);
      details.property("open", this.helpOpen.has(key));
      details.append("summary").attr("data-key", `help-${key}`).attr("aria-label", `Help with ${key}`)
        .attr("title", `Help with ${key}`).text("?");
      details.append("p").text(description);
      details.on("toggle", () => {
        if (details.property("open")) this.helpOpen.add(key); else this.helpOpen.delete(key);
      });
    };
    let group = controls;
    const select = (label: string, object: string, property: string, value: string, choices: [string, string][]) => {
      const row = group.append("div").classed("fobi-time-model-control", true);
      const inputId = `time-model-${object}-${property}`;
      const labelRow = row.append("div").classed("fobi-time-model-control-label", true);
      labelRow.append("label").attr("for", inputId).text(label);
      this.selects.push(new FobiSelect(row, {
        id: inputId,
        dataKey: `${object}.${property}`,
        value,
        options: choices.map(([choiceValue, label]) => ({ value: choiceValue, label })),
        onChange: (nextValue) => this.change(object, property, nextValue),
        container: this.container,
        ariaLabel: label,
      }));
      const hints: Record<string, string> = {
        timeBasis: "Calendar keeps every date. Business days skips weekends and listed holidays and measures cycles in sessions. It requires calendar dates.",
        duplicates: "Choose how to combine rows at the same time position. Power BI may already have combined source rows.",
        gaps: "Choose how to handle absent positions. Fill with zero only when absence means zero activity. Interpolation estimates values between observations. Excluding skips incomplete analysis segments.",
        inputType: "Auto-detect uses host metadata and delivered values. Choose Timestamp or Sample index to override ambiguous host metadata.",
        expectedIntervalMode: "Auto infers the interval from delivered timestamps. Manual uses the positive interval and unit below.",
      };
      if (hints[property]) help(labelRow, label, hints[property]);
    };
    const entry = (label: string, object: string, property: string, value: string | number,
      numeric = false, positive = false) => {
      const input = group.append("label").text(label).append("input")
        .attr("type", numeric ? "number" : "text").attr("data-key", `${object}.${property}`)
        .property("value", String(value));
      // HTML has no exclusive minimum; the smallest positive number avoids imposing a practical lower bound.
      if (numeric) input.attr("step", "any").attr("min", positive ? Number.MIN_VALUE : 0);
      input.on("change", (event: Event) => {
        const raw = (event.target as HTMLInputElement).value;
        const next = Number(raw);
        const valid = !numeric || (raw !== "" && Number.isFinite(next) && (positive ? next > 0 : next >= 0));
        if (valid) this.change(object, property, numeric ? next : raw);
      });
    };
    const units: [string, string][] = TIME_UNITS.map((u) => [u.value, u.displayName]);
    const physical = units.filter(([v]) => v !== "samples");
    select("Time basis", "preparation", "timeBasis", s.policy.timeBasis,
      [["calendar", "Calendar or elapsed time"], ["business", "Business days only"]]);
    select("Repeated positions", "preparation", "duplicates", s.policy.duplicates,
      [["reject", "Stop and report duplicates"], ["sum", "Sum"], ["mean", "Average"], ["min", "Minimum"], ["max", "Maximum"]]);
    select("Missing samples", "preparation", "gaps", s.policy.gaps,
      [["reject", "Stop and report gaps"], ["zero", "Fill with zero"], ["interpolate", "Linear interpolation"], ["exclude", "Skip incomplete segments"]]);
    if (s.policy.gaps === "reject" && s.diagnostics?.some((d) => d.missing > 0))
      controls.append("p").classed("fobi-time-model-error", true).text(
        "Missing times block analysis. If absence means zero activity, choose Fill with zero. Filters or missing source data can also create gaps.");
    if (s.policy.gaps === "interpolate")
      entry("Maximum interpolation gap (samples)", "preparation", "maxInterpolationGap", s.policy.maxInterpolationGap, true);
    if (s.policy.timeBasis === "business")
      entry("Holidays (YYYY-MM-DD, comma separated)", "preparation", "holidays", s.policy.holidays);
    if (s.policy.expectedIntervalMode === "auto" && s.time && s.basis === "timestamp")
      settings.append("p").classed("fobi-time-model-note", true)
        .text(`Auto-detected interval · ${timeQuantity(s.time.interval, s.time.label)}`);
    const advanced = settings.append("details").classed("fobi-time-model-advanced", true)
      .property("open", this.advancedOpen);
    advanced.append("summary").attr("data-key", "advanced-time")
      .attr("title", "Choose the Time or Index type, display units, timestamp interpretation, and interval overrides for the delivered positions.")
      .text("Advanced time settings");
    advanced.append("p").classed("fobi-time-model-note", true)
      .text("Choose how time positions are interpreted and displayed. Use Auto to infer the interval or Manual to enter a positive interval and unit.");
    advanced.on("toggle", () => { this.advancedOpen = advanced.property("open"); });
    group = advanced.append("div").classed("fobi-time-model-controls", true);
    select("Time or Index Type", "time", "inputType", s.inputType,
      [["auto", "Auto-detect"], ["timestamp", "Timestamp"], ["index", "Sample index"]]);
    select("Display unit", "time", "unit", s.config.unit, units);
    select("Timestamp interpretation", "time", "timestampMode", s.clockMode,
      [["auto", "Auto-detect"], ["calendar", "Calendar dates"], ["elapsed", "Elapsed time"]]);
    if (s.basis === "index") {
      entry("Interval per index step", "time", "sampleInterval", s.config.sampleInterval, true);
      select("Index interval unit", "time", "intervalUnit", s.config.intervalUnit, physical);
    }
    if (s.config.unit === "custom" || s.config.intervalUnit === "custom" ||
        (s.policy.expectedIntervalMode === "manual" && s.policy.expectedUnit === "custom")) {
      entry("Custom unit label", "time", "customLabel", s.config.customLabel);
      entry("Seconds per custom unit (0 = unspecified)", "time", "customSeconds", s.config.customSeconds, true);
    }
    if (s.basis === "timestamp") {
      select("Timestamp interval mode", "preparation", "expectedIntervalMode", s.policy.expectedIntervalMode,
        [["auto", "Auto-detect"], ["manual", "Manual"]]);
      if (s.policy.expectedIntervalMode === "manual") {
        entry("Manual timestamp interval", "preparation", "expectedInterval", s.policy.expectedInterval, true, true);
        select("Manual timestamp interval unit", "preparation", "expectedUnit", s.policy.expectedUnit, physical);
      }
    }
    renderTimeModelHealth(this.panel.node()!, s);
    if (key) {
      const match = Array.from(this.panel.node()?.querySelectorAll<HTMLElement>("[data-key]") ?? [])
        .find((el) => el.dataset.key === key);
      match?.focus();
    } else if (focus) header.select<HTMLElement>("strong").node()?.focus();
  }
}
