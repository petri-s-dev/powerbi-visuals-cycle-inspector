import { findSpectrumBinIndex } from "../../src/spectrum/binLookup";

describe("spectrum bin lookup", () => {
  it("resolves table peaks after the host recreates spectrum objects", () => {
    const peak = { frequency: 0.25, period: 4, power: 3, isPeak: true, harmonicGroup: 0 };
    expect(findSpectrumBinIndex([{ ...peak }], peak)).toBe(0);
    expect(findSpectrumBinIndex([], peak)).toBe(-1);
  });
});
