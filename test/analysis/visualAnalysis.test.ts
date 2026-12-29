import { describe, expect, test } from "@jest/globals";
import type powerbi from "powerbi-visuals-api";
import type { VisualFormattingSettingsModel } from "../../src/settings";
import { analyzeVisualData } from "../../src/analysis/visualAnalysis";

/** Exercise analysis with the same property values delivered by the format pane. */
function settings() {
  const item = (value: string) => ({ value: { value } });
  const value = <T>(v: T) => ({ value: v });
  return {
    timeCard: { inputType: item("auto"), timestampMode: item("auto"), unit: item("days"), sampleInterval: value(1),
      intervalUnit: item("days"), customLabel: value("units"), customSeconds: value(1) },
    preparationCard: { timeBasis: item("calendar"), duplicates: item("reject"), gaps: item("reject"),
      holidays: value(""), expectedIntervalMode: item("auto"), expectedInterval: value(1), expectedUnit: item("days"), maxInterpolationGap: value(3) },
    processingCard: { logTransform: value(false), detrendWindow: value(14), welchSegmentLength: value(64), welchOverlap: value(0.5) },
    spectrumCard: { minPeriod: value(2), maxPeriod: value(40) },
  };
}

describe("time model analysis", () => {
  test("missing input returns a blocking time-model issue", () => {
    const result = analyzeVisualData(undefined, settings() as unknown as VisualFormattingSettingsModel);

    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") {
      expect(result.message).toBe("Add Time or Index and one Values field.");
      expect(result.timeModel.error).toBe(result.message);
    }
  });

  test("valid data is ready immediately and setting changes reanalyze", () => {
    const positions = Array.from({ length: 128 }, (_, i) => i);
    const view = { categorical: {
      categories: [{ source: { roles: { timeOrIndex: true } }, values: positions }],
      values: [{ source: { displayName: "Signal" }, values: positions.map((i) => 2 + Math.sin(i / 3)) }],
    }, metadata: { columns: [] } } as unknown as powerbi.DataView;
    const model = settings();
    const analyze = () => analyzeVisualData(view, model as unknown as VisualFormattingSettingsModel);

    const initial = analyze();
    expect(initial.kind).toBe("ready");

    model.processingCard.welchSegmentLength.value = 32;
    const adjusted = analyze();
    expect(adjusted.kind).toBe("ready");
    if (adjusted.kind === "ready") expect(adjusted.spectrumDetails.segmentLength).toBe(32);

    model.preparationCard.gaps.value.value = "zero";
    expect(analyze().kind).toBe("ready");
  });
});
