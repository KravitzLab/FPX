# FPX technical methods

[Launch FPX](https://kravitzlab.github.io/FPX/) · [User guide and workflow overview](README.md)

This describes the implemented comparison methods in FPX. The presets reproduce relevant processing ideas, not the original packages' entire analysis suites. [assets/core.js](assets/core.js) defines the exact defaults and execution order; [assets/import.js](assets/import.js) handles data import.

## Data preparation

FPX accepts a single recording in CSV/TSV or ZIP, optionally with an event file. Common headers include Time/Time_s/Time_ms, Fluorescence/470/CH1-470 and Isosbestic/UV/410/CH1-410. Event_*, TTL*, cue and trigger columns encode rising/nonzero events; RWD Events.csv files retain pulse-width labels such as pulse100 and pulse500. The importer prioritizes explicit time units; otherwise it uses plausible duration and sample interval to infer seconds or milliseconds. The inferred unit, duration and rate are shown.

The longest continuous finite run is resampled to its median interval. Acquisition gaps are not bridged. Only one optical channel pair is currently analyzed per recording. Native NWB, multi-recording ZIPs and nested ZIPs are unsupported.

## Processing stages

- **Bleaching:** single or double exponential fitted independently to both channels over the retained recording. Fits use time in seconds relative to the recording start. The single-exponential fitting uses constrained variable projection; double-exponential fitting is adapted from FPViz. Division rejects near-zero fitted baselines.
- **Reference correction:** OLS fits the reference to signal; IRLS uses Tukey bisquare, MAD scale with leverage adjustment, tuning constant 1.4 and at most 100 iterations (warnings on nonconvergence). LOWESS uses a fixed 0.4 span. IQR scaling, dual-channel Z subtraction and PASTa frequency scaling are available as alternative methods. Existing custom IRLS parameters may be preserved when importing older workflows.
- **ΔF/F:** subtract fitted reference from signal, then divide by a positive predicted time-varying or median denominator (reported as a percentage). Requires preceding regression. Bleaching subtraction is incompatible with this step; FPX switches to division when necessary and reports incompatible input or parameters.
- **Normalization:** baseline Z subtracts the mean of the bottom percentile of signal samples (25% by default) and divides by their SD. Whole-session Z uses the entire recording. Null-Z divides the input by its RMS about zero without subtracting the mean, preserving the regression-derived zero. Rolling normalization is used by the pMAT preset.
- **Filtering:** zero-phase Butterworth, order 1–4, or forward/backward moving average; band-pass cascades high-pass and low-pass. Cutoffs must be below Nyquist. Filters can be applied before or after individual stages, in their displayed order. No adaptive filtering or automatic artifact exclusion is applied.

## Preset details

**Read this first:** these are selected, paper-inspired processing branches, not exact ports. Notably, the PhAT quartile fit, Pyfiber dual-Z, and pMAT spike-count branches have no explicit low-pass filter. GuPPy uses moving-average smoothing and Keevers uses a 3 Hz low-pass. Simpson uses 10 Hz where compatible and a lower cutoff when needed; Donka uses its published OLS alternative if the default frequency band is unavailable. The notes below identify substitutions and options omitted by FPX.

| Preset and reference | Implementation details and limitations |
| --- | --- |
| **FPViz original** · [FPViz source](https://github.com/KravitzLab/FPViz) | Independent biexponential subtraction, OLS, bottom-quarter baseline Z, order-2 2 Hz low-pass. Approximates FPViz's original pipeline; importer and preprocessing differences may prevent exact parity of processed traces. |
| **Keevers 2025** · [Keevers & Jean-Richard-dit-Bressel, Neurophotonics 12, 025003](https://doi.org/10.1117/1.NPh.12.2.025003) | Order-2 3 Hz low-pass on both channels, Tukey IRLS (c=1.4), predicted-baseline ΔF/F, optional Null-Z enabled for comparison. No independent bleaching fit. The original uses MATLAB lowpass (IIR, steepness 0.95) and robustfit. FPX uses its own Butterworth and IRLS implementations. Null-Z was used for simulation comparisons; it is not a mandatory step in the artifact-corrected ΔF/F method. Choose a lower cutoff manually if Nyquist is insufficient. |
| **GuPPy 2021** · [Sherathiya et al., Scientific Reports](https://doi.org/10.1038/s41598-021-03626-9) | Forward/backward moving average, 0.25 s for low-rate recordings instead of GuPPy’s default 100 samples (at 1 kHz); the original allows changing this window; OLS; predicted-baseline ΔF/F; whole-session Z (population SD). |
| **pMAT 2021** · [Bruno et al., Pharmacology Biochemistry and Behavior](https://doi.org/10.1016/j.pbb.2020.173093) | Rolling spike-analysis branch, not the standard pMAT ΔF/F pipeline. OLS residual, median of up to 100 staggered 15 s window-median subtractions, then mean absolute deviation about residual mean (MATLAB mad default). No explicit low-pass in this branch; standard pMAT ΔF/F uses LOWESS smoothing instead. Window offsets and edges are adapted to actual sampling rather than assuming 1 kHz. |
| **PhAT 2023** · [Murphy et al., Current Protocols](https://doi.org/10.1002/cpz1.763) | No explicit low-pass or final whole-session Z in this branch. Optional double-exponential division and quartile reference fit are selected here; the original also offers OLS and optional R²-based median fallback or bleaching-fit bypass, not implemented by this preset. FPX expresses the original ratio as ΔF/F (ratio minus one, times 100). Nonpositive or near-zero fitted denominator is rejected. |
| **Pyfiber 2023** · [Conlisk et al., Scientific Reports](https://doi.org/10.1038/s41598-023-43565-1) | Independently whole-session Z-score both channels, then subtract reference Z from signal Z; no explicit low-pass or ΔF/F denominator. The alternative Pyfiber OLS ΔF/F branch is not represented by this preset. |
| **Simpson 2024** · [Simpson et al., Neuron](https://doi.org/10.1016/j.neuron.2023.11.016) | Order-2 10 Hz zero-phase Butterworth; independent double-exponential subtraction; OLS; whole-session Z. For recordings at 20 Hz or below, FPX uses a low-pass cutoff of 0.4 × sampling rate (e.g. 4 Hz at 10 Hz). This is an explicitly labeled FPX adaptation, not the original published cutoff. Real and synthetic recordings are supported. |
| **Donka 2025** · [Donka et al., Current Protocols (PASTa)](https://doi.org/10.1002/cpz1.70161) | Frequency-domain reference scaling using the [corrected PASTa implementation](https://github.com/rdonka/PASTa/blob/6227117f803bc959b9b33013ab117cdcc9da16c9/MATLAB%20Functions/Signal%20Processing/subtractFPdata.m) (March 2026): center both channels, zero-pad to the next power of two, calculate one-sided FFT power in bins strictly inside 10–100 Hz (limited by Nyquist), and multiply centered UV by the square root of the signal/reference mean power ratio. Add mean signal fluorescence to obtain the fitted baseline; calculate predicted-baseline % ΔF/F. Then cascade order-3 zero-phase high-pass 0.0051 Hz and low-pass 2.286 Hz with 10% reflected padding. FPX follows PASTa’s normalized-cutoff calculation (round the requested cutoff divided by floor(sample rate/2) to six decimals) and classical filtfilt edge extension of 3 × filter order, using stable second-order sections rather than MATLAB’s direct-form coefficients. If rounding would produce invalid normalized cutoffs, FPX designs the filter using the true Nyquist frequency. No separate bleaching fit, automated artifact removal, or final Z-score. The comparison covers subtractFPdata, not PASTa’s separate import, cropping, artifact-detection, or optional normalization tools. FPX requires a valid positive fitted baseline for ΔF/F and guards against empty/zero-power FFT bands. When Nyquist is at or below the lower bound of the scaling band, FPX switches to PASTa’s published OLS alternative; the original frequency method is retained at compatible rates. If the upper filter cutoff reaches Nyquist, FPX reduces it to 0.4 × sampling rate (and reduces the lower bound if necessary); without UV it bypasses reference correction and ΔF/F. These adaptations are indicated in the workflow hover tip and processing warning; saved parameters remain unmodified. |

## Comparison measurements

The processed overview has a fixed display scale over time, using visible workflows' full-recording 0.1st–99.9th percentile bounds and padding. Mixed output units are standardized for display only. Spontaneous peaks use full-trace SD prominence (default 1.5 SD), excluding ±5 s around events; rates account for excluded time. Mean transient calculation covers −1 to +3 s, with a display of −1 to +2 s; rise and fall times use nearest interpolated half-height crossings of the mean waveform relative to the average of its endpoints.

Evoked trials span 3 s before to 5 s after each event. Every trial is Z-scored to the mean and sample SD of its own 3 s pre-event baseline. Flat, nonfinite or incomplete trials are omitted; this normalization can magnify responses following unusually quiet baselines. Each complete trial contributes its maximum 0–5 s Z response and signed trapezoidal AUC in Z·s. Stability compares means of the first five and last five valid chronological peak responses (at least ten events). Absolute change is always available; percent change is displayed only when the first mean is positive and at least 5% of the largest absolute peak in the two groups. These descriptive summaries are not statistical tests. Kravitz Lab examples analyze pulse100; other event labels remain available for spontaneous exclusion and export.

The spontaneous prominence slider changes spontaneous metrics, not the QC score. Hidden workflows are still processed and retained in metrics/exports. Comparisons use a background worker and cached unchanged workflow results. Invalid processing is reported rather than silently replaced.

## Peak QC and advisory review

Both FPX and FPViz use the shared post-processing protocol `peak-quality-workflow-70-30-v1` ([FPViz explanation](https://github.com/KravitzLab/FPViz#peak-qc-v0440)). Each workflow is scored on its final processed trace.

- **Peak quality (70 points):** positive excess over equally ranked negative excursions relative to quiet-pair noise measured after processing, with a modest fast-rise/slow-decay shape factor.
- **Residual reference overlap (30 points):** absolute Pearson correlation between the processed signal and original reference after 30 s detrending.

Positive affine normalization does not change this calculation; filtering, regression and temporal normalization can. The protocol is intended for positive-going activity and is not a general biological-quality validator.

Advisory review uses acquisition channels independent of scoring: high-frequency power above the bandwidth-adjusted threshold (13.3% at 5 Hz and 40% at 10 Hz or faster); abrupt reversing extrema at least 12 robust difference SD after resampling to 5 Hz; and 90th percentile of maximum absolute signal/reference correlation in 10 s windows, with lags up to ±0.6 s, at least 0.85. The spectrum and strongest timed flags are shown in the QC dialog. Integrity checks may make QC unavailable. Flags neither deduct points nor exclude samples.

Calibration used 87 real three-minute windows and 2,088 paired artifact injections. These are not independently validated biological quality or exclusion thresholds.

## Example data and reproducibility

Ten anonymized real recordings use relative time, signal, reference and event indicators (nominal 10 or 15 Hz); no original session identifiers are distributed. The seeded synthetic generator models differential biexponential bleaching, additive noise, multiplicative motion, cue coupling, optical degradation and independently adjustable biological decline. Events and spontaneous transients are independently timed; overlaps are retained. Ground-truth recovery metrics are available for workflows producing ΔF/F. Results depend on simulation assumptions.

Workflow JSON stores the editable steps, parameters, colors and visibility. Metrics CSV includes summary values and review flags; comparison JSON includes per-event peaks, signed AUCs, timestamps and normalization metadata. For reproducibility, retain the app version, input recording and exact workflow settings.

Optional hosted usage reporting shares visits, version, random browser/session identifiers and aggregate recording counts/hours; the service records country. It honors browser privacy signals and can be turned off in Settings. Examples do not count as imports or analyses. Recording content and its metadata, names, workflows and results are never uploaded by FPX.

## Development

Static HTML, CSS and JavaScript; no build step or server-side analysis. From the repository root:

```sh
python -m http.server 8000
node tests/core.test.cjs
node tests/donka-frequency.test.cjs
node tests/technical-qc.test.cjs
node tests/peak-qc.test.cjs
```

For the browser test, run a local HTTP server on port 8765 and use `node tests/browser.cjs` with Playwright and Chromium installed. GitHub Pages serves the repository root.

The numerical fitting, LOWESS, regression, filtering and peak detection primitives are adapted from FPViz's JavaScript numerical module. See [assets/core.js](assets/core.js), [assets/numerics.js](assets/numerics.js), and [assets/peak-qc-shared.js](assets/peak-qc-shared.js).
