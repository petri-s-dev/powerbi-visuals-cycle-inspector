import * as d3 from "d3";
import type { SpectrumBin } from "../analysis/fourier";
import { FamilyView, familyRepresentative } from "./spectrumFamilies";
import { singularTimeUnit } from "../analysis/timeLabels";
import { appendCloseIcon } from "../ui/closeIcon";

import type { VisibilityAction } from "./familyVisibility";

export type TableAction =
  | { kind: "select" | "zoom"; bin: SpectrumBin }
  | { kind: "inspect"; id: number }
  | VisibilityAction;

/** A grouped, local view of detected peaks and reversible plot visibility controls. */
export class FamilyTable {
  private panel: d3.Selection<HTMLElement, unknown, null, undefined>;
  private expanded = new Set<number>();
  private open = false;
  private view: FamilyView | null = null;
  private selectedFamily: number | null = null;
  private action: (action: TableAction) => void;
  private color: (id: number) => string;

  constructor(root: d3.Selection<HTMLDivElement, unknown, null, undefined>,
    action: (action: TableAction) => void, color: (id: number) => string) {
    this.action = action;
    this.color = color;
    this.panel = root.append("aside").classed("fobi-family-table", true)
      .attr("aria-label", "Families").style("display", "none")
      .on("keydown", (event: KeyboardEvent) => {
        if (event.key === "Escape") { event.stopPropagation(); this.close(); }
      });
  }

  toggle(): boolean {
    this.open = !this.open;
    this.panel.style("display", this.open ? "block" : "none");
    if (this.open) this.render();
    return this.open;
  }

  get isOpen(): boolean { return this.open; }

  contains(target: EventTarget | null): boolean {
    return target instanceof Node && Boolean(this.panel.node()?.contains(target));
  }

  close(): void {
    if (!this.open) return;
    this.toggle();
    this.onClose?.();
  }

  setWidth(width: number): void { this.panel.classed("fobi-family-table-small", width < 500); }

  clear(): void {
    this.open = false;
    this.view = null;
    this.expanded.clear();
    this.panel.style("display", "none").selectAll("*").remove();
  }

  update(view: FamilyView, selectedFamily: number | null): void {
    if (this.view?.index !== view.index) this.expanded.clear();
    this.view = view;
    this.selectedFamily = selectedFamily;
    if (this.open) this.render();
  }

  private render(): void {
    if (!this.view) {
      this.panel.text("No spectrum available.");
      return;
    }
    const view = this.view;
    const active = document.activeElement as HTMLElement | null;
    const focusKey = active && this.panel.node()?.contains(active) ? active.dataset.action : undefined;
    const scrollTop = this.panel.node()?.scrollTop ?? 0;
    this.panel.selectAll("*").remove();
    const header = this.panel.append("div").classed("fobi-family-table-header", true);
    header.append("strong").text(`Detected families (${view.index.families.length})`);
    const headerActions = header.append("div").classed("fobi-family-table-actions", true);
    const button = (parent: HTMLElement, text: string, title: string, key: string, callback: () => void) =>
      d3.select(parent).append("button").attr("type", "button").attr("title", title).attr("aria-label", title)
        .attr("data-action", key).text(text).on("click", (event: MouseEvent) => {
          event.stopPropagation(); callback();
        });
    button(headerActions.node()!, "Reset visibility", "Show all families and overtones", "restore",
      () => this.action({ kind: "restore" })).classed("fobi-reset-visibility", true);
    const closeButton = button(headerActions.node()!, "", "Close families", "close", () => this.close())
      .classed("fobi-close-button", true);
    appendCloseIcon(closeButton.node()!);
    this.panel.append("p").text("Choose what the chart shows. Fits, residuals and CSV export are not affected.");
    if (!view.index.families.length) {
      this.panel.append("p").text("No grouped peaks detected.");
      return;
    }
    const table = this.panel.append("table").classed("fobi-table", true);
    const head = table.append("thead").append("tr");
    head.append("th").text("Family");
    const shortUnit = ({
      days: "d", hours: "h", minutes: "min", seconds: "s",
      milliseconds: "ms", microseconds: "us", weeks: "wk",
    } as Record<string, string>)[this.unit.toLowerCase()] ?? this.unit;
    head.append("th").text(`Period (${shortUnit})`).attr("title", `Period (${this.unit})`);
    head.append("th").text("Freq.").attr("title", `Frequency (cycles/${singularTimeUnit(this.unit)})`);
    head.append("th").text("PSD").attr("title", "Spectral power");
    head.append("th").text("Zoom").attr("title", "Zoom to family");
    const hideHead = head.append("th");
    const allHidden = view.index.families.every((family) => view.hidden.has(family.id));
    const visibilityButton = this.iconButton(hideHead.node()!, allHidden ? "Show all families" : "Hide all families",
      "hide-all", allHidden ? "eye-off" : "eye", () => this.action({ kind: "hideAll" }));
    visibilityButton.attr("aria-pressed", String(!allHidden));
    const overtoneHead = head.append("th");
    const overtoneHeading = overtoneHead.append("div").classed("fobi-table-heading-control", true);
    overtoneHeading.append("span").text("Overt.").attr("title", "Overtones");
    const allOvertonesHidden = view.fundamentalsOnly || view.index.families.every((f) => view.hiddenOvertones?.has(f.id));
    this.switchControl(overtoneHeading.node()!, !allOvertonesHidden, "Show overtones for all families",
      "all-overtones", () => this.action({ kind: "overtonesAll" }));
    const body = table.append("tbody");
    const unit = this.unit;
    const format = d3.format(".4~g");
    const addRow = (bin: SpectrumBin, id: number, member: boolean) => {
      const row = body.append("tr").classed("fobi-family-selected", id === this.selectedFamily)
        .classed("fobi-family-hidden", view.hidden.has(id));
      if (!member) row.on("click", () => this.action({ kind: "select", bin }));
      const name = row.append("td");
      if (!member) {
        const overtoneCount = view.index.families.find((family) => family.id === id)?.peaks.filter((peak) => (peak.harmonicOrder ?? 1) > 1).length ?? 0;
        const familyLabel = name.append("div").classed("fobi-family-label", true);
        const expanded = this.expanded.has(id);
        const expand = button(familyLabel.node()!, expanded ? "▾" : "▸",
          `${expanded ? "Hide" : "Show"} details for family ${id + 1}`, `expand-${id}`, () => {
          if (this.expanded.has(id)) this.expanded.delete(id); else this.expanded.add(id);
          this.render();
        }).classed("fobi-expand-button", true);
        expand.attr("aria-expanded", String(expanded));
        familyLabel.append("span").classed("fobi-swatch", true).style("background-color", this.color(id));
        button(familyLabel.node()!, `#${id + 1}`, `Select family ${id + 1}`, `select-${id}`,
          () => this.action({ kind: "select", bin }));
        if (overtoneCount > 0) {
          familyLabel.append("span").classed("fobi-overtone-count", true)
            .attr("title", `${overtoneCount} ${overtoneCount === 1 ? "overtone" : "overtones"}`)
            .text(`+${overtoneCount}`);
        }
        this.iconButton(familyLabel.node()!, `Inspect family ${id + 1}`,
          `inspect-${id}`, "inspect", () => this.action({ kind: "inspect", id }))
          .classed("fobi-inspect-icon", true);
      } else {
        row.classed("fobi-overtone-row", true);
        name.text(`${bin.harmonicOrder ?? "?"}× overtone`);
      }
      row.append("td").classed("fobi-numeric-cell", true)
        .text(`${format(bin.period)}${bin.uncertain ? " ?" : ""}`);
      row.append("td").classed("fobi-numeric-cell", true).text(format(bin.frequency));
      row.append("td").classed("fobi-numeric-cell", true).text(format(bin.power));
      if (member) {
        row.append("td");
        row.append("td");
        row.append("td");
        return;
      }
      const zoom = this.iconButton(row.append("td").node()!, `Zoom to family ${id + 1}`,
        `zoom-${id}-${bin.frequency}`, "zoom", () => this.action({ kind: "zoom", bin }));
      zoom.property("disabled", view.hidden.has(id));
      const hidden = view.hidden.has(id);
      this.iconButton(row.append("td").node()!, `${hidden ? "Show" : "Hide"} family ${id + 1}`,
        `hide-${id}`, hidden ? "eye-off" : "eye", () => this.action({ kind: "hide", id }))
        .attr("aria-pressed", String(!hidden));
      const overtonesOff = view.fundamentalsOnly || view.hiddenOvertones?.has(id);
      this.switchControl(row.append("td").node()!, !overtonesOff, `Show overtones for family ${id + 1}`,
        `overtones-${id}`, () => this.action({ kind: "overtones", id }));
    };
    for (const family of view.index.families) {
      const representative = familyRepresentative(family);
      if (!representative) continue;
      addRow(representative, family.id, false);
      if (!this.expanded.has(family.id)) continue;
      const notes = [`Estimated fundamental ${format(family.fundamental)} ${unit}`];
      if (this.maxPower > 0) notes.push(`Relative power ${format(100 * representative.power / this.maxPower)}% of spectrum maximum`);
      if (this.spacing > 0) {
        const repeats = 1 / (this.spacing * representative.period);
        notes.push(`${format(repeats)} cycles per window${repeats < 2 ? " (limited resolution)" : ""}`);
      }
      if (family.uncertain || representative.uncertain) notes.push("Uncertain: boundary or poorly resolved peak");
      body.append("tr").classed("fobi-family-note", true)
        .classed("fobi-family-note-selected", family.id === this.selectedFamily)
        .append("td").attr("colspan", 7).append("span").classed("fobi-family-note-content", true)
        .text(notes.join(" · "));
      for (const peak of family.peaks.filter((p) => p !== representative)
        .sort((a, b) => (a.harmonicOrder ?? 0) - (b.harmonicOrder ?? 0))) addRow(peak, family.id, true);
    }
    if (focusKey) Array.from(this.panel.node()?.querySelectorAll<HTMLElement>("[data-action]") ?? [])
      .find((el) => el.dataset.action === focusKey)?.focus();
    if (this.panel.node()) this.panel.node()!.scrollTop = scrollTop;
  }

  private iconButton(parent: HTMLElement, label: string, key: string, icon: "eye" | "eye-off" | "zoom" | "inspect",
    callback: () => void): d3.Selection<HTMLButtonElement, unknown, null, undefined> {
    const control = this.button(parent, "", label, key, callback).classed("fobi-icon-button", true);
    const svg = control.append("svg").attr("viewBox", "0 0 24 24").attr("aria-hidden", "true");
    if (icon === "zoom") {
      svg.append("circle").attr("cx", 10.8).attr("cy", 10.8).attr("r", 6.3);
      svg.append("path").attr("d", "m15.5 15.5 5 5");
    } else if (icon === "inspect") {
      svg.append("path").attr("d", "M3 19V5m0 14h18");
      svg.append("path").attr("d", "m6 15 4-5 4 3 5-7");
      svg.append("circle").attr("cx", 19).attr("cy", 6).attr("r", 1.5);
    } else {
      svg.append("path").attr("d", "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z");
      svg.append("circle").attr("cx", 12).attr("cy", 12).attr("r", 2.5);
      if (icon === "eye-off") svg.append("path").attr("d", "M3 3 21 21");
    }
    return control;
  }

  private switchControl(parent: HTMLElement, checked: boolean, label: string, key: string,
    callback: () => void): d3.Selection<HTMLInputElement, unknown, null, undefined> {
    const container = d3.select(parent).append("label").classed("fobi-table-switch", true).attr("title", label);
    return container.append("input").attr("type", "checkbox").attr("aria-label", label)
      .attr("data-action", key).property("checked", checked).on("click", (event: MouseEvent) => {
        event.stopPropagation();
      }).on("change", (event: Event) => {
        event.stopPropagation();
        callback();
      });
  }

  private button(parent: HTMLElement, text: string, title: string, key: string, callback: () => void) {
    return d3.select(parent).append("button").attr("type", "button").attr("title", title).attr("aria-label", title)
      .attr("data-action", key).text(text).on("click", (event: MouseEvent) => {
        event.stopPropagation(); callback();
      });
  }

  private unit = "days";
  private spacing = 0;
  private maxPower = 0;
  private onClose?: () => void;
  /** Time unit, frequency spacing and strongest bin power of the displayed spectrum. */
  setScale(unit: string, spacing: number, maxPower: number): void {
    this.unit = unit;
    this.spacing = spacing;
    this.maxPower = maxPower;
  }
  setOnClose(callback: () => void): void { this.onClose = callback; }
}
