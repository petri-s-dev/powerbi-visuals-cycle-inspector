import * as d3 from "d3";
import { MAX_COMPONENTS, peakKey } from "../analysis/combinedCycles";
import { shortTimeUnit } from "../analysis/timeLabels";
import type { ResolvedCycleFit } from "../analysis/cycleFitResolver";
import type { InspectorModel } from "./inspectorModel";

export type InspectorRefresh = (focusKey?: string) => void;

/**
 * One editable component table shared by profile and time views: family and peak
 * selection, per-family calendar locks, unified refinement and quick selection actions.
 */
export function renderComponentTable(
  host: d3.Selection<HTMLDivElement, unknown, null, undefined>,
  model: InspectorModel,
  resolved: ResolvedCycleFit,
  refresh: InspectorRefresh,
): void {
  const data = model.analysis;
  if (!data) return;
  const fit = resolved.fit;
  const section = host.append("section").classed("fobi-component-editor", true);
  const toolbar = section.append("div").classed("fobi-component-toolbar", true);
  const head = toolbar.append("div").classed("fobi-component-head", true)
    .attr("title", `Detected families and harmonic peaks. Check up to ${MAX_COMPONENTS} components to include in the joint fit.`);
  head.append("strong").text("Components");
  head.append("span").classed("fobi-inspector-note", true)
    .text(`${model.selectedCount} / ${MAX_COMPONENTS} selected`);

  const actions = toolbar.append("div").classed("fobi-component-actions fobi-time-controls", true)
    .attr("role", "group").attr("aria-label", "Component selection");
  const actionButton = (label: string, key: string, action: () => void) => {
    actions.append("button").attr("type", "button").attr("data-focus-key", key).text(label)
      .on("click", () => { action(); refresh(key); });
  };
  actionButton("Select strongest", "select-strongest", () => model.selectStrongest());
  actionButton("Clear", "select-clear", () => model.clearSelection());
  actionButton("Restore defaults", "select-defaults", () => model.restoreDefaults());

  const refineLabel = toolbar.append("label").classed("fobi-component-refine fobi-time-controls", true)
    .attr("title", data.segmentLength
      ? "Search near each unlocked family's detected PSD peaks for a shared fundamental and harmonics before fitting. Turn off to fit at the detected bins."
      : "No Welch segment length is available for refinement.");
  const refineInput = refineLabel.append("input").attr("type", "checkbox")
    .attr("data-focus-key", "refine")
    .property("checked", model.refine)
    .property("disabled", !data.segmentLength)
    .on("change", (event: Event) => {
      model.setRefine((event.target as HTMLInputElement).checked);
      refresh("refine");
    });
  refineLabel.append("span").text("Refine unlocked frequencies");
  if (model.selectionMessage) {
    section.append("p").classed("fobi-component-message", true).attr("role", "status").text(model.selectionMessage);
  }

  const scroll = section.append("div").classed("fobi-component-table-scroll", true)
    .attr("data-scroll-key", "components");
  const table = scroll.append("table").classed("fobi-inspector-table fobi-component-table", true);
  const unit = shortTimeUnit(data.time.label);
  const headers: Array<[string, string | null, boolean]> = [
    ["", "Include component", false],
    ["Family / order", null, false],
    [`Detected (${unit})`, "Detected period at the spectrum bin", true],
    [`Fitted (${unit})`, "Joint-fit period; — when not selected", true],
    ["PSD", "Detected bin power spectral density", true],
    ["Amplitude", "Joint-fit amplitude", true],
    ["Phase (°)", "Joint-fit phase in degrees", true],
  ];
  const headRow = table.append("thead").append("tr");
  for (const [label, title, numeric] of headers) {
    const cell = headRow.append("th").text(label);
    if (title) cell.attr("title", title);
    if (label === "") cell.attr("aria-label", "Include component");
    if (numeric) cell.classed("fobi-inspector-numeric-header", true);
  }

  const selectedKeys = new Set(resolved.peaks.map(peakKey));
  const componentIndex = new Map<string, number>();
  resolved.peaks.forEach((peak, index) => componentIndex.set(peakKey(peak), index));
  const body = table.append("tbody");

  const checkbox = (
    cell: d3.Selection<HTMLTableCellElement, unknown, null, undefined>,
    key: string, label: string, checked: boolean,
    change: (checked: boolean) => void,
  ): d3.Selection<HTMLInputElement, unknown, null, undefined> => cell.append("input")
    .attr("type", "checkbox").attr("aria-label", label).attr("data-focus-key", key)
    .property("checked", checked)
    .on("change", (event: Event) => {
      change((event.target as HTMLInputElement).checked);
      refresh(key);
    });

  for (const family of model.allFamilies) {
    const keys = family.peaks.map(peakKey);
    const selectedCount = keys.filter((key) => selectedKeys.has(key)).length;
    const familyRow = body.append("tr").classed("fobi-combined-family fobi-component-family", true);
    const familyBox = checkbox(familyRow.append("td").classed("fobi-component-check", true),
      `family-${family.id}`, `Include family ${family.id + 1}`,
      keys.length > 0 && selectedCount === keys.length,
      (checked) => model.setFamilySelected(family.id, checked));
    familyBox.property("indeterminate", selectedCount > 0 && selectedCount < keys.length);
    const info = familyRow.append("td").attr("colspan", 6);
    const familyCell = info.append("div").classed("fobi-component-family-cell", true);
    familyCell.append("strong").text(`Family #${family.id + 1}`);
    familyCell.append("span").classed("fobi-component-family-count", true)
      .text(`${family.peaks.length} peak${family.peaks.length === 1 ? "" : "s"}`);

    const suggestedDays = model.suggestedDays(family.id);
    if (suggestedDays !== null) {
      const locked = model.lockedDays(family.id) === suggestedDays;
      const alreadyRemoved = !locked && model.lockRepeatsRemoved(family.id);
      const days = d3.format(".4~g")(suggestedDays);
      familyCell.append("button").attr("type", "button").classed("fobi-lock-toggle", true)
        .attr("data-focus-key", `lock-${family.id}`)
        .attr("aria-pressed", String(locked))
        .attr("aria-label", `${locked ? "Unlock" : "Lock"} family ${family.id + 1} to ${days} days`)
        .property("disabled", alreadyRemoved)
        .attr("title", alreadyRemoved ? "A fixed-day component was already subtracted."
          : locked ? "Unlock the fixed-day fit for this family."
            : "Use the fixed-day period for this family.")
        .text(`${locked ? "Locked" : "Lock"} ${days}d`)
        .on("click", () => {
          model.toggleSuggestedLock(family.id);
          refresh(`lock-${family.id}`);
        });
    }

    for (const peak of family.peaks) {
      const key = peakKey(peak);
      const included = selectedKeys.has(key);
      const row = body.append("tr").classed("fobi-component-peak", true);
      checkbox(row.append("td").classed("fobi-component-check", true), `peak-${key}`,
        `Include family ${family.id + 1}, ${peak.harmonicOrder ?? 1}×`, included,
        (checked) => model.setPeakSelected(key, checked));
      row.append("td").text(`${peak.harmonicOrder ?? 1}×`);
      const index = componentIndex.get(key);
      const component = fit.ok && index !== undefined ? fit.components[index] : null;
      const fitted = component ? d3.format(".4~g")(1 / component.frequency) : "—";
      const cells: Array<[string, string, boolean]> = [
        [d3.format(".4~g")(peak.period), "Detected period", true],
        [fitted, component ? "Joint-fit period" : "Not included in the current fit", true],
        [d3.format(".3~g")(peak.power), "Detected bin PSD", true],
        [component ? d3.format(".4~g")(component.amplitude) : "—", "Fit amplitude", true],
        [component?.phase != null ? d3.format(".3~g")(component.phase * 180 / Math.PI) : "—", "Fit phase", true],
      ];
      for (const [text, title, numeric] of cells) {
        row.append("td").classed("fobi-inspector-numeric", numeric).attr("title", title).text(text);
      }
    }
  }
}
