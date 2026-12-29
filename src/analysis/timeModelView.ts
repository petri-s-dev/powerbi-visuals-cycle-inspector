import type { TimeConfig, TimeModel, TimeInputType } from "./timeModel";
import type { PreparationPolicy, SeriesDiagnostics } from "./preparation";

/** Time-model and preparation state produced by analysis for settings and health UI. */
export interface TimeModelView {
  error?: string;
  inputType: TimeInputType;
  basis?: TimeModel["basis"];
  config: TimeConfig;
  policy: PreparationPolicy;
  clockMode: string;
  time?: TimeModel;
  diagnostics?: SeriesDiagnostics[];
  warnings?: string[];
}
