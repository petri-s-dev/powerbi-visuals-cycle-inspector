import type powerbi from "powerbi-visuals-api";
import type { TimeData } from "./data";
import type { PreparationPolicy } from "./preparation";
import type { TimeConfig } from "./timeModel";

/** Identifies analytical assumptions without storing observations in properties. */
export function setupSignature(
  view: powerbi.DataView | undefined,
  data: Extract<TimeData, { ok: true }>,
  config: TimeConfig,
  policy: PreparationPolicy,
  analysis: unknown = null,
): string {
  const fields = (view?.metadata?.columns ?? []).map((c) => [
    c.queryName ?? c.displayName, Object.keys(c.roles ?? {}).filter((r) => c.roles[r]).sort(),
  ]);
  const positions = data.series.map((s) => [s.name, s.observations
    .map((p) => [p.position, Number.isFinite(p.value) ? 1 : 0])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])]);
  const text = JSON.stringify([fields, data.basis, data.clock, config, policy, analysis, positions]);
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ text.charCodeAt(i);
  }
  return `v1-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}

export function valueBindings(view: powerbi.DataView | undefined): string[] {
  const sources = Array.from(view?.categorical?.values ?? []).map((column) => column.source);
  if (!sources.length) sources.push(...(view?.metadata?.columns ?? []).filter((c) => c.roles?.value));
  return sources.slice(0, 2).map((source) => {
    const status = source.isMeasure === true
      ? "Power BI measure or aggregate. Check the field menu for its calculation."
      : source.isMeasure === false ? "Column metadata reported." : "Aggregation metadata unavailable.";
    return `${source.displayName || "Value"} · ${status}`;
  });
}

export function boundFields(view: powerbi.DataView | undefined): string[] {
  const columns = [...(view?.metadata?.columns ?? []),
    ...(view?.categorical?.categories ?? []).map((c) => c.source),
    ...Array.from(view?.categorical?.values ?? []).map((c) => c.source)];
  return [...new Set(columns.flatMap((c) => Object.keys(c.roles ?? {}).filter((r) => c.roles[r])))];
}
