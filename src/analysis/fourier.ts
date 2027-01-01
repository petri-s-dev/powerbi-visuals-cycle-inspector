import {
  effectiveWelchLength,
  highestPowerOfTwo,
  nearestPowerOfTwo,
  normalizeWelchOverlap,
  automaticWelchLength,
} from "./welchSettings";

export { effectiveWelchLength } from "./welchSettings";

export interface ProcessingOptions {
  logTransform: boolean;
  detrendMode?: "none" | "linear" | "rolling";
  detrendWindow: number;
  welchSegmentLength: number;
  /** When true, choose the window from the available data instead of the saved number. */
  welchSegmentLengthAuto?: boolean;
  welchOverlap: number;
  minPeriod: number;
  maxPeriod: number;
}

export interface SpectrumBin {
  frequency: number; // Cycles per display unit
  period: number; // Display units per cycle
  power: number; // Power Spectral Density (PSD)
  isPeak: boolean; // Local prominence peak
  harmonicGroup: number; // -1 if ungrouped; >= 0 shares color with fundamental
  fundamentalPeriod?: number;
  harmonicOrder?: number; // 1 for a fundamental, 2+ for an overtone
  uncertain?: boolean; // Boundary or poorly resolved fundamental candidate
}

export interface SpectrumResult {
  bins: SpectrumBin[];
  sampleCount: number;
  effectiveSegmentLength: number;
  warnings: string[];
  usedSegments?: number;
  skippedSegments?: number;
}

/** Welch spectrum of a uniformly sampled sequence. Period limits and interval
 * use the same display unit. Density integrates over cycles per display unit.
 */
export function computeUniformSpectrum(
  samples: number[],
  options: ProcessingOptions,
  interval: number,
): SpectrumResult {
  const warnings: string[] = [];
  if (!Number.isFinite(interval) || interval <= 0) {
    return { bins: [], sampleCount: samples.length, effectiveSegmentLength: 0,
      warnings: ["Sampling interval must be positive and finite."] };
  }
  if (samples.length < 8) {
    return {
      bins: [],
      sampleCount: samples.length,
      effectiveSegmentLength: 0,
      warnings: ["Need at least 8 samples to compute a spectrum."],
    };
  }

  if (options.logTransform && samples.some((value) => value < 0)) {
    warnings.push("Log transform clips negative values to zero. Disable it for signed signals.");
  }
  const finite = samples.filter(Number.isFinite);
  if (finite.length < 8) {
    return { bins: [], sampleCount: samples.length, effectiveSegmentLength: 0,
      warnings: ["Need at least 8 usable samples to compute a spectrum."] };
  }
  // Clipping during log1p can erase all variation in a signed signal.
  let signal = transformSamples(samples, options.logTransform);
  const transformedFinite = signal.filter(Number.isFinite);
  if (transformedFinite.every((value) => value === transformedFinite[0])) {
    const message = finite.every((value) => value === finite[0])
      ? "The signal is constant. No varying component is available for analysis."
      : "The signal is constant after transformation. Disable Stabilize Variance (log1p) for signed signals.";
    return { bins: [], sampleCount: samples.length, effectiveSegmentLength: 0,
      warnings: [...warnings, message] };
  }

  // Keep the legacy rolling behavior for callers without an explicit mode.
  const detrendMode = options.detrendMode ?? "rolling";
  if (detrendMode === "rolling") signal = detrendMovingAverage(signal, options.detrendWindow);
  else if (detrendMode === "linear") signal = detrendLinear(signal);

  // 4. Determine effective power-of-2 segment length for FFT
  const maxPow2 = highestPowerOfTwo(signal.length);
  const automatic = options.welchSegmentLengthAuto === true;
  const requestedLength = automatic
    ? automaticWelchLength(signal.length, options.welchOverlap)
    : options.welchSegmentLength;
  let segLen = effectiveWelchLength(requestedLength, signal.length);
  if (!automatic && nearestPowerOfTwo(requestedLength) > maxPow2) {
    warnings.push(
      `Series length (${signal.length} samples) shorter than segment length; adjusted FFT window to ${segLen} samples.`,
    );
  }
  if (segLen < 8) {
    return {
      bins: [],
      sampleCount: samples.length,
      effectiveSegmentLength: segLen,
      warnings: ["Effective FFT window is too small (< 8 samples)."],
    };
  }

  // 5. Welch's Method (overlapping Hann-windowed segments)
  const overlap = normalizeWelchOverlap(options.welchOverlap);
  const step = Math.max(1, Math.floor(segLen * (1 - overlap)));
  const hann = createHannWindow(segLen);
  const hannEnergy = hann.reduce((acc, w) => acc + w * w, 0);

  const numFreqs = Math.floor(segLen / 2) + 1;
  const psd = new Float64Array(numFreqs);
  let segmentCount = 0;
  let skippedSegments = 0;

  for (let start = 0; start + segLen <= signal.length; start += step) {
    if (signal.slice(start, start + segLen).some((value) => !Number.isFinite(value))) {
      skippedSegments++;
      continue;
    }
    const segment = new Float64Array(segLen);
    // Remove segment mean + apply Hann window
    let segMean = 0;
    for (let i = 0; i < segLen; i++) segMean += signal[start + i];
    segMean /= segLen;

    for (let i = 0; i < segLen; i++) {
      segment[i] = (signal[start + i] - segMean) * hann[i];
    }

    const magSq = computeRealFFTMagnitudeSq(segment);
    for (let k = 0; k < numFreqs; k++) {
      // One-sided density scaling, with fs = 1 / interval.
      const scale = k === 0 || k === segLen / 2 ? 1 : 2;
      psd[k] += (scale * magSq[k]) / hannEnergy;
    }
    segmentCount++;
  }

  if (segmentCount === 0) {
    return {
      bins: [],
      sampleCount: samples.length,
      effectiveSegmentLength: segLen,
      warnings: [...warnings, "No complete Welch segments remain. Reduce the window or choose another Missing Samples option."],
      usedSegments: 0, skippedSegments,
    };
  }

  for (let k = 0; k < numFreqs; k++) {
    psd[k] /= segmentCount;
  }
  if (skippedSegments > 0) warnings.push(`Skipped ${skippedSegments} incomplete Welch segments.`);
  if (segmentCount < 3) warnings.push("Fewer than three usable Welch segments; the spectrum may be noisy.");
  if (options.maxPeriod / interval > segLen / 2)
    warnings.push("The requested range includes periods with fewer than two cycles per Welch segment. Long-period estimates are poorly resolved.");

  // 6. Convert frequency bins to Days/Cycle and filter by [minPeriod, maxPeriod]
  const bins: SpectrumBin[] = [];
  for (let k = 1; k < numFreqs; k++) {
    // Skip DC (k = 0)
    const freq = k / segLen / interval;
    const period = 1 / freq;

    if (period >= options.minPeriod && period <= options.maxPeriod) {
      bins.push({
        frequency: freq,
        period,
        power: psd[k] * interval,
        isPeak: false,
        harmonicGroup: -1,
      });
    }
  }

  // Sort ascending by period (short cycles -> long cycles)
  bins.sort((a, b) => a.period - b.period);

  // 7. Detect local peaks and group harmonics
  detectPeaksAndHarmonics(bins);

  return {
    bins,
    sampleCount: samples.length,
    effectiveSegmentLength: segLen,
    warnings,
    usedSegments: segmentCount,
    skippedSegments,
  };
}

/** Remove the least-squares line on finite grid positions, preserving excluded slots. */
function detrendLinear(data: number[]): number[] {
  let count = 0, meanX = 0, meanY = 0;
  data.forEach((value, i) => {
    if (!Number.isFinite(value)) return;
    count++;
    meanX += (i - meanX) / count;
    meanY += (value - meanY) / count;
  });
  let xx = 0, xy = 0;
  data.forEach((value, i) => {
    if (!Number.isFinite(value)) return;
    xx += (i - meanX) ** 2;
    xy += (i - meanX) * (value - meanY);
  });
  const slope = xx ? xy / xx : 0;
  return data.map((value, i) => Number.isFinite(value) ? value - meanY - slope * (i - meanX) : NaN);
}

/** Shared with the cycle fit, which uses this basis before detrending. */
export function transformSamples(samples: number[], logTransform: boolean): number[] {
  return logTransform ? samples.map((v) => Math.log1p(Math.max(0, v))) : samples.slice();
}

/**
 * Subtracts a centered rolling average to remove slow trends / DC drift.
 * Uses exactly the configured window length: odd windows are symmetric around
 * each sample, while even windows center between the current and previous
 * sample with the extra sample on the left. Non-finite observations are ignored
 * in the average and remain NaN in the result.
 */
export function detrendMovingAverage(data: number[], windowSize: number): number[] {
  const n = data.length;
  const w = Math.max(3, Math.min(Math.floor(windowSize), n));
  const left = Math.floor(w / 2);
  const right = w - 1 - left;

  // Prefix sum for O(n) rolling average
  const prefix = new Float64Array(n + 1);
  const counts = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) {
    const valid = Number.isFinite(data[i]);
    prefix[i + 1] = prefix[i] + (valid ? data[i] : 0);
    counts[i + 1] = counts[i] + (valid ? 1 : 0);
  }

  const detrended = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - left);
    const end = Math.min(n - 1, i + right);
    const count = counts[end + 1] - counts[start];
    const mean = count ? (prefix[end + 1] - prefix[start]) / count : 0;
    detrended[i] = data[i] - mean;
  }

  return detrended;
}

function createHannWindow(length: number): Float64Array {
  const win = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (length - 1)));
  }
  return win;
}

/**
 * Iterative Radix-2 Cooley-Tukey FFT returning |X[k]|^2 for real input.
 */
function computeRealFFTMagnitudeSq(realInput: Float64Array): Float64Array {
  const n = realInput.length;
  const re = new Float64Array(realInput);
  const im = new Float64Array(n);

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tempRe = re[i];
      re[i] = re[j];
      re[j] = tempRe;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  // Butterfly stages
  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const theta = (-2 * Math.PI) / size;
    const wStepRe = Math.cos(theta);
    const wStepIm = Math.sin(theta);

    for (let i = 0; i < n; i += size) {
      let wRe = 1;
      let wIm = 0;

      for (let k = 0; k < halfSize; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + halfSize;

        const tRe = wRe * re[oddIdx] - wIm * im[oddIdx];
        const tIm = wRe * im[oddIdx] + wIm * re[oddIdx];

        re[oddIdx] = re[evenIdx] - tRe;
        im[oddIdx] = im[evenIdx] - tIm;
        re[evenIdx] += tRe;
        im[evenIdx] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  const numFreqs = (n >> 1) + 1;
  const magSq = new Float64Array(numFreqs);
  for (let k = 0; k < numFreqs; k++) {
    magSq[k] = re[k] * re[k] + im[k] * im[k];
  }
  return magSq;
}

/**
 * Flags prominent local maxima and clusters harmonic overtones (T/2, T/3, T/4...).
 */
function detectPeaksAndHarmonics(bins: SpectrumBin[]): void {
  if (bins.length < 3) return;

  const powers = bins.map((b) => b.power).sort((a, b) => a - b);
  const medianPower = powers[Math.floor(powers.length / 2)];
  const threshold = medianPower * 1.5;

  const peaks: SpectrumBin[] = [];
  for (let i = 0; i < bins.length; i++) {
    const prev = i > 0 ? bins[i - 1].power : -Infinity;
    const curr = bins[i].power;
    const next = i < bins.length - 1 ? bins[i + 1].power : -Infinity;

    if (curr > prev && curr >= next && curr > threshold) {
      bins[i].isPeak = true;
      bins[i].uncertain = i === 0 || i === bins.length - 1;
      peaks.push(bins[i]);
    }
  }

  // Sort peaks from longest period (fundamental candidate) to shortest
  const sortedByPeriodDesc = [...peaks].sort(
    (a, b) => b.period - a.period,
  );
  let groupCounter = 0;

  for (let i = 0; i < sortedByPeriodDesc.length; i++) {
    const fundamental = sortedByPeriodDesc[i];
    if (fundamental.harmonicGroup !== -1) continue;

    const groupId = groupCounter++;
    fundamental.harmonicGroup = groupId;
    fundamental.fundamentalPeriod = fundamental.period;
    fundamental.harmonicOrder = 1;
    // A peak with fewer than two cycles per FFT window is poorly resolved.
    const frequencyStep = Math.abs(bins[0].frequency - bins[1].frequency);
    if (fundamental.frequency < 2 * frequencyStep) fundamental.uncertain = true;

    // Check if shorter peaks are integer harmonics (f_h = m * f_0 => T_h = T_0 / m)
    for (let j = i + 1; j < sortedByPeriodDesc.length; j++) {
      const candidate = sortedByPeriodDesc[j];
      if (candidate.harmonicGroup !== -1) continue;

      const ratio = fundamental.period / candidate.period;
      const nearestInt = Math.round(ratio);

      if (
        nearestInt >= 2 &&
        nearestInt <= 6 &&
        Math.abs(ratio - nearestInt) / nearestInt < 0.06
      ) {
        candidate.harmonicGroup = groupId;
        candidate.fundamentalPeriod = fundamental.period;
        candidate.harmonicOrder = nearestInt;
      }
    }
  }
}

/** Human-readable classification for a detected peak. */
export function describePeak(bin: SpectrumBin, unit = "days"): string {
  if (!bin.isPeak) return "Not a peak";
  if (bin.harmonicOrder && bin.harmonicOrder > 1 && bin.fundamentalPeriod) {
    return `${bin.harmonicOrder}× overtone of ${Number(bin.fundamentalPeriod.toPrecision(4))} ${unit}`;
  }
  return bin.uncertain ? "Fundamental candidate (boundary)" : "Fundamental candidate (1×)";
}
