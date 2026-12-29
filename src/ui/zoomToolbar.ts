import * as d3 from "d3";
import { DragMode, ZOOM_STEP_FACTOR } from "./zoomHistory";

export type ZoomDivSelection = d3.Selection<HTMLDivElement, unknown, null, undefined>;
export type ZoomButtonSelection = d3.Selection<HTMLButtonElement, unknown, null, undefined>;
type ZoomInputSelection = d3.Selection<HTMLInputElement, unknown, null, undefined>;
type ZoomSpanSelection = d3.Selection<HTMLSpanElement, unknown, null, undefined>;

export interface ZoomButtonConfig {
  text: string;
  title?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

/** Append a button used by the shared spectrum and time-view zoom toolbars. */
export function appendZoomButton(parent: ZoomDivSelection, config: ZoomButtonConfig): ZoomButtonSelection {
  const button = parent.append("button")
    .attr("type", "button")
    .classed(config.className ?? "fobi-btn", true)
    .property("disabled", Boolean(config.disabled));
  if (config.ariaLabel) button.attr("aria-label", config.ariaLabel);
  if (config.title) button.attr("title", config.title);
  return button.text(config.text);
}

export interface ZoomStepButtonConfig {
  backAriaLabel: string;
  disabled?: boolean;
  onBack: () => void;
  onZoomStep: (factor: number) => void;
}

export interface ZoomStepButtons {
  back: ZoomButtonSelection;
  zoomOut: ZoomButtonSelection;
  zoomIn: ZoomButtonSelection;
}

/** Append the shared back, zoom-out and zoom-in controls inside a `.fobi-zoom-group`. */
export function appendZoomStepButtons(
  group: ZoomDivSelection,
  config: ZoomStepButtonConfig,
): ZoomStepButtons {
  const back = appendZoomButton(group, {
    text: "↶",
    title: "Back to previous view (Backspace / Alt+←)",
    ariaLabel: config.backAriaLabel,
    disabled: config.disabled,
  }).on("click", () => config.onBack());
  const zoomOut = appendZoomButton(group, {
    text: "−",
    title: "Zoom out (−)",
    ariaLabel: "Zoom out",
    disabled: config.disabled,
  }).on("click", () => config.onZoomStep(ZOOM_STEP_FACTOR));
  const zoomIn = appendZoomButton(group, {
    text: "+",
    title: "Zoom in (+)",
    ariaLabel: "Zoom in",
    disabled: config.disabled,
  }).on("click", () => config.onZoomStep(1 / ZOOM_STEP_FACTOR));
  return { back, zoomOut, zoomIn };
}

export interface DragModeToggleOptions {
  zoomAriaLabel: string;
  zoomTitle: string;
  panAriaLabel: string;
  panTitle: string;
  /** Initial mode; defaults to box-zoom until the host reports otherwise. */
  getMode?: () => DragMode;
  onSelect: (mode: DragMode) => void;
  isDisposed?: () => boolean;
  /** Optional icon builders; defaults match the spectrum toolbar's 24px icons. */
  renderZoomIcon?: (button: ZoomButtonSelection) => void;
  renderPanIcon?: (button: ZoomButtonSelection) => void;
}

export interface DragModeToggle {
  group: ZoomDivSelection;
  setMode: (mode: DragMode) => void;
}

function renderSpectrumZoomIcon(button: ZoomButtonSelection): void {
  const svg = button.append("svg").attr("viewBox", "0 0 24 24").attr("aria-hidden", "true");
  svg.append("circle").attr("cx", 10).attr("cy", 10).attr("r", 6);
  svg.append("path").attr("d", "m14.5 14.5 5.5 5.5");
}

function renderSpectrumPanIcon(button: ZoomButtonSelection): void {
  button.append("svg").attr("viewBox", "0 0 24 24").attr("aria-hidden", "true")
    .append("path").attr("d", "M8 11V5a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v2-1a1.5 1.5 0 0 1 3 0v2-1a1.5 1.5 0 0 1 3 0v4c0 3-2 5-5 5h-3c-1.6 0-2.8-.7-3.8-2L5.5 15a1.5 1.5 0 0 1 2.2-2L9 14");
}

/** Build the zoom/pan drag-mode segmented toggle shared by the spectrum and time toolbars. */
export function createDragModeToggle(
  parent: ZoomDivSelection,
  options: DragModeToggleOptions,
): DragModeToggle {
  const group = parent.append("div").classed("fobi-zoom-mode", true)
    .attr("role", "group").attr("aria-label", "Drag mode");
  const zoomButton = group.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("aria-label", options.zoomAriaLabel).attr("aria-pressed", "true").attr("title", options.zoomTitle);
  (options.renderZoomIcon ?? renderSpectrumZoomIcon)(zoomButton);
  const panButton = group.append("button").attr("type", "button").classed("fobi-btn", true)
    .attr("aria-label", options.panAriaLabel).attr("aria-pressed", "false").attr("title", options.panTitle);
  (options.renderPanIcon ?? renderSpectrumPanIcon)(panButton);

  const isDisposed = () => Boolean(options.isDisposed?.());
  const setMode = (mode: DragMode) => {
    if (isDisposed()) return;
    zoomButton.attr("aria-pressed", String(mode === "zoom")).classed("active", mode === "zoom");
    panButton.attr("aria-pressed", String(mode === "pan")).classed("active", mode === "pan");
  };
  const select = (mode: DragMode) => {
    if (isDisposed()) return;
    setMode(mode);
    options.onSelect(mode);
  };
  zoomButton.on("click", () => select("zoom"));
  panButton.on("click", () => select("pan"));
  setMode(options.getMode ? options.getMode() : "zoom");
  return { group, setMode };
}

export interface RangePopoverOptions {
  /** Toolbar that receives the range trigger button. */
  toolbar: ZoomDivSelection;
  /** Panel/root that receives the dialog element. */
  host: ZoomDivSelection;
  buttonClassName: string;
  buttonTitle: string;
  buttonText?: string;
  popoverClassName?: string;
  dialogLabel: string;
  startLabel: string;
  startInputType?: "number" | "date";
  startInputStep?: string | null;
  spanLabel: string;
  spanInputMin?: string;
  unitText?: string;
  initialDisabled?: boolean;
  isDisposed?: () => boolean;
  onOpen?: (dialog: RangePopoverHandle) => void;
  onApply: (dialog: RangePopoverHandle) => void;
}

export interface RangePopoverHandle {
  readonly button: ZoomButtonSelection;
  readonly popover: ZoomDivSelection;
  readonly startInput: ZoomInputSelection;
  readonly spanInput: ZoomInputSelection;
  readonly unit: ZoomSpanSelection | null;
  readonly isOpen: boolean;
  toggle(): void;
  close(restoreFocus?: boolean): void;
  containsPopover(target: EventTarget | null): boolean;
  containsButton(target: EventTarget | null): boolean;
  setText(text: string): void;
  setDisabled(disabled: boolean): void;
}

/**
 * Build a range chip with an Apply/Close dialog. The trigger lives in the plot
 * toolbar, while the dialog is positioned against the panel or container root.
 */
export function createRangePopover(options: RangePopoverOptions): RangePopoverHandle {
  const isDisposed = () => Boolean(options.isDisposed?.());
  const button = appendZoomButton(options.toolbar, {
    text: options.buttonText ?? "",
    title: options.buttonTitle,
    className: options.buttonClassName,
    disabled: options.initialDisabled,
  }).attr("aria-expanded", "false");

  const popover = options.host.append("div")
    .classed(`fobi-range-popover${options.popoverClassName ? ` ${options.popoverClassName}` : ""}`, true)
    .attr("role", "dialog").attr("aria-label", options.dialogLabel).style("display", "none");

  const startLabel = popover.append("label").text(options.startLabel);
  const startInput = startLabel.append("input")
    .attr("type", options.startInputType ?? "number")
    .attr("step", options.startInputStep === undefined ? "any" : options.startInputStep);
  const spanLabel = popover.append("label").text(options.spanLabel);
  const spanInput = spanLabel.append("input").attr("type", "number")
    .attr("min", options.spanInputMin ?? null).attr("step", "any");
  const unit = options.unitText !== undefined
    ? popover.append("span").classed("fobi-range-unit", true).text(options.unitText)
    : null;
  const applyButton = popover.append("button").attr("type", "button").classed("fobi-btn", true).text("Apply");
  const closeButton = popover.append("button").attr("type", "button").classed("fobi-btn", true).text("Close");

  let open = false;

  const setOpen = (next: boolean, restoreFocus = false): void => {
    if (isDisposed()) return;
    open = next;
    button.attr("aria-expanded", String(open));
    popover.style("display", open ? "flex" : "none");
    if (open) {
      options.onOpen?.(handle);
      startInput.node()?.focus();
    } else if (restoreFocus) {
      button.node()?.focus();
    }
  };

  const handle: RangePopoverHandle = {
    button,
    popover,
    startInput,
    spanInput,
    unit,
    get isOpen() { return open; },
    toggle: () => setOpen(!open),
    close: (restoreFocus = false) => {
      if (isDisposed() || !open) return;
      setOpen(false, restoreFocus);
    },
    containsPopover: (target) => target instanceof Node && Boolean(popover.node()?.contains(target)),
    containsButton: (target) => target instanceof Node && Boolean(button.node()?.contains(target)),
    setText: (text) => { if (!isDisposed()) button.text(text); },
    setDisabled: (disabled) => { if (!isDisposed()) button.property("disabled", disabled); },
  };

  const apply = (): void => {
    if (isDisposed()) return;
    options.onApply(handle);
    handle.close(true);
  };

  button.on("click", () => handle.toggle());
  closeButton.on("click", () => handle.close(true));
  popover.on("keydown", (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.stopPropagation(); handle.close(true); }
  });
  startInput.on("keydown", (event: KeyboardEvent) => { if (event.key === "Enter") apply(); });
  spanInput.on("keydown", (event: KeyboardEvent) => { if (event.key === "Enter") apply(); });
  applyButton.on("click", apply);

  return handle;
}
