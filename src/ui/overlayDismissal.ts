import type * as d3 from "d3";

type DivSelection = d3.Selection<HTMLDivElement, unknown, null, undefined>;

export interface FamilyTableOverlay {
  isOpen: boolean;
  contains(target: EventTarget | null): boolean;
  close(): void;
}

export interface PeakDrawerOverlay {
  rangePopoverOpen: boolean;
  containsRangePopover(target: EventTarget | null): boolean;
  containsRangeButton(target: EventTarget | null): boolean;
  closePopover(restoreFocus?: boolean): void;
  exportMenuOpen: boolean;
  containsExportMenu(target: EventTarget | null): boolean;
  containsExportButton(target: EventTarget | null): boolean;
  closeExportMenu(restoreFocus?: boolean): void;
  containsTableButton(target: EventTarget | null): boolean;
}

export interface OverlayDismissalOptions {
  cancelActiveDrag: () => boolean;
  familyTable: FamilyTableOverlay;
  peakDrawer: PeakDrawerOverlay;
  closeNotes: () => boolean;
  closeNotesOutside: (target: EventTarget | null) => void;
}

/** Bind Escape dismissal and outside-click overlay dismissal on the visual root. */
export function bindOverlayDismissal(root: DivSelection, options: OverlayDismissalOptions): void {
  root.on("keydown.fobi", (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    if (options.cancelActiveDrag()) {
      event.stopPropagation();
      return;
    }
    const { familyTable, peakDrawer } = options;
    if (peakDrawer.exportMenuOpen) {
      event.preventDefault();
      event.stopPropagation();
      peakDrawer.closeExportMenu(true);
      return;
    }
    if (peakDrawer.rangePopoverOpen) {
      event.preventDefault();
      event.stopPropagation();
      peakDrawer.closePopover(true);
      return;
    }
    if (familyTable.isOpen) {
      event.preventDefault();
      event.stopPropagation();
      familyTable.close();
      return;
    }
    if (options.closeNotes()) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  root.on("click.dismissOverlays", (event: MouseEvent) => {
    const target = event.target;
    const { familyTable, peakDrawer } = options;
    if (familyTable.isOpen
      && !familyTable.contains(target)
      && !peakDrawer.containsTableButton(target)) {
      familyTable.close();
    }
    if (peakDrawer.rangePopoverOpen
      && !peakDrawer.containsRangePopover(target)
      && !peakDrawer.containsRangeButton(target)) {
      peakDrawer.closePopover(false);
    }
    if (peakDrawer.exportMenuOpen
      && !peakDrawer.containsExportMenu(target)
      && !peakDrawer.containsExportButton(target)) {
      peakDrawer.closeExportMenu(false);
    }
    options.closeNotesOutside(target);
  });
}
