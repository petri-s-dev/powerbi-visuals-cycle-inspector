# Spectrum interaction polish

## Interaction

Hover snaps to the nearest visible bin. Unassigned bins get a single-bin outline; assigned families get a family-coloured band over the visible lobe with full-opacity bars, without dimming other families. In host high contrast the band is a dashed `foregroundSelected` outline.

Clicking a lobe assigned to a detected family selects that family's peaks and opens its Cycle profile in the Cycle inspector; unassigned bins are inert and double-click does nothing. The visual keeps no selection state and no selection text above the plot. Return from the inspector preserves the current zoom. Right-click (and touch long-press) opens the Power BI host context menu via `selectionManager.showContextMenu` wired by the visual (AppSource policy 1180.2); right-click is not a local selection gesture.

Peak details, relative power and cycles per window are in the expanded Families table family. Each family row has an icon Inspect action, and **Combined cycles** above the plot opens the default combined component set in Time view. The inspector consolidates family and component selection into one editable peak table shared by the Cycle profile and Time views.

Context-menu contract:
- The visual root handles the browser `contextmenu` event for right-click and touch long-press, prevents the browser menu, and passes viewport `clientX`/`clientY` coordinates to Power BI.
- Empty space, computed spectrum bins, fitted/profile marks, toolbars and tables use `{}`. FFT bins and fitted waves are derived values, not source rows, so no selection IDs are attached to them.
- The inspector Time views use real selection IDs only for original prepared values with one unambiguous source category row. Aggregated, interpolated, excluded, residual, isolated and fitted points use empty-space mode. Normal Fobi interaction never calls `selectionManager.select`, so it remains local. Host menu **Include**/**Exclude** are explicit Power BI actions and may cross-filter; their behavior must be verified in Desktop and Service before release.

Family hover, click-to-inspect and explicit Hide controls remain independent.
The Families table manages visibility, inspection and zoom actions.

## Verification

Unit tests cover bin lookup, context-menu selection arguments and source-row provenance. Verify pointer, touch long-press, tooltip dismissal and keyboard behavior, small canvases, empty-space/data-point host menus (including Include/Exclude behavior), and view restoration in Power BI Desktop and Service before release.
