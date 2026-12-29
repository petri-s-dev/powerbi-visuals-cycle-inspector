import type { SpectrumBin } from "./fourier";
import type { TimeModel } from "./timeModel";
import type { PreparationPolicy } from "./preparation";
import type { RemovedCycle } from "./residualHistory";

/** Residual analysis subtracts the selected waves; wave isolation keeps only them. */
export type AnalysisMode = "residual" | "isolated";

/** Inputs shared by the inspector and the original/residual spectrum session. */
export interface CycleAnalysisInput {
  values: number[]; // transformed, before detrending
  filledSlots?: boolean[]; // synthetic positions in the original prepared signal
  bins: SpectrumBin[];
  time: TimeModel;
  basis: string;
  logTransform: boolean;
  policy: PreparationPolicy;
  level?: number;
  originalVariation?: number;
  segmentLength?: number;
  isolated?: boolean;
  removedCycles?: RemovedCycle[];
}

/** Fingerprint the analysis inputs; view options such as selection IDs stay out. */
export function cycleAnalysisKey(data: CycleAnalysisInput): string {
  return JSON.stringify([
    data.values,
    data.filledSlots,
    data.bins.map((bin) => [bin.frequency, bin.power, bin.harmonicGroup]),
    data.time,
    data.basis,
    data.policy,
    data.segmentLength,
    data.level,
    data.originalVariation,
    data.isolated,
    data.removedCycles,
    data.logTransform,
  ]);
}
