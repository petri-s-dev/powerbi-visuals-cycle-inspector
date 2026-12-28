# Future visual — Fobi Time–Frequency

## Idea

Explore when cycles appear or disappear and how transient changes unfold. A campaign may coincide with a temporary rise and a decaying response. Event markers and an optional response fit could help describe the timing.

## Candidate approaches

- A short-time Fourier spectrogram for changing frequency content.
- Haar or Daubechies wavelet decomposition for localized changes at multiple scales. A continuous wavelet view could show localized oscillations.
- Optional event annotations with a clearly stated response model and uncertainty.
- A sawtooth fit could describe repeated ramps and resets. Fourier harmonics already represent such shapes. Consider a separate waveform fitting experiment only if examples demonstrate a need.

## Open design questions

Window length, time–frequency resolution, wavelet choice, boundary handling, missing samples and computational cost need validation. A temporal association alone cannot establish a campaign's effect.

## Status

Separate future visual. Explore after Fobi Spectrum is packaged. This is unscheduled and has no implementation or packaging dependency in the current Fobi Spectrum roadmap.
