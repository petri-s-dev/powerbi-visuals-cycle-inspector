# Spectrum interaction polish

## Interaction

Hover snaps to the nearest visible bin and outlines it. A click selects the
associated family anywhere along the plot height, or the bin when unassigned. Click the selected family again,
press Escape, or click outside the plot to clear selection. Selection stays
within the visual and does not cross-filter other visuals.

The selection line names the selected family. Peak details, relative power and
cycles per window are in the expanded Families table family.

The **Inspect family** action is available for bins assigned to a detected
family in the original spectrum. It opens a full-canvas view. Returning
preserves the spectrum selection and zoom. Residual spectra do not
open the inspector. Right-click (and touch long-press) opens the Power BI host context menu via `selectionManager.showContextMenu` wired by the visual (AppSource policy 1180.2); right-click is not a local selection gesture.

Context-menu contract:
- The visual root handles the browser `contextmenu` event for right-click and touch long-press, prevents the browser menu, and passes viewport `clientX`/`clientY` coordinates to Power BI.
- Empty space, computed spectrum bins, fitted/profile marks, toolbars and tables use `{}`. FFT bins and fitted waves are derived values, not source rows, so no selection IDs are attached to them.
- The inspector Time view uses real selection IDs only for original prepared values with one unambiguous source category row. Aggregated, interpolated, excluded, residual, isolated and fitted points use empty-space mode. Normal Fobi selection never calls `selectionManager.select`, so it remains local. Host menu **Include**/**Exclude** are explicit Power BI actions and may cross-filter; their behavior must be verified in Desktop and Service before release.

Family selection and explicit Hide controls remain independent.
The Families table manages visibility and zoom actions.

## Verification

Unit tests cover selection transitions, context-menu selection arguments and
source-row provenance. Verify pointer, touch long-press, tooltip dismissal and
keyboard behavior, small canvases, empty-space/data-point host menus (including
Include/Exclude behavior), and view restoration in Power BI Desktop and Service
before release.
