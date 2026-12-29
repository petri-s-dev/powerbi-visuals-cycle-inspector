import type { SpectrumBin } from "../analysis/fourier";
import { indexFamilies } from "../analysis/families";
import { FamilyView, familyDomain } from "./spectrumFamilies";

/** Local plot visibility and the initial view. Manual zoom lives separately. */
export class FamilyNavigator {
  private view: FamilyView = { index: { families: [], owners: [] },
    hidden: new Set(), fundamentalsOnly: false, domain: null };
  private key = "";

  clear(): void { this.key = ""; }

  configure(bins: SpectrumBin[], bounds: [number, number], logX: boolean, unit: string, autoFocus: boolean): FamilyView {
    const key = JSON.stringify([bins.map((b) => [b.frequency, b.power, b.harmonicGroup]), bounds, logX, unit, autoFocus]);
    if (key !== this.key) {
      this.key = key;
      const index = indexFamilies(bins);
      this.view = { index, hidden: new Set(), fundamentalsOnly: false,
        domain: autoFocus && index.families.length ? familyDomain(index.families[0], bounds, logX) : null };
    }
    return this.view;
  }

  fullSpectrum(): void { this.view.domain = null; }
}
