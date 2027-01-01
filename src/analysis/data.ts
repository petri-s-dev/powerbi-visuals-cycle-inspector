import powerbi from "powerbi-visuals-api";
import { PreparedSeries, TimeModel, TimeInputType } from "./timeModel";

export type TimeData =
  | { ok: false; message: string }
  | { ok: true; basis: TimeModel["basis"]; clock: TimeModel["clock"]; series: PreparedSeries[] };

export type TimestampMode = "auto" | "calendar" | "elapsed";

type TimeBasis = TimeModel["basis"];

function isDateLike(value: unknown): boolean {
  return value instanceof Date || (typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:$|[T\s])/.test(value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Detect the shared Time or Index input from host metadata before inspecting values. */
function detectBasis(source: powerbi.DataViewMetadataColumn | undefined, values: unknown[]): TimeBasis | null {
  const type = source?.type;
  if (type?.dateTime || type?.temporal) return "timestamp";
  const present = values.filter((value) => value != null);
  if (present.some(isDateLike)) return "timestamp";
  if (type?.numeric || type?.integer) return "index";
  if (present.length > 0 && present.every(isFiniteNumber)) return "index";
  return null;
}

function indexPosition(raw: unknown, allowNumericStrings: boolean): number {
  if (isFiniteNumber(raw)) return raw;
  if (allowNumericStrings && typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
}

function hasInvalidValues(column: powerbi.DataViewValueColumn): boolean {
  const columnValues: unknown[] = Array.isArray(column.values) ? column.values : [];
  return columnValues.some((value) => value != null && (typeof value !== "number" || !Number.isFinite(value)));
}

/** Extract time or index positions and one measure value. inputType overrides automatic detection. */
export function extractTimeData(
  view: powerbi.DataView | undefined,
  mode: TimestampMode = "auto",
  inputType: TimeInputType = "auto",
): TimeData {
  const categorical = view?.categorical;
  if (view?.metadata?.segment) {
    return { ok: false, message: "Power BI delivered only a data segment. Filter the visual to a complete, smaller series." };
  }
  const category = categorical?.categories?.[0];
  const values = categorical?.values;
  if (!category) {
    if (!values?.length) return { ok: false, message: "Add Time or Index and one Values field." };
    if (values.length > 1) {
      return { ok: false, message: "Only one Values field is supported. Remove the extra Values field." };
    }
    if (hasInvalidValues(values[0])) {
      return { ok: false, message: "Values must contain numeric entries. Correct the delivered data before analysis." };
    }
    return { ok: false, message: "Add one Time or Index field." };
  }
  const categoryValues = Array.isArray(category.values) ? category.values : [];
  const basis = inputType === "auto" ? detectBasis(category.source, categoryValues) : inputType;
  if (!basis) {
    return { ok: false, message: "Time or Index must contain Date/DateTime values or numeric sample positions." };
  }
  const dates = basis === "timestamp" ? categoryValues.map((raw) =>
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
  const allowNumericStrings = inputType === "index" || Boolean(category.source?.type?.numeric || category.source?.type?.integer);
  const positions = basis === "index"
    ? categoryValues.map((raw) => indexPosition(raw, allowNumericStrings))
    : dates.map((d) => calendar
      ? allUtc ? d.getTime() : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
      : d.getTime());
  if (positions.some((position) => !Number.isFinite(position))) {
    return {
      ok: false,
      message: values?.length
        ? "Time or Index and Values must contain valid entries. Correct the delivered data before analysis."
        : "Time or Index must contain valid entries. Correct the delivered data before analysis.",
    };
  }
  if (!values?.length) {
    return { ok: false, message: "Add one Values field." };
  }
  if (values.length > 1) {
    return { ok: false, message: "Only one Values field is supported. Remove the extra Values field." };
  }
  const column = values[0];
  const columnValues = Array.isArray(column.values) ? column.values : [];
  const observations: PreparedSeries["observations"] = [];
  for (let i = 0; i < categoryValues.length; i++) {
    const value = columnValues[i];
    if (value != null && (typeof value !== "number" || !Number.isFinite(value))) {
      return { ok: false, message: "Time or Index and Values must contain valid entries. Correct the delivered data before analysis." };
    }
    observations.push({ position: positions[i], value: value == null ? NaN : value as number, sourceIndex: i });
  }
  const series: PreparedSeries[] = [{ name: column.source.displayName || "Values", observations }];
  return { ok: true, basis, clock, series };
}
