# Spectrum readability

## Display contract

The initial view can zoom to the strongest estimated family using **Initially Zoom to Dominant Family**. **Full spectrum** resets the range. Family selection preserves the current range.

The Families table contains family visibility controls, overtone controls and explicit peak zoom actions. Hidden families remain available in the table. Click a snapped bin to select its family, then expand its **Families** row for details. Drag to zoom and use **Zoom Back** to return one zoom level. Selection dims other families temporarily.

Controls affect the primary series. The optional residual/original comparison remains independent. Display controls preserve the underlying PSD and raw CSV values.

## Scaling and classification

Family power sums PSD times frequency spacing in non-overlapping neighborhoods extending up to two bins from detected peaks. Grouping and boundary candidates are estimates. A question mark identifies a poorly resolved or boundary candidate. Unassigned background remains visible.

Square root is the default Y scale. Linear and logarithmic scales are also available. Logarithmic mode displays power in dB relative to the visible reference maximum, with a floor of −60 dB. Zero maps to the floor. Focusing can rescale Y, and the primary series has its own reference outside residual comparison.
