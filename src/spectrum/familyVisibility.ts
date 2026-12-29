import type { FamilyView } from "./spectrumFamilies";

export type VisibilityAction =
  | { kind: "hide"; id: number }
  | { kind: "hideAll" | "restore" | "toggleOvertones" };

/** Apply plot-only visibility changes while keeping the plot range independent. */
export function applyVisibilityAction(view: FamilyView, action: VisibilityAction): void {
  const ids = view.index.families.map((family) => family.id);
  switch (action.kind) {
    case "hide":
      if (view.hidden.has(action.id)) view.hidden.delete(action.id); else view.hidden.add(action.id);
      break;
    case "hideAll":
      if (ids.every((id) => view.hidden.has(id))) view.hidden.clear(); else ids.forEach((id) => view.hidden.add(id));
      break;
    case "restore":
      view.hidden.clear();
      view.fundamentalsOnly = false;
      break;
    case "toggleOvertones":
      view.fundamentalsOnly = !view.fundamentalsOnly;
      break;
  }
}
