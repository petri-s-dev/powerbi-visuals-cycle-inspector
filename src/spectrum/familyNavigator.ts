import type { SpectrumBin } from "../analysis/fourier";
import { FamilyView, familyDomain, indexFamilies } from "./spectrumFamilies";

/** Local plot visibility and the initial view. Selection and manual zoom live separately. */
export class FamilyNavigator {
  private view: FamilyView = { index: { families: [], owners: [] }, selected: null,
    hidden: new Set(), hiddenOvertones: new Set(),
    fundamentalsOnly: false, domain: null };
  private key = "";

  clear(): void { this.key = ""; }

  configure(bins: SpectrumBin[], bounds: [number, number], logX: boolean, unit: string, autoFocus: boolean): FamilyView {
    const key = JSON.stringify([bins.map((b) => [b.frequency, b.power, b.harmonicGroup]), bounds, logX, unit, autoFocus]);
    if (key !== this.key) {
      this.key = key;
      const index = indexFamilies(bins);
      this.view = { index, selected: null, hidden: new Set(), hiddenOvertones: new Set(),
        fundamentalsOnly: false,
        domain: autoFocus && index.families.length ? familyDomain(index.families[0], bounds, logX) : null };
    }
    return this.view;
  }

  fullSpectrum(): void { this.view.domain = null; }
}
