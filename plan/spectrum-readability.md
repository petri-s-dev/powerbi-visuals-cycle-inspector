# Spectrum readability

## Display contract

The initial view can zoom to the strongest estimated family using **Initially Zoom to Dominant Family**. **Full spectrum** resets the range. Opening a family in the Cycle inspector preserves the current range.

The Families table contains family visibility controls, an icon Inspect action and explicit peak zoom actions, with a single Overtones toggle above the plot. Hidden families remain available in the table. Clicking a family lobe in the plot, using Inspect in its **Families** row, or using **Combined cycles** above the plot opens the Cycle inspector. Row clicks in the table do nothing. Drag to zoom and use **Zoom Back** to return one zoom level. Hovering highlights a family with a lobe band and full-opacity bars without dimming other families.

Controls affect the primary series. The optional residual/original comparison remains independent. Display controls preserve the underlying PSD and raw CSV values.

## Scaling and classification

Family power sums PSD times frequency spacing in non-overlapping neighborhoods extending up to two bins from detected peaks. Grouping and boundary candidates are estimates. A question mark identifies a poorly resolved or boundary candidate. Unassigned background remains visible.

Square root is the default Y scale. Linear and logarithmic scales are also available. Logarithmic mode displays power in dB relative to the visible reference maximum, with a floor of −60 dB. Zero maps to the floor. Focusing can rescale Y, and the primary series has its own reference outside residual comparison.
