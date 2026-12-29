import * as d3 from "d3";
import type { VisualFormattingSettingsModel } from "../settings";
import { appendCloseIcon } from "./closeIcon";
import type { SettingsChange, SettingsReset } from "./settingsChange";
import { FobiSelect } from "./fobiSelect";

/** Present chart-only display and scaling settings in a separate panel. */
export class ChartSettings {
  private button: d3.Selection<HTMLButtonElement, unknown, null, undefined>;
  private panel: d3.Selection<HTMLDivElement, unknown, null, undefined>;
  private open = false;
  private expanded = new Set<string>();
  private settings: VisualFormattingSettingsModel | null = null;
  private container: HTMLElement;
  private selects: FobiSelect[] = [];

  constructor(root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    private change: SettingsChange, private onOpen: () => void, private resetSettings: SettingsReset,
    buttonHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root) {
    this.container = root.node()!;
    this.button = buttonHost.append("button").classed("fobi-chart-button", true)
      .attr("type", "button").attr("aria-expanded", "false")
      .attr("title", "Change chart display and scaling").text("Chart display")
      .on("click", () => {
        this.open = !this.open;
        if (this.open) this.onOpen();
        this.render(this.open);
      });
    this.panel = root.append("div").classed("fobi-panel fobi-chart-settings", true)
      .attr("role", "region").attr("aria-label", "Chart display").style("display", "none")
      .on("keydown", (event: KeyboardEvent) => {
        if (event.key === "Escape") { event.stopPropagation(); this.close(); this.button.node()?.focus(); }
      });
  }

  update(settings: VisualFormattingSettingsModel): void {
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
    if (!this.open || !this.settings) return;
    this.panel.selectAll<HTMLDetailsElement, unknown>("details[data-section]").each((_, i, nodes) => {
      const details = nodes[i];
      if (details.open) this.expanded.add(details.dataset.section!);
      else this.expanded.delete(details.dataset.section!);
    });
    this.panel.selectAll("*").remove();
    const header = this.panel.append("div").classed("fobi-panel-header", true);
    const title = header.append("strong").attr("tabindex", "-1").text("Chart display");
    const headerActions = header.append("div").classed("fobi-panel-header-actions", true);
    headerActions.append("button").attr("type", "button").classed("fobi-settings-reset", true)
      .text("Reset display defaults")
      .attr("title", "Restore chart display settings to their defaults")
      .on("click", () => this.resetSettings());
    const closeButton = headerActions.append("button").attr("type", "button").classed("fobi-panel-close", true)
      .attr("aria-label", "Close chart display").attr("title", "Close chart display");
    appendCloseIcon(closeButton.node()!);
    closeButton.on("click", () => { this.close(); this.button.node()?.focus(); });

    const display = this.settings.spectrumCard;
    const content = this.panel.append("div").classed("fobi-math-content fobi-chart-content", true);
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
    const toggle = (parent: Section, label: string, property: string, value: boolean, hint: string) => {
      const control = parent.append("div").classed("fobi-math-toggle-row", true);
      const row = control.append("label").classed("fobi-math-toggle", true);
      row.append("input").attr("type", "checkbox").attr("data-key", `spectrum.${property}`)
        .property("checked", value).on("change", (event: Event) =>
          this.change("spectrum", { [property]: (event.target as HTMLInputElement).checked }));
      row.append("span").text(label);
      parent.append("p").classed("fobi-math-hint", true).text(hint);
    };
    const fieldRow = (parent: Section, label: string, key: string) => {
      const row = parent.append("div").classed("fobi-math-field", true);
      const labelWrap = row.append("div").classed("fobi-math-field-label", true);
      labelWrap.append("label").attr("for", key).text(label);
      return { row, labelWrap };
    };

    const power = section("Power and axes", "These options change the spectrum geometry, not the underlying analysis.");
    toggle(power, "Normalize power", "normalizePower", display.normalizePower.value,
      "Show each series relative to its highest peak.");
    const scaleKey = "spectrum.powerScale";
    const { row: scaleRow, labelWrap: scaleLabel } = fieldRow(power, "Power scale", scaleKey);
    this.selects.push(new FobiSelect(scaleRow, {
      id: scaleKey,
      dataKey: scaleKey,
      value: String(display.powerScale.value?.value ?? "sqrt"),
      options: [["sqrt", "Square root"], ["linear", "Linear"], ["log", "Logarithmic (dB)"]]
        .map(([value, label]) => ({ value, label })),
      onChange: (value) => this.change("spectrum", { powerScale: value }),
      container: this.container,
      ariaLabel: "Power scale",
    }));
    details(scaleLabel, {
      id: "chart-scale",
      label: "Help with display scaling",
      content: "Relative power is 100 × PSD / maximum PSD for each series. Square-root and logarithmic scales change chart geometry. dB is 10 log10(P / reference), with a −60 dB floor. Comparison series are analyzed independently and normally use their own axis. Start with square root to see weaker peaks; check axis labels before comparing series.",
    });
    toggle(power, "Logarithmic period axis", "logXAxis", display.logXAxis.value,
      "Show equal period ratios at equal distances.");
    const maxPowerKey = "spectrum.maxPower";
    const { row: maxPowerRow } = fieldRow(power, "Maximum power axis (0 = auto)", maxPowerKey);
    maxPowerRow.append("input").attr("id", maxPowerKey).attr("type", "number")
      .attr("data-key", maxPowerKey).attr("min", 0).attr("max", Number.MAX_SAFE_INTEGER).attr("step", "any")
      .property("value", String(display.maxPower.value)).on("change", (event: Event) => {
        const input = event.target as HTMLInputElement;
        const next = Number(input.value);
        if (input.value !== "" && input.checkValidity() && Number.isFinite(next))
          this.change("spectrum", { maxPower: next });
        else input.value = String(display.maxPower.value);
      });

    const navigation = section("Navigation and appearance", "These options control the initial view and visual cues.");
    toggle(navigation, "Initially zoom to dominant family", "focusDominant", display.focusDominant.value,
      "Start with the strongest detected family.");
    toggle(navigation, "Show zoom slider", "zoomSlider", display.zoomSlider.value,
      "Display an interactive range slider beneath the horizontal axis.");
    toggle(navigation, "Color harmonics together", "colorHarmonics", display.colorHarmonics.value,
      "Give related peaks the same color.");

    if (key) Array.from(this.panel.node()?.querySelectorAll<HTMLElement>("[data-key]") ?? [])
      .find((element) => element.dataset.key === key)?.focus();
    else if (focus) title.node()?.focus();
  }
}
