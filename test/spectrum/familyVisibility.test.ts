import { applyVisibilityAction } from "../../src/spectrum/familyVisibility";
import { FamilyView, familyRepresentative, isLobeVisible } from "../../src/spectrum/spectrumFamilies";
import type { SpectrumBin } from "../../src/analysis/fourier";

function peak(id: number, order: number): SpectrumBin {
  return { harmonicGroup: id, harmonicOrder: order, frequency: order, period: 1 / order,
    power: order, isPeak: true };
}

function view(): FamilyView {
  const first = peak(0, 1), overtone = peak(0, 2), second = peak(1, 1);
  return { index: { families: [
    { id: 0, fundamental: 1, peaks: [first, overtone], power: 3, uncertain: false },
    { id: 1, fundamental: 1, peaks: [second], power: 1, uncertain: false },
  ], owners: [first, overtone, second] }, selected: null, hidden: new Set(),
    hiddenOvertones: new Set(), fundamentalsOnly: false, domain: [1, 5] };
}

describe("family table visibility", () => {
  it("keeps visibility actions independent of the plot range", () => {
    const state = view();
    applyVisibilityAction(state, { kind: "hide", id: 0 });
    expect(isLobeVisible(state.index.owners[0], state)).toBe(false);
    applyVisibilityAction(state, { kind: "hideAll" });
    expect([...state.hidden]).toEqual([0, 1]);
    applyVisibilityAction(state, { kind: "hideAll" });
    expect(state.hidden.size).toBe(0);
    expect(state.domain).toEqual([1, 5]);
  });

  it("supports individual overtone restoration after hiding all overtones", () => {
    const state = view();
    applyVisibilityAction(state, { kind: "overtonesAll" });
    expect(isLobeVisible(state.index.owners[1], state)).toBe(false);
    applyVisibilityAction(state, { kind: "overtones", id: 0 });
    expect(isLobeVisible(state.index.owners[1], state)).toBe(true);
    applyVisibilityAction(state, { kind: "hide", id: 1 });
    applyVisibilityAction(state, { kind: "restore" });
    expect(state.hidden.size).toBe(0);
    expect(state.hiddenOvertones?.size).toBe(0);
  });

  it("prefers the detected fundamental when presenting a family", () => {
    const family = view().index.families[0];
    expect(familyRepresentative(family)?.harmonicOrder).toBe(1);
    expect(familyRepresentative({ ...family, peaks: [peak(0, 2)] })?.harmonicOrder).toBe(2);
  });
});
