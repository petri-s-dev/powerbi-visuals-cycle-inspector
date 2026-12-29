# Cycle Inspector for Power BI

Explore repeating patterns, seasonal cycles, and trends in your time-series data—no signal processing background required.

![Spectrum View showing 7-day cycle detection](docs/images/spectrum-view.png)

## Why use this visual?

Standard line charts show raw fluctuations over time, which can make underlying patterns hard to spot. Whether you are exploring daily retail sales, website traffic, or sensor readings, this visual helps separate recurring rhythms (like weekly spikes or multi-day cycles) from background noise so you can spot clues in your historical data.

## Key Features

- **Cycle Detection:** Highlights dominant repeating periods in your data (such as a 7-day weekly cycle and its 3.5-day harmonic) using Power Spectral Density (PSD).
- **Overtones & Families:** Groups related frequencies together to help distinguish recurring patterns from noise.
- **Waveform Reconstruction:** Switch views to compare your historical data against a fitted curve—complete with fit metrics ($R^2$, RMSE, and variance explained).
- **Residual Analysis:** Subtract selected cycles to inspect leftover fluctuations and anomalies that stand out from the usual pattern.
- **Interactive Zoom & Pan:** Easily scrub through date ranges (`30d`, `90d`, `1y`, `All`) or zoom into specific cycle periods.
- **One-Click Export:** Export your spectrum or waveform results directly from the visual toolbar.

![Waveforms View comparing actual data vs fitted cycle curve](docs/images/waveforms-view.png)

## Getting Started

### 1. Installation

1. Download the latest `.pbiviz` file from the [Releases](../../releases) page.
2. In Power BI Desktop, click the **...** (More visuals) icon in the **Visualizations** pane and select **Import a visual from a file**.
3. Select the downloaded `.pbiviz` file.

### 2. Adding Your Data

Drag your fields into the visual's data buckets:

- **Date / Time:** A continuous date or timestamp column (e.g., daily dates).
- **Values:** The numeric metric you want to analyze (e.g., Revenue, Active Users, Sensor Output).

## Local Development

If you want to customize or build the visual from source:

```bash
# Install dependencies
npm install

# Start the local dev server (connects to Power BI Service)
pbiviz start

# Package into a .pbiviz file
pbiviz package
```

## Privacy & Support

- **Data Privacy:** This visual runs 100% locally inside your Power BI session. No data is ever sent to external servers.
- **Issues & Questions:** Found a bug or have a feature request? Please open an issue in this repository.
