import { describe, expect, test } from "@jest/globals";
import type powerbi from "powerbi-visuals-api";
import { extractTimeData } from "../../src/analysis/data";

function view(positions: unknown[], values: unknown[], type?: powerbi.ValueTypeDescriptor, secondValues?: unknown[]): powerbi.DataView {
  return {
    categorical: {
      categories: [{ source: { roles: { timeOrIndex: true }, ...(type ? { type } : {}) }, values: positions }],
      values: [
        { source: { displayName: "Values" }, values },
        ...(secondValues === undefined ? [] : [{ source: { displayName: "Other Values" }, values: secondValues }]),
      ],
    },
  } as unknown as powerbi.DataView;
}

describe("Power BI time or index data", () => {
  test("preserves timestamp precision supplied by the host", () => {
    const result = extractTimeData(view(
      [new Date(1700000000000), new Date(1700000000123)], [1, 2], { dateTime: true },
    ));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.basis).toBe("timestamp");
      expect(result.series[0].observations[1].position - result.series[0].observations[0].position).toBe(123);
      expect(result.series[0].observations.map((p) => p.sourceIndex)).toEqual([0, 1]);
    }
  });

  test("reads numeric index positions and preserves missing values for preparation", () => {
    const result = extractTimeData(view([3, 4], [1, 2], { numeric: true, integer: true }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.basis).toBe("index");
    const missing = extractTimeData(view([3, 4], [1, null], { numeric: true, integer: true }));
    expect(missing.ok).toBe(true);
    if (missing.ok) expect(missing.series[0].observations[1].value).toBeNaN();
    expect(extractTimeData(view([3, null], [1, 2], { numeric: true, integer: true })).ok).toBe(false);
    expect(extractTimeData(undefined).ok).toBe(false);
  });

  test("rejects multiple Values fields", () => {
    const result = extractTimeData(view([0, 1], [1, 2], { numeric: true, integer: true }, [3, 4]));
    expect(result.ok).toBe(false);
    if (result.ok === false) expect(result.message).toBe("Only one Values field is supported. Remove the extra Values field.");
  });

  test("detects the basis from delivered values when metadata is absent", () => {
    const timestamp = extractTimeData(view([new Date(1700000000000), new Date(1700000000123)], [1, 2]));
    expect(timestamp.ok).toBe(true);
    if (timestamp.ok) expect(timestamp.basis).toBe("timestamp");

    const index = extractTimeData(view([3, 4], [1, 2]));
    expect(index.ok).toBe(true);
    if (index.ok) expect(index.basis).toBe("index");
  });

  test("accepts numeric strings when the host identifies a numeric field", () => {
    const result = extractTimeData(view(["3", "4"], [1, 2], { numeric: true, integer: true }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.series[0].observations.map((p) => p.position)).toEqual([3, 4]);
  });

  test("allows an explicit input type to override detection", () => {
    const index = extractTimeData(view([3, 4], [1, 2], { dateTime: true }), "auto", "index");
    expect(index.ok).toBe(true);
    if (index.ok) expect(index.basis).toBe("index");
    expect(extractTimeData(view([3, 4], [1, 2]), "auto", "timestamp").ok).toBe(false);
  });

  test("treats local midnight dates as calendar days across DST", () => {
    const dates = Array.from({ length: 10 }, (_, i) => new Date(2024, 2, 25 + i));
    const result = extractTimeData(view(dates, dates.map((_, i) => i), { dateTime: true }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.clock).toBe("calendar");
      const positions = result.series[0].observations.map((p) => p.position);
      expect(positions.slice(1).map((p, i) => p - positions[i])).toEqual(Array(9).fill(86400000));
    }
    const elapsed = extractTimeData(view(dates, dates.map((_, i) => i), { dateTime: true }), "elapsed");
    if (elapsed.ok) {
      expect(elapsed.clock).toBe("elapsed");
      expect(elapsed.series[0].observations.map((p) => p.position)).toEqual(dates.map((d) => d.getTime()));
    }
  });

  test("preserves time of day and rejects non-midnight calendar dates", () => {
    const dates = [new Date(2024, 2, 25, 12), new Date(2024, 2, 26, 12)];
    expect(extractTimeData(view(dates, [1, 2], { dateTime: true }), "calendar").ok).toBe(false);
    const result = extractTimeData(view(dates, [1, 2], { dateTime: true }));
    if (result.ok) expect(result.clock).toBe("elapsed");
  });

  test("rejects ambiguous non-date, non-numeric input", () => {
    expect(extractTimeData(view(["not a date", "not numeric"], [1, 2])).ok).toBe(false);
  });

  test("reports the time issue even when Values is not bound", () => {
    const wrongType = extractTimeData({
      categorical: {
        categories: [{ source: { roles: { timeOrIndex: true }, type: { text: true } }, values: ["a", "b"] }],
      },
    } as unknown as powerbi.DataView);
    expect(wrongType).toEqual({
      ok: false,
      message: "Time or Index must contain Date/DateTime values or numeric sample positions.",
    });

    const invalidEntry = extractTimeData({
      categorical: {
        categories: [{
          source: { roles: { timeOrIndex: true }, type: { dateTime: true } },
          values: [new Date(NaN), new Date(2024, 0, 1)],
        }],
      },
    } as unknown as powerbi.DataView);
    expect(invalidEntry).toEqual({
      ok: false,
      message: "Time or Index must contain valid entries. Correct the delivered data before analysis.",
    });
  });

  test("asks for the missing field when only one role is bound", () => {
    const timeOnly = extractTimeData({
      categorical: {
        categories: [{
          source: { roles: { timeOrIndex: true }, type: { dateTime: true } },
          values: [new Date(2024, 0, 1), new Date(2024, 0, 2)],
        }],
      },
    } as unknown as powerbi.DataView);
    expect(timeOnly).toEqual({ ok: false, message: "Add one Values field." });

    const valueOnly = extractTimeData({
      categorical: { categories: [], values: [{ source: { displayName: "Values" }, values: [1, 2] }] },
    } as unknown as powerbi.DataView);
    expect(valueOnly).toEqual({ ok: false, message: "Add one Time or Index field." });

    const textValueOnly = extractTimeData({
      categorical: { categories: [], values: [{ source: { displayName: "Values" }, values: ["x", "y"] }] },
    } as unknown as powerbi.DataView);
    expect(textValueOnly).toEqual({
      ok: false,
      message: "Values must contain numeric entries. Correct the delivered data before analysis.",
    });

    const duplicateValueOnly = extractTimeData({
      categorical: {
        categories: [],
        values: [
          { source: { displayName: "Values" }, values: [1, 2] },
          { source: { displayName: "Other Values" }, values: [3, 4] },
        ],
      },
    } as unknown as powerbi.DataView);
    expect(duplicateValueOnly).toEqual({
      ok: false,
      message: "Only one Values field is supported. Remove the extra Values field.",
    });

    expect(extractTimeData(undefined)).toEqual({
      ok: false,
      message: "Add Time or Index and one Values field.",
    });
  });
});
