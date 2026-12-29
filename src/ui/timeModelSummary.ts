import * as d3 from "d3";
import type { TimeModelView } from "../analysis/timeModelView";
import { timeQuantity } from "../analysis/timeLabels";

/** Show delivered-data counts and blocking issues. */
export function renderTimeModelHealth(element: HTMLDivElement, state: TimeModelView): void {
  const panel = d3.select(element);
  const section = panel.append("section").classed("fobi-panel-section", true);
  section.append("h3").text("Data health");
  if (state.time) {
    const unit = state.time.clock === "session" ? "business sessions" : "time positions";
    section.append("p").text(`Grid interval · ${timeQuantity(state.time.interval, state.time.label)} · ${state.time.count} ${unit}`);
  }
  for (const diagnostic of state.diagnostics ?? []) {
    const card = section.append("div").classed("fobi-diagnostic-card", true);
    card.append("strong").text(diagnostic.name);
    card.append("p").text(`${diagnostic.observed} of ${diagnostic.expected} expected positions have data.`);
    const details = card.append("details");
    details.append("summary").text("Show data counts");
    const counts = details.append("dl");
    const countRows = [
      { label: "Rows received", value: diagnostic.received, warning: false },
      { label: "Repeated rows", value: diagnostic.duplicateRows, warning: diagnostic.duplicateRows > 0 },
      { label: "Missing positions", value: diagnostic.missing, warning: diagnostic.missing > 0 },
      { label: "Longest gap", value: diagnostic.longestGap, warning: diagnostic.longestGap > 0 },
      { label: "Filled positions", value: diagnostic.filled, warning: diagnostic.filled > 0 },
      { label: "Excluded positions", value: diagnostic.excluded, warning: diagnostic.excluded > 0 },
    ];
    for (const { label, value, warning } of countRows) {
      counts.append("dt").classed("fobi-diagnostic-warning", warning).text(label);
      counts.append("dd").classed("fobi-diagnostic-warning", warning)
        .classed("fobi-diagnostic-zero", value === 0).text(String(value));
    }
  }
  if (state.error) {
    const issue = section.append("div").classed("fobi-time-model-error", true).attr("role", "status");
    issue.append("strong").text("Action needed");
    issue.append("p").text(state.error);
  }
  if (state.diagnostics?.length) section.append("p").classed("fobi-time-model-note", true)
    .text("Counts describe data delivered by Power BI. Source rows may already be aggregated or filtered.");
}
