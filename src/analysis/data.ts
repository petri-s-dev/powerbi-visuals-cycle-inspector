import powerbi from "powerbi-visuals-api";
import { PreparedSeries, TimeModel } from "./timeModel";

export type TimeData =
  | { ok: false; message: string }
  | { ok: true; basis: TimeModel["basis"]; clock: TimeModel["clock"]; series: PreparedSeries[] };

export type TimestampMode = "auto" | "calendar" | "elapsed";

/** Calendar dates use day ordinals so local daylight-saving changes do not
 * create false gaps. Elapsed timestamps retain their original instants.
 */
export function extractTimeData(
  view: powerbi.DataView | undefined,
  mode: TimestampMode = "auto",
): TimeData {
  const categorical = view?.categorical;
  if (view?.metadata?.segment) {
    return { ok: false, message: "Power BI delivered only a data segment. Filter the visual to a complete, smaller series." };
  }
  const category = categorical?.categories?.[0];
  const values = categorical?.values;
  if (!category || !values?.length) {
    return { ok: false, message: "Add Timestamp or Sample Index and at least one Value." };
  }
  const basis = category.source.roles?.sampleIndex ? "index" : "timestamp";
  const dates = basis === "timestamp" ? category.values.map((raw) =>
    raw instanceof Date ? raw : typeof raw === "string" ? new Date(raw) : new Date(NaN),
  ) : [];
  const utcMidnight = (d: Date) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
  const localMidnight = (d: Date) => d.getHours() === 0 && d.getMinutes() === 0 &&
    d.getSeconds() === 0 && d.getMilliseconds() === 0;
  const allUtc = dates.length > 0 && dates.every(utcMidnight);
  const allLocal = dates.length > 0 && dates.every(localMidnight);
  const calendar = basis === "timestamp" && mode !== "elapsed" && (allUtc || allLocal);
  if (basis === "timestamp" && mode === "calendar" && !calendar) {
    return { ok: false, message: "Calendar dates require midnight date values. Use elapsed time for timestamps with times." };
  }
  const clock: TimeModel["clock"] = basis === "index" ? "index" : calendar ? "calendar" : "elapsed";
  const positions = dates.map((d) => calendar
    ? allUtc ? d.getTime() : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
    : d.getTime());
  const series: PreparedSeries[] = [];
  for (const column of Array.from(values).slice(0, 2)) {
    const observations: PreparedSeries["observations"] = [];
    for (let i = 0; i < category.values.length; i++) {
      const raw = category.values[i];
      let position = NaN;
      if (basis === "index") {
        if (typeof raw === "number") position = raw;
      } else {
        position = positions[i];
      }
      const value = column.values[i];
      if (!Number.isFinite(position) || (value != null && (typeof value !== "number" || !Number.isFinite(value)))) {
        return { ok: false, message: "A timestamp, index, or value is invalid. Correct the delivered data before analysis." };
      }
      observations.push({ position, value: value == null ? NaN : value as number, sourceIndex: i });
    }
    series.push({ name: column.source.displayName || "Value", observations });
  }
  return { ok: true, basis, clock, series };
}
