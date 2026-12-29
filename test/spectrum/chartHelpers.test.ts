jest.mock("d3", () => ({ format: () => (value: number) => String(value) }));

import { axisTickCounts, buildTooltipItems } from "../../src/spectrum/chartHelpers";
import type { SpectrumBin } from "../../src/analysis/fourier";

const bin: SpectrumBin = {
  period: 7.111,
  frequency: 0.1406,
  power: 49.91,
  isPeak: false,
  harmonicGroup: 2,
  harmonicOrder: 1,
};

describe("spectrum tooltip items", () => {
  it("uses compact labels and includes color-coded family context", () => {
    const items = buildTooltipItems(bin, false, undefined, undefined, "days", {
      id: 2,
      color: "#2563eb",
    });

    expect(items[0]).toEqual({ displayName: "Family", value: "#3", color: "#2563eb" });
    expect(items.find((item) => item.displayName === "Frequency")?.value).toContain("cycles/day");
    expect(items.find((item) => item.displayName === "PSD")?.value).toBe("49.91");
  });

  it("labels a comparison series without repeating its long field name", () => {
    const items = buildTooltipItems(bin, false, { ...bin, power: 42 }, "Sum of Revenue");

    expect(items.find((item) => item.displayName === "Comparison PSD")?.value).toBe("42.00");
  });
});

describe("axis tick density", () => {
  it("guards minimum tick counts on narrow plots", () => {
    expect(axisTickCounts(60, 90)).toEqual({ x: 2, y: 2 });
    expect(axisTickCounts(120, 140, true)).toEqual({ x: 2, y: 4 });
  });

  it("scales counts with measured plot size and caps them", () => {
    expect(axisTickCounts(390, 175)).toEqual({ x: 6, y: 5 });
    expect(axisTickCounts(1200, 600, true)).toEqual({ x: 10, y: 5 });
  });
});
