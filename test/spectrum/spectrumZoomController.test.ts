import { describe, expect, jest, test } from "@jest/globals";
import { SpectrumZoomController } from "../../src/spectrum/spectrumZoomController";
import type { RenderContext } from "../../src/spectrum/chartRenderer";

const TIME = { label: "days", interval: 2, clock: "test", count: 64 };

function renderContext(overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    time: TIME,
    bins: [],
    secondaryBins: [],
    primaryName: "Primary",
    secondaryName: "",
    width: 600,
    height: 400,
    settings: {
      minPeriod: { value: 2 },
      maxPeriod: { value: 10 },
      colorHarmonics: { value: true },
    },
    ...overrides,
  } as unknown as RenderContext;
}

function setup(context: RenderContext | null = renderContext()) {
  let activeContext = context;
  const redraw = jest.fn((preserveSlider?: boolean) => {
    void preserveSlider;
  });
  const controller = new SpectrumZoomController({
    getContext: () => activeContext,
    redraw,
  });
  return {
    controller,
    redraw,
    setContext: (next: RenderContext | null) => { activeContext = next; },
  };
}

describe("spectrum zoom controller", () => {
  test("steps, pans and resets the viewport with history", () => {
    const { controller, redraw } = setup();
    expect(controller.dragMode).toBe("zoom");
    expect(controller.current).toBeNull();
    expect(controller.canGoBack).toBe(false);

    controller.zoomBy(0.5);
    expect(controller.current).toEqual([8, 16]);
    expect(controller.canGoBack).toBe(true);
    expect(redraw).toHaveBeenLastCalledWith();

    controller.panBy(0.1);
    expect(controller.current![0]).toBeCloseTo(8.8);
    expect(controller.current![1]).toBeCloseTo(16.8);

    controller.resetFull();
    expect(controller.current).toEqual([4, 20]);
    redraw.mockClear();
    controller.resetFull();
    expect(redraw).not.toHaveBeenCalled();

    controller.back();
    expect(controller.current![0]).toBeCloseTo(8.8);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  test("previews, commits and skips redundant ranges", () => {
    const { controller, redraw } = setup();
    const previewDomain: [number, number] = [6, 10];
    controller.preview(previewDomain);
    expect(controller.current).toEqual(previewDomain);
    expect(controller.current).not.toBe(previewDomain);
    expect(redraw).toHaveBeenLastCalledWith(true);

    controller.commit([6, 10], [2, 4]);
    expect(controller.current).toEqual([4, 6]);
    expect(redraw).toHaveBeenLastCalledWith(true);

    controller.clear();
    redraw.mockClear();
    controller.applyRange([4, 20]);
    expect(controller.current).toBeNull();
    expect(redraw).not.toHaveBeenCalled();

    controller.applyRange([2, 5]);
    expect(controller.current).toEqual([4, 7]);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  test("omits a family-opening domain from back history", () => {
    const context = renderContext({
      familyView: { domain: [4, 8] } as RenderContext["familyView"],
    });
    const { controller } = setup(context);
    controller.commit([4, 8], [4, 10]);
    expect(controller.current).toEqual([4, 10]);
    expect(controller.canGoBack).toBe(true);
    controller.back();
    expect(controller.current).toBeNull();
  });

  test("keeps drag mode and ignores navigation without a render context", () => {
    const { controller, redraw } = setup(null);
    controller.setDragMode("pan");
    expect(controller.dragMode).toBe("pan");
    controller.zoomBy(0.5);
    controller.panBy(0.2);
    controller.resetFull();
    controller.back();
    controller.applyRange([4, 8]);
    controller.commit([4, 8], [6, 8]);
    expect(controller.current).toBeNull();
    expect(redraw).not.toHaveBeenCalled();
  });
});
