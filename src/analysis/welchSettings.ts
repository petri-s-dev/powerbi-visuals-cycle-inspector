/** Valid manual FFT window sizes offered by the settings UI. */
export const WELCH_SEGMENT_LENGTHS = [32, 64, 128, 256, 512] as const;

export interface WelchSegmentChoice {
  length: number;
  available: boolean;
  /** Complete segments before any excluded slots are removed. */
  segments: number;
}

/** Return the largest power of two not exceeding a sample count. */
export function highestPowerOfTwo(value: number): number {
  const count = Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
  let power = 1;
  while (power * 2 <= count) power *= 2;
  return power;
}

/** Round a requested length to the radix-2 size used by the FFT. */
export function nearestPowerOfTwo(value: number): number {
  if (!Number.isFinite(value) || value <= 8) return 8;
  const low = highestPowerOfTwo(value);
  const high = low * 2;
  return value - low < high - value ? low : high;
}

/** Match the radix-2 FFT length and available-data limit used by Welch. */
export function effectiveWelchLength(requested: number, sampleCount: number): number {
  const count = Number.isFinite(sampleCount) ? Math.max(1, Math.floor(sampleCount)) : 1;
  return Math.min(nearestPowerOfTwo(requested), highestPowerOfTwo(count));
}

/** Whether a value is one of the manual choices exposed by the settings panel. */
export function isWelchSegmentLength(value: number): boolean {
  return WELCH_SEGMENT_LENGTHS.some((length) => length === value);
}

/** Keep overlap values within the range accepted by the Welch implementation. */
export function normalizeWelchOverlap(overlap: number): number {
  return Number.isFinite(overlap) ? Math.min(0.9, Math.max(0, overlap)) : 0;
}

/** Count complete Welch segments using the same step calculation as the spectrum. */
export function welchSegmentCount(sampleCount: number, segmentLength: number, overlap: number): number {
  const count = Number.isFinite(sampleCount) ? Math.max(0, Math.floor(sampleCount)) : 0;
  const length = Number.isFinite(segmentLength) ? Math.max(0, Math.floor(segmentLength)) : 0;
  if (length < 1 || count < length) return 0;
  const step = Math.max(1, Math.floor(length * (1 - normalizeWelchOverlap(overlap))));
  return Math.floor((count - length) / step) + 1;
}

/** Describe each manual window choice for the current data and overlap. */
export function welchSegmentChoices(sampleCount: number, overlap: number): WelchSegmentChoice[] {
  return WELCH_SEGMENT_LENGTHS.map((length) => {
    const available = Number.isFinite(sampleCount) && sampleCount >= length;
    return { length, available, segments: available ? welchSegmentCount(sampleCount, length, overlap) : 0 };
  });
}

/**
 * Choose a window close to ten complete segments, preferring the longer window
 * when two choices are equally close. Short datasets use their largest radix-2
 * window because the manual choices start at 32 samples.
 */
export function automaticWelchLength(sampleCount: number, overlap: number): number {
  const count = Number.isFinite(sampleCount) ? Math.max(1, Math.floor(sampleCount)) : 1;
  if (count < WELCH_SEGMENT_LENGTHS[0]) return highestPowerOfTwo(count);
  const choices = welchSegmentChoices(count, overlap).filter((choice) => choice.available);
  if (!choices.length) return highestPowerOfTwo(count);
  let best = choices[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const choice of choices) {
    const distance = Math.abs(choice.segments - 10);
    if (distance < bestDistance || (distance === bestDistance && choice.length > best.length)) {
      best = choice;
      bestDistance = distance;
    }
  }
  return best.length;
}

/** Resolve Auto or a legacy/manual requested value to the FFT window length. */
export function resolveWelchSegmentLength(
  requested: number,
  sampleCount: number,
  automatic: boolean,
  overlap: number,
): number {
  return automatic ? automaticWelchLength(sampleCount, overlap) : effectiveWelchLength(requested, sampleCount);
}
