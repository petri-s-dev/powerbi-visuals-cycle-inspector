import type * as d3 from "d3";
import type { VisualFormattingSettingsModel } from "../settings";
import type { SettingsChange, SettingsReset } from "./settingsChange";
import { SettingsForm } from "./settingsForm";
import { SettingsPanel } from "./settingsPanel";

/** Present chart-only display and scaling settings in a separate panel. */
export class ChartSettings extends SettingsPanel<VisualFormattingSettingsModel> {
  private readonly change: SettingsChange;

  constructor(root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    change: SettingsChange, onOpen: () => void, resetSettings: SettingsReset,
    buttonHost: d3.Selection<HTMLDivElement, unknown, null, undefined> = root) {
    super({
      root,
      buttonHost,
      buttonClass: "fobi-chart-button",
      panelClass: "fobi-panel fobi-chart-settings",
      label: "Display",
      buttonText: "Display",
      buttonTitle: "Change display and scaling",
      closeLabel: "Close display",
      onOpen,
      reset: {
        text: "Reset display defaults",
        title: "Restore display settings to their defaults",
        onClick: () => resetSettings(),
      },
    });
    this.change = change;
  }

  update(settings: VisualFormattingSettingsModel): void {
    this.state = settings;
    this.render();
  }

  protected renderBody(settings: VisualFormattingSettingsModel): void {
    const display = settings.spectrumCard;
    const content = this.panel.append("div").classed("fobi-math-content fobi-chart-content", true);
    const form = new SettingsForm({
      change: this.change,
      expanded: this.expanded,
      selects: this.selects,
      container: this.container,
    });

    const power = form.section(content, "Power and axes", "These options change the spectrum geometry, not the underlying calculations.");
    form.toggle(power, "Normalize power", "spectrum", "normalizePower", display.normalizePower.value, {
      hint: "Show each series relative to its highest peak.",
    });
    const scaleKey = "spectrum.powerScale";
    form.select(power, "Power scale", {
      id: scaleKey,
      dataKey: scaleKey,
      value: String(display.powerScale.value?.value ?? "sqrt"),
      options: [["sqrt", "Square root"], ["linear", "Linear"], ["log", "Logarithmic (dB)"]]
        .map(([value, label]) => ({ value, label })),
      onChange: (value) => this.change("spectrum", { powerScale: value }),
      ariaLabel: "Power scale",
    }, {
      id: "chart-scale",
      label: "Help with display scaling",
      content: "Relative power is 100 × PSD / maximum PSD for each series. Square-root and logarithmic scales change chart geometry. dB is 10 log10(P / reference), with a −60 dB floor. Comparison series are analyzed independently and normally use their own axis. Start with square root to see weaker peaks; check axis labels before comparing series.",
    });
    form.toggle(power, "Logarithmic period axis", "spectrum", "logXAxis", display.logXAxis.value, {
      hint: "Show equal period ratios at equal distances.",
    });
    form.number(power, "Maximum power axis (0 = auto)", "spectrum", "maxPower", display.maxPower.value,
      0, Number.MAX_SAFE_INTEGER, "any");

    const appearance = form.section(content, "Appearance", "These options control visual cues.");
    form.toggle(appearance, "Color harmonics together", "spectrum", "colorHarmonics", display.colorHarmonics.value, {
      hint: "Give related peaks the same color.",
    });
  }
}
