import { nextBinSelection, findSpectrumBinIndex } from "../../src/spectrum/binSelection";

describe("local bin selection", () => {
  it("resolves table peaks after the host recreates spectrum objects", () => {
    const peak = { frequency: 0.25, period: 4, power: 3, isPeak: true, harmonicGroup: 0 };
    expect(findSpectrumBinIndex([{ ...peak }], peak)).toBe(0);
    expect(findSpectrumBinIndex([], peak)).toBe(-1);
  });

  it("selects, switches and toggles a bin", () => {
    expect(nextBinSelection(null, 0)).toBe(0);
    expect(nextBinSelection(0, 3)).toBe(3);
    expect(nextBinSelection(3, 3)).toBeNull();
  });

  it("clears on request and keeps a bin selected when ensuring selection", () => {
    expect(nextBinSelection(3, null)).toBeNull();
    expect(nextBinSelection(3, 3, true)).toBe(3);
    expect(nextBinSelection(null, 3, true)).toBe(3);
  });
});
