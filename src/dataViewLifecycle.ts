import powerbi from "powerbi-visuals-api";

import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import VisualUpdateType = powerbi.VisualUpdateType;

interface DataViewUpdate {
  dataView: powerbi.DataView | undefined;
  retainedDataView: powerbi.DataView | null;
}

const retainedUpdates = new Map<string, VisualUpdateOptions>();
const pendingHostRefreshes = new Set<string>();

function hasAnalysisShape(dataView: powerbi.DataView | undefined): boolean {
  const category = dataView?.categorical?.categories?.[0];
  const firstValue = dataView?.categorical?.values?.[0];
  return Boolean(category?.values.length && firstValue?.values.length);
}

function hasPartialBinding(dataView: powerbi.DataView | undefined): boolean {
  return Boolean(dataView?.categorical?.categories?.length || dataView?.categorical?.values?.length);
}

function requestHostDataOnce(instanceId: string): boolean {
  if (pendingHostRefreshes.has(instanceId)) return false;
  pendingHostRefreshes.add(instanceId);
  return true;
}

/** Keep the latest effective input available if Power BI recreates the visual instance. */
export function rememberVisualUpdate(
  instanceId: string,
  options: VisualUpdateOptions,
  dataView: powerbi.DataView | undefined,
): void {
  if (!dataView || (!hasAnalysisShape(dataView) && !hasPartialBinding(dataView))) {
    retainedUpdates.delete(instanceId);
    return;
  }

  retainedUpdates.set(instanceId, { ...options, dataViews: [dataView] });
}

/** Read the latest effective update if Power BI recreates a visual's container. */
export function getRememberedVisualUpdate(instanceId: string): VisualUpdateOptions | undefined {
  return retainedUpdates.get(instanceId);
}

/** Deduplicate initial host refreshes for one Power BI visual instance. */
export function shouldRequestHostDataOnCreate(instanceId: string): boolean {
  return requestHostDataOnce(instanceId);
}

export function shouldWaitForHostData(
  options: Pick<VisualUpdateOptions, "type">,
  dataView: powerbi.DataView | undefined,
): boolean {
  return (options.type & VisualUpdateType.Style) !== 0
    && !hasAnalysisShape(dataView)
    && !hasPartialBinding(dataView);
}

/** Request a fresh DataView once if a style update arrives before any input is available. */
export function shouldRequestHostDataRefresh(
  instanceId: string,
  options: Pick<VisualUpdateOptions, "type">,
  dataView: powerbi.DataView | undefined,
): boolean {
  if (hasAnalysisShape(dataView) || hasPartialBinding(dataView)) {
    pendingHostRefreshes.delete(instanceId);
    return false;
  }

  if (!shouldWaitForHostData(options, dataView)) {
    return false;
  }

  return requestHostDataOnce(instanceId);
}

/** Keep the last delivered input through non-data updates that omit a usable DataView. */
export function resolveDataViewUpdate(
  options: Pick<VisualUpdateOptions, "type" | "dataViews">,
  retainedDataView: powerbi.DataView | null,
): DataViewUpdate {
  const currentDataView = options.dataViews?.[0];
  const hasDataUpdate = (options.type & VisualUpdateType.Data) !== 0;
  const hasStyleUpdate = (options.type & VisualUpdateType.Style) !== 0;

  if (hasDataUpdate && !hasStyleUpdate) {
    return { dataView: currentDataView, retainedDataView: currentDataView ?? null };
  }

  if (hasAnalysisShape(currentDataView)) {
    return { dataView: currentDataView, retainedDataView: currentDataView };
  }

  if (hasDataUpdate && hasPartialBinding(currentDataView)) {
    return { dataView: currentDataView, retainedDataView: currentDataView ?? null };
  }

  return { dataView: retainedDataView ?? currentDataView, retainedDataView };
}
