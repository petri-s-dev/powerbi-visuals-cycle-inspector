export interface CycleComponent {
  frequency: number;
  amplitude: number;
  /** Radians in A cos(2 pi f t + phase), relative to grid origin. */
  phase: number | null;
  cosine: number;
  sine: number;
}

export type CycleFit = { ok: false; message: string } | {
  ok: true;
  components: CycleComponent[];
  intercept: number;
  slope: number; // Change per time unit, with intercept at the grid origin.
  cycleRSquared: number | null; // Improvement over a linear trend alone.
  fitted: number[];
  residual: number[]; // transformed observations minus oscillations, retaining the level
  rSquared: number | null;
  rmse: number;
  count: number;
};

/** Joint least squares with a linear trend and reorthogonalized QR.
 * Input is on the chosen transformed basis, before detrending. NaNs stay excluded.
 */
export function fitCycles(values: number[], interval: number, frequencies: number[]): CycleFit {
  const fail = (message: string): CycleFit => ({ ok: false, message });
  if (!Number.isFinite(interval) || interval <= 0 || !frequencies.length || frequencies.length > 12)
    return fail("Select between 1 and 12 distinct frequencies.");
  const cycles = frequencies.map((f) => f * interval);
  if (cycles.some((f) => !Number.isFinite(f) || f <= 0 || f >= 0.5 - 1e-10))
    return fail("A frequency is outside the identifiable sine/cosine range, or at Nyquist.");
  for (let i = 0; i < cycles.length; i++) for (let j = 0; j < i; j++)
    if (Math.abs(cycles[i] - cycles[j]) < 1 / values.length)
      return fail("Selected frequencies are too close to distinguish on this grid.");
  const slots: number[] = [];
  values.forEach((v, i) => { if (Number.isFinite(v)) slots.push(i); });
  const p = 2 + 2 * cycles.length;
  if (slots.length <= p + 1) return fail("Too few usable observations for this fit.");
  // Center and scale time so the trend column remains well conditioned.
  const center = (values.length - 1) / 2;
  const scale = Math.max(1, center);
  const count = slots.length;
  const columns: Float64Array[] = [new Float64Array(count), new Float64Array(count)];
  for (let pos = 0; pos < count; pos++) {
    columns[0][pos] = 1;
    columns[1][pos] = (slots[pos] - center) / scale;
  }
  for (const f of cycles) {
    const cosine = new Float64Array(count);
    const sine = new Float64Array(count);
    for (let pos = 0; pos < count; pos++) {
      const angle = 2 * Math.PI * ((f * slots[pos]) % 1);
      cosine[pos] = Math.cos(angle);
      sine[pos] = Math.sin(angle);
    }
    columns.push(cosine, sine);
  }
  const dot = (a: Float64Array, b: Float64Array) => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  };
  const r = Array.from({ length: p }, () => new Float64Array(p));
  const q: Float64Array[] = [];
  let smallest = Infinity;
  let largest = 0;
  for (let j = 0; j < p; j++) {
    const v = new Float64Array(columns[j]);
    for (let pass = 0; pass < 2; pass++) for (let k = 0; k < j; k++) {
      const projection = dot(q[k], v);
      r[k][j] += projection;
      for (let i = 0; i < v.length; i++) v[i] -= projection * q[k][i];
    }
    const norm = Math.sqrt(dot(v, v));
    smallest = Math.min(smallest, norm);
    largest = Math.max(largest, norm);
    if (!Number.isFinite(norm) || norm <= 1e-10 || smallest / largest < 1e-8)
      return fail("The selected components cannot be fitted reliably on the available samples.");
    r[j][j] = norm;
    for (let i = 0; i < v.length; i++) v[i] /= norm;
    q.push(v);
  }
  const y = Float64Array.from(slots, (i) => values[i]);
  const coefficients = q.map((col) => dot(col, y));
  for (let j = p - 1; j >= 0; j--) {
    for (let k = j + 1; k < p; k++) coefficients[j] -= r[j][k] * coefficients[k];
    coefficients[j] /= r[j][j];
  }
  if (coefficients.some((v) => !Number.isFinite(v))) return fail("The fit exceeded the numeric range.");
  const magnitude = Math.sqrt(y.reduce((sum, v) => sum + v * v, 0) / y.length);
  const components = frequencies.map((frequency, j) => {
    const cosine = coefficients[2 + 2 * j], sine = coefficients[3 + 2 * j];
    const amplitude = Math.hypot(cosine, sine);
    return { frequency, cosine, sine, amplitude,
      phase: amplitude <= magnitude * 1e-10 ? null : Math.atan2(-sine, cosine) };
  });
  const fitted = Array<number>(values.length).fill(NaN);
  const residual = Array<number>(values.length).fill(NaN);
  const mean = y.reduce((a, b) => a + b, 0) / y.length;
  const slopePerSlot = coefficients[1] / scale;
  const intercept = coefficients[0] - slopePerSlot * center;
  // Compare the full fit with the intercept-and-trend projection from QR.
  const trendProjection = [dot(q[0], y), dot(q[1], y)];
  let sse = 0, variance = 0, trendSse = 0;
  for (let pos = 0; pos < count; pos++) {
    const i = slots[pos];
    let wave = 0;
    for (let j = 0; j < components.length; j++) {
      const c = components[j];
      wave += c.cosine * columns[2 + 2 * j][pos] + c.sine * columns[3 + 2 * j][pos];
    }
    const value = y[pos];
    fitted[i] = intercept + slopePerSlot * i + wave;
    residual[i] = value - wave;
    sse += (value - fitted[i]) ** 2;
    variance += (value - mean) ** 2;
    const trendError = value - trendProjection[0] * q[0][pos] - trendProjection[1] * q[1][pos];
    trendSse += trendError * trendError;
  }
  if (!Number.isFinite(sse) || !Number.isFinite(variance) || !Number.isFinite(trendSse)) return fail("Fit quality exceeded the numeric range.");
  return { ok: true, components, intercept, slope: slopePerSlot / interval, fitted, residual,
    count: slots.length, rmse: Math.sqrt(sse / slots.length), rSquared: variance > 0 ? 1 - sse / variance : null,
    cycleRSquared: trendSse > Number.EPSILON * Math.max(1, variance) ? Math.max(0, 1 - sse / trendSse) : null };
}

/** Reconstruct only the fitted oscillations on each usable grid position.
 * Evaluates cos/sin terms directly rather than subtracting fit.residual from the
 * observations, so a large level or trend cannot swamp small oscillations via
 * cancellation. Excluded slots stay NaN, matching fit.residual.
 */
export function selectedWave(
  fit: Extract<CycleFit, { ok: true }>, interval: number, count: number = fit.residual.length,
): number[] {
  const wave = Array<number>(count).fill(NaN);
  for (let i = 0; i < count; i++) {
    if (!Number.isFinite(fit.residual[i])) continue;
    let sum = 0;
    for (const component of fit.components) {
      const angle = 2 * Math.PI * ((component.frequency * interval * i) % 1);
      sum += component.cosine * Math.cos(angle) + component.sine * Math.sin(angle);
    }
    wave[i] = sum;
  }
  return wave;
}
