import { describe, expect, test } from "@jest/globals";
import {
  automaticWelchLength,
  effectiveWelchLength,
  isWelchSegmentLength,
  welchSegmentChoices,
  welchSegmentCount,
} from "../../src/analysis/welchSettings";
import { computeUniformSpectrum } from "../../src/analysis/fourier";
import type { ProcessingOptions } from "../../src/analysis/fourier";

describe("Welch settings choices", () => {
  test("only exposes powers of two as manual choices", () => {
    expect([32, 64, 128, 256, 512].every(isWelchSegmentLength)).toBe(true);
    expect([0, 8, 16, 140, 1024].some(isWelchSegmentLength)).toBe(false);
  });

  test("disables choices that exceed the available samples", () => {
    const choices = welchSegmentChoices(200, 0.5);
    expect(choices.map((choice) => [choice.length, choice.available, choice.segments])).toEqual([
      [32, true, 11],
      [64, true, 5],
      [128, true, 2],
      [256, false, 0],
      [512, false, 0],
    ]);
  });

  test("Auto targets about ten complete segments and responds to overlap", () => {
    expect(automaticWelchLength(730, 0.5)).toBe(128);
    expect(automaticWelchLength(730, 0.75)).toBe(256);
    expect(automaticWelchLength(200, 0.5)).toBe(32);
  });

  test("uses the largest radix-2 window when manual choices do not fit", () => {
    expect(automaticWelchLength(20, 0.5)).toBe(16);
    expect(welchSegmentChoices(20, 0.5).every((choice) => !choice.available)).toBe(true);
  });

  test("uses the same effective radix-2 lengths as Welch", () => {
    expect(effectiveWelchLength(270, 730)).toBe(256);
    expect(effectiveWelchLength(364, 730)).toBe(256);
    expect(effectiveWelchLength(256, 100)).toBe(64);
  });

  test("uses the same segment step as the spectrum implementation", () => {
    expect(welchSegmentCount(730, 128, 0.5)).toBe(10);
    expect(welchSegmentCount(730, 128, 0)).toBe(5);
    expect(welchSegmentCount(127, 128, 0.5)).toBe(0);
  });

  test("applies Auto mode during spectrum calculation", () => {
    const values = Array.from({ length: 730 }, (_, index) =>
      Math.sin(index / 7) + 0.2 * Math.sin(index / 31));
    const options: ProcessingOptions = {
      logTransform: false,
      detrendMode: "linear",
      detrendWindow: 14,
      welchSegmentLength: 512,
      welchSegmentLengthAuto: true,
      welchOverlap: 0.5,
      minPeriod: 2,
      maxPeriod: 180,
    };
    const result = computeUniformSpectrum(values, options, 1);
    expect(result.effectiveSegmentLength).toBe(128);
    expect(result.usedSegments).toBe(10);
  });
});
