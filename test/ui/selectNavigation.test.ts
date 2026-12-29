import { describe, expect, test } from "@jest/globals";
import {
  edgeOptionIndex,
  initialOptionIndex,
  moveOptionIndex,
} from "../../src/ui/selectNavigation";

const options = [
  { value: "auto", disabled: true },
  { value: "32" },
  { value: "64", disabled: true },
  { value: "128" },
];

describe("select listbox navigation", () => {
  test("uses the current value and skips disabled options when it is unavailable", () => {
    expect(initialOptionIndex(options, "128")).toBe(3);
    expect(initialOptionIndex(options, "missing")).toBe(1);
  });

  test("moves across disabled options and wraps in both directions", () => {
    expect(moveOptionIndex(options, 1, 1)).toBe(3);
    expect(moveOptionIndex(options, 3, 1)).toBe(1);
    expect(moveOptionIndex(options, 1, -1)).toBe(3);
    expect(moveOptionIndex(options, -1, 1)).toBe(1);
  });

  test("finds enabled edges and handles an entirely disabled list", () => {
    expect(edgeOptionIndex(options, "first")).toBe(1);
    expect(edgeOptionIndex(options, "last")).toBe(3);
    expect(edgeOptionIndex([{ value: "only", disabled: true }], "first")).toBe(-1);
    expect(moveOptionIndex([{ value: "only", disabled: true }], -1, 1)).toBe(-1);
  });
});
