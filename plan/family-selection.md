# Family selection and the Families table

## Interaction

Click a coloured spectral lobe to select its estimated family. Unassigned
bins remain individually selectable. Click the selected family again or press
Escape to clear selection. Selection stays local and preserves the plot range.
The status above the plot identifies the family, colour and estimated
fundamental frequency and period, and offers Cycle inspector for an assigned family.

Family colours and selection include the nearest peak's lobe, limited to two
frequency bins on either side. This estimated neighborhood is also used to
integrate family power. It can include neighboring bars with spectral leakage.

## Families table

Chart visibility settings never affect fits, residuals or CSV export. The Families table groups detected peaks by family. Each family row has direct Inspect, visibility and overtone controls. Visibility uses an eye icon, overtones use checkboxes, and the expansion chevron is separate from its subtle overtone-count label (omitted when there are no overtones). Numeric columns are right-aligned with extra separation between frequency and PSD, and their units appear in the headers. The header's Reset visibility action restores all families and overtones without changing zoom. Expand a family to see its selected-row-highlighted estimated fundamental, relative power, cycles per window, any uncertainty, and each detected member as a compact, indented row without action buttons. The Overtones column checkbox toggles their visibility on the plot for all families.
Click a family row to select its family. Use the separate zoom button on the family row to zoom to its representative peak and close the table. Hide and overtone visibility controls affect
the plot and remain independent of selection. Hidden families remain in the
table. Column controls apply to all families, and Restore all clears visibility
filters.

## Toolbar

Families, Zoom Back, Full spectrum and Copy CSV remain available
above the plot. Zoom Back and Full spectrum stay visible and are disabled when unavailable. Cycle inspector appears beside the selected family. Restore original signal appears during residual analysis.
The family picker, previous/next controls and common calendar annotations are removed.

## Verification

Unit tests cover visibility actions and family representatives. Verify
keyboard focus, palette consistency, table actions, zoom and small canvases in
Power BI Desktop and Service before release.
