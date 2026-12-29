import { describe, expect, test } from "@jest/globals";
import type powerbi from "powerbi-visuals-api";
import { setupSignature, valueBindings } from "../../src/analysis/setupState";
import { DEFAULT_POLICY } from "../../src/analysis/preparation";
import type { TimeData } from "../../src/analysis/data";
import type { TimeConfig } from "../../src/analysis/timeModel";

const config: TimeConfig = { unit: "days", sampleInterval: 1, intervalUnit: "days",
  customLabel: "ticks", customSeconds: 1 };
const data: Extract<TimeData, { ok: true }> = {
  ok: true, basis: "index", clock: "index",
  series: [{ name: "Sales", observations: [{ position: 0, value: 1 }, { position: 1, value: 2 }] }],
};

describe("setup confirmation", () => {
  test("is stable for row reordering and value refreshes", () => {
    const changed = { ...data, series: [{ name: "Sales",
      observations: [{ position: 1, value: 20 }, { position: 0, value: 10 }] }] };
    expect(setupSignature(undefined, changed, config, DEFAULT_POLICY))
      .toBe(setupSignature(undefined, data, config, DEFAULT_POLICY));
  });

  test("changes when coverage, policies or processing assumptions change", () => {
    const key = setupSignature(undefined, data, config, DEFAULT_POLICY);
    const changed = { ...data, series: [{ name: "Sales",
      observations: [{ position: 0, value: 1 }, { position: 2, value: 2 }] }] };
    expect(setupSignature(undefined, changed, config, DEFAULT_POLICY)).not.toBe(key);
    expect(setupSignature(undefined, data, config, { ...DEFAULT_POLICY, gaps: "zero" })).not.toBe(key);
    expect(setupSignature(undefined, data, config, DEFAULT_POLICY, { segment: 256 })).not.toBe(key);
  });

  test("describes measure metadata without claiming a specific aggregation", () => {
    const view = { categorical: { values: [{ source: { displayName: "Sales", isMeasure: true } }] } } as unknown as powerbi.DataView;
    expect(valueBindings(view)[0]).toContain("measure or aggregate");
    expect(valueBindings(view)[0]).not.toContain("Sum");
  });
});
