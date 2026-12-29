import { buildSpectrumCsv, SpectrumCsvInput } from "../../src/spectrum/spectrumCsv";
import type { SpectrumBin } from "../../src/analysis/fourier";
import type { PreparationPolicy, SeriesDiagnostics } from "../../src/analysis/preparation";
import type { RemovedCycle } from "../../src/analysis/residualHistory";
import type { TimeModel } from "../../src/analysis/timeModel";

const bins: SpectrumBin[] = [
  { frequency: 0.25, period: 4, power: 10, isPeak: true, harmonicGroup: 0, harmonicOrder: 1 },
  { frequency: 0.5, period: 2, power: 4, isPeak: false, harmonicGroup: -1 },
];

const time: TimeModel = {
  label: 'days "approx"',
  interval: 1,
  secondsPerUnit: 86400,
  basis: "timestamp",
  clock: "calendar",
  count: 4,
  origin: "2024-01-01T00:00:00.000Z",
};

const diagnostics: SeriesDiagnostics[] = [{
  name: "Sales",
  received: 6,
  observed: 4,
  expected: 5,
  duplicateRows: 1,
  missing: 1,
  longestGap: 2,
  filled: 1,
  excluded: 0,
}];

const policy: PreparationPolicy = {
  duplicates: "mean",
  gaps: "interpolate",
  timeBasis: "calendar",
  holidays: '2024-01-01,"New Year"',
  expectedIntervalMode: "manual",
  expectedInterval: 2,
  expectedUnit: "days",
  maxInterpolationGap: 3,
};

const cycles: RemovedCycle[] = [
  { frequency: 0.25, detectedFrequency: 0.3, basis: "refined" },
  { frequency: 0.1, detectedFrequency: 0.1, basis: "calendar", calendarDays: 10 },
];

function input(overrides: Partial<SpectrumCsvInput> = {}): SpectrumCsvInput {
  return { bins, time, diagnostics, policy, ...overrides };
}

describe("spectrum CSV export", () => {
  it("returns null when there are no bins", () => {
    expect(buildSpectrumCsv(input({ bins: [] }))).toBeNull();
  });

  it("serializes bins and preparation metadata with CSV escaping", () => {
    const lines = buildSpectrumCsv(input())!.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("period,frequency,power,is_peak,harmonic_group,harmonic_order,time_unit,sample_interval,time_basis,time_clock,duplicate_policy,gap_policy,observed,expected,duplicate_rows,missing,filled,excluded,longest_gap,holidays,expected_interval_mode,expected_interval,expected_unit,max_interpolation_gap");
    expect(lines[1]).toBe('4,0.25,10,true,0,1,"days ""approx""",1,timestamp,calendar,mean,interpolate,4,5,1,1,1,0,2,"2024-01-01,""New Year""",manual,2,days,3');
    expect(lines[2]).toBe('2,0.5,4,false,-1,,"days ""approx""",1,timestamp,calendar,mean,interpolate,4,5,1,1,1,0,2,"2024-01-01,""New Year""",manual,2,days,3');
  });

  it("leaves missing optional context blank", () => {
    const lines = buildSpectrumCsv({ bins: [bins[0]] })!.split("\n");
    const expected = [
      "4", "0.25", "10", "true", "0", "1", '""',
      ...Array<string>(12).fill(""),
      '""', "", "", "", "",
    ].join(",");
    expect(lines[1]).toBe(expected);
  });

  it("appends residual provenance columns and values to every row", () => {
    const csv = buildSpectrumCsv(input({
      residual: {
        label: "Residual 2 · fitted 4 d",
        frequencies: [0.25, 0.5],
        basis: "log1p of nonnegative values",
        cycles,
        mode: "residual",
      },
    }))!;
    const lines = csv.split("\n");
    expect(lines[0]).toBe("period,frequency,power,is_peak,harmonic_group,harmonic_order,time_unit,sample_interval,time_basis,time_clock,duplicate_policy,gap_policy,observed,expected,duplicate_rows,missing,filled,excluded,longest_gap,holidays,expected_interval_mode,expected_interval,expected_unit,max_interpolation_gap,signal,fit_basis,removed_frequencies,time_origin,removed_cycle_fits");
    const suffix = '"residual: Residual 2 · fitted 4 d","log1p of nonnegative values","0.25;0.5","2024-01-01T00:00:00.000Z","refined · fitted f=0.25 · detected f=0.3; fixed 10 days · fitted f=0.1 · detected f=0.1"';
    expect(lines[1].endsWith(`,${suffix}`)).toBe(true);
    expect(lines[2].endsWith(`,${suffix}`)).toBe(true);
  });

  it("uses isolated-wave column names and label for isolated exports", () => {
    const lines = buildSpectrumCsv(input({
      residual: {
        label: "Isolated waves · 2 fitted cycles",
        frequencies: [0.25],
        basis: "log1p of nonnegative values",
        cycles: [cycles[0]],
        mode: "isolated",
      },
    }))!.split("\n");
    expect(lines[0]).toContain(",signal,fit_basis,kept_frequencies,time_origin,kept_cycle_fits");
    expect(lines[1]).toContain('"isolated: Isolated waves · 2 fitted cycles","log1p of nonnegative values","0.25","2024-01-01T00:00:00.000Z","refined · fitted f=0.25 · detected f=0.3"');
  });
});
