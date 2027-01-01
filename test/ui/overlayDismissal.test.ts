import { describe, expect, jest, test } from "@jest/globals";
import { bindOverlayDismissal } from "../../src/ui/overlayDismissal";

type Selection = Parameters<typeof bindOverlayDismissal>[0];
type Handler = (event: unknown) => void;

function setup() {
  let cancelDrag = false;
  let notesOpen = true;
  let tableContains = false;
  let tableButtonContains = false;
  let rangePopoverContains = false;
  let rangeButtonContains = false;
  let exportMenuContains = false;
  let exportButtonContains = false;
  let familyTableOpen = true;
  let rangePopoverOpen = true;
  let exportMenuOpen = true;
  const handlers = new Map<string, Handler>();
  const root = {
    on: jest.fn((name: string, handler: Handler) => {
      handlers.set(name, handler);
      return root;
    }),
  } as unknown as Selection;
  const familyTable = {
    get isOpen() { return familyTableOpen; },
    set isOpen(value: boolean) { familyTableOpen = value; },
    contains: jest.fn(() => tableContains),
    close: jest.fn(),
  };
  const peakDrawer = {
    get rangePopoverOpen() { return rangePopoverOpen; },
    set rangePopoverOpen(value: boolean) { rangePopoverOpen = value; },
    containsRangePopover: jest.fn(() => rangePopoverContains),
    containsRangeButton: jest.fn(() => rangeButtonContains),
    closePopover: jest.fn(),
    get exportMenuOpen() { return exportMenuOpen; },
    set exportMenuOpen(value: boolean) { exportMenuOpen = value; },
    containsExportMenu: jest.fn(() => exportMenuContains),
    containsExportButton: jest.fn(() => exportButtonContains),
    closeExportMenu: jest.fn(),
    containsTableButton: jest.fn(() => tableButtonContains),
  };
  const closeNotes = jest.fn(() => {
    if (!notesOpen) return false;
    notesOpen = false;
    return true;
  });
  const closeNotesOutside = jest.fn();
  bindOverlayDismissal(root, {
    cancelActiveDrag: jest.fn(() => cancelDrag),
    familyTable,
    peakDrawer,
    closeNotes,
    closeNotesOutside,
  });
  return {
    handlers,
    familyTable,
    peakDrawer,
    closeNotes,
    closeNotesOutside,
    setCancelDrag: (value: boolean) => { cancelDrag = value; },
    setNotesOpen: (value: boolean) => { notesOpen = value; },
    setFamilyTableOpen: (value: boolean) => { familyTableOpen = value; },
    setRangePopoverOpen: (value: boolean) => { rangePopoverOpen = value; },
    setExportMenuOpen: (value: boolean) => { exportMenuOpen = value; },
    setContains: (values: Partial<Record<
      "table" | "tableButton" | "range" | "rangeButton" | "export" | "exportButton",
      boolean
    >>) => {
      if (values.table !== undefined) tableContains = values.table;
      if (values.tableButton !== undefined) tableButtonContains = values.tableButton;
      if (values.range !== undefined) rangePopoverContains = values.range;
      if (values.rangeButton !== undefined) rangeButtonContains = values.rangeButton;
      if (values.export !== undefined) exportMenuContains = values.export;
      if (values.exportButton !== undefined) exportButtonContains = values.exportButton;
    },
  };
}

function escapeEvent() {
  return { key: "Escape", preventDefault: jest.fn(), stopPropagation: jest.fn() };
}

describe("visual overlay dismissal", () => {
  test("Escape cancels an active drag first and ignores non-Escape keys", () => {
    const { handlers, setCancelDrag, closeNotes } = setup();
    const enterEvent = { key: "Enter", preventDefault: jest.fn(), stopPropagation: jest.fn() };
    handlers.get("keydown.fobi")!(enterEvent);
    expect(enterEvent.preventDefault).not.toHaveBeenCalled();
    expect(enterEvent.stopPropagation).not.toHaveBeenCalled();
    expect(closeNotes).not.toHaveBeenCalled();

    setCancelDrag(true);
    const event = escapeEvent();
    handlers.get("keydown.fobi")!(event);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(closeNotes).not.toHaveBeenCalled();
  });

  test("Escape closes spectrum overlays in layer order before notes", () => {
    const { handlers, familyTable, peakDrawer, closeNotes } = setup();
    let event = escapeEvent();
    handlers.get("keydown.fobi")!(event);
    expect(peakDrawer.closeExportMenu).toHaveBeenCalledWith(true);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);

    peakDrawer.exportMenuOpen = false;
    event = escapeEvent();
    handlers.get("keydown.fobi")!(event);
    expect(peakDrawer.closePopover).toHaveBeenCalledWith(true);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);

    peakDrawer.rangePopoverOpen = false;
    event = escapeEvent();
    handlers.get("keydown.fobi")!(event);
    expect(familyTable.close).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);

    familyTable.isOpen = false;
    event = escapeEvent();
    handlers.get("keydown.fobi")!(event);
    expect(closeNotes).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);

    event = escapeEvent();
    handlers.get("keydown.fobi")!(event);
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

  test("closes outside-click overlays and status notes", () => {
    const { handlers, familyTable, peakDrawer, closeNotesOutside } = setup();
    const target = {};
    handlers.get("click.dismissOverlays")!({ target });
    expect(familyTable.close).toHaveBeenCalledTimes(1);
    expect(peakDrawer.closePopover).toHaveBeenCalledWith(false);
    expect(peakDrawer.closeExportMenu).toHaveBeenCalledWith(false);
    expect(closeNotesOutside).toHaveBeenCalledWith(target);
  });

  test("keeps overlays open for clicks inside them or on their triggers", () => {
    const { handlers, familyTable, peakDrawer, setContains } = setup();
    setContains({ table: true, range: true, export: true });
    handlers.get("click.dismissOverlays")!({ target: {} });
    expect(familyTable.close).not.toHaveBeenCalled();
    expect(peakDrawer.closePopover).not.toHaveBeenCalled();
    expect(peakDrawer.closeExportMenu).not.toHaveBeenCalled();

    setContains({
      table: false, tableButton: true,
      range: false, rangeButton: true,
      export: false, exportButton: true,
    });
    handlers.get("click.dismissOverlays")!({ target: {} });
    expect(familyTable.close).not.toHaveBeenCalled();
    expect(peakDrawer.closePopover).not.toHaveBeenCalled();
    expect(peakDrawer.closeExportMenu).not.toHaveBeenCalled();
  });
});
