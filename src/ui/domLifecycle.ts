import * as d3 from "d3";

const D3_EVENT_TYPES = [
  "blur", "change", "click", "contextmenu", "dblclick", "focus", "keydown",
  "pointercancel", "pointerdown", "pointerenter", "pointerleave", "pointermove",
  "pointerup", "toggle", "wheel",
] as const;

// D3 only removes the matching namespace; keep this list aligned with the visual's event names.
const D3_NAMESPACES = [
  "clear", "clearSelection", "cursor", "dismissOverlays", "inspect",
  "fobiSelect", "select", "selection", "tooltip", "zoompan",
] as const;

/** Remove D3 listeners owned by a visual subtree during teardown or renderer replacement. */
export function removeD3Listeners(
  root: d3.Selection<Element, unknown, null, undefined>,
): void {
  const remove = (selection: d3.Selection<Element, unknown, null, undefined>) => {
    for (const type of D3_EVENT_TYPES) {
      selection.on(type, null);
      for (const namespace of D3_NAMESPACES) selection.on(`${type}.${namespace}`, null);
    }
  };
  remove(root);
  root.selectAll("*").each(function() {
    remove(d3.select(this as Element));
  });
}
