import type { SpectrumBin } from "../../src/analysis/fourier";
import { indexFamilies } from "../../src/analysis/families";
import { familyDomain, isLobeVisible, FamilyView } from "../../src/spectrum/spectrumFamilies";

function bin(frequency: number, power: number, group = -1, order = 1): SpectrumBin {
  return { frequency, period: 1 / frequency, power, isPeak: group >= 0,
    harmonicGroup: group, harmonicOrder: order };
}

describe("spectrum family navigation", () => {
  const bins = [
    bin(8, 1), bin(7, 12, 1, 2), bin(6, 1), bin(5, 0), bin(4, 9, 0),
    bin(3, 1), bin(2, 8, 1), bin(1, 0),
  ];

  it("ranks integrated family lobes, including stronger overtones, without changing data", () => {
    const original = JSON.stringify(bins);
    const index = indexFamilies(bins);
    expect(index.families.map((f) => f.id)).toEqual([1, 0]);
    expect(index.families[0].power).toBeGreaterThan(index.families[1].power);
    expect(JSON.stringify(bins)).toBe(original);
    expect(index.owners[1]).toBe(bins[1]);
  });

  it("assigns at most two frequency bins on either side of the nearest peak", () => {
    const spectrum = Array.from({ length: 9 }, (_, i) => bin(9 - i, 1));
    spectrum[3] = bin(6, 10, 0);
    const index = indexFamilies(spectrum);
    expect(index.owners.map((owner) => owner?.harmonicGroup ?? null))
      .toEqual([null, 0, 0, 0, 0, 0, null, null, null]);
  });

  it("filters only the requested family lobes and leaves unassigned bins alone", () => {
    const index = indexFamilies(bins);
    const view: FamilyView = { index, hidden: new Set(),
      fundamentalsOnly: true, domain: null };
    expect(isLobeVisible(bins[1], view)).toBe(false);
    expect(isLobeVisible(bins[6], view)).toBe(true);
    expect(isLobeVisible(null, view)).toBe(true);
    view.fundamentalsOnly = false;
    expect(isLobeVisible(bins[1], view)).toBe(true);
    view.hidden.add(0);
    expect(isLobeVisible(bins[4], view)).toBe(false);
  });

  it("frames the fundamental and overtones within the configured range on both scales", () => {
    const family = { id: 1, fundamental: 20, power: 5, uncertain: false,
      peaks: [{ ...bin(0.05, 2, 1) }, { ...bin(0.1, 3, 1, 2) }] };
    for (const log of [false, true]) {
      const [lo, hi] = familyDomain(family, [2, 90], log);
      expect(lo).toBeGreaterThanOrEqual(2 - 1e-10);
      expect(hi).toBeLessThanOrEqual(90 + 1e-10);
      expect(lo).toBeLessThanOrEqual(10);
      expect(hi).toBeGreaterThanOrEqual(20);
    }
  });

  it("handles absent peaks and marks boundary candidates uncertain", () => {
    expect(indexFamilies([bin(2, 0), bin(1, 0)]).families).toEqual([]);
    expect(indexFamilies([bin(2, 4, 0), bin(1, 0)]).families[0].uncertain).toBe(true);
  });
});

