import type * as d3 from "d3";

type DivSelection = d3.Selection<HTMLDivElement, unknown, null, undefined>;

/**
 * Owns the visual's chrome, status banner, plot stage and empty-state messages.
 * Keeping the DOM scaffold in one module guarantees updates, blocked states and
 * render failures toggle the same elements instead of rebuilding them.
 */
export class VisualChrome {
  public readonly chrome: DivSelection;
  public readonly toolbarHost: DivSelection;
  public readonly utilityGroup: DivSelection;
  public readonly residualHost: DivSelection;
  public readonly plotStage: DivSelection;
  private readonly statusBanner: DivSelection;
  private readonly emptyMessage: DivSelection;

  constructor(root: DivSelection) {
    // Flex column header auto-measures wrapped toolbars/notes so the plot stage never collides with top chrome.
    this.chrome = root.append("div").classed("fobi-chrome", true).style("display", "none");
    const topRow = this.chrome.append("div").classed("fobi-chrome-row", true);
    this.toolbarHost = topRow.append("div").classed("fobi-toolbar-host", true);
    this.utilityGroup = topRow.append("div").classed("fobi-utility-group", true);
    this.residualHost = this.chrome.append("div").classed("fobi-residual-host", true);
    const statusRow = this.chrome.append("div").classed("fobi-status-row", true);
    this.statusBanner = statusRow.append("div").classed("fobi-status-banner", true);
    this.plotStage = root.append("div").classed("fobi-plot-stage", true);
    this.emptyMessage = this.plotStage.append("div").classed("fobi-empty-message", true)
      .attr("role", "status").attr("aria-live", "polite").style("display", "none");
  }

  /** Reveal the chrome and clear the placeholder for a rendered visual. */
  public showContent(): void {
    this.chrome.style("display", "flex");
    this.emptyMessage.classed("fobi-placeholder", false).style("display", "none");
  }

  public hideChrome(): void {
    this.chrome.style("display", "none");
  }

  public hideStatus(): void {
    this.statusBanner.style("display", "none");
  }

  /** Render the status summary while preserving whether the notes disclosure is open. */
  public updateStatus(summary: string, warnings: string[]): void {
    // d3's property getter throws on an empty selection, and the banner has no notes until warnings appear.
    const notesOpen = this.statusBanner.select<HTMLDetailsElement>("details").node()?.open === true;
    this.statusBanner.selectAll("*").remove();
    this.statusBanner.text("").style("display", "inline-flex")
      .attr("title", summary)
      .classed("has-notes", warnings.length > 0)
      .append("span").classed("fobi-status-summary", true).text(summary);
    if (warnings.length) {
      const notes = this.statusBanner.append("details").classed("fobi-analysis-notes", true).property("open", notesOpen);
      notes.append("summary").text(`Notes (${warnings.length})`);
      const content = notes.append("div").classed("fobi-status-notes", true);
      content.append("div").text("These notes do not block the inspector.");
      const list = content.append("ul");
      for (const warning of warnings) list.append("li").text(warning);
    }
  }

  /** Close the status notes disclosure; returns true when it was open. */
  public closeNotes(): boolean {
    const details = this.statusBanner.select<HTMLDetailsElement>("details").node();
    if (!details?.open) return false;
    details.open = false;
    return true;
  }

  /** Close the status notes when a click lands outside the disclosure. */
  public closeNotesOutside(target: EventTarget | null): void {
    const details = this.statusBanner.select<HTMLDetailsElement>("details").node();
    if (details?.open && target instanceof Node && !details.contains(target)) {
      details.open = false;
    }
  }

  /** Show a blocking state in place of the plot stage. */
  public showBlockedPlaceholder(message: string): void {
    this.emptyMessage.style("display", "flex").classed("fobi-placeholder", true).text(message);
  }

  /** Show a render-failure message beneath an empty plot stage. */
  public showErrorPlaceholder(message: string): void {
    this.emptyMessage.style("display", "block").classed("fobi-placeholder", false).text(message);
  }

  /** Measure the plot stage, falling back to the requested dimensions. */
  public plotStageSize(fallbackWidth: number, fallbackHeight: number): { width: number; height: number } {
    return {
      width: this.plotStage.node()?.clientWidth || fallbackWidth,
      height: this.plotStage.node()?.clientHeight || Math.max(80, fallbackHeight - 58),
    };
  }
}
