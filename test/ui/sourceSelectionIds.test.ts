import { describe, expect, jest, test } from "@jest/globals";
import { createSourceSelectionIds } from "../../src/ui/sourceSelectionIds";

type Host = Parameters<typeof createSourceSelectionIds>[0];
type DataView = Parameters<typeof createSourceSelectionIds>[1];

function makeBuilder(id: string) {
  const builder = {
    withCategory: jest.fn((category: unknown, index: number) => {
      void category;
      void index;
      return builder;
    }),
    withSeries: jest.fn((columns: unknown, column: unknown) => {
      void columns;
      void column;
      return builder;
    }),
    createSelectionId: jest.fn(() => ({ key: id })),
  };
  return builder;
}

function dataView() {
  const category = { values: ["a", "b"] };
  const valueColumns = [{ values: [1, 2] }];
  return {
    category,
    valueColumns,
    view: { categorical: { categories: [category], values: valueColumns } } as unknown as DataView,
  };
}

describe("source selection ids", () => {
  test("maps valid source indices and skips invalid rows", () => {
    const { category, valueColumns, view } = dataView();
    const created: ReturnType<typeof makeBuilder>[] = [];
    const createSelectionIdBuilder = jest.fn(() => {
      const builder = makeBuilder(created.length === 0 ? "first" : "second");
      created.push(builder);
      return builder;
    });
    const host = { createSelectionIdBuilder } as unknown as Host;

    const result = createSourceSelectionIds(host, view, [0, 2, -1, null, 1]);

    expect(result).toEqual([
      { key: "first" }, null, null, null, { key: "second" },
    ]);
    expect(createSelectionIdBuilder).toHaveBeenCalledTimes(2);
    const first = created[0];
    expect(first.withCategory).toHaveBeenCalledWith(category, 0);
    expect(first.withSeries).toHaveBeenCalledWith(valueColumns, valueColumns[0]);
    const second = created[1];
    expect(second.withCategory).toHaveBeenCalledWith(category, 1);
    expect(second.withSeries).toHaveBeenCalledWith(valueColumns, valueColumns[0]);
  });

  test("falls back to a category identity when series serialization fails", () => {
    const { category, view } = dataView();
    const failing = makeBuilder("series");
    failing.withSeries.mockImplementation(() => {
      throw new Error("series unsupported");
    });
    const fallback = makeBuilder("fallback");
    const createSelectionIdBuilder = jest.fn()
      .mockImplementationOnce(() => failing)
      .mockImplementationOnce(() => fallback);
    const host = { createSelectionIdBuilder } as unknown as Host;

    expect(createSourceSelectionIds(host, view, [0])).toEqual([{ key: "fallback" }]);
    expect(fallback.withCategory).toHaveBeenCalledWith(category, 0);
  });

  test("returns nulls when category values or selection support are missing", () => {
    const hostWithoutBuilder = {} as unknown as Host;
    const { view } = dataView();
    expect(createSourceSelectionIds(hostWithoutBuilder, view, [0, 1])).toEqual([null, null]);

    const builder = makeBuilder("id");
    builder.withCategory.mockImplementation(() => {
      throw new Error("unsupported");
    });
    const host = { createSelectionIdBuilder: jest.fn(() => builder) } as unknown as Host;
    expect(createSourceSelectionIds(host, view, [0])).toEqual([null]);
    expect(createSourceSelectionIds(host, { categorical: { categories: [] } } as unknown as DataView, [0]))
      .toEqual([null]);
    expect(createSourceSelectionIds(host, undefined, undefined)).toEqual([]);
  });
});
