import powerbi from "powerbi-visuals-api";
import type { ContextMenuSelectionId } from "./contextMenu";

/** Build host identities only for prepared slots with one unambiguous source row. */
export function createSourceSelectionIds(
  host: powerbi.extensibility.visual.IVisualHost,
  dataView: powerbi.DataView | undefined,
  sourceIndices: (number | null)[] | undefined,
): (ContextMenuSelectionId | null)[] {
  const indices = sourceIndices ?? [];
  const category = dataView?.categorical?.categories?.[0];
  const valueColumns = dataView?.categorical?.values;
  const valueColumn = valueColumns?.[0];
  if (!category || typeof host.createSelectionIdBuilder !== "function") {
    return indices.map(() => null);
  }
  return indices.map((sourceIndex) => {
    if (sourceIndex === null || sourceIndex < 0 || sourceIndex >= category.values.length) return null;
    try {
      const builder = host.createSelectionIdBuilder().withCategory(category, sourceIndex);
      if (valueColumns && valueColumn) builder.withSeries(valueColumns, valueColumn);
      return builder.createSelectionId();
    } catch {
      // Retain a category identity when a host cannot serialize the value-series portion.
      try {
        return host.createSelectionIdBuilder().withCategory(category, sourceIndex).createSelectionId();
      } catch {
        return null;
      }
    }
  });
}
