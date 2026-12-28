import type powerbi from "powerbi-visuals-api";

export type ContextMenuSelectionId = powerbi.extensibility.ISelectionId;
export type ContextMenuSelectionManager = ReturnType<
  powerbi.extensibility.visual.IVisualHost["createSelectionManager"]
>;
export type ContextMenuHandler = (event: MouseEvent, selectionId: ContextMenuSelectionId) => void;

const EMPTY_SELECTION = {} as ContextMenuSelectionId;

/**
 * Routes right-click and browser-generated touch long-press events to Power BI's
 * context menu. Computed marks use an empty selection unless a renderer supplies
 * a genuine source-row selection ID.
 */
export class VisualContextMenu {
  private root: HTMLElement;
  private selectionManager: ContextMenuSelectionManager;
  private disposed = false;

  constructor(root: HTMLElement, selectionManager: ContextMenuSelectionManager) {
    this.root = root;
    this.selectionManager = selectionManager;
    this.root.addEventListener("contextmenu", this.handleContextMenu);
  }

  private handleContextMenu = (event: Event): void => {
    this.show(event as MouseEvent);
  };

  /** Show a host menu, using empty-space mode when no source identity exists. */
  public show(event: MouseEvent, selectionId?: ContextMenuSelectionId | null): void {
    if (this.disposed) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      const pending = this.selectionManager.showContextMenu(selectionId ?? EMPTY_SELECTION, {
        x: event.clientX,
        y: event.clientY,
      });
      // A detached host can reject the menu promise; do not surface an unhandled rejection.
      void Promise.resolve(pending).catch(() => undefined);
    } catch {
      // The host may already be tearing down this visual instance.
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.root.removeEventListener("contextmenu", this.handleContextMenu);
  }
}
