/*
 *  Power BI Visual Settings for Fobi (Fourier Spectrum)
 */

import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { MISSING_SAMPLE_LABELS, REPEATED_POSITION_LABELS } from "./analysis/preparation";
import { TIME_UNITS } from "./analysis/timeModel";

import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsSlice = formattingSettings.Slice;
import FormattingSettingsModel = formattingSettings.Model;

function dropdown(
  name: string,
  displayName: string,
  choices: [string, string][],
  description: string,
) {
  const items = choices.map(([value, displayName]) => ({ value, displayName }));
  return new formattingSettings.ItemDropdown({ name, displayName, description, items, value: items[0] });
}

function labelledOptions(labels: Record<string, string>): [string, string][] {
  return Object.entries(labels);
}

function persistedValue(raw: unknown): unknown {
  return raw !== null && typeof raw === "object" ? (raw as { value?: unknown }).value : raw;
}

function choiceValue(raw: unknown, fallback: string): string {
  const value = persistedValue(raw);
  return typeof value === "string" ? value : fallback;
}

class PreparationCardSettings extends FormattingSettingsCard {
  name = "preparation";
  displayName = "Data Preparation";
  description = "Validate repeated positions, missing samples, holidays, and expected timestamp intervals.";
  timeBasis = dropdown("timeBasis", "Time Basis", [
    ["calendar", "Calendar / elapsed time"], ["business", "Business days (Mon–Fri)"],
  ], "Calendar keeps every date. Business days counts Monday–Friday sessions and excludes listed holidays.");
  duplicates = dropdown("duplicates", "Repeated Positions", labelledOptions(REPEATED_POSITION_LABELS),
    "How values at repeated time positions are combined before analysis.");
  gaps = dropdown("gaps", "Missing Samples", labelledOptions(MISSING_SAMPLE_LABELS),
    "How missing samples in the regular time grid are handled.");
  holidays = new formattingSettings.TextInput({
    name: "holidays", displayName: "Excluded Holidays (YYYY-MM-DD, comma separated)",
    description: "Dates excluded when using Business days, formatted as YYYY-MM-DD and comma separated.",
    value: "", placeholder: "2025-01-01, 2025-12-25",
  });
  expectedIntervalMode = dropdown("expectedIntervalMode", "Timestamp Interval Mode", [
    ["auto", "Auto (infer from data)"], ["manual", "Manual"],
  ], "Auto infers the interval from delivered timestamps. Manual uses the interval and unit below.");
  expectedInterval = new formattingSettings.NumUpDown({
    name: "expectedInterval", displayName: "Manual Timestamp Interval",
    description: "Positive timestamp interval used when Timestamp Interval Mode is Manual.",
    value: 1,
    options: {
      minValue: { type: powerbi.visuals.ValidatorType.Min, value: Number.MIN_VALUE },
    },
  });
  expectedUnit = new formattingSettings.ItemDropdown({
    name: "expectedUnit", displayName: "Manual Timestamp Interval Unit",
    description: "Unit for the manual timestamp interval.",
    items: TIME_UNITS.filter((u) => u.value !== "samples").map((u) => ({ value: u.value, displayName: u.displayName })),
    value: { value: "days", displayName: "Days" },
  });
  maxInterpolationGap = new formattingSettings.NumUpDown({
    name: "maxInterpolationGap", displayName: "Maximum Missing Samples to Interpolate",
    description: "Longest run of consecutive missing samples that Linear interpolation will fill.",
    value: 3,
    options: {
      minValue: { type: powerbi.visuals.ValidatorType.Min, value: 1 },
    },
  });
  slices: Array<FormattingSettingsSlice> = [
    this.timeBasis, this.duplicates, this.gaps, this.maxInterpolationGap, this.holidays,
    this.expectedIntervalMode, this.expectedInterval, this.expectedUnit,
  ];

  onPreProcess(): void {
    this.holidays.visible = choiceValue(this.timeBasis.value, "calendar") === "business";
    this.maxInterpolationGap.visible = choiceValue(this.gaps.value, "reject") === "interpolate";
    const manual = choiceValue(this.expectedIntervalMode.value, "auto") === "manual";
    this.expectedInterval.visible = manual;
    this.expectedUnit.visible = manual;
  }
}

class TimeCardSettings extends FormattingSettingsCard {
  name = "time";
  displayName = "Time Model";
  description = "Choose how time or sample indexes are interpreted and displayed.";
  inputType = new formattingSettings.ItemDropdown({
    name: "inputType", displayName: "Time or Index Type",
    description: "Override whether the bound field contains timestamps or a numeric sample index.",
    items: [
      { value: "auto", displayName: "Auto-detect" },
      { value: "timestamp", displayName: "Timestamp" },
      { value: "index", displayName: "Sample index" },
    ],
    value: { value: "auto", displayName: "Auto-detect" },
  });
  timestampMode = new formattingSettings.ItemDropdown({
    name: "timestampMode", displayName: "Timestamp Interpretation",
    description: "Interpret timestamps as calendar dates or elapsed time.",
    items: [
      { value: "auto", displayName: "Auto (calendar for midnight dates)" },
      { value: "calendar", displayName: "Calendar dates" },
      { value: "elapsed", displayName: "Elapsed time" },
    ],
    value: { value: "auto", displayName: "Auto (calendar for midnight dates)" },
  });
  unit = new formattingSettings.ItemDropdown({
    name: "unit", displayName: "Display Unit",
    description: "Unit used to label and display time positions.",
    items: TIME_UNITS.map((u) => ({ value: u.value, displayName: u.displayName })),
    value: { value: "days", displayName: "Days" },
  });
  sampleInterval = new formattingSettings.NumUpDown({
    name: "sampleInterval", displayName: "Interval per Index Step",
    description: "Positive interval represented by each sample index step.",
    value: 1,
    options: {
      minValue: { type: powerbi.visuals.ValidatorType.Min, value: Number.MIN_VALUE },
    },
  });
  intervalUnit = new formattingSettings.ItemDropdown({
    name: "intervalUnit", displayName: "Index Interval Unit",
    description: "Unit for the interval per index step.",
    items: TIME_UNITS.filter((u) => u.value !== "samples").map((u) => ({ value: u.value, displayName: u.displayName })),
    value: { value: "days", displayName: "Days" },
  });
  customLabel = new formattingSettings.TextInput({
    name: "customLabel", displayName: "Custom Unit Label",
    description: "Label shown for Custom display and interval units.",
    value: "units", placeholder: "e.g. ticks",
  });
  customSeconds = new formattingSettings.NumUpDown({
    name: "customSeconds", displayName: "Seconds per Custom Unit (0 = Unspecified)",
    description: "Seconds represented by one custom unit; 0 leaves the conversion unspecified.",
    value: 1,
    options: {
      minValue: { type: powerbi.visuals.ValidatorType.Min, value: 0 },
    },
  });
  slices: Array<FormattingSettingsSlice> = [
    this.inputType, this.timestampMode, this.unit, this.sampleInterval, this.intervalUnit,
    this.customLabel, this.customSeconds,
  ];

  private preparation?: PreparationCardSettings;

  constructor(preparation?: PreparationCardSettings) {
    super();
    this.preparation = preparation;
  }

  onPreProcess(): void {
    const index = choiceValue(this.inputType.value, "auto") === "index";
    this.sampleInterval.visible = index;
    this.intervalUnit.visible = index;
    const preparation = this.preparation;
    const manualCustom = preparation !== undefined
      && choiceValue(preparation.expectedIntervalMode.value, "auto") === "manual"
      && choiceValue(preparation.expectedUnit.value, "days") === "custom";
    const custom = choiceValue(this.unit.value, "days") === "custom"
      || choiceValue(this.intervalUnit.value, "days") === "custom"
      || manualCustom;
    this.customLabel.visible = custom;
    this.customSeconds.visible = custom;
  }
}

/**
 * Signal processing and Welch calculation card.
 */
class ProcessingCardSettings extends FormattingSettingsCard {
  name: string = "processing";
  displayName: string = "Calculations";
  description = "Signal preparation, detrending, and Welch spectrum window settings.";

  logTransform = new formattingSettings.ToggleSwitch({
    name: "logTransform",
    displayName: "Compress large values (log1p)",
    description: "Apply ln(1 + max(0, x)) to compress large positive values and clip negatives to zero.",
    value: true,
  });

  detrendMode = new formattingSettings.ItemDropdown({
    name: "detrendMode", displayName: "Detrending",
    description: "Linear removes a least-squares trend; Rolling mean removes a local average; None keeps the overall trend.",
    items: [
      { value: "linear", displayName: "Linear trend" },
      { value: "none", displayName: "None" },
      { value: "rolling", displayName: "Rolling mean" },
    ],
    value: { value: "linear", displayName: "Linear trend" },
  });

  detrendWindow = new formattingSettings.NumUpDown({
    name: "detrendWindow",
    displayName: "Detrend Rolling Window (samples)",
    description: "Number of samples in the centered rolling mean when Detrending is Rolling mean.",
    value: 14,
    options: {
      minValue: {
        type: powerbi.visuals.ValidatorType.Min,
        value: 3,
      },
      maxValue: {
        type: powerbi.visuals.ValidatorType.Max,
        value: 730,
      },
    },
  });

  welchSegmentLengthAuto = new formattingSettings.ToggleSwitch({
    name: "welchSegmentLengthAuto",
    displayName: "Automatic Welch Segment Length",
    description: "Choose a window targeting about ten complete Welch segments for the current data.",
    value: false,
  });

  welchSegmentLength = new formattingSettings.NumUpDown({
    name: "welchSegmentLength",
    displayName: "Welch Segment Length",
    description: "Manual FFT window length in samples (32–512). Other values round to the nearest power of two.",
    value: 128,
    options: {
      minValue: {
        type: powerbi.visuals.ValidatorType.Min,
        value: 32,
      },
      maxValue: {
        type: powerbi.visuals.ValidatorType.Max,
        value: 512,
      },
    },
  });

  welchOverlap = new formattingSettings.NumUpDown({
    name: "welchOverlap",
    displayName: "Welch Overlap (0–0.9)",
    description: "Fraction of overlap between adjacent Welch windows, from 0 to 0.9.",
    value: 0.5,
    options: {
      minValue: {
        type: powerbi.visuals.ValidatorType.Min,
        value: 0,
      },
      maxValue: {
        type: powerbi.visuals.ValidatorType.Max,
        value: 0.9,
      },
    },
  });

  slices: Array<FormattingSettingsSlice> = [
    this.logTransform,
    this.detrendMode,
    this.detrendWindow,
    this.welchSegmentLengthAuto,
    this.welchSegmentLength,
    this.welchOverlap,
  ];

  onPreProcess(): void {
    this.detrendWindow.visible = choiceValue(this.detrendMode.value, "linear") === "rolling";
    this.welchSegmentLength.visible = this.welchSegmentLengthAuto.value !== true;
  }
}

/**
 * Spectrum display and calculation-limit card.
 */
class SpectrumCardSettings extends FormattingSettingsCard {
  name: string = "spectrum";
  displayName: string = "Display";
  description = "Display scaling, axes, navigation, and cycle search limits.";

  normalizePower = new formattingSettings.ToggleSwitch({
    name: "normalizePower",
    displayName: "Normalize Power (0–100%)",
    description: "Show each series relative to its highest peak.",
    value: false,
  });

  maxPower = new formattingSettings.NumUpDown({
    name: "maxPower",
    displayName: "Max Vertical Axis (0 = Auto)",
    description: "Fixed vertical power axis maximum; 0 chooses the maximum automatically.",
    value: 0,
    options: {
      minValue: { type: powerbi.visuals.ValidatorType.Min, value: 0 },
      maxValue: { type: powerbi.visuals.ValidatorType.Max, value: Number.MAX_SAFE_INTEGER },
    },
  });

  powerScale = dropdown("powerScale", "Power Scale", [
    ["sqrt", "Square root"], ["linear", "Linear"], ["log", "Logarithmic (dB)"],
  ], "Transform used for the power axis: square root, linear, or logarithmic (dB).");
  focusDominant = new formattingSettings.ToggleSwitch({
    name: "focusDominant",
    displayName: "Initially Zoom to Dominant Family",
    description: "Initially zoom the spectrum to the dominant harmonic family.",
    value: true,
  });

  zoomSlider = new formattingSettings.ToggleSwitch({
    name: "zoomSlider",
    displayName: "Show Zoom Slider",
    description: "Show the spectrum zoom range slider.",
    value: true,
  });

  logXAxis = new formattingSettings.ToggleSwitch({
    name: "logXAxis",
    displayName: "Logarithmic Period Scale",
    description: "Space periods logarithmically so equal period ratios have equal distance.",
    value: false,
  });

  minPeriod = new formattingSettings.NumUpDown({
    name: "minPeriod",
    displayName: "Min Samples per Cycle",
    description: "Shortest candidate cycle in samples per cycle.",
    value: 2,
    options: {
      minValue: {
        type: powerbi.visuals.ValidatorType.Min,
        value: 1,
      },
      maxValue: {
        type: powerbi.visuals.ValidatorType.Max,
        value: 30,
      },
    },
  });

  maxPeriod = new formattingSettings.NumUpDown({
    name: "maxPeriod",
    displayName: "Max Samples per Cycle",
    description: "Longest candidate cycle in samples per cycle.",
    value: 90,
    options: {
      minValue: {
        type: powerbi.visuals.ValidatorType.Min,
        value: 2,
      },
      maxValue: {
        type: powerbi.visuals.ValidatorType.Max,
        value: 730,
      },
    },
  });

  colorHarmonics = new formattingSettings.ToggleSwitch({
    name: "colorHarmonics",
    displayName: "Color Harmonics Together",
    description: "Assign related harmonic peaks the same color.",
    value: true,
  });

  calendarSuggestions = new formattingSettings.ToggleSwitch({
    name: "calendarSuggestions",
    displayName: "Suggest fixed-day calendar fits",
    description: "Suggest fixed-day calendar periods for fits in the Waveforms workspace.",
    value: true,
  });

  slices: Array<FormattingSettingsSlice> = [
    this.normalizePower,
    this.powerScale,
    this.logXAxis,
    this.maxPower,
    this.colorHarmonics,
    this.focusDominant,
    this.zoomSlider,
    this.minPeriod,
    this.maxPeriod,
    this.calendarSuggestions,
  ];

  onPreProcess(): void {
    this.maxPower.visible = this.normalizePower.value !== true;
  }
}

/**
 * Peak markers card.
 */
class MarkersCardSettings extends FormattingSettingsCard {
  name: string = "markers";
  displayName: string = "Peak Markers";
  description = "Peak marker visibility and placement.";

  show = new formattingSettings.ToggleSwitch({
    name: "show",
    displayName: "Show Peak Markers",
    description: "Draw markers above peak bars.",
    value: true,
  });

  lift = new formattingSettings.NumUpDown({
    name: "lift",
    displayName: "Lift Above Bars (px)",
    description: "Distance in pixels between a peak bar and its marker label.",
    value: 4,
    options: {
      minValue: { type: powerbi.visuals.ValidatorType.Min, value: 0 },
      maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 24 },
    },
  });

  size = new formattingSettings.NumUpDown({
    name: "size",
    displayName: "Marker Size (px)",
    description: "Peak marker font size in pixels.",
    value: 9,
    options: {
      minValue: { type: powerbi.visuals.ValidatorType.Min, value: 4 },
      maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 16 },
    },
  });

  slices: Array<FormattingSettingsSlice> = [
    this.show,
    this.lift,
    this.size,
  ];
}

export type FormattingPropertyValue = string | number | boolean;

export interface FormattingDefaultsEntry {
  objectName: string;
  selector: null;
  properties: Record<string, FormattingPropertyValue>;
}

/** Spectrum properties edited and reset by the in-visual Display panel. */
export const DISPLAY_SPECTRUM_PROPERTIES: readonly string[] = [
  "normalizePower", "maxPower", "powerScale", "focusDominant",
  "zoomSlider", "logXAxis", "colorHarmonics",
];

/** Spectrum properties edited and reset by the in-visual Calculations panel. */
export const CALCULATIONS_SPECTRUM_PROPERTIES: readonly string[] = [
  "minPeriod", "maxPeriod", "calendarSuggestions",
];

/**
 * Read persistable values for one card from a settings model (usually a fresh defaults
 * instance). Dropdown slices persist their saved value, not the display item object.
 */
export function formattingCardDefaults(
  card: FormattingSettingsCard,
  properties?: readonly string[],
): FormattingDefaultsEntry {
  const wanted = properties ? new Set(properties) : null;
  const values: Record<string, FormattingPropertyValue> = {};
  for (const slice of card.slices ?? []) {
    if (wanted && !wanted.has(slice.name)) continue;
    const value = persistedValue((slice as { value?: unknown }).value);
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      values[slice.name] = value;
    }
  }
  return { objectName: card.name, selector: null, properties: values };
}

/**
 * Visual settings model.
 *
 * The Power BI format pane is a complete mirror of every persisted property, while the
 * in-visual Time model, Calculations, and Display panels provide richer workflow UI over the
 * same values. Object and property names are a compatibility contract for saved reports;
 * only display names, descriptions, ordering, validators, and conditional visibility may
 * change without a migration path.
 */
export class VisualFormattingSettingsModel extends FormattingSettingsModel {
  preparationCard = new PreparationCardSettings();
  timeCard = new TimeCardSettings(this.preparationCard);
  processingCard = new ProcessingCardSettings();
  spectrumCard = new SpectrumCardSettings();
  markersCard = new MarkersCardSettings();

  cards = [this.timeCard, this.preparationCard, this.processingCard, this.spectrumCard, this.markersCard];
}
