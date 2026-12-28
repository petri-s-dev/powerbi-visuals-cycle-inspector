import type { FamilyView } from "./spectrumFamilies";

export type VisibilityAction =
  | { kind: "hide" | "overtones"; id: number }
  | { kind: "hideAll" | "restore" | "overtonesAll" };

/** Apply plot-only visibility changes while keeping selection and zoom independent. */
export function applyVisibilityAction(view: FamilyView, action: VisibilityAction): void {
  const ids = view.index.families.map((family) => family.id);
  switch (action.kind) {
    case "hide":
      if (view.hidden.has(action.id)) view.hidden.delete(action.id); else view.hidden.add(action.id);
      break;
    case "overtones": {
      const hidden = view.hiddenOvertones ?? (view.hiddenOvertones = new Set());
      if (view.fundamentalsOnly) { view.fundamentalsOnly = false; ids.forEach((id) => hidden.add(id)); }
      if (hidden.has(action.id)) hidden.delete(action.id); else hidden.add(action.id);
      break;
    }
    case "hideAll":
      if (ids.every((id) => view.hidden.has(id))) view.hidden.clear(); else ids.forEach((id) => view.hidden.add(id));
      break;
    case "restore":
      view.hidden.clear(); view.hiddenOvertones?.clear();
      view.fundamentalsOnly = false;
      break;
    case "overtonesAll":
      view.fundamentalsOnly = !(view.fundamentalsOnly || ids.every((id) => view.hiddenOvertones?.has(id)));
      view.hiddenOvertones?.clear();
      break;
  }
}
