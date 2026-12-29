import * as d3 from "d3";
import {
  DragMode,
  SparklinePoint,
  ZoomDomain,
  ZoomScaleMode,
  centerZoomDomain,
  clampZoomDomain,
  computeSparklinePath,
  domainToNormalized,
  isSameDomain,
  normalizedToDomain,
  panZoomDomain,
  stepZoomDomain,
} from "./zoomHistory";

const DRAG_THRESHOLD_PX = 6;
const WHEEL_COMMIT_MS = 350;

export interface ZoomSliderTheme {
  track: string;
  trackBorder: string;
  thumb: string;
  thumbBorder: string;
  handle: string;
  sparkline: string;
  sparklineFill: string;
}

export const DEFAULT_SLIDER_THEME: ZoomSliderTheme = {
  track: "#f1f5f9",
  trackBorder: "#cbd5e1",
  thumb: "rgba(37, 99, 235, 0.22)",
  thumbBorder: "#2563eb",
  handle: "#2563eb",
  sparkline: "#64748b",
  sparklineFill: "rgba(100, 116, 139, 0.18)",
};

export interface ZoomSliderConfig {
  parent: d3.Selection<SVGGElement, unknown, null, undefined>;
  width: number;
  height: number;
  bounds: ZoomDomain;
  current: ZoomDomain;
  minSpan: number;
  mode: ZoomScaleMode;
  theme?: ZoomSliderTheme;
  sparkline?: SparklinePoint[];
  label: string;
  onPreview: (domain: ZoomDomain) => void;
  onCommit: (previous: ZoomDomain, next: ZoomDomain) => void;
}

export interface ZoomSliderHandle {
  update: (domain: ZoomDomain) => void;
  /** Cancel an active drag and remove this slider's listeners. */
  dispose: () => void;
}

/**
 * Render an interactive X-axis zoom slider with left/right resize handles,
 * a draggable pan thumb, click-to-center track, and an optional sparkline backdrop.
 */
export function renderZoomSlider(config: ZoomSliderConfig): ZoomSliderHandle {
  const {
    parent,
    width,
    height,
    bounds,
    minSpan,
    mode,
    sparkline,
    label,
    onPreview,
    onCommit,
  } = config;
  const theme = config.theme ?? DEFAULT_SLIDER_THEME;
  const handleWidth = 8;
  let activeDomain: ZoomDomain = clampZoomDomain(config.current, bounds, minSpan, mode);
  let disposed = false;
  const activeDragCleanups = new Set<() => void>();

  const root = parent
    .append("g")
    .classed("fobi-zoom-slider", true)
    .attr("role", "group")
    .attr("aria-label", label);

  const track = root
    .append("rect")
    .classed("fobi-zoom-slider-track", true)
    .attr("x", 0)
    .attr("y", 0)
    .attr("width", width)
    .attr("height", height)
    .attr("rx", 3)
    .attr("fill", theme.track)
    .attr("stroke", theme.trackBorder)
    .attr("stroke-width", 1)
    .style("cursor", "pointer");

  if (sparkline?.length && height >= 16) {
    const pathData = computeSparklinePath(sparkline, bounds, width, height, mode);
    if (pathData) {
      root
        .append("path")
        .classed("fobi-zoom-slider-sparkline", true)
        .attr("d", pathData)
        .attr("fill", theme.sparklineFill)
        .attr("stroke", theme.sparkline)
        .attr("stroke-width", 0.75)
        .attr("stroke-opacity", 0.5)
        .attr("pointer-events", "none");
    }
  }

  const thumb = root
    .append("rect")
    .classed("fobi-zoom-slider-thumb", true)
    .attr("y", 0.5)
    .attr("height", Math.max(2, height - 1))
    .attr("rx", 2)
    .attr("fill", theme.thumb)
    .attr("stroke", theme.thumbBorder)
    .attr("stroke-width", 1)
    .style("cursor", "grab");

  const grip = (side: "left" | "right") => {
    const g = root
      .append("g")
      .classed(`fobi-zoom-slider-handle fobi-zoom-slider-handle-${side}`, true)
      .style("cursor", "ew-resize");
    g.append("rect")
      .attr("width", handleWidth)
      .attr("height", height)
      .attr("fill", "transparent");
    g.append("rect")
      .classed("fobi-zoom-slider-grip", true)
      .attr("x", 2)
      .attr("y", Math.max(2, height * 0.2))
      .attr("width", 4)
      .attr("height", Math.max(4, height * 0.6))
      .attr("rx", 2)
      .attr("fill", theme.handle);
    return g;
  };

  const leftHandle = grip("left");
  const rightHandle = grip("right");

  const paint = (domain: ZoomDomain) => {
    if (disposed) return;
    activeDomain = domain;
    const [n0, n1] = domainToNormalized(domain, bounds, mode);
    const x0 = n0 * width;
    const x1 = n1 * width;
    const thumbWidth = Math.max(6, x1 - x0);
    const clampedX0 = Math.min(width - thumbWidth, Math.max(0, x0));
    thumb.attr("x", clampedX0).attr("width", thumbWidth);
    leftHandle.attr("transform", `translate(${Math.max(0, clampedX0 - handleWidth / 2)},0)`);
    rightHandle.attr("transform", `translate(${Math.min(width - handleWidth, clampedX0 + thumbWidth - handleWidth / 2)},0)`);
  };
  paint(activeDomain);

  type DragKind = "pan" | "left" | "right";
  const startDrag = (kind: DragKind, event: PointerEvent, target: Element) => {
    if (disposed || event.button !== 0 || width <= 0) return;
    for (const cleanup of [...activeDragCleanups]) cleanup();
    event.preventDefault();
    event.stopPropagation();

    const originDomain: ZoomDomain = [...activeDomain];
    const [origN0, origN1] = domainToNormalized(originDomain, bounds, mode);
    const startX = event.clientX;
    let latestDomain: ZoomDomain = [...originDomain];
    let active = true;

    if (kind === "pan") thumb.style("cursor", "grabbing");
    try { target.setPointerCapture(event.pointerId); } catch { /* ignore unsupported capture */ }

    const cleanup = () => {
      if (!active) return;
      active = false;
      target.removeEventListener("pointermove", handleMove);
      target.removeEventListener("pointerup", handleUp);
      target.removeEventListener("pointercancel", handleCancel);
      thumb.style("cursor", "grab");
      try { target.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
      activeDragCleanups.delete(cleanup);
    };
    const handleMove = (moveEvent: PointerEvent) => {
      if (disposed || !active) return;
      const deltaNorm = (moveEvent.clientX - startX) / width;
      let nextNorm: [number, number];
      if (kind === "pan") {
        const span = origN1 - origN0;
        const clamped0 = Math.max(0, Math.min(1 - span, origN0 + deltaNorm));
        nextNorm = [clamped0, clamped0 + span];
      } else if (kind === "left") {
        nextNorm = [Math.max(0, Math.min(origN1, origN0 + deltaNorm)), origN1];
      } else {
        nextNorm = [origN0, Math.min(1, Math.max(origN0, origN1 + deltaNorm))];
      }
      latestDomain = normalizedToDomain(nextNorm, bounds, minSpan, mode);
      paint(latestDomain);
      onPreview(latestDomain);
    };

    const finish = (commit: boolean) => {
      const wasActive = active;
      cleanup();
      if (disposed || !wasActive) return;
      if (commit && !isSameDomain(originDomain, latestDomain)) {
        onCommit(originDomain, latestDomain);
      } else if (!commit) {
        paint(originDomain);
        onPreview(originDomain);
      }
    };

    const handleUp = () => finish(true);
    const handleCancel = () => finish(false);
    activeDragCleanups.add(cleanup);
    target.addEventListener("pointermove", handleMove);
    target.addEventListener("pointerup", handleUp);
    target.addEventListener("pointercancel", handleCancel);
  };

  thumb.on("pointerdown", function(event: PointerEvent) { startDrag("pan", event, this); });
  leftHandle.on("pointerdown", function(event: PointerEvent) { startDrag("left", event, this); });
  rightHandle.on("pointerdown", function(event: PointerEvent) { startDrag("right", event, this); });

  track.on("pointerdown", function(event: PointerEvent) {
    if (disposed || event.button !== 0 || width <= 0) return;
    event.preventDefault();
    event.stopPropagation();
    const [px] = d3.pointer(event, this);
    const targetFraction = Math.max(0, Math.min(1, px / width));
    const originDomain: ZoomDomain = [...activeDomain];
    const nextDomain = centerZoomDomain(originDomain, bounds, targetFraction, mode);
    if (!isSameDomain(originDomain, nextDomain)) {
      paint(nextDomain);
      onCommit(originDomain, nextDomain);
    }
  });

  // Prevent track/thumb clicks from bubbling to parent selection-clearing handlers.
  root.on("click", (event: MouseEvent) => event.stopPropagation());

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of [...activeDragCleanups]) cleanup();
    activeDragCleanups.clear();
    thumb.on("pointerdown", null);
    leftHandle.on("pointerdown", null);
    rightHandle.on("pointerdown", null);
    track.on("pointerdown", null);
    root.on("click", null);
  };

  return { update: paint, dispose };
}

export interface PlotZoomConfig {
  overlay: d3.Selection<SVGRectElement, unknown, null, undefined>;
  plotLayer: d3.Selection<SVGGElement | SVGSVGElement, unknown, null, undefined>;
  plotWidth: number;
  plotHeight: number;
  bounds: ZoomDomain;
  getCurrent: () => ZoomDomain;
  minSpan: number;
  mode: ZoomScaleMode;
  getDragMode: () => DragMode;
  familyInteractive?: boolean;
  invertX: (px: number) => number;
  formatValue: (value: number) => string;
  onPreview: (domain: ZoomDomain) => void;
  onCommit: (previous: ZoomDomain, next: ZoomDomain) => void;
  onReset: () => void;
  onClick?: (event: MouseEvent) => void;
  onHint?: (message: string) => void;
}

export interface PlotZoomHandle {
  /** Cancel an in-progress drag box, returning true when one was active. */
  cancelActiveDrag: () => boolean;
  /** Flush any debounced wheel gesture commit immediately. */
  flushWheelCommit: () => void;
  /** Dispose pending wheel timers, active drags, and listeners. */
  dispose: () => void;
}

/**
 * Attach the shared zoom/pan gesture grammar to an SVG plot overlay:
 * left-drag box-zoom (or pan in pan mode / Shift+drag), Ctrl/Meta+wheel zoom,
 * Shift+wheel pan, double-click reset, and untouched right-click context menu.
 */
export function attachPlotZoomInteractions(config: PlotZoomConfig): PlotZoomHandle {
  const {
    overlay,
    plotLayer,
    plotWidth,
    plotHeight,
    bounds,
    getCurrent,
    minSpan,
    mode,
    getDragMode,
    familyInteractive = false,
    invertX,
    formatValue,
    onPreview,
    onCommit,
    onReset,
    onClick,
    onHint,
  } = config;

  const box = plotLayer
    .append("rect")
    .classed("fobi-zoom-brush-box", true)
    .attr("y", 0)
    .attr("height", plotHeight)
    .attr("pointer-events", "none")
    .style("display", "none");

  const boxLabel = plotLayer
    .append("text")
    .classed("fobi-zoom-brush-label", true)
    .attr("y", 14)
    .attr("text-anchor", "middle")
    .attr("pointer-events", "none")
    .style("display", "none");

  const activeCancels = new Set<() => void>();
  const activeCleanups = new Set<() => void>();
  let disposed = false;
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  let wheelOrigin: ZoomDomain | null = null;
  let wheelLatest: ZoomDomain | null = null;
  let lastHintAt = 0;

  const flushWheelCommit = () => {
    if (wheelTimer !== undefined) {
      clearTimeout(wheelTimer);
      wheelTimer = undefined;
    }
    if (disposed) {
      wheelOrigin = null;
      wheelLatest = null;
      return;
    }
    if (wheelOrigin && wheelLatest) {
      const origin = wheelOrigin;
      const latest = wheelLatest;
      wheelOrigin = null;
      wheelLatest = null;
      if (!isSameDomain(origin, latest)) onCommit(origin, latest);
    }
  };

  const scheduleWheelCommit = (origin: ZoomDomain, latest: ZoomDomain) => {
    if (disposed) return;
    if (!wheelOrigin) wheelOrigin = origin;
    wheelLatest = latest;
    if (wheelTimer !== undefined) clearTimeout(wheelTimer);
    wheelTimer = setTimeout(flushWheelCommit, WHEEL_COMMIT_MS);
  };

  const updateCursor = (shiftHeld = false) => {
    const panning = getDragMode() === "pan" || shiftHeld;
    overlay.style("cursor", panning ? "grab" : familyInteractive ? "pointer" : "crosshair");
  };
  updateCursor(false);

  overlay.on("pointerdown.zoompan", function(event: PointerEvent) {
    if (disposed || event.button !== 0 || plotWidth <= 0) return;
    flushWheelCommit();
    if (disposed) return;
    for (const cleanup of [...activeCleanups]) cleanup();
    event.stopPropagation();

    const originDomain: ZoomDomain = [...getCurrent()];
    const [startPx] = d3.pointer(event, this);
    const startClientX = event.clientX;
    const isPan = getDragMode() === "pan" || event.shiftKey;
    let dragging = false;
    let latestDomain: ZoomDomain = [...originDomain];
    let active = true;

    if (isPan) overlay.style("cursor", "grabbing");
    try { this.setPointerCapture(event.pointerId); } catch { /* ignore */ }

    const hideBox = () => {
      box.style("display", "none");
      boxLabel.style("display", "none");
    };

    const cleanup = () => {
      if (!active) return;
      active = false;
      this.removeEventListener("pointermove", handleMove);
      this.removeEventListener("pointerup", handleUp);
      this.removeEventListener("pointercancel", handleCancel);
      hideBox();
      activeCleanups.delete(cleanup);
      activeCancels.delete(cancel);
      if (activeCleanups.size === 0) updateCursor(false);
      try { this.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    };

    const cancel = () => {
      const wasActive = active;
      cleanup();
      if (!disposed && wasActive && isPan && dragging) onPreview(originDomain);
    };
    activeCleanups.add(cleanup);
    activeCancels.add(cancel);

    const handleMove = (moveEvent: PointerEvent) => {
      if (disposed || !active) return;
      const dx = moveEvent.clientX - startClientX;
      if (!dragging && Math.abs(dx) < DRAG_THRESHOLD_PX) return;
      dragging = true;
      if (isPan) {
        latestDomain = panZoomDomain(originDomain, bounds, -dx / plotWidth, mode);
        onPreview(latestDomain);
        return;
      }
      const [currentPx] = d3.pointer(moveEvent, this);
      const x0 = Math.max(0, Math.min(plotWidth, Math.min(startPx, currentPx)));
      const x1 = Math.max(0, Math.min(plotWidth, Math.max(startPx, currentPx)));
      const d0 = invertX(x0);
      const d1 = invertX(x1);
      box.attr("x", x0).attr("width", Math.max(1, x1 - x0)).style("display", null);
      boxLabel
        .attr("x", Math.max(46, Math.min(plotWidth - 46, (x0 + x1) / 2)))
        .text(`${formatValue(d0)} – ${formatValue(d1)}`)
        .style("display", x1 - x0 > 18 ? null : "none");
    };

    const handleUp = (upEvent: PointerEvent) => {
      if (!active) return;
      const wasActive = active;
      if (disposed) {
        cleanup();
        return;
      }
      if (!dragging) {
        cleanup();
        if (wasActive) onClick?.(upEvent as unknown as MouseEvent);
        return;
      }
      if (isPan) {
        cleanup();
        if (!disposed && wasActive && !isSameDomain(originDomain, latestDomain)) onCommit(originDomain, latestDomain);
        return;
      }
      const [endPx] = d3.pointer(upEvent, this);
      const x0 = Math.max(0, Math.min(plotWidth, Math.min(startPx, endPx)));
      const x1 = Math.max(0, Math.min(plotWidth, Math.max(startPx, endPx)));
      cleanup();
      if (disposed || !wasActive || x1 - x0 < DRAG_THRESHOLD_PX) return;
      const requested: ZoomDomain = [invertX(x0), invertX(x1)];
      const next = clampZoomDomain(requested, bounds, minSpan, mode);
      if (!isSameDomain(originDomain, next)) onCommit(originDomain, next);
    };

    const handleCancel = () => {
      const wasActive = active;
      cleanup();
      if (!disposed && wasActive && isPan && dragging) onPreview(originDomain);
    };

    this.addEventListener("pointermove", handleMove);
    this.addEventListener("pointerup", handleUp);
    this.addEventListener("pointercancel", handleCancel);
  });

  overlay.on("wheel.zoompan", function(event: WheelEvent) {
    if (disposed) return;
    const wantsZoom = event.ctrlKey || event.metaKey;
    const wantsPan = !wantsZoom && event.shiftKey;
    if (!wantsZoom && !wantsPan) {
      // Let plain scrolling pass through so the Inspector panel and host page scroll naturally.
      const now = Date.now();
      if (onHint && now - lastHintAt > 2500) {
        lastHintAt = now;
        onHint("Ctrl + scroll to zoom · Shift + scroll to pan");
      }
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const current = wheelLatest ?? getCurrent();
    const origin = wheelOrigin ?? [...current] as ZoomDomain;
    let next: ZoomDomain;
    if (wantsZoom) {
      const [px] = d3.pointer(event, this);
      const anchor = plotWidth > 0 ? Math.max(0, Math.min(1, px / plotWidth)) : 0.5;
      const factor = event.deltaY < 0 ? 1 / 1.2 : 1.2;
      next = stepZoomDomain(current, bounds, factor, minSpan, mode, anchor);
    } else {
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const fraction = delta > 0 ? 0.12 : -0.12;
      next = panZoomDomain(current, bounds, fraction, mode);
    }

    if (!isSameDomain(current, next)) {
      scheduleWheelCommit(origin, next);
      onPreview(next);
    }
  });

  overlay.on("dblclick.zoompan", (event: MouseEvent) => {
    if (disposed || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    flushWheelCommit();
    onReset();
  });

  overlay.on("pointermove.cursor", (event: PointerEvent) => {
    if (!disposed && activeCleanups.size === 0) updateCursor(event.shiftKey);
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (wheelTimer !== undefined) {
      clearTimeout(wheelTimer);
      wheelTimer = undefined;
    }
    wheelOrigin = null;
    wheelLatest = null;
    for (const cleanup of [...activeCleanups]) cleanup();
    activeCleanups.clear();
    activeCancels.clear();
    overlay.on("pointerdown.zoompan", null)
      .on("wheel.zoompan", null)
      .on("dblclick.zoompan", null)
      .on("pointermove.cursor", null);
  };

  return {
    cancelActiveDrag: () => {
      if (disposed || activeCancels.size === 0) return false;
      for (const cancel of [...activeCancels]) cancel();
      return true;
    },
    flushWheelCommit,
    dispose,
  };
}

export interface ZoomKeyHandlers {
  cancelDrag: () => boolean;
  zoomIn: () => void;
  zoomOut: () => void;
  panLeft: () => void;
  panRight: () => void;
  reset: () => void;
  back: () => void;
}

/**
 * Apply shared keyboard shortcuts to a focused plot container while ignoring
 * editable inputs and leaving plain Left/Right free for plot-specific navigation.
 */
export function handleZoomKeydown(event: KeyboardEvent, handlers: ZoomKeyHandlers): boolean {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")) {
    return false;
  }

  if (event.key === "Escape") {
    if (handlers.cancelDrag()) {
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    return false;
  }

  if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    handlers.zoomIn();
    return true;
  }
  if (event.key === "-" || event.key === "_") {
    event.preventDefault();
    handlers.zoomOut();
    return true;
  }
  if (event.shiftKey && event.key === "ArrowLeft") {
    event.preventDefault();
    handlers.panLeft();
    return true;
  }
  if (event.shiftKey && event.key === "ArrowRight") {
    event.preventDefault();
    handlers.panRight();
    return true;
  }
  if (event.key === "Home" || event.key === "0") {
    event.preventDefault();
    handlers.reset();
    return true;
  }
  if (event.key === "Backspace" || (event.altKey && event.key === "ArrowLeft")) {
    event.preventDefault();
    handlers.back();
    return true;
  }
  return false;
}
