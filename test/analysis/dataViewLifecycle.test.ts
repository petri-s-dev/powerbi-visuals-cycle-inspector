import { describe, expect, test } from "@jest/globals";
import powerbi from "powerbi-visuals-api";
import {
  getRememberedVisualUpdate,
  rememberVisualUpdate,
  resolveDataViewUpdate,
  shouldRequestHostDataOnCreate,
  shouldRequestHostDataRefresh,
  shouldWaitForHostData,
} from "../../src/analysis/dataViewLifecycle";

function dataView(categorical?: unknown): powerbi.DataView {
  return { metadata: { columns: [] }, categorical } as unknown as powerbi.DataView;
}

describe("DataView update lifecycle", () => {
  const input = dataView({
    categories: [{ source: { displayName: "Sample", roles: { timeOrIndex: true } }, values: [0, 1, 2] }],
    values: [{ source: { displayName: "Signal" }, values: [1, 2, 3] }],
  });

  test("retains the last input when a non-data update omits or partially supplies a DataView", () => {
    const omitted = resolveDataViewUpdate({ type: powerbi.VisualUpdateType.Style, dataViews: [] }, input);
    expect(omitted.dataView).toBe(input);
    expect(omitted.retainedDataView).toBe(input);

    const partial = resolveDataViewUpdate({
      type: powerbi.VisualUpdateType.Style,
      dataViews: [dataView()],
    }, input);
    expect(partial.dataView).toBe(input);
    expect(partial.retainedDataView).toBe(input);

    const empty = dataView({
      categories: [{ values: [] }],
      values: [{ values: [] }],
    });
    expect(resolveDataViewUpdate({
      type: powerbi.VisualUpdateType.Style,
      dataViews: [empty],
    }, input).dataView).toBe(input);
  });

  test("uses and retains a complete DataView included in a non-data update", () => {
    const updated = dataView({
      categories: [{ source: { displayName: "Sample", roles: { timeOrIndex: true } }, values: [0, 1] }],
      values: [{ source: { displayName: "Updated" }, values: [4, 5] }],
    });

    expect(resolveDataViewUpdate({
      type: powerbi.VisualUpdateType.Style,
      dataViews: [updated],
    }, input)).toEqual({ dataView: updated, retainedDataView: updated });
  });

  test("does not reuse stale input when a data update omits or partially supplies a DataView", () => {
    const omitted = resolveDataViewUpdate({ type: powerbi.VisualUpdateType.Data, dataViews: [] }, input);
    expect(omitted.dataView).toBeUndefined();
    expect(omitted.retainedDataView).toBeNull();

    const partialView = dataView();
    const partial = resolveDataViewUpdate({
      type: powerbi.VisualUpdateType.Data,
      dataViews: [partialView],
    }, input);
    expect(partial.dataView).toBe(partialView);
    expect(partial.retainedDataView).toBe(partialView);
  });

  test("retains input for an empty combined data-and-style update but rejects partial bindings", () => {
    const omitted = resolveDataViewUpdate({
      type: powerbi.VisualUpdateType.Data | powerbi.VisualUpdateType.Style,
      dataViews: [],
    }, input);
    expect(omitted.dataView).toBe(input);
    expect(omitted.retainedDataView).toBe(input);

    const partialView = dataView({
      categories: [{ values: [0, 1] }],
    });
    const partial = resolveDataViewUpdate({
      type: powerbi.VisualUpdateType.Data | powerbi.VisualUpdateType.Style,
      dataViews: [partialView],
    }, input);
    expect(partial.dataView).toBe(partialView);
    expect(partial.retainedDataView).toBe(partialView);
  });

  test("restores the latest effective update by host instance ID and clears it after input removal", () => {
    const instanceId = "visual-a";
    const otherInstanceId = "visual-b";
    const options = {
      type: powerbi.VisualUpdateType.Data,
      dataViews: [input],
      viewport: { width: 600, height: 400 },
    } as powerbi.extensibility.visual.VisualUpdateOptions;

    rememberVisualUpdate(instanceId, options, input);
    expect(getRememberedVisualUpdate(instanceId)?.dataViews?.[0]).toBe(input);
    expect(getRememberedVisualUpdate(otherInstanceId)).toBeUndefined();

    rememberVisualUpdate(instanceId, options, dataView());
    expect(getRememberedVisualUpdate(instanceId)).toBeUndefined();

    rememberVisualUpdate(instanceId, { ...options, dataViews: [] }, undefined);
    expect(getRememberedVisualUpdate(instanceId)).toBeUndefined();
  });

  test("requests host data once for style updates without input, but not for partial bindings", () => {
    const instanceId = "visual-refresh";
    expect(shouldRequestHostDataRefresh(
      instanceId,
      { type: powerbi.VisualUpdateType.Style },
      undefined,
    )).toBe(true);
    expect(shouldRequestHostDataRefresh(
      instanceId,
      { type: powerbi.VisualUpdateType.Style },
      undefined,
    )).toBe(false);

    expect(shouldRequestHostDataRefresh(
      instanceId,
      { type: powerbi.VisualUpdateType.Style },
      input,
    )).toBe(false);
    expect(shouldRequestHostDataRefresh(
      instanceId,
      { type: powerbi.VisualUpdateType.Style },
      dataView({ categories: [{ values: [0, 1] }] }),
    )).toBe(false);

    expect(shouldRequestHostDataRefresh(
      instanceId,
      { type: powerbi.VisualUpdateType.Style },
      undefined,
    )).toBe(true);
  });

  test("waits for host data only when a style update has no usable or partial input", () => {
    expect(shouldWaitForHostData(
      { type: powerbi.VisualUpdateType.Style },
      undefined,
    )).toBe(true);
    expect(shouldWaitForHostData(
      { type: powerbi.VisualUpdateType.Data },
      undefined,
    )).toBe(false);
    expect(shouldWaitForHostData(
      { type: powerbi.VisualUpdateType.Style },
      dataView({ categories: [{ values: [0, 1] }] }),
    )).toBe(false);
    expect(shouldWaitForHostData(
      { type: powerbi.VisualUpdateType.Style },
      input,
    )).toBe(false);
  });

  test("requests host data once for a new host visual instance", () => {
    const instanceId = "visual-new";
    expect(shouldRequestHostDataOnCreate(instanceId)).toBe(true);
    expect(shouldRequestHostDataOnCreate(instanceId)).toBe(false);
  });
});
