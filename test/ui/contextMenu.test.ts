import { describe, expect, jest, test } from "@jest/globals";
import {
  ContextMenuSelectionId,
  ContextMenuSelectionManager,
  VisualContextMenu,
} from "../../src/ui/contextMenu";

type Listener = (event: Event) => void;

function menuHarness() {
  const listeners = new Map<string, Listener>();
  const root = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    removeEventListener: (type: string, listener: Listener) => {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  } as unknown as HTMLElement;
  const showContextMenu = jest.fn((...args: [ContextMenuSelectionId, { x: number; y: number }]) => {
    void args;
    return Promise.resolve({});
  });
  const selectionManager = { showContextMenu } as unknown as ContextMenuSelectionManager;
  const menu = new VisualContextMenu(root, selectionManager);
  const event = {
    clientX: 41,
    clientY: 57,
    preventDefault: jest.fn(),
    stopPropagation: jest.fn(),
  } as unknown as MouseEvent;
  return { listeners, menu, event, showContextMenu };
}

describe("Power BI context menu", () => {
  test("uses empty-space mode and viewport coordinates for root events", () => {
    const { listeners, menu, event, showContextMenu } = menuHarness();
    listeners.get("contextmenu")!(event as unknown as Event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(showContextMenu).toHaveBeenCalledWith({}, { x: 41, y: 57 });
    menu.dispose();
    expect(listeners.has("contextmenu")).toBe(false);
  });

  test("passes a genuine source-row selection ID through unchanged", () => {
    const { menu, event, showContextMenu } = menuHarness();
    const selectionId = { key: "source-row" } as unknown as ContextMenuSelectionId;
    menu.show(event, selectionId);
    expect(showContextMenu).toHaveBeenCalledWith(selectionId, { x: 41, y: 57 });
    menu.dispose();
  });
});
