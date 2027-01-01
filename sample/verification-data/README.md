# Host verification test data (Scenarios 1–2)

Datasets for the **Host verification pass** (`plan/roadmap.md`, details in
`plan/ui-style-guide.md` §12), currently covering Scenario 1 (data binding and report
integration) and Scenario 2 (time model, settings and guidance). Keep each dataset on its own
report page (or in separate tables) so bindings do not mix with the main sample report.

Primary datasets (already in the repo root):

- `sample-crm.csv` — 719 daily rows, sparse series with 11 single-day missing dates, columns
  `Date, LeadsCreated, ClosedWonRevenue, QuarterLabel`. With the default Missing Samples option
  (**Stop and report**) it intentionally shows the blocked message "Missing samples detected. In
  the Format pane, under Data Preparation, change Missing Samples or correct the data." Use it to
  test the blocked state and recovery via **Fill with zero** or **Linear interpolation**.
  Bind `Date` → Time or Index and `LeadsCreated` (or `ClosedWonRevenue`) → Values.
- `sample-crm-regular.csv` — 730 daily rows (730 expected samples, no missing dates), regular series alternative. Use this as the primary
  happy-path dataset for the main report page.

Generated datasets in this folder:

| File | Bind as | Check (instruction step) | Expected |
| --- | --- | --- | --- |
| `tiny-1-row.csv` | `Time` (numeric index) → Time or Index; `Value` → Values | S1.4 row counts | Blocked state "At least 8 observed samples per series are required."; no crash, no console errors. |
| `tiny-2-rows.csv` | same | S1.4 row counts | Same insufficient-samples message; no crash. |
| `dirty-values.csv` | same | S1.3 dirty values | 14 rows (Time 1–14) with 13 numeric values and one blank at Time 3. Default **Stop and report** blocks with "Missing samples detected…"; choose **Fill with zero** or **Linear interpolation** to render. Check the filled-samples note, the log1p clipping warning for `-25`, `0` and `2.5` handling, and tooltip precision for the 16-digit value. No crash. |
| `infinity-nan.m` | Power Query blank query (see file header) | S1.3 Infinity/NaN | 12 rows with 10 finite values plus `#infinity` and `#nan`. If Power BI delivers non-finite numbers: invalid-entries message. If it converts them to blanks: default **Stop and report** blocks with the missing-samples message; **Fill with zero** or **Skip incomplete segments** renders cleanly. Never crashes. |
| `wrong-type-time.csv` | `Time` (text) → Time or Index; `Value` → Values | S1.3 wrong types | Expect message "Time or Index must contain Date/DateTime values or numeric sample positions." |
| `wrong-type-value.csv` | `Time` → Time or Index; `Value` (text) → Values | S1.3 wrong types | Expect message "Time or Index and Values must contain valid entries. Correct the delivered data before analysis." If Power BI refuses to bind the text column to Values, record that host behavior instead. |
| `rows-5000.csv` | `Date` → Time or Index; `Value` → Values | S1.4 row counts (~5,000) | Normal spectrum, Families table and time labels for 5,000 daily samples (2000-01-01 onward, 7-day + 30-day cycles plus small deterministic noise). |
| `rows-20000.csv` | same | S1.4 row counts (≥20,000) | `capabilities.json` requests `top: 10000` per category, so the host may deliver 10,000 rows and/or data segments. Either Fobi renders the delivered series or shows "Power BI delivered only a data segment. Filter the visual to a complete, smaller series." No blank canvas, no exceptions. |
| `repeated-positions.csv` | `Time` → Time or Index; `Value` → Values | S2.2 host boundary | Power BI aggregates duplicate Time rows before delivering data, so Fobi receives 12 distinct positions and renders normally under default **Stop and report**. This confirms Fobi only sees host-aggregated rows; repeated-position policies and the "Repeated positions detected…" blocked state are covered by unit tests. Choosing Sum / Average / Minimum / Maximum is still testable when duplicate positions reach the visual (Average → 18; Data health shows Repeated rows 1 and the note "Repeated positions combined using …"). |
| `gap-run.csv` | `Time` → Time or Index; `Value` → Values | S2.3 interpolation limit | 20 rows with a run of four missing samples at Time 7–10 (16 observed). Default **Stop and report** blocks; **Linear interpolation** with default limit 3 shows "A run of missing samples exceeds the interpolation limit…"; raise **Maximum missing samples to interpolate** to 4 → renders with Filled samples 4. |
| `edge-gap.csv` | same | S2.3 host boundary | Power BI omits rows whose Sum(Value) is blank (Time 1 and Time 12), delivering only Time 2–11 (10 contiguous samples). **Stop and report** therefore renders normally; this confirms Fobi only sees delivered rows. Fobi's edge-gap interpolation guard is covered by unit tests; interior gaps (e.g. `dirty-values.csv` or `gap-run.csv`) are the host-triggerable missing-sample cases. |
| `business-days.csv` | `Date` → Time or Index; `Value` → Values | S2.4 business days | 29 weekday rows from 2024-01-02 to 2024-02-09 (2024-01-01 intentionally omitted). With **Time Basis** = Business days and Excluded Holidays `2024-01-01` it renders 29 sessions. Clearing holidays blocks with missing sample at 2024-01-01; invalid holiday text shows the YYYY-MM-DD error; `sample-crm-regular.csv` (contains weekend rows) blocks with the weekend/holiday message. |

Notes:

- `rows-5000.csv` and `rows-20000.csv` are generated deterministically (fixed seed), so results
  are reproducible. The 20,000-row file spans 2000-01-01 through 2054-10-03.
- `dirty-values.csv` Time 3 has an empty cell after the comma; Power BI imports it as blank/null.
- Record pass/fail per host (Desktop and Service, plus Edge/Chrome/Firefox for the browser step)
  with the exact packaged `.pbiviz` filename.
