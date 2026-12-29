import * as d3 from "d3";

/** Add a practical, expandable guide without changing the calculation settings. */
export function renderSpectrumTuningGuide(parent: HTMLElement, expanded: Set<string>): void {
  const guide = d3.select(parent).append("details").classed("fobi-math-help fobi-tuning-guide", true)
    .attr("data-section", "tuning").property("open", expanded.has("tuning"));
  guide.append("summary").attr("data-key", "help-tuning").text("How to tune these settings");
  const steps = guide.append("ol");
  for (const [title, text, emphasis] of [
    ["Window length", "Longer windows improve frequency resolution but leave fewer segments. Start with at least two repeats of the longest cycle. Noise may require more.", "improve frequency resolution but leave fewer segments"],
    ["Usable segments", "More usable segments help average noise. Overlapping segments share data, so their count overstates independent information. Check the effective window and usable count.", "help average noise"],
    ["Overlap", "Start at 50% for the Hann window. More overlap creates more segments with diminishing additional information.", "Start at 50%"],
    ["Set the search range", "Choose the shortest and longest cycles of interest. Two samples per cycle is the Nyquist boundary, where sine/cosine phase is unidentifiable and the fit rejects the boundary. Raising the minimum hides faster candidates without removing their contribution to the signal.", "without removing their contribution to the signal"],
    ["Compare settings", "Try a nearby window length and check whether prominent peaks remain recognizable. Peaks can shift between FFT bins as the window changes, and heuristic detection and family grouping can change with the window and range.", "check whether prominent peaks remain recognizable"],
  ]) {
    const item = steps.append("li");
    item.append("strong").text(title);
    const [before, after] = text.split(emphasis);
    item.append("span").text(" · " + before);
    item.append("strong").text(emphasis);
    item.append("span").text(after ?? "");
  }
  const sheet = guide.append("details").attr("data-section", "tuning-sheet")
    .property("open", expanded.has("tuning-sheet"));
  sheet.append("summary").attr("data-key", "help-tuning-sheet").text("Example configurations");
  sheet.append("p").text("Starting points for regular, complete data. Daily examples use days for the search range. Counts assume 50% overlap.");
  const table = sheet.append("div").classed("fobi-tuning-table", true).append("table");
  const headings = table.append("thead").append("tr");
  for (const label of ["Scenario", "Window", "Range", "Segments"]) headings.append("th").attr("scope", "col").text(label);
  const body = table.append("tbody");
  for (const row of [
    ["CRM · 730 daily samples", "128", "2–45 days", "10"],
    ["Monthly detail · 730 daily samples", "256", "2–60 days", "4"],
    ["Quarterly · 730 daily samples", "256", "7–100 days", "4"],
    ["Campaign · 90–180 daily samples", "64", "2–21 days", "1–4"],
    ["Sensors · 2,000 samples", "512", "2–256 samples", "6"],
  ]) {
    const tr = body.append("tr");
    for (const value of row) tr.append("td").text(value);
  }
  sheet.append("p").text("Missing segments and different overlap change these counts. Check the effective settings for your data.");
}
