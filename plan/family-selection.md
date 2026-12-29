# Family hover and the Families table

## Interaction

Hovering the plot snaps to the nearest visible bin. Unassigned bins get a single-bin hover outline; assigned families get a translucent family-coloured band over the visible lobe and full-opacity bars. Other families are not dimmed. In host high contrast the band is a dashed `foregroundSelected` outline, and forced-colors uses a `Highlight` outline.

Clicking a coloured spectral lobe opens that family in the Cycle inspector. Clicking an unassigned bin does nothing, and double-click does nothing. The visual keeps no selection state, no selection dimming and no selection line above the plot; Escape only cancels an active drag. Plot range stays unchanged by inspection and navigation.

Family colours and hover highlighting include the nearest peak's lobe, limited to two frequency bins on either side. This estimated neighborhood is also used to integrate family power. It can include neighboring bars with spectral leakage.

## Families table

Chart visibility settings never affect fits, residuals or CSV export. The Families table groups detected peaks by family. Each family row has a subtle icon Inspect action in a dedicated **Inspect** column, a visibility toggle and a zoom action. The Inspect icon opens the Cycle inspector, the expansion chevron is separate from its subtle overtone-count label (omitted when there are no overtones), and overtone rows leave the Inspect cell empty. Numeric columns are right-aligned with extra separation between frequency and PSD, and their units appear in the headers. Expand a family to see its estimated fundamental, relative power, cycles per window, any uncertainty, and each detected member as a compact, indented row with its own zoom button. A single Overtones toggle above the plot shows or hides all overtones without changing zoom.

Clicking a family row does nothing. Use the icon Inspect action on the family row to open that family in the Cycle inspector, or use zoom to focus the representative peak or an expanded overtone peak and close the table. Hide and the global Overtones toggle affect the plot and remain independent of zoom and inspection. Hidden families remain in the table. Column controls apply to all families.

## Toolbar

Combined cycles opens the Cycle inspector on the default combined component set in Time view, and Overtones toggles all overtone peaks. Family click and the Families Inspect action select that family's peaks and open Cycle profile; there is no scope switch or separate component-set mode. Families, Zoom Back, Full spectrum, Range and Export remain available above the plot. Zoom Back and Full spectrum stay visible and are disabled when unavailable. Restore original signal appears during residual analysis. The family picker, previous/next controls and common calendar annotations are removed.

## Verification

Unit tests cover visibility actions, family representatives and bin lookup. Verify keyboard focus, palette consistency, table actions, zoom and small canvases in Power BI Desktop and Service before release.
