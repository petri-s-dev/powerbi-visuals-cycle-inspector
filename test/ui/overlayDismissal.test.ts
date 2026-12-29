import { describe, expect, jest, test } from "@jest/globals";
import { bindOverlayDismissal } from "../../src/ui/overlayDismissal";

type Selection = Parameters<typeof bindOverlayDismissal>[0];
type Handler = (event: unknown) => void;

function setup() {
  let cancelDrag = false;
  let tableContains = false;
  let tableButtonContains = false;
  let rangePopoverContains = false;
  let rangeButtonContains = false;
  let exportMenuContains = false;
  let exportButtonContains = false;
  const handlers = new Map<string, Handler>();
  const root = {
    on: jest.fn((name: string, handler: Handler) => {
      handlers.set(name, handler);
      return root;
    }),
  } as unknown as Selection;
  const familyTable = {
    isOpen: true,
    contains: jest.fn(() => tableContains),
    close: jest.fn(),
  };
  const peakDrawer = {
    rangePopoverOpen: true,
    containsRangePopover: jest.fn(() => rangePopoverContains),
    containsRangeButton: jest.fn(() => rangeButtonContains),
    closePopover: jest.fn(),
    exportMenuOpen: true,
    containsExportMenu: jest.fn(() => exportMenuContains),
    containsExportButton: jest.fn(() => exportButtonContains),
    closeExportMenu: jest.fn(),
    containsTableButton: jest.fn(() => tableButtonContains),
  };
  const closeNotes = jest.fn();
  bindOverlayDismissal(root, {
    cancelActiveDrag: jest.fn(() => cancelDrag),
    familyTable,
    peakDrawer,
    closeNotes,
  });
  return {
    handlers,
    familyTable,
    peakDrawer,
    closeNotes,
    setCancelDrag: (value: boolean) => { cancelDrag = value; },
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

describe("visual overlay dismissal", () => {
  test("cancels an active drag only on Escape", () => {
    const { handlers, setCancelDrag } = setup();
    const stopPropagation = jest.fn();
    handlers.get("keydown.fobi")!({ key: "Escape", stopPropagation });
    expect(stopPropagation).not.toHaveBeenCalled();

    setCancelDrag(true);
    handlers.get("keydown.fobi")!({ key: "Escape", stopPropagation });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    handlers.get("keydown.fobi")!({ key: "Enter", stopPropagation });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
  });

  test("closes outside-click overlays and status notes", () => {
    const { handlers, familyTable, peakDrawer, closeNotes } = setup();
    const target = {};
    handlers.get("click.dismissOverlays")!({ target });
    expect(familyTable.close).toHaveBeenCalledTimes(1);
    expect(peakDrawer.closePopover).toHaveBeenCalledWith(false);
    expect(peakDrawer.closeExportMenu).toHaveBeenCalledWith(false);
    expect(closeNotes).toHaveBeenCalledWith(target);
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
