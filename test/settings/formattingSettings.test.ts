import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "@jest/globals";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import {
  CALCULATIONS_SPECTRUM_PROPERTIES,
  DISPLAY_SPECTRUM_PROPERTIES,
  VisualFormattingSettingsModel,
  formattingCardDefaults,
} from "../../src/settings";

interface CapabilityEnumEntry {
  value: string;
  displayName: string;
}

interface CapabilityType {
  bool?: boolean;
  numeric?: boolean;
  text?: boolean;
  enumeration?: CapabilityEnumEntry[];
}

interface CapabilityProperty {
  displayName: string;
  description?: string;
  type: CapabilityType;
}

interface CapabilityObject {
  displayName: string;
  description?: string;
  properties: Record<string, CapabilityProperty>;
}

interface CapabilityFile {
  objects: Record<string, CapabilityObject>;
}

interface ModelSlice {
  name: string;
  displayName?: string;
  description?: string;
  type?: string;
  visible?: boolean;
  items?: Array<{ value: unknown; displayName: string }>;
  value?: unknown;
}

interface ModelCard {
  name: string;
  displayName?: string;
  description?: string;
  slices?: ModelSlice[];
  onPreProcess?: () => void;
}

const capabilities = JSON.parse(
  readFileSync(resolve(__dirname, "../../capabilities.json"), "utf8"),
) as CapabilityFile;

function expectedComponent(type: CapabilityType): string {
  if (type.bool) return "ToggleSwitch";
  if (type.numeric) return "NumUpDown";
  if (type.text) return "TextInput";
  if (type.enumeration) return "Dropdown";
  throw new Error("Unknown capabilities property type");
}

describe("formatting pane schema sync", () => {
  test("settings model matches capabilities objects, labels, types and choices", () => {
    const model = new VisualFormattingSettingsModel();
    const cards = new Map(model.cards.map((card) => [
      card.name,
      card as unknown as ModelCard,
    ]));

    expect([...cards.keys()].sort()).toEqual(Object.keys(capabilities.objects).sort());

    for (const [objectName, objectDef] of Object.entries(capabilities.objects)) {
      const card = cards.get(objectName);
      expect(card).toBeDefined();
      expect(card!.displayName).toBe(objectDef.displayName);
      expect(card!.description).toBe(objectDef.description);
      expect(card!.description).toBeTruthy();

      const slices = card!.slices ?? [];
      expect(slices.map((slice) => slice.name).sort()).toEqual(Object.keys(objectDef.properties).sort());

      for (const slice of slices) {
        const property = objectDef.properties[slice.name];
        expect(slice.displayName).toBe(property.displayName);
        expect(slice.description).toBe(property.description);
        expect(slice.description).toBeTruthy();
        expect(slice.type).toBe(expectedComponent(property.type));
        if (property.type.enumeration) {
          expect((slice.items ?? []).map((item) => [String(item.value), item.displayName]))
            .toEqual(property.type.enumeration.map((entry) => [entry.value, entry.displayName]));
        }
      }
    }
  });

  test("saved object and property layout stays stable", () => {
    const layout: Record<string, string[]> = {};
    for (const [objectName, objectDef] of Object.entries(capabilities.objects)) {
      layout[objectName] = Object.keys(objectDef.properties).sort();
    }
    expect(layout).toEqual({
      preparation: [
        "duplicates", "expectedInterval", "expectedIntervalMode", "expectedUnit",
        "gaps", "holidays", "maxInterpolationGap", "timeBasis",
      ],
      time: [
        "customLabel", "customSeconds", "inputType", "intervalUnit",
        "sampleInterval", "timestampMode", "unit",
      ],
      processing: [
        "detrendMode", "detrendWindow", "logTransform",
        "welchOverlap", "welchSegmentLength", "welchSegmentLengthAuto",
      ],
      spectrum: [
        "calendarSuggestions", "colorHarmonics", "focusDominant", "logXAxis", "maxPeriod",
        "maxPower", "minPeriod", "normalizePower", "powerScale", "zoomSlider",
      ],
      markers: ["lift", "show", "size"],
    });
  });
});

describe("formatting conditional visibility", () => {
  function setChoice(slice: { value: unknown }, value: string): void {
    slice.value = { value, displayName: value };
  }

  test("mode-dependent slices start hidden under default values", () => {
    const model = new VisualFormattingSettingsModel();
    const { preparationCard, timeCard, processingCard, spectrumCard } = model;
    preparationCard.onPreProcess?.();
    timeCard.onPreProcess?.();
    processingCard.onPreProcess?.();
    spectrumCard.onPreProcess?.();

    expect(processingCard.detrendWindow.visible).toBe(false);
    expect(processingCard.welchSegmentLength.visible).toBe(true);
    expect(preparationCard.holidays.visible).toBe(false);
    expect(preparationCard.maxInterpolationGap.visible).toBe(false);
    expect(preparationCard.expectedInterval.visible).toBe(false);
    expect(preparationCard.expectedUnit.visible).toBe(false);
    expect(timeCard.sampleInterval.visible).toBe(false);
    expect(timeCard.intervalUnit.visible).toBe(false);
    expect(timeCard.customLabel.visible).toBe(false);
    expect(timeCard.customSeconds.visible).toBe(false);
    expect(spectrumCard.maxPower.visible).toBe(true);
  });

  test("built host model applies visibility and carries card and slice descriptions", () => {
    interface BuiltSlice {
      uid: string;
      description?: string;
    }
    interface BuiltCard {
      uid: string;
      displayName: string;
      description?: string;
      groups: Array<{ slices: BuiltSlice[] }>;
    }

    const built = new FormattingSettingsService().buildFormattingModel(new VisualFormattingSettingsModel()) as unknown as {
      cards: BuiltCard[];
    };
    const calculations = built.cards.find((card) => card.uid === "processing-card")!;
    const display = built.cards.find((card) => card.uid === "spectrum-card")!;
    const calculationSlices = calculations.groups[0].slices;

    expect(calculations.displayName).toBe("Calculations");
    expect(calculations.description).toBe("Signal preparation, detrending, and Welch spectrum window settings.");
    expect(calculationSlices.map((slice) => slice.uid)).not.toContain("processing-detrendWindow");
    expect(calculationSlices.map((slice) => slice.uid)).toContain("processing-welchSegmentLength");
    expect(calculationSlices.find((slice) => slice.uid === "processing-logTransform")?.description)
      .toBe("Apply ln(1 + max(0, x)) to compress large positive values and clip negatives to zero.");
    expect(display.displayName).toBe("Display");
    expect(display.groups[0].slices.map((slice) => slice.uid)).toContain("spectrum-maxPower");
  });

  test("sibling values control dependent slice visibility", () => {
    const model = new VisualFormattingSettingsModel();
    const { preparationCard, timeCard, processingCard, spectrumCard } = model;
    setChoice(processingCard.detrendMode, "rolling");
    processingCard.welchSegmentLengthAuto.value = true;
    setChoice(preparationCard.timeBasis, "business");
    setChoice(preparationCard.gaps, "interpolate");
    setChoice(preparationCard.expectedIntervalMode, "manual");
    setChoice(preparationCard.expectedUnit, "custom");
    setChoice(timeCard.inputType, "index");
    spectrumCard.normalizePower.value = true;

    preparationCard.onPreProcess?.();
    timeCard.onPreProcess?.();
    processingCard.onPreProcess?.();
    spectrumCard.onPreProcess?.();

    expect(processingCard.detrendWindow.visible).toBe(true);
    expect(processingCard.welchSegmentLength.visible).toBe(false);
    expect(preparationCard.holidays.visible).toBe(true);
    expect(preparationCard.maxInterpolationGap.visible).toBe(true);
    expect(preparationCard.expectedInterval.visible).toBe(true);
    expect(preparationCard.expectedUnit.visible).toBe(true);
    expect(timeCard.sampleInterval.visible).toBe(true);
    expect(timeCard.intervalUnit.visible).toBe(true);
    expect(timeCard.customLabel.visible).toBe(true);
    expect(timeCard.customSeconds.visible).toBe(true);
    expect(spectrumCard.maxPower.visible).toBe(false);
  });
});

describe("formatting reset defaults", () => {
  test("calculations reset derives from a fresh model and only covers calculation properties", () => {
    const defaults = new VisualFormattingSettingsModel();
    expect(formattingCardDefaults(defaults.processingCard)).toEqual({
      objectName: "processing",
      selector: null,
      properties: {
        logTransform: true,
        detrendMode: "linear",
        detrendWindow: 14,
        welchSegmentLengthAuto: false,
        welchSegmentLength: 128,
        welchOverlap: 0.5,
      },
    });
    expect(formattingCardDefaults(defaults.spectrumCard, CALCULATIONS_SPECTRUM_PROPERTIES)).toEqual({
      objectName: "spectrum",
      selector: null,
      properties: { minPeriod: 2, maxPeriod: 90, calendarSuggestions: true },
    });
  });

  test("display reset derives from a fresh model and only covers display properties", () => {
    const defaults = new VisualFormattingSettingsModel();
    expect(formattingCardDefaults(defaults.spectrumCard, DISPLAY_SPECTRUM_PROPERTIES)).toEqual({
      objectName: "spectrum",
      selector: null,
      properties: {
        normalizePower: false,
        maxPower: 0,
        powerScale: "sqrt",
        focusDominant: true,
        zoomSlider: true,
        logXAxis: false,
        colorHarmonics: true,
      },
    });
  });

  test("display and calculation reset selections cover the spectrum card once", () => {
    const defaults = new VisualFormattingSettingsModel();
    const display = Object.keys(formattingCardDefaults(defaults.spectrumCard, DISPLAY_SPECTRUM_PROPERTIES).properties);
    const calculations = Object.keys(formattingCardDefaults(defaults.spectrumCard, CALCULATIONS_SPECTRUM_PROPERTIES).properties);
    const all = (defaults.spectrumCard.slices ?? []).map((slice) => slice.name);

    expect(display.length).toBe(DISPLAY_SPECTRUM_PROPERTIES.length);
    expect(calculations.length).toBe(CALCULATIONS_SPECTRUM_PROPERTIES.length);
    expect([...display, ...calculations].sort()).toEqual([...all].sort());
    expect(display.filter((name) => calculations.includes(name))).toEqual([]);
  });
});
