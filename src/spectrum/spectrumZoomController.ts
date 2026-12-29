import type { RenderContext } from "./chartRenderer";
import {
  DragMode,
  ZoomDomain,
  ZoomHistory,
  clampZoomDomain,
  isFullDomain,
  isSameDomain,
  panZoomDomain,
  stepZoomDomain,
} from "../ui/zoomHistory";
import {
  getEffectiveSpectrumDomain,
  getSpectrumBounds,
  getSpectrumMinSpan,
  getSpectrumScaleMode,
} from "./spectrumViewModel";

export interface SpectrumZoomControllerOptions {
  getContext: () => RenderContext | null;
  redraw: (preserveSlider?: boolean) => void;
}

/**
 * Owns spectrum zoom history and drag mode, translating toolbar and plot gestures
 * into viewport changes without duplicating bounds and clamping rules.
 */
export class SpectrumZoomController {
  private readonly history = new ZoomHistory();
  private mode: DragMode = "zoom";
  private readonly options: SpectrumZoomControllerOptions;

  constructor(options: SpectrumZoomControllerOptions) {
    this.options = options;
  }

  public get current(): ZoomDomain | null { return this.history.current; }
  public get canGoBack(): boolean { return this.history.canGoBack; }
  public get dragMode(): DragMode { return this.mode; }

  public setDragMode(mode: DragMode): void {
    this.mode = mode;
  }

  public clear(): void {
    this.history.clear();
  }

  public preview(domain: ZoomDomain): void {
    this.history.current = [...domain];
    this.options.redraw(true);
  }

  public commit(previous: ZoomDomain, next: ZoomDomain): void {
    const context = this.options.getContext();
    if (!context) return;
    const bounds = getSpectrumBounds(context);
    const clamped = clampZoomDomain(next, bounds, getSpectrumMinSpan(context, bounds), getSpectrumScaleMode(context));
    const storedPrevious = context.familyView?.domain &&
      isSameDomain(previous, context.familyView.domain) &&
      !this.history.canGoBack ? null : previous;
    this.history.commit(storedPrevious, clamped);
    this.options.redraw(true);
  }

  public applyRange(domain: ZoomDomain): void {
    const context = this.options.getContext();
    if (!context) return;
    const bounds = getSpectrumBounds(context);
    const mode = getSpectrumScaleMode(context);
    const clamped = clampZoomDomain(domain, bounds, getSpectrumMinSpan(context, bounds), mode);
    const current = getEffectiveSpectrumDomain(context, this.history.current, bounds);
    if (isSameDomain(current, clamped)) return;
    this.history.zoom(clamped);
    this.options.redraw();
  }

  public zoomBy(factor: number): void {
    const context = this.options.getContext();
    if (!context) return;
    const bounds = getSpectrumBounds(context);
    const mode = getSpectrumScaleMode(context);
    const current = getEffectiveSpectrumDomain(context, this.history.current, bounds);
    const next = stepZoomDomain(current, bounds, factor, getSpectrumMinSpan(context, bounds), mode, 0.5);
    if (!isSameDomain(current, next)) {
      this.history.zoom(next);
      this.options.redraw();
    }
  }

  public panBy(fraction: number): void {
    const context = this.options.getContext();
    if (!context) return;
    const bounds = getSpectrumBounds(context);
    const mode = getSpectrumScaleMode(context);
    const current = getEffectiveSpectrumDomain(context, this.history.current, bounds);
    const next = panZoomDomain(current, bounds, fraction, mode);
    if (!isSameDomain(current, next)) {
      this.history.zoom(next);
      this.options.redraw();
    }
  }

  public resetFull(): void {
    const context = this.options.getContext();
    if (!context) return;
    const bounds = getSpectrumBounds(context);
    const mode = getSpectrumScaleMode(context);
    const current = getEffectiveSpectrumDomain(context, this.history.current, bounds);
    if (isFullDomain(current, bounds, mode)) return;
    this.history.zoom(bounds);
    this.options.redraw();
  }

  public back(): void {
    if (!this.history.canGoBack) return;
    this.history.back();
    this.options.redraw();
  }
}
