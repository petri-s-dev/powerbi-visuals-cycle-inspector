/*
 *  Power BI Visual Settings for Fobi (Fourier Spectrum)
 */

import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { TIME_UNITS } from "./analysis/timeModel";

import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsSlice = formattingSettings.Slice;
import FormattingSettingsModel = formattingSettings.Model;

function dropdown(name: string, displayName: string, choices: [string, string][]) {
  const items = choices.map(([value, displayName]) => ({ value, displayName }));
  return new formattingSettings.ItemDropdown({ name, displayName, items, value: items[0] });
}

class PreparationCardSettings extends FormattingSettingsCard {
  name = "preparation";
  displayName = "Data Preparation";
  timeBasis = dropdown("timeBasis", "Time Basis", [
    ["calendar", "Calendar / elapsed time"], ["business", "Business days (Mon–Fri)"],
  ]);
  duplicates = dropdown("duplicates", "Repeated Positions", [
    ["reject", "Report and stop"], ["sum", "Sum"], ["mean", "Mean"], ["min", "Minimum"], ["max", "Maximum"],
  ]);
  gaps = dropdown("gaps", "Missing Samples", [
    ["reject", "Report and stop"], ["zero", "Fill with zero"],
    ["interpolate", "Linear interpolation"], ["exclude", "Exclude incomplete segments"],
  ]);
  holidays = new formattingSettings.TextInput({
    name: "holidays", displayName: "Excluded Holidays (YYYY-MM-DD, comma separated)",
    value: "", placeholder: "2025-01-01, 2025-12-25",
  });
  expectedIntervalMode = dropdown("expectedIntervalMode", "Timestamp Interval Mode", [
    ["auto", "Auto (infer from data)"], ["manual", "Manual"],
  ]);
  expectedInterval = new formattingSettings.NumUpDown({
    name: "expectedInterval", displayName: "Manual Timestamp Interval", value: 1,
  });
  expectedUnit = new formattingSettings.ItemDropdown({
    name: "expectedUnit", displayName: "Manual Timestamp Interval Unit",
    items: TIME_UNITS.filter((u) => u.value !== "samples").map((u) => ({ value: u.value, displayName: u.displayName })),
    value: { value: "days", displayName: "Days" },
  });
  maxInterpolationGap = new formattingSettings.NumUpDown({
    name: "maxInterpolationGap", displayName: "Maximum Interpolation Gap (samples)", value: 3,
  });
  slices: Array<FormattingSettingsSlice> = [
    this.timeBasis, this.duplicates, this.gaps, this.holidays, this.expectedIntervalMode, this.expectedInterval, this.expectedUnit, this.maxInterpolationGap,
  ];
}

class TimeCardSettings extends FormattingSettingsCard {
  name = "time";
  displayName = "Time Model";
  inputType = new formattingSettings.ItemDropdown({
    name: "inputType", displayName: "Time or Index Type",
    items: [
      { value: "auto", displayName: "Auto-detect" },
      { value: "timestamp", displayName: "Timestamp" },
      { value: "index", displayName: "Sample index" },
    ],
    value: { value: "auto", displayName: "Auto-detect" },
  });
  timestampMode = new formattingSettings.ItemDropdown({
    name: "timestampMode", displayName: "Timestamp Interpretation",
    items: [
      { value: "auto", displayName: "Auto (calendar for midnight dates)" },
      { value: "calendar", displayName: "Calendar dates" },
      { value: "elapsed", displayName: "Elapsed time" },
    ],
    value: { value: "auto", displayName: "Auto (calendar for midnight dates)" },
  });
  unit = new formattingSettings.ItemDropdown({
    name: "unit", displayName: "Display Unit",
    items: TIME_UNITS.map((u) => ({ value: u.value, displayName: u.displayName })),
    value: { value: "days", displayName: "Days" },
  });
  sampleInterval = new formattingSettings.NumUpDown({
    name: "sampleInterval", displayName: "Interval per Index Step", value: 1,
  });
  intervalUnit = new formattingSettings.ItemDropdown({
    name: "intervalUnit", displayName: "Index Interval Unit",
    items: TIME_UNITS.filter((u) => u.value !== "samples").map((u) => ({ value: u.value, displayName: u.displayName })),
    value: { value: "days", displayName: "Days" },
  });
  customLabel = new formattingSettings.TextInput({
    name: "customLabel", displayName: "Custom Unit Label", value: "units", placeholder: "e.g. ticks",
  });
  customSeconds = new formattingSettings.NumUpDown({
    name: "customSeconds", displayName: "Seconds per Custom Unit (0 = Unspecified)", value: 1,
  });
  slices: Array<FormattingSettingsSlice> = [
    this.inputType, this.timestampMode, this.unit, this.sampleInterval, this.intervalUnit, this.customLabel, this.customSeconds,
  ];
}

/**
 * Signal Processing card
 */
class ProcessingCardSettings extends FormattingSettingsCard {
  name: string = "processing";
  displayName: string = "Signal Processing";

  logTransform = new formattingSettings.ToggleSwitch({
    name: "logTransform",
    displayName: "Compress large values (log1p)",
    value: true,
  });

  detrendMode = new formattingSettings.ItemDropdown({
    name: "detrendMode", displayName: "Detrending",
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
    value: false,
  });

  welchSegmentLength = new formattingSettings.NumUpDown({
    name: "welchSegmentLength",
    displayName: "Welch Segment Length",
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
}

/**
 * Spectrum Display card
 */
class SpectrumCardSettings extends FormattingSettingsCard {
  name: string = "spectrum";
  displayName: string = "Spectrum Display";

  normalizePower = new formattingSettings.ToggleSwitch({
    name: "normalizePower",
    displayName: "Normalize Power (0–100%)",
    value: false,
  });

  maxPower = new formattingSettings.NumUpDown({
    name: "maxPower",
    displayName: "Max Vertical Axis (0 = Auto)",
    value: 0,
  });

  powerScale = dropdown("powerScale", "Power Scale", [
    ["sqrt", "Square root"], ["linear", "Linear"], ["log", "Logarithmic (dB)"],
  ]);
  focusDominant = new formattingSettings.ToggleSwitch({
    name: "focusDominant", displayName: "Initially Zoom to Dominant Family", value: true,
  });

  zoomSlider = new formattingSettings.ToggleSwitch({
    name: "zoomSlider", displayName: "Show Zoom Slider", value: true,
  });

  logXAxis = new formattingSettings.ToggleSwitch({
    name: "logXAxis",
    displayName: "Logarithmic Period Scale",
    value: false,
  });

  minPeriod = new formattingSettings.NumUpDown({
    name: "minPeriod",
    displayName: "Min Samples per Cycle",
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
    value: true,
  });

  calendarSuggestions = new formattingSettings.ToggleSwitch({
    name: "calendarSuggestions", displayName: "Suggest fixed-day calendar fits", value: true,
  });

  slices: Array<FormattingSettingsSlice> = [
    this.logXAxis,
    this.powerScale,
    this.focusDominant,
    this.zoomSlider,
    this.minPeriod,
    this.maxPeriod,
    this.colorHarmonics,
    this.calendarSuggestions,
    this.normalizePower,
    this.maxPower,
  ];
}

/**
 * Peak Markers card
 */
class MarkersCardSettings extends FormattingSettingsCard {
  name: string = "markers";
  displayName: string = "Peak Markers";

  show = new formattingSettings.ToggleSwitch({
    name: "show",
    displayName: "Show Peak Markers",
    value: true,
  });

  lift = new formattingSettings.NumUpDown({
    name: "lift",
    displayName: "Lift Above Bars (px)",
    value: 4,
    options: {
      minValue: { type: powerbi.visuals.ValidatorType.Min, value: 0 },
      maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 24 },
    },
  });

  size = new formattingSettings.NumUpDown({
    name: "size",
    displayName: "Marker Size (px)",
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

/**
 * Visual settings model
 */
export class VisualFormattingSettingsModel extends FormattingSettingsModel {
  preparationCard = new PreparationCardSettings();
  timeCard = new TimeCardSettings();
  processingCard = new ProcessingCardSettings();
  spectrumCard = new SpectrumCardSettings();
  markersCard = new MarkersCardSettings();

  cards = [this.timeCard, this.preparationCard, this.processingCard, this.spectrumCard, this.markersCard];
}
