import type * as d3 from "d3";
import { FobiSelect } from "./fobiSelect";
import type { FobiSelectConfig } from "./fobiSelect";
import type { SettingsChange } from "./settingsChange";

type DivSelection = d3.Selection<HTMLDivElement, unknown, null, undefined>;
export type SettingsSection = d3.Selection<HTMLElement, unknown, null, undefined>;
type HelpParent = SettingsSection | DivSelection;

export interface SettingsHelp {
  id: string;
  label: string;
  content: string;
}

export interface SettingsToggleOptions {
  help?: SettingsHelp;
  hint?: string;
}

export interface SettingsFormOptions {
  change: SettingsChange;
  expanded: Set<string>;
  selects: FobiSelect[];
  container: HTMLElement;
}

/**
 * Markup builders shared by the Calculations and Display panels. They keep
 * data-key focus targets, disclosure expansion state and change callbacks
 * consistent across both panels.
 */
export class SettingsForm {
  private readonly change: SettingsChange;
  private readonly expanded: Set<string>;
  private readonly selects: FobiSelect[];
  private readonly container: HTMLElement;

  constructor(options: SettingsFormOptions) {
    this.change = options.change;
    this.expanded = options.expanded;
    this.selects = options.selects;
    this.container = options.container;
  }

  public section(parent: DivSelection, name: string, subtitle: string): SettingsSection {
    const item = parent.append("section").classed("fobi-panel-section", true);
    item.append("h3").text(name);
    item.append("p").classed("fobi-math-subtitle", true).text(subtitle);
    return item as SettingsSection;
  }

  public details(parent: HelpParent, help: SettingsHelp): void {
    const disclosure = parent.append("details").classed("fobi-math-help", true)
      .attr("data-section", help.id).property("open", this.expanded.has(help.id));
    disclosure.append("summary").attr("data-key", "help-" + help.id)
      .attr("aria-label", help.label).attr("title", help.label).text("?");
    disclosure.append("p").text(help.content);
  }

  public toggle(
    parent: SettingsSection,
    label: string,
    object: string,
    property: string,
    value: boolean,
    options: SettingsToggleOptions = {},
  ): void {
    const control = parent.append("div").classed("fobi-math-toggle-row", true);
    const row = control.append("label").classed("fobi-math-toggle", true);
    row.append("input").attr("type", "checkbox").attr("data-key", object + "." + property)
      .property("checked", value).on("change", (event: Event) =>
        this.change(object, { [property]: (event.target as HTMLInputElement).checked }));
    row.append("span").text(label);
    if (options.help) this.details(control, options.help);
    if (options.hint) parent.append("p").classed("fobi-math-hint", true).text(options.hint);
  }

  public fieldRow(parent: SettingsSection, label: string, key: string): {
    row: DivSelection;
    labelWrap: DivSelection;
  } {
    const row = parent.append("div").classed("fobi-math-field", true);
    const labelWrap = row.append("div").classed("fobi-math-field-label", true);
    labelWrap.append("label").attr("for", key).text(label);
    return { row, labelWrap };
  }

  public number(
    parent: SettingsSection,
    label: string,
    object: string,
    property: string,
    value: number,
    min: number,
    max: number,
    step: string,
    help?: SettingsHelp,
  ): void {
    const key = object + "." + property;
    const { row, labelWrap } = this.fieldRow(parent, label, key);
    row.append("input").attr("id", key).attr("type", "number")
      .attr("data-key", key).attr("min", min).attr("max", max).attr("step", step)
      .property("value", String(value)).on("change", (event: Event) => {
        const input = event.target as HTMLInputElement;
        const next = Number(input.value);
        if (input.value !== "" && input.checkValidity() && Number.isFinite(next)) {
          this.change(object, { [property]: next });
        } else {
          input.value = String(value);
        }
      });
    if (help) this.details(labelWrap, help);
  }

  public select(
    parent: SettingsSection,
    label: string,
    config: Omit<FobiSelectConfig, "container">,
    help?: SettingsHelp,
  ): FobiSelect {
    const { row, labelWrap } = this.fieldRow(parent, label, config.id);
    const select = new FobiSelect(row, { ...config, container: this.container });
    this.selects.push(select);
    if (help) this.details(labelWrap, help);
    return select;
  }
}
