# Future visual — Fobi Events

## Idea

Analyze individual event arrivals such as calls, purchases or tickets. Show arrival times, rates and clustering. A Hawkes process could model how past events relate to the intensity of future arrivals.

## Data and interpretation

Use event timestamps and, where relevant, event types or marks. Require observation-window boundaries and consider missing exposure, duplicate events and changing baseline rates. Aggregated sales totals alone cannot identify individual arrivals.

Hawkes fitting would need model selection, diagnostics and uncertainty estimates. Apparent clustering can arise from changing background rates. A fitted self-excitation term does not establish causation.

## Status

Separate future visual. Keep event-process settings out of Fobi Spectrum. This is unscheduled and has no implementation or packaging dependency in the current Fobi Spectrum roadmap.
