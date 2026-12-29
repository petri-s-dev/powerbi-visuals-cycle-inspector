import type * as d3 from "d3";
import { appendCloseIcon } from "./closeIcon";
import type { FobiSelect } from "./fobiSelect";

type DivSelection = d3.Selection<HTMLDivElement, unknown, null, undefined>;
type ButtonSelection = d3.Selection<HTMLButtonElement, unknown, null, undefined>;

export interface SettingsPanelReset {
  text: string;
  title: string;
  onClick: () => void;
}

export interface SettingsPanelConfig {
  root: DivSelection;
  buttonHost: DivSelection;
  buttonClass: string;
  panelClass: string;
  label: string;
  buttonText: string;
  buttonTitle?: string;
  closeLabel: string;
  onOpen?: () => void;
  reset?: SettingsPanelReset;
}

/**
 * Shared button/panel lifecycle for settings panels: open/close toggling,
 * Escape handling, select disposal, disclosure-state preservation, header
 * actions and focus restoration across renders.
 */
export abstract class SettingsPanel<TState> {
  protected readonly button: ButtonSelection;
  protected readonly panel: DivSelection;
  protected readonly container: HTMLElement;
  protected readonly onOpen: () => void;
  protected selects: FobiSelect[] = [];
  protected expanded = new Set<string>();
  protected state: TState | null = null;
  protected open = false;
  private readonly panelLabel: string;
  private readonly closeLabel: string;
  private readonly reset?: SettingsPanelReset;

  constructor(config: SettingsPanelConfig) {
    this.container = config.root.node()!;
    this.panelLabel = config.label;
    this.closeLabel = config.closeLabel;
    this.reset = config.reset;
    this.onOpen = config.onOpen ?? (() => {});

    this.button = config.buttonHost.append("button").classed(config.buttonClass, true)
      .attr("type", "button").attr("aria-expanded", "false");
    if (config.buttonTitle !== undefined) this.button.attr("title", config.buttonTitle);
    this.button.text(config.buttonText)
      .on("click", () => {
        this.open = !this.open;
        if (this.open) this.onOpen();
        this.render(this.open);
      });

    this.panel = config.root.append("div").classed(config.panelClass, true)
      .attr("role", "region").attr("aria-label", config.label).style("display", "none")
      .on("keydown", (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          this.close();
          this.button.node()?.focus();
        }
      });
  }

  public close(): void {
    this.open = false;
    this.render();
  }

  public dispose(): void {
    this.selects.forEach((select) => select.dispose());
    this.selects = [];
  }

  protected abstract renderBody(state: TState): void;

  protected render(focus = false): void {
    this.button.attr("aria-expanded", String(this.open));
    this.panel.style("display", this.open ? "block" : "none");
    const active = document.activeElement as HTMLElement | null;
    const key = active && this.panel.node()?.contains(active) ? active.dataset.key : undefined;
    this.selects.forEach((select) => select.dispose());
    this.selects = [];
    if (!this.open || !this.state) return;

    this.panel.selectAll<HTMLDetailsElement, unknown>("details[data-section]").each((_, i, nodes) => {
      const details = nodes[i];
      if (details.open) this.expanded.add(details.dataset.section!);
      else this.expanded.delete(details.dataset.section!);
    });
    this.panel.selectAll("*").remove();
    const header = this.panel.append("div").classed("fobi-panel-header", true);
    const title = header.append("strong").attr("tabindex", "-1").text(this.panelLabel);
    let actionHost = header;
    if (this.reset) {
      const reset = this.reset;
      actionHost = header.append("div").classed("fobi-panel-header-actions", true);
      actionHost.append("button").attr("type", "button").classed("fobi-settings-reset", true)
        .text(reset.text)
        .attr("title", reset.title)
        .on("click", () => reset.onClick());
    }
    const closeButton = actionHost.append("button").attr("type", "button").classed("fobi-panel-close", true)
      .attr("aria-label", this.closeLabel).attr("title", this.closeLabel);
    appendCloseIcon(closeButton.node()!);
    closeButton.on("click", () => {
      this.close();
      this.button.node()?.focus();
    });

    this.renderBody(this.state);
    if (key) {
      Array.from(this.panel.node()?.querySelectorAll<HTMLElement>("[data-key]") ?? [])
        .find((element) => element.dataset.key === key)?.focus();
    } else if (focus) {
      title.node()?.focus();
    }
  }
}
