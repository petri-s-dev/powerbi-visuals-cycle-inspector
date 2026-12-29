import type { TimeModel } from "../analysis/timeModel";

export type TimeRange = [number, number];

/** Convert a display-unit offset to a timestamp when the time basis supports it. */
export function timeDate(offset: number, time: TimeModel): Date | null {
  if ((time.clock !== "calendar" && time.clock !== "elapsed") || !time.origin || !time.secondsPerUnit || !Number.isFinite(offset)) return null;
  const origin = new Date(time.clock === "calendar" ? `${time.origin.slice(0, 10)}T00:00:00Z` : time.origin);
  const date = new Date(origin.getTime() + offset * time.secondsPerUnit * 1000);
  return Number.isFinite(date.getTime()) ? date : null;
}

/** Limit a requested viewport to the available time span. */
export function clampTimeRange(start: number, length: number, total: number, interval: number): TimeRange {
  if (![start, length, total, interval].every(Number.isFinite) || total <= 0 || interval <= 0)
    return [0, Math.max(0, total || 0)];
  const span = Math.min(total, Math.max(Math.min(interval * 2, total), length));
  const left = Math.max(0, Math.min(total - span, start));
  return [left, left + span];
}

/** Fixed-day candidates are suggestions for a separate fit, never changes to the PSD. */
export function calendarCandidate(period: number, time: TimeModel): number | null {
  if (time.clock !== "calendar" || !time.secondsPerUnit || !Number.isFinite(period) || period <= 0) return null;
  const days = period * time.secondsPerUnit / 86400;
  const candidates = [7, 14, 30.4375, 91.3125, 365.25];
  const nearest = candidates.reduce((a, b) => Math.abs(a - days) / a < Math.abs(b - days) / b ? a : b);
  return Math.abs(nearest - days) / nearest <= 0.06 &&
    time.interval * time.secondsPerUnit / (nearest * 86400) < 0.5 - 1e-10 ? nearest : null;
}

/** Describe the fundamental's first modeled peak using the calendar origin. */
export function weeklyPeakLabel(phase: number | null, origin: string | undefined): string | null {
  if (phase === null || !origin || !/^\d{4}-\d{2}-\d{2}$/.test(origin)) return null;
  const date = new Date(origin + "T00:00:00Z");
  if (!Number.isFinite(date.getTime())) return null;
  const offset = ((-phase / (2 * Math.PI) * 7) % 7 + 7) % 7;
  const peak = new Date(date.getTime() + offset * 86400000);
  const day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][peak.getUTCDay()];
  return day;
}
