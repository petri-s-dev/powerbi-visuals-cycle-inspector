import * as d3 from "d3";
import { TIME_UNITS } from "../analysis/timeModel";
import type { TimeConfig, TimeModel } from "../analysis/timeModel";
import type { PreparationPolicy, SeriesDiagnostics } from "../analysis/preparation";
import { renderSetupBindings, renderSetupHealth } from "./setupSummary";
import { timeQuantity } from "../analysis/timeLabels";

export interface SetupView {
  stage: "connect" | "resolve" | "confirm" | "ready";
  key: string;
  message: string;
  fields: string[];
  bindings: string[];
  config: TimeConfig;
  policy: PreparationPolicy;
  clockMode: string;
  time?: TimeModel;
  diagnostics?: SeriesDiagnostics[];
  warnings?: string[];
  segmentLength?: number;
}

type Change = (object: string, property: string, value: string | number) => void;

/** Guided controls edit the same properties used by the Power BI format pane. */
export class GuidedSetup {
  private button: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private panel: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private open = false;
  private advancedOpen = false;
  private helpOpen = new Set<string>();
  private state: SetupView | null = null;
  private change: Change;
  private confirm: (key: string) => void;

  constructor(root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    change: Change, confirm: (key: string) => void, private onOpen: () => void = () => {},
    buttonHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root) {
    this.change = change;
    this.confirm = confirm;
    this.button = buttonHost.append("button").classed("fobi-data-setup-button", true)
      .attr("type", "button").attr("aria-expanded", "false").text("Data Setup")
      .on("click", () => { this.open = !this.open; if (this.open) this.onOpen(); this.render(true); });
    this.panel = root.append("div").classed("fobi-setup fobi-guided-setup", true)
      .attr("role", "region").attr("aria-label", "Guided data setup").style("display", "none")
      .on("keydown", (event: KeyboardEvent) => {
        if (event.key === "Escape") { event.stopPropagation(); this.open = false; this.render(); this.button.node()?.focus(); }
      });
  }

  update(state: SetupView): void {
    const changed = !this.state || this.state.key !== state.key || this.state.stage !== state.stage;
    const restoreFocus = changed && state.stage === "ready" && this.panel.node()?.contains(document.activeElement);
    if (changed) {
      this.open = state.stage !== "ready" && !state.key.startsWith("spectrum:");
      if (this.open) this.onOpen();
    }
    this.state = state;
    const measureNote = state.bindings.some((b) => b.includes("Power BI measure or aggregate"));
    const hasWarnings = Boolean(state.warnings?.length);
    this.button.classed("has-measure-note", measureNote).classed("has-warnings", hasWarnings)
      .attr("title", [
        measureNote ? "Power BI supplies a measure or aggregate. Check its field menu for the calculation." : "",
        hasWarnings ? `${state.warnings!.length} analysis warning${state.warnings!.length === 1 ? "" : "s"}` : "",
        "Open data setup and preparation details",
      ].filter(Boolean).join(" "));
    this.render();
    if (restoreFocus) this.button.node()?.focus();
  }

  close(): void {
    this.open = false;
    this.render();
  }

  /** Open the shared setup panel from another settings view. */
  show(): void {
    this.open = true;
    this.onOpen();
    this.render(true);
  }

  private render(focus = false): void {
    this.button.attr("aria-expanded", String(this.open));
    this.panel.style("display", this.open ? "block" : "none");
    if (!this.open || !this.state) return;
    const active = document.activeElement as HTMLElement | null;
    const key = active && this.panel.node()?.contains(active) ? active.dataset.key : undefined;
    const s = this.state;
    this.panel.selectAll("*").remove();
    const header = this.panel.append("div").classed("fobi-setup-header", true);
    header.append("strong").attr("tabindex", "-1").text("Data setup");
    const closeButton = header.append("button").attr("type", "button").attr("aria-label", "Close data setup")
      .classed("fobi-setup-close", true);
    closeButton.append("span").text("×");
    closeButton.on("click", () => { this.open = false; this.render(); this.button.node()?.focus(); });
    if (s.stage === "ready" || s.stage === "confirm")
      this.panel.append("p").classed("fobi-setup-status is-ready", true).attr("role", "status")
        .text(s.stage === "ready" ? "Setup confirmed" : "Ready to confirm");
    renderSetupBindings(this.panel.node()!, s);
    const settings = this.panel.append("section").classed("fobi-setup-section", true);
    settings.style("display", s.stage === "connect" ? "none" : null);
    settings.append("h3").text("2. Data rules");
    const controls = settings.append("div").classed("fobi-setup-controls", true);
    const help = (parent: d3.Selection<HTMLDivElement, unknown, null, undefined>, key: string, description: string) => {
      const details = parent.append("details").classed("fobi-setup-help", true);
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
      const row = group.append("div").classed("fobi-setup-control", true);
      const inputId = `setup-${object}-${property}`;
      const labelRow = row.append("div").classed("fobi-setup-control-label", true);
      labelRow.append("label").attr("for", inputId).text(label);
      const input = row.append("select").attr("id", inputId).attr("data-key", `${object}.${property}`);
      input.selectAll("option").data(choices).enter().append("option")
        .attr("value", (d) => d[0]).text((d) => d[1]);
      input.property("value", value).on("change", (event: Event) =>
        this.change(object, property, (event.target as HTMLSelectElement).value));
      const hints: Record<string, string> = {
        timeBasis: "Calendar keeps every date. Business days skips weekends and listed holidays and measures cycles in sessions. It requires calendar dates.",
        duplicates: "Choose how to combine rows at the same time position. Power BI may already have combined source rows.",
        gaps: "Choose how to handle absent positions. Fill with zero only when absence means zero activity. Interpolation estimates values between observations. Excluding skips incomplete analysis segments.",
      };
      if (hints[property]) help(labelRow, label, hints[property]);
    };
    const entry = (label: string, object: string, property: string, value: string | number, numeric = false) => {
      const input = group.append("label").text(label).append("input")
        .attr("type", numeric ? "number" : "text").attr("data-key", `${object}.${property}`)
        .property("value", String(value));
      if (numeric) input.attr("step", "any").attr("min", 0);
      input.on("change", (event: Event) => {
        const raw = (event.target as HTMLInputElement).value;
        if (!numeric || (raw !== "" && Number.isFinite(Number(raw)) && Number(raw) >= 0))
          this.change(object, property, numeric ? Number(raw) : raw);
      });
    };
    const units: [string, string][] = TIME_UNITS.map((u) => [u.value, u.displayName]);
    const physical = units.filter(([v]) => v !== "samples");
    if (s.stage !== "connect") {
    select("Time basis", "preparation", "timeBasis", s.policy.timeBasis,
      [["calendar", "Calendar or elapsed time"], ["business", "Business days only"]]);
    select("Repeated positions", "preparation", "duplicates", s.policy.duplicates,
      [["reject", "Stop and report duplicates"], ["sum", "Sum"], ["mean", "Average"], ["min", "Minimum"], ["max", "Maximum"]]);
    select("Missing samples", "preparation", "gaps", s.policy.gaps,
      [["reject", "Stop and report gaps"], ["zero", "Fill with zero"], ["interpolate", "Linear interpolation"], ["exclude", "Skip incomplete segments"]]);
    if (s.policy.gaps === "reject" && s.diagnostics?.some((d) => d.missing > 0))
      controls.append("p").classed("fobi-setup-error", true).text(
        "Missing times block analysis. If absence means zero activity, choose Fill with zero. Filters or missing source data can also create gaps.");
    if (s.policy.gaps === "interpolate")
      entry("Maximum interpolation gap (samples)", "preparation", "maxInterpolationGap", s.policy.maxInterpolationGap, true);
    if (s.policy.timeBasis === "business")
      entry("Holidays (YYYY-MM-DD, comma separated)", "preparation", "holidays", s.policy.holidays);
    if (s.policy.expectedInterval === 0 && s.time && s.fields.includes("date"))
      settings.append("p").classed("fobi-setup-note", true)
        .text(`Auto-detected interval · ${timeQuantity(s.time.interval, s.time.label)}`);
    const advanced = settings.append("details").classed("fobi-setup-advanced", true)
      .property("open", this.advancedOpen);
    advanced.append("summary").attr("data-key", "advanced-time").text("Advanced time settings");
    advanced.on("toggle", () => { this.advancedOpen = advanced.property("open"); });
    group = advanced.append("div").classed("fobi-setup-controls", true);
    select("Display unit", "time", "unit", s.config.unit, units);
    select("Timestamp interpretation", "time", "timestampMode", s.clockMode,
      [["auto", "Auto-detect"], ["calendar", "Calendar dates"], ["elapsed", "Elapsed time"]]);
    if (s.fields.includes("sampleIndex")) {
      entry("Interval per index step", "time", "sampleInterval", s.config.sampleInterval, true);
      select("Index interval unit", "time", "intervalUnit", s.config.intervalUnit, physical);
    }
    if (s.config.unit === "custom" || s.config.intervalUnit === "custom" || s.policy.expectedUnit === "custom") {
      entry("Custom unit label", "time", "customLabel", s.config.customLabel);
      entry("Seconds per custom unit (0 = unspecified)", "time", "customSeconds", s.config.customSeconds, true);
    }
    if (s.fields.includes("date")) {
      entry("Timestamp Interval (0 = Infer)", "preparation", "expectedInterval", s.policy.expectedInterval, true);
      select("Timestamp interval unit", "preparation", "expectedUnit", s.policy.expectedUnit, physical);
    }
    }
    renderSetupHealth(this.panel.node()!, s);
    if (s.stage === "confirm") {
      this.panel.append("button").attr("type", "button").text("Confirm and analyze")
        .on("click", () => this.confirm(s.key));
    } else if (s.stage === "ready") {
      this.panel.append("button").attr("type", "button").classed("fobi-setup-return", true)
        .text("Return to spectrum")
        .on("click", () => { this.open = false; this.render(); this.button.node()?.focus(); });
    }
    if (key) {
      const match = Array.from(this.panel.node()?.querySelectorAll<HTMLElement>("[data-key]") ?? [])
        .find((el) => el.dataset.key === key);
      match?.focus();
    } else if (focus) header.select<HTMLElement>("strong").node()?.focus();
  }
}

