import { describe, expect, test } from "@jest/globals";
import type powerbi from "powerbi-visuals-api";
import { extractTimeData } from "../../src/analysis/data";

function view(role: string, positions: unknown[], values: unknown[]): powerbi.DataView {
  return {
    categorical: {
      categories: [{ source: { roles: { [role]: true } }, values: positions }],
      values: [{ source: { displayName: "Signal" }, values }],
    },
  } as unknown as powerbi.DataView;
}

describe("Power BI time data", () => {
  test("preserves timestamp precision supplied by the host", () => {
    const result = extractTimeData(view("date", [new Date(1700000000000), new Date(1700000000123)], [1, 2]));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.basis).toBe("timestamp");
      expect(result.series[0].observations[1].position - result.series[0].observations[0].position).toBe(123);
      expect(result.series[0].observations.map((p) => p.sourceIndex)).toEqual([0, 1]);
    }
  });

  test("reads numeric index positions and preserves missing values for preparation", () => {
    const result = extractTimeData(view("sampleIndex", [3, 4], [1, 2]));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.basis).toBe("index");
    const missing = extractTimeData(view("sampleIndex", [3, 4], [1, null]));
    expect(missing.ok).toBe(true);
    if (missing.ok) expect(missing.series[0].observations[1].value).toBeNaN();
    expect(extractTimeData(view("sampleIndex", [3, null], [1, 2])).ok).toBe(false);
    expect(extractTimeData(undefined).ok).toBe(false);
  });

  test("treats local midnight dates as calendar days across DST", () => {
    const dates = Array.from({ length: 10 }, (_, i) => new Date(2024, 2, 25 + i));
    const result = extractTimeData(view("date", dates, dates.map((_, i) => i)));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.clock).toBe("calendar");
      const positions = result.series[0].observations.map((p) => p.position);
      expect(positions.slice(1).map((p, i) => p - positions[i])).toEqual(Array(9).fill(86400000));
    }
    const elapsed = extractTimeData(view("date", dates, dates.map((_, i) => i)), "elapsed");
    if (elapsed.ok) {
      expect(elapsed.clock).toBe("elapsed");
      expect(elapsed.series[0].observations.map((p) => p.position)).toEqual(dates.map((d) => d.getTime()));
    }
  });

  test("preserves time of day and rejects non-midnight calendar dates", () => {
    const dates = [new Date(2024, 2, 25, 12), new Date(2024, 2, 26, 12)];
    expect(extractTimeData(view("date", dates, [1, 2]), "calendar").ok).toBe(false);
    const result = extractTimeData(view("date", dates, [1, 2]));
    if (result.ok) expect(result.clock).toBe("elapsed");
  });
});
