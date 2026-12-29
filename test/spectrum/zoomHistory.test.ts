import {
  ZoomHistory,
  centerZoomDomain,
  clampZoomDomain,
  computeSparklinePath,
  domainToNormalized,
  formatZoomRange,
  isFullDomain,
  normalizedToDomain,
  panZoomDomain,
  stepZoomDomain,
} from "../../src/spectrum/zoomHistory";

describe("zoom history", () => {
  it("returns through previous zooms to the family view", () => {
    const history = new ZoomHistory();
    expect(history.canGoBack).toBe(false);
    history.zoom([2, 20]);
    history.zoom([4, 8]);
    expect(history.current).toEqual([4, 8]);
    history.back();
    expect(history.current).toEqual([2, 20]);
    expect(history.canGoBack).toBe(true);
    history.back();
    expect(history.current).toBeNull();
    expect(history.canGoBack).toBe(false);
  });

  it("ignores invalid and repeated ranges and clears on a new view", () => {
    const history = new ZoomHistory();
    const range: [number, number] = [3, 10];
    history.zoom(range);
    range[0] = 4;
    history.zoom([3, 10]);
    history.zoom([NaN, 5]);
    history.zoom([8, 2]);
    expect(history.current).toEqual([3, 10]);
    history.clear();
    history.back();
    expect(history.current).toBeNull();
    expect(history.canGoBack).toBe(false);
  });

  it("coalesces a live-previewed gesture into a single history entry", () => {
    const history = new ZoomHistory();
    history.current = [10, 20];
    history.commit([2, 90], [10, 20]);
    expect(history.canGoBack).toBe(true);
    history.back();
    expect(history.current).toEqual([2, 90]);
  });

  it("ignores no-op commits within tolerance", () => {
    const history = new ZoomHistory();
    history.commit([5, 15], [5, 15 + 1e-9]);
    expect(history.canGoBack).toBe(false);
    expect(history.current).toEqual([5, 15]);
  });
});

describe("viewport math helpers", () => {
  const bounds: [number, number] = [2, 100];

  it("clamps domains within bounds and enforces minimum span", () => {
    expect(clampZoomDomain([-5, 10], bounds, 2, "linear")).toEqual([2, 17]);
    expect(clampZoomDomain([95, 120], bounds, 2, "linear")).toEqual([75, 100]);
    const tiny = clampZoomDomain([10, 10.1], bounds, 4, "linear");
    expect(tiny[1] - tiny[0]).toBeCloseTo(4, 6);
    expect(isFullDomain(bounds, bounds, "linear")).toBe(true);
    expect(isFullDomain([2, 50], bounds, "linear")).toBe(false);
  });

  it("zooms around an anchor linearly and geometrically on log scale", () => {
    const linear = stepZoomDomain([10, 50], bounds, 0.5, 2, "linear", 0.5);
    expect(linear).toEqual([20, 40]);

    const logStart: [number, number] = [4, 40];
    const logZoomed = stepZoomDomain(logStart, [2, 200], 0.5, 1, "log", 0.5);
    const ratioBefore = Math.sqrt(logStart[0] * logStart[1]);
    const ratioAfter = Math.sqrt(logZoomed[0] * logZoomed[1]);
    expect(ratioAfter).toBeCloseTo(ratioBefore, 5);
    expect(logZoomed[1] / logZoomed[0]).toBeLessThan(logStart[1] / logStart[0]);
  });

  it("pans and recenters without changing viewport width", () => {
    const panned = panZoomDomain([10, 30], bounds, 0.5, "linear");
    expect(panned).toEqual([20, 40]);

    const clampedRight = panZoomDomain([85, 100], bounds, 0.5, "linear");
    expect(clampedRight).toEqual([85, 100]);

    const centered = centerZoomDomain([2, 22], bounds, 0.5, "linear");
    expect(centered[1] - centered[0]).toBeCloseTo(20, 6);
    expect((centered[0] + centered[1]) / 2).toBeCloseTo(51, 6);
  });

  it("round-trips normalized slider coordinates in linear and log space", () => {
    const normLinear = domainToNormalized([20, 60], bounds, "linear");
    const backLinear = normalizedToDomain(normLinear, bounds, 2, "linear");
    expect(backLinear[0]).toBeCloseTo(20, 5);
    expect(backLinear[1]).toBeCloseTo(60, 5);

    const logBounds: [number, number] = [2, 200];
    const normLog = domainToNormalized([10, 100], logBounds, "log");
    const backLog = normalizedToDomain(normLog, logBounds, 1, "log");
    expect(backLog[0]).toBeCloseTo(10, 4);
    expect(backLog[1]).toBeCloseTo(100, 4);
  });

  it("builds a closed sparkline SVG path and formats readable ranges", () => {
    const path = computeSparklinePath(
      [
        { x: 2, y: 1 },
        { x: 10, y: 5 },
        { x: 50, y: 2 },
        { x: 90, y: 8 },
      ],
      bounds,
      200,
      20,
      "linear",
    );
    expect(path.startsWith("M")).toBe(true);
    expect(path.endsWith("Z")).toBe(true);

    expect(formatZoomRange([4.2, 18.5], "days")).toBe("4.2 – 18.5 days");
    expect(formatZoomRange([0, 30], "days", (v) => `Day ${v}`)).toBe("Day 0 – Day 30");
  });
});
