import * as d3 from "d3";
import type { SetupView } from "./guidedSetup";
import { timeQuantity } from "../analysis/timeLabels";

/** Render Power BI field bindings before the editable preparation rules. */
export function renderSetupBindings(element: HTMLDivElement, state: SetupView): void {
  const panel = d3.select(element);
  const bindings = panel.append("section").classed("fobi-setup-section", true);
  bindings.append("h3").text("1. Fields");
  bindings.append("p").text("In Power BI, add a Timestamp or Sample Index and a numeric Value. Add a second Value to compare series.");
  const checklist = bindings.append("div").classed("fobi-binding-list", true);
  for (const [label, present, optional] of [
    ["Timestamp", state.fields.includes("date"), false],
    ["Sample Index", state.fields.includes("sampleIndex"), true],
    ["Value", state.fields.includes("value"), false],
  ] as [string, boolean, boolean][]) {
    const item = checklist.append("span").classed("fobi-binding-item", true)
      .classed("is-received", present).classed("is-missing", !present)
      .attr("role", "img")
      .attr("aria-label", `${label}: ${present ? "received" : optional ? "not received, optional" : "not received"}`);
    item.text(present ? `✓ ${label}` : optional ? `○ ${label} (optional)` : `○ ${label} (not received)`);
  }
  if (state.bindings.length) {
    const summary = bindings.append("div").classed("fobi-binding-summary", true);
    for (const binding of state.bindings) summary.append("p").text(binding);
  }
  if (state.fields.includes("sampleIndex"))
    bindings.append("p").text("Use a consecutive integer index with one position per sample.");
}

/** Show delivered-data counts and distinguish blocking issues from advisory notes. */
export function renderSetupHealth(element: HTMLDivElement, state: SetupView): void {
  const panel = d3.select(element);
  const section = panel.append("section").classed("fobi-setup-section", true);
  section.append("h3").text("3. Data health");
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
    for (const [label, value] of [
      ["Rows received", diagnostic.received], ["Repeated rows", diagnostic.duplicateRows],
      ["Missing positions", diagnostic.missing], ["Longest gap", diagnostic.longestGap],
      ["Filled positions", diagnostic.filled], ["Excluded positions", diagnostic.excluded],
    ]) {
      counts.append("dt").text(String(label));
      counts.append("dd").text(String(value));
    }
  }
  if (state.stage === "connect" || state.stage === "resolve") {
    const issue = section.append("div").classed("fobi-setup-error", true).attr("role", "status");
    issue.append("strong").text("Action needed");
    issue.append("p").text(state.message);
  }
  if (state.diagnostics?.length) section.append("p").classed("fobi-setup-note", true)
    .text("Counts describe data delivered by Power BI. Source rows may already be aggregated or filtered.");
  if (state.warnings?.length) {
    const notes = panel.append("section").classed("fobi-setup-section fobi-setup-advice", true);
    notes.append("h3").text("Analysis notes");
    notes.append("p").text("These notes do not block the analysis.");
    const list = notes.append("ul");
    for (const warning of state.warnings) {
      const match = warning.includes("fewer than two cycles per Welch segment");
      if (match && state.time && state.segmentLength) {
        const length = state.segmentLength * state.time.interval;
        const half = length / 2;
        list.append("li").text(`Each analysis segment spans ${timeQuantity(length, state.time.label)}. Cycles longer than ${timeQuantity(half, state.time.label)} have fewer than two repeats per segment and are less well resolved.`);
      } else list.append("li").text(warning);
    }
  }
}
