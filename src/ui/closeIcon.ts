import * as d3 from "d3";

/** Add a centered, font-independent close icon to an icon-only button. */
export function appendCloseIcon(button: HTMLButtonElement): void {
  const icon = d3.select(button).append("svg")
    .attr("class", "fobi-close-icon")
    .attr("viewBox", "0 0 16 16")
    .attr("aria-hidden", "true")
    .attr("focusable", "false");
  icon.append("path").attr("d", "M4 4L12 12M4 12L12 4");
}
