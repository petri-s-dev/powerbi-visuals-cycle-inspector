# Spectrum readability

## Display contract

The initial view can zoom to the strongest estimated family using **Initially Zoom to Dominant Family**. **Full spectrum** resets the range. Opening a family in the Cycle inspector preserves the current range.

The Families table contains family visibility controls, an icon Inspect action and explicit peak zoom actions, with a single Overtones toggle above the plot. Hidden families remain available in the table. Clicking a family lobe in the plot, using Inspect in its **Families** row, or using **Waveforms** above the plot opens the Cycle inspector. Row clicks in the table do nothing. Drag to zoom and use **Zoom Back** to return one zoom level. Hovering highlights a family with a lobe band and full-opacity bars without dimming other families.

Controls affect the primary series. The optional residual/original comparison remains independent. Display controls preserve the underlying PSD and raw CSV values.

## Scaling and classification

Peaks are descriptive local maxima above 1.5 times median power among displayed bins. Search limits change the median, neighbors and boundary flags, and hide faster components from candidates without removing them from the signal. Families are grouped greedily from longest period first using integer orders 2–6 within a 6% period tolerance, so grouping and boundary candidates are estimates and can misgroup or split components. Family power sums PSD times frequency spacing in non-overlapping neighborhoods extending up to two bins from detected peaks; it is an apparent PSD attribution, not fitted variance or a significance test. A question mark identifies a poorly resolved or boundary candidate. Nyquist candidates can appear but cannot be fitted because phase is unidentifiable. Unassigned background remains visible.

Square root is the default Y scale. Linear and logarithmic scales are also available. Logarithmic mode displays power in dB relative to the visible reference maximum, with a floor of −60 dB. Zero maps to the floor. Focusing can rescale Y, and the primary series has its own reference outside residual comparison.
