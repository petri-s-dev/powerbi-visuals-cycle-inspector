/** Minimal option contract used by the select listbox keyboard navigation. */
export interface SelectNavigationOption {
  value: string;
  disabled?: boolean;
}

/** Return the selected option, or the first enabled option when no value matches. */
export function initialOptionIndex(options: readonly SelectNavigationOption[], value: string): number {
  const selected = options.findIndex((option) => option.value === value);
  return selected >= 0 ? selected : edgeOptionIndex(options, "first");
}

/** Move through enabled options, wrapping at either end of the list. */
export function moveOptionIndex(
  options: readonly SelectNavigationOption[],
  current: number,
  direction: 1 | -1,
): number {
  if (options.length === 0) return -1;
  const start = current >= 0 && current < options.length
    ? current
    : direction === 1 ? -1 : 0;
  for (let count = 1; count <= options.length; count += 1) {
    const index = ((start + direction * count) % options.length + options.length) % options.length;
    if (!options[index].disabled) return index;
  }
  return -1;
}

/** Return the first or last enabled option without wrapping. */
export function edgeOptionIndex(
  options: readonly SelectNavigationOption[],
  edge: "first" | "last",
): number {
  if (edge === "first") {
    for (let index = 0; index < options.length; index += 1) {
      if (!options[index].disabled) return index;
    }
    return -1;
  }
  for (let index = options.length - 1; index >= 0; index -= 1) {
    if (!options[index].disabled) return index;
  }
  return -1;
}
