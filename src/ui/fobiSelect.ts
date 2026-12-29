import * as d3 from "d3";
import { autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import {
  edgeOptionIndex,
  initialOptionIndex,
  moveOptionIndex,
} from "./selectNavigation";
import type { SelectNavigationOption } from "./selectNavigation";

export interface FobiSelectOption extends SelectNavigationOption {
  label: string;
  title?: string;
}

export interface FobiSelectConfig {
  id: string;
  dataKey: string;
  value: string;
  options: FobiSelectOption[];
  onChange: (value: string) => void;
  container: HTMLElement;
  ariaLabel?: string;
}

type ParentSelection = d3.Selection<HTMLElement, unknown, null, undefined>;
type TriggerSelection = d3.Selection<HTMLButtonElement, unknown, null, undefined>;
type MenuSelection = d3.Selection<HTMLDivElement, unknown, null, undefined>;

let selectSequence = 0;

/**
 * A D3 select trigger with a Floating UI-positioned listbox in the visual root.
 * The trigger retains focus and uses aria-activedescendant for keyboard navigation.
 */
export class FobiSelect {
  private trigger: TriggerSelection;
  private menu: MenuSelection;
  private options: FobiSelectOption[];
  private optionElements: HTMLDivElement[] = [];
  private value: string;
  private onChange: (value: string) => void;
  private container: HTMLElement;
  private idPrefix: string;
  private menuId: string;
  private open = false;
  private disposed = false;
  private activeIndex = -1;
  private stopAutoUpdate: (() => void) | null = null;
  private positionRequest = 0;

  constructor(parent: ParentSelection, config: FobiSelectConfig) {
    this.options = [...config.options];
    this.value = config.value;
    this.onChange = config.onChange;
    this.container = config.container;
    this.idPrefix = `fobi-select-${++selectSequence}`;
    this.menuId = `${this.idPrefix}-menu`;

    this.trigger = parent.append("button")
      .attr("type", "button")
      .attr("id", config.id)
      .attr("data-key", config.dataKey)
      .attr("role", "combobox")
      .attr("aria-haspopup", "listbox")
      .attr("aria-expanded", "false")
      .attr("aria-controls", this.menuId)
      .attr("aria-label", config.ariaLabel ?? null)
      .classed("fobi-select-trigger", true)
      .on("click.fobiSelect", () => {
        if (this.disposed) return;
        if (this.open) this.close(true);
        else this.openMenu();
      })
      .on("keydown.fobiSelect", (event: KeyboardEvent) => this.onKeydown(event));
    this.trigger.append("span").classed("fobi-select-value", true);
    const chevron = this.trigger.append("svg")
      .attr("viewBox", "0 0 12 12")
      .attr("aria-hidden", "true")
      .classed("fobi-select-chevron", true);
    chevron.append("path").attr("d", "M 2 4 L 6 8 L 10 4");

    this.menu = d3.select(config.container).append("div")
      .attr("id", this.menuId)
      .attr("role", "listbox")
      .attr("aria-label", config.ariaLabel ?? "Select options")
      .attr("data-key", config.dataKey)
      .classed("fobi-select-menu", true)
      .style("display", "none")
      .style("visibility", "hidden")
      .on("keydown.fobiSelect", (event: KeyboardEvent) => this.onKeydown(event));
    this.renderOptions();
    this.updateTrigger();
  }

  /** Update the displayed value without invoking the settings callback. */
  public setValue(value: string): void {
    if (this.disposed) return;
    this.value = value;
    this.updateTrigger();
    if (this.open) this.setActiveIndex(initialOptionIndex(this.options, value));
  }

  /** Remove the menu, listeners, and positioning observers owned by this control. */
  public dispose(): void {
    if (this.disposed) return;
    this.close(false);
    this.disposed = true;
    this.menu.remove();
    this.trigger.remove();
    this.optionElements = [];
  }

  private renderOptions(): void {
    const optionSelection = this.menu.selectAll<HTMLDivElement, FobiSelectOption>("div.fobi-select-option")
      .data(this.options)
      .enter()
      .append("div")
      .attr("role", "option")
      .attr("id", (_, index) => `${this.idPrefix}-option-${index}`)
      .attr("aria-selected", (option) => String(option.value === this.value))
      .attr("aria-disabled", (option) => String(Boolean(option.disabled)))
      .attr("title", (option) => option.title ?? null)
      .classed("fobi-select-option", true)
      .text((option) => option.label)
      .on("click.fobiSelect", (event: MouseEvent, option: FobiSelectOption) => {
        event.preventDefault();
        if (!option.disabled) this.selectOption(option.value);
      })
      .on("pointerenter.fobiSelect", (_, option: FobiSelectOption) => {
        if (!option.disabled) this.setActiveIndex(this.options.indexOf(option));
      });
    this.optionElements = optionSelection.nodes();
  }

  private updateTrigger(): void {
    const selected = this.options.find((option) => option.value === this.value);
    this.trigger.select<HTMLSpanElement>("span.fobi-select-value").text(selected?.label ?? this.value);
    this.trigger.attr("title", selected?.title ?? selected?.label ?? this.value);
    this.optionElements.forEach((element, index) => {
      element.setAttribute("aria-selected", String(this.options[index].value === this.value));
    });
  }

  private openMenu(): void {
    const trigger = this.trigger.node();
    const menu = this.menu.node();
    if (this.disposed || this.open || !trigger || !menu) return;
    this.open = true;
    this.menu.style("display", "block").style("visibility", "hidden");
    this.trigger.attr("aria-expanded", "true");
    this.setActiveIndex(initialOptionIndex(this.options, this.value));
    this.updatePosition();
    try {
      // Power BI can transform the iframe during zoom; keep the anchor synchronized while open.
      this.stopAutoUpdate = autoUpdate(trigger, menu, () => this.updatePosition(), { animationFrame: true });
    } catch {
      this.stopAutoUpdate = null;
    }
    document.addEventListener("pointerdown", this.handleOutsidePointerDown, true);
  }

  private close(restoreFocus: boolean): void {
    const wasOpen = this.open;
    this.open = false;
    this.positionRequest += 1;
    this.stopAutoUpdate?.();
    this.stopAutoUpdate = null;
    document.removeEventListener("pointerdown", this.handleOutsidePointerDown, true);
    this.menu.style("display", "none").style("visibility", "hidden");
    this.trigger.attr("aria-expanded", "false").attr("aria-activedescendant", null);
    this.activeIndex = -1;
    this.optionElements.forEach((element) => element.removeAttribute("data-active"));
    if (wasOpen && restoreFocus) this.trigger.node()?.focus();
  }

  private updatePosition(): void {
    const trigger = this.trigger.node();
    const menu = this.menu.node();
    if (!this.open || this.disposed || !trigger || !menu) return;
    const request = ++this.positionRequest;
    let position: ReturnType<typeof computePosition>;
    try {
      position = computePosition(trigger, menu, {
        placement: "bottom-start",
        strategy: "absolute",
        middleware: [
          offset(4),
          flip({ padding: 4 }),
          shift({ padding: 4 }),
          size({
            padding: 4,
            apply: ({ availableWidth, availableHeight, elements, rects }) => {
              const maxWidth = availableWidth > 0 ? availableWidth : 320;
              const maxHeight = availableHeight > 0 ? availableHeight : 280;
              const targetWidth = Math.max(rects.reference.width, 180);
              Object.assign(elements.floating.style, {
                minWidth: `${Math.min(targetWidth, maxWidth)}px`,
                maxWidth: `${maxWidth}px`,
                maxHeight: `${maxHeight}px`,
              });
            },
          }),
        ],
      });
    } catch {
      if (request === this.positionRequest) this.revealMenu();
      return;
    }
    void position.then(({ x, y }) => {
      if (request !== this.positionRequest || !this.open || this.disposed) return;
      Object.assign(menu.style, {
        left: `${x}px`,
        top: `${y}px`,
        visibility: "visible",
      });
    }).catch(() => {
      if (request === this.positionRequest) this.revealMenu();
    });
  }

  private revealMenu(): void {
    const menu = this.menu.node();
    const trigger = this.trigger.node();
    if (!this.open || this.disposed || !menu || !trigger) return;
    if (!menu.style.left || !menu.style.top) {
      const triggerRect = trigger.getBoundingClientRect();
      const containerRect = this.container.getBoundingClientRect();
      menu.style.left = `${triggerRect.left - containerRect.left}px`;
      menu.style.top = `${triggerRect.bottom - containerRect.top + 4}px`;
    }
    menu.style.visibility = "visible";
  }

  private setActiveIndex(index: number): void {
    if (index < 0 || index >= this.options.length || this.options[index].disabled) {
      this.activeIndex = -1;
      this.trigger.attr("aria-activedescendant", null);
      this.optionElements.forEach((element) => element.removeAttribute("data-active"));
      return;
    }
    this.activeIndex = index;
    this.optionElements.forEach((element, optionIndex) => {
      if (optionIndex === index) element.setAttribute("data-active", "true");
      else element.removeAttribute("data-active");
    });
    this.trigger.attr("aria-activedescendant", `${this.idPrefix}-option-${index}`);
    const option = this.optionElements[index];
    const menu = this.menu.node();
    if (option && menu) {
      const optionTop = option.offsetTop;
      const optionBottom = optionTop + option.offsetHeight;
      if (optionTop < menu.scrollTop) menu.scrollTop = optionTop;
      else if (optionBottom > menu.scrollTop + menu.clientHeight) {
        menu.scrollTop = optionBottom - menu.clientHeight;
      }
    }
  }

  private selectActive(): void {
    const option = this.options[this.activeIndex];
    if (option && !option.disabled) this.selectOption(option.value);
  }

  private selectOption(value: string): void {
    const option = this.options.find((candidate) => candidate.value === value);
    if (this.disposed || !option || option.disabled) return;
    this.value = value;
    this.updateTrigger();
    this.close(true);
    this.onChange(value);
  }

  private onKeydown(event: KeyboardEvent): void {
    if (this.disposed) return;
    if (event.key === "Escape" && this.open) {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
      return;
    }
    if (event.key === "Tab" && this.open) {
      this.close(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      if (!this.open) this.openMenu();
      else this.setActiveIndex(moveOptionIndex(this.options, this.activeIndex, direction));
      return;
    }
    if (!this.open) return;
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      this.setActiveIndex(edgeOptionIndex(this.options, event.key === "Home" ? "first" : "last"));
      return;
    }
    if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      event.stopPropagation();
      this.selectActive();
    }
  }

  private handleOutsidePointerDown = (event: PointerEvent): void => {
    const target = event.target as Node | null;
    if (target && (this.trigger.node()?.contains(target) || this.menu.node()?.contains(target))) return;
    this.close(false);
  };
}
