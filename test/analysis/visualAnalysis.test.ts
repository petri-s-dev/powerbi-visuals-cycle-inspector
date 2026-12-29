import { describe, expect, test } from "@jest/globals";
import type powerbi from "powerbi-visuals-api";
import type { VisualFormattingSettingsModel } from "../../src/settings";
import { analyzeVisualData } from "../../src/analysis/visualAnalysis";

/** Exercise confirmation with the same property values delivered by the format pane. */
function settings() {
  const item = (value: string) => ({ value: { value } });
  const value = <T>(v: T) => ({ value: v });
  return {
    timeCard: { timestampMode: item("auto"), unit: item("days"), sampleInterval: value(1),
      intervalUnit: item("days"), customLabel: value("units"), customSeconds: value(1) },
    preparationCard: { timeBasis: item("calendar"), duplicates: item("reject"), gaps: item("reject"),
      holidays: value(""), expectedInterval: value(0), expectedUnit: item("days"), maxInterpolationGap: value(3) },
    processingCard: { logTransform: value(false), detrendWindow: value(14), welchSegmentLength: value(64), welchOverlap: value(0.5) },
    spectrumCard: { minPeriod: value(2), maxPeriod: value(40) },
  };
}

describe("analysis confirmation", () => {
  test("missing input asks the user to connect the required fields", () => {
    const result = analyzeVisualData(undefined, settings() as unknown as VisualFormattingSettingsModel, "");

    expect(result.kind).toBe("blocked");
    if (result.kind === "blocked") {
      expect(result.setup.stage).toBe("connect");
      expect(result.message).toBe("Add Timestamp or Sample Index and at least one Value.");
    }
  });

  test("processing changes retain grid confirmation while preparation changes require review", () => {
    const positions = Array.from({ length: 128 }, (_, i) => i);
    const view = { categorical: {
      categories: [{ source: { roles: { sampleIndex: true } }, values: positions }],
      values: [{ source: { displayName: "Signal" }, values: positions.map((i) => 2 + Math.sin(i / 3)) }],
    }, metadata: { objects: { setup: { confirmation: "" } } } } as unknown as powerbi.DataView;
    const model = settings();
    const analyze = () => analyzeVisualData(view, model as unknown as VisualFormattingSettingsModel, "");
    const initial = analyze();
    expect(initial.setup.stage).toBe("confirm");
    (view.metadata.objects!.setup as powerbi.DataViewObject).confirmation = initial.setup.key;
    expect(analyze().kind).toBe("ready");
    model.processingCard.welchSegmentLength.value = 32;
    const adjusted = analyze();
    expect(adjusted.kind).toBe("ready");
    if (adjusted.kind === "ready") expect(adjusted.spectrumDetails.segmentLength).toBe(32);
    model.preparationCard.gaps.value.value = "zero";
    expect(analyze().setup.stage).toBe("confirm");
  });
});
