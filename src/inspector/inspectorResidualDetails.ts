import * as d3 from "d3";
import type { CycleAnalysisInput } from "../analysis/cycleAnalysis";
import type { CycleFit } from "../analysis/cycleFit";
import { largestDeviations } from "../analysis/residualDiagnostics";
import { timeDate } from "../analysis/timeGrid";

export interface ResidualDetailsOptions {
  data: CycleAnalysisInput;
  fit: CycleFit;
  helpOpen: boolean;
  onHelpToggle: (open: boolean) => void;
  onSelectDeviation: (index: number) => void;
}

/** Fixed rank slots so the section keeps its height as the fit changes. */
const DEVIATION_ROW_LIMIT = 5;

/** Rank the largest full-model errors and let the user focus their residual time window. */
export function renderResidualDetails(
  host: d3.Selection<HTMLDivElement, unknown, null, undefined>,
  options: ResidualDetailsOptions,
): void {
  const { data, fit, onSelectDeviation } = options;
  const section = host.append("section").classed("fobi-residual-details", true);
  const explanation = "Ranked by absolute observed minus fitted error. Values use the prepared fit basis. Residuals retain the level and trend.";
  const heading = section.append("div").classed("fobi-residual-details-head", true);
  heading.append("strong").text("Largest deviations");
  heading.append("span").text(" - select a row to inspect");
  const help = heading.append("details").classed("fobi-residual-help", true)
    .property("open", options.helpOpen)
    .on("toggle", () => options.onHelpToggle(help.property("open")));
  help.append("summary").attr("aria-label", `About largest deviations: ${explanation}`)
    .attr("title", explanation).text("?");
  help.append("p").text(explanation);
  const filledCount = data.filledSlots?.filter(Boolean).length ?? 0;
  if (filledCount) section.append("p")
    .text(`${filledCount} filled slot${filledCount === 1 ? "" : "s"} excluded from this ranking. The fit and RMSE still include them.`);
  const deviations = fit.ok === true
    ? largestDeviations(data.values, fit, DEVIATION_ROW_LIMIT, data.filledSlots)
    : [];
  const table = section.append("div").classed("fobi-deviation-table-scroll", true)
    .append("table").classed("fobi-inspector-table fobi-deviation-table", true);
  const head = table.append("thead").append("tr");
  const columns: Array<[string, string]> = [
    ["Time", "Time of deviation"],
    ["Obs.", "Observed"],
    ["Exp.", "Expected"],
    ["Resid.", "Residual (level retained)"],
    ["Error", "Observed minus fitted error"],
    ["×RMSE", "Error divided by in-sample RMSE"],
  ];
  for (const [index, [label, title]] of columns.entries()) {
    const cell = head.append("th").text(label).attr("title", title);
    if (index > 0) cell.classed("fobi-inspector-numeric-header", true);
  }
  const body = table.append("tbody");
  for (let rank = 0; rank < DEVIATION_ROW_LIMIT; rank++) {
    const deviation = deviations[rank];
    if (!deviation) {
      const placeholder = body.append("tr").classed("fobi-deviation-row fobi-deviation-empty", true)
        .attr("aria-hidden", "true");
      for (let column = 0; column < columns.length; column++) {
        const cell = placeholder.append("td").text(column === 0 ? "\u00a0" : "—");
        if (column > 0) cell.classed("fobi-inspector-numeric", true);
      }
      continue;
    }
    const date = timeDate(deviation.index * data.time.interval, data.time);
    const timeLabel = date ? d3.utcFormat(data.time.clock === "calendar" ? "%b %d, %Y" : "%b %d, %Y %H:%M UTC")(date)
      : `${d3.format(".4~g")(deviation.index * data.time.interval)} ${data.time.label}`;
    const row = body.append("tr").classed("fobi-deviation-row", true)
      .on("click", () => onSelectDeviation(deviation.index));
    row.append("td").append("button").attr("type", "button")
      .attr("data-focus-key", `deviation-${deviation.index}`)
      .text(timeLabel).attr("aria-label", `Inspect deviation at ${timeLabel}`);
    for (const value of [deviation.observed, deviation.expected, deviation.residual])
      row.append("td").classed("fobi-inspector-numeric", true).text(d3.format(".4~g")(value));
    row.append("td").classed("fobi-inspector-numeric", true).text(d3.format("+.4~g")(deviation.error));
    row.append("td").classed("fobi-inspector-numeric", true).text(`${d3.format("+.2f")(deviation.rmseMultiple)}×`);
  }
}
