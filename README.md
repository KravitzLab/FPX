# FPX — Fiber Photometry Explorer

**Explore how your preprocessing choices change fiber photometry signals.**

[**Launch FPX →**](https://kravitzlab.github.io/FPX/) · [Open FPViz](https://kravitzlab.github.io/FPViz/) · [Technical methods](METHODS.md)

FPX is a free, browser-based workbench from the Kravitz Lab. Compare several processing pipelines on the **same recording**, change individual steps, and immediately see what happens to spontaneous transients, event-evoked responses and recording quality. No installation or account is required.

## Why FPX?

Photobleaching, motion correction, filtering and normalization are handled differently across published fiber photometry workflows. These choices can change which transients are detected, how large they appear and how event responses are quantified.

FPX makes those choices visible and testable. It is a companion to [FPViz](https://kravitzlab.github.io/FPViz/), which is designed for routine processing and analysis of recordings.

## Get started

1. **[Open FPX](https://kravitzlab.github.io/FPX/).** Choose **Rate my trace** for a quick FPViz QC score using standard FPViz processing, with the first five minutes of the processed trace displayed (the score uses the entire retained recording). Or choose **Photometry Workflow Explorer** to explore different analysis methods. Both accept one or more recording folders, CSV/TSV files or ZIPs (drag and drop, or use Browse files / Browse folder), real Kravitz Lab examples, and synthetic recordings. Rate my trace scores every imported recording and shows all five-minute previews and QC badges on one page (drag, swipe or use horizontal two-finger scrolling); Photometry Workflow Explorer opens the first and lets you move through the batch.
2. **Compare workflows.** Eight presets are available for typical paired recordings. Simpson and Donka automatically adapt to lower sampling rates; asterisks and hover tips identify adapted workflows. Use the eye icons to show or hide traces and the color swatches to identify them.
3. **Experiment.** Select or duplicate a workflow. Turn processing stages on or off, change methods and filter placement, and watch the analysis update.
4. **Save what you learn.** Export workflow JSON, metrics CSV or a comparison JSON with event-level results. Import saved workflows to repeat the same comparison.

Your experimental recording data stays in your browser.

## How it works

Use the time-window dropdowns next to Raw recordings and Processed recordings, or drag a box over either plot to zoom to the selected interval. Enable Sync zoom to link both time windows.

**One raw recording → multiple processing workflows → comparable traces, spontaneous transients, event responses and QC scores.**

The Workflow Designer exposes four processing stages, with independently configurable filters before or between them:

| Stage | What it does |
| --- | --- |
| **Bleaching** | Fit and remove slow fluorescence drift by subtraction or division. |
| **Regression** | Estimate reference-related variation using OLS, robust IRLS, LOWESS or alternative reference scaling. |
| **ΔF/F** | Express the corrected fluorescence relative to a fitted baseline. |
| **Z-score** | Express responses relative to baseline variability, whole-recording variability, or zero-relative RMS (Null-Z). |
| **Filters** | Remove high-frequency noise or select a frequency band at different points in the workflow. |

Filters can be inserted before processing or after individual stages. FPX checks for incompatible combinations rather than silently substituting a different method.

## Compare published approaches

**Important:** FPX implements selected branches, not numerical replicas of the original packages. The PhAT quartile fit, Pyfiber dual-Z and pMAT spike-count presets include no explicit low-pass filter. GuPPy smooths with a moving average; Keevers uses a 3 Hz low-pass. See [preset-specific differences and limitations](METHODS.md#preset-details).

These schematics show the **actual default processing order in FPX**, from left to right. Each paper-linked preset is an adaptation for side-by-side comparison, not a validated replica of the authors' software.

```mermaid
flowchart LR
    F["FPViz"] --> F1["Double exp.<br/>subtract"] --> F2["OLS"] --> F3["Baseline Z<br/>bottom 25%"] --> F4["2 Hz low-pass"]
    K["Keevers '25"] --> K1["3 Hz low-pass"] --> K2["IRLS"] --> K3["ΔF/F"] --> K4["Null-Z"]
    G["GuPPy '21"] --> G1["Moving average"] --> G2["OLS"] --> G3["ΔF/F"] --> G4["Whole Z"]
    M["pMAT '21"] --> M1["OLS"] --> M2["Rolling median<br/>subtract"] --> M3["MAD scaling"]
    P["PhAT '23"] --> P1["Double exp.<br/>divide"] --> P2["IQR scaling"] --> P3["ΔF/F"]
    Y["Pyfiber '23"] --> Y1["Z each channel"] --> Y2["Signal Z − reference Z"]
    S["Simpson '24"] --> S1["10 Hz low-pass"] --> S2["Double exp.<br/>subtract"] --> S3["OLS"] --> S4["Whole Z"]
    D["Donka '25"] --> D1["Frequency scaling<br/>10–100 Hz"] --> D2["ΔF/F"] --> D3["0.0051–2.286 Hz bandpass"]
    classDef name fill:#e5eaf0,stroke:#77889a,color:#172e44
    classDef filter fill:#ddeaf8,stroke:#658cb9,color:#173a5a
    classDef bleach fill:#e8efdc,stroke:#82995b,color:#35461f
    classDef reference fill:#fdebd2,stroke:#be9553,color:#604319
    classDef norm fill:#eee3f8,stroke:#a38ac3,color:#432d60
    classDef fraction fill:#d8f1e7,stroke:#56a28c,color:#205545
    class F,K,G,M,P,Y,S,D name
    class F4,K1,G1,S1,D3 filter
    class F1,P1,S2,M2 bleach
    class F2,K2,G2,M1,P2,Y2,S3,D1 reference
    class F3,K4,G4,M3,Y1,S4 norm
    class K3,G3,P3,D2 fraction
```

| Workflow | Processing schematic | Original source |
| --- | --- | --- |
| **FPViz** | Double exponential subtract → OLS → bottom 25% baseline Z → 2 Hz low-pass | [FPViz](https://github.com/KravitzLab/FPViz) |
| **Keevers 2025** | 3 Hz low-pass → robust IRLS → ΔF/F → Null-Z | [Keevers & Jean-Richard-dit-Bressel, 2025](https://doi.org/10.1117/1.NPh.12.2.025003) |
| **GuPPy 2021** | Moving average → OLS → ΔF/F → whole-session Z | [Sherathiya et al., 2021](https://doi.org/10.1038/s41598-021-03626-9) |
| **pMAT 2021** | OLS → rolling median subtraction → mean absolute deviation scaling | [Bruno et al., 2021](https://doi.org/10.1016/j.pbb.2020.173093) |
| **PhAT 2023** | Double exponential divide → IQR reference scaling → ΔF/F | [Murphy et al., 2023](https://doi.org/10.1002/cpz1.763) |
| **Pyfiber 2023** | Z-score both channels independently → subtract reference Z from signal Z | [Conlisk et al., 2023](https://doi.org/10.1038/s41598-023-43565-1) |
| **Simpson 2024** | 10 Hz low-pass → double exponential subtract → OLS → whole-session Z | [Simpson et al., 2024](https://doi.org/10.1016/j.neuron.2023.11.016) |
| **Donka 2025** | Frequency-based reference scaling → ΔF/F → order-3 0.0051–2.286 Hz bandpass | [Donka et al., 2025 (PASTa)](https://doi.org/10.1002/cpz1.70161) |

In the schematic, pMAT's MAD means mean absolute deviation (not median absolute deviation). The pMAT preset represents its rolling spike-analysis branch. The Simpson preset uses its original 10 Hz low-pass when supported; at lower sampling rates FPX reduces the cutoff to 40% of the sample rate. The Donka preset uses the corrected PASTa power-ratio scaling formula and the available portion of the default 10–100 Hz noise band. Its sequential high- and low-pass filtering and padding follow the MATLAB source, using numerically stable filter sections and an explicitly flagged fallback if normalized cutoffs are invalid. At sampling rates ≤20 Hz FPX uses the OLS alternative provided by PASTa, rather than extrapolating a high-frequency scaling band. Both presets retain the stock settings without permanently changing them. Refer to the hover notes for the effective settings. Filter cutoffs should respect both the sampling rate and sensor kinetics. See [the methods page](METHODS.md#preset-details) for exact parameters and differences from the originals.

OLS = ordinary least squares; IRLS = iteratively reweighted least squares; IQR = interquartile range.

## What can you compare?

- **Processed traces:** overlay workflows on the same time axis; scroll through the recording and find spontaneous peaks.
- **Spontaneous activity:** peak rate, prominence, mean transient shape, rise and fall times. Click or drag the peak-rate-versus-prominence chart to select a threshold from 0–10 SD (or use the arrow keys). Its shifted-logarithmic axis retains zero and expands the sub-1 SD range; steps are 0.05 SD up to 1 SD, and 0.25 SD above 1 SD to compare detection sensitivity. Color-matched bars on the mean transient show the half-height rise and fall intervals; median individual peak prominences with interquartile ranges share the waveform’s vertical SD scale. Colored peak ticks appear above the processed traces, in one row per visible workflow in legend order; peaks at the same screen pixel may merge visually at overview zoom. The Fluorescence / UV scatterplot shows the currently displayed raw-channel time window with an ordinary least-squares straight line and Pearson r; statistics use every finite paired sample even if dots are thinned for display. The raw and processed views remain synchronized, with drag-to-zoom, swipe/scroll panning, and animated playback. The processed Y axis auto-scales to the visible window when zoomed or panned; the full-recording view retains its robust whole-recording display bounds. The More metrics dialog retains the numerical table and exports.
- **Evoked responses:** compare mean event-aligned traces, signed response AUC for individual events, and the first five versus last five valid responses. Trials are normalized using their own 3-second pre-event baseline for comparability.
- **FPViz QC:** a shared 0–100 score from FPViz, calculated after each workflow. Click a score to see its components and advisory review flags.
- **Synthetic ground truth:** tune recording noise, motion, bleaching and biological response size or decline to explore recovery of known signals. Ground-truth recovery metrics require a ΔF/F output.

The metrics table includes every workflow, even ones hidden from the plots; failed workflows show their status.

### FPViz QC

| Component | Points | What it rewards |
| --- | ---: | --- |
| Peak quality | 70 | Positive excursions that exceed negative excursions and quiet-pair noise, with a modest transient-shape contribution. |
| Residual reference overlap | 30 | Low remaining correlation between the processed signal and reference. |

High-frequency noise or at least four independent large, sharp artifact episodes are flagged for review. They do not deduct points or automatically remove data.

**A higher QC score or larger evoked response is not proof of better biological recovery.** Quiet or negative-going biological signals can score poorly. Use FPX to test assumptions and establish an analysis pipeline before evaluating experimental outcomes, not to select the workflow that maximizes a desired effect.

## Data, privacy and reproducibility

FPX imports multiple paired signal/reference recordings together. ZIP contents are indexed first and extracted one file at a time, rather than loading the entire expanded archive into memory. Individual files larger than 300 MB uncompressed and recordings exceeding two million samples still require splitting; very large batches remain subject to available browser memory. Workflows are compared on one recording at a time; use the previous/next buttons to move between recordings. Drag in an RWD recording folder or ZIP (including nested session folders), or choose a CSV. If a session contains both `Fluorescence.csv` and renamed copies, FPX uses the canonical aligned file once. A same-folder `Events.csv` takes precedence over embedded event columns, using its exact timestamps and active-low TTL pulse onsets. If there is no companion event file, FPX uses embedded events instead. `Fluorescence-unaligned.csv`, when present, is used for native sample integrity checks. Native NWB is not supported. The longest valid continuous segment is used; excluded gaps are not bridged. The bundled examples contain anonymized relative time, signal, reference and event indicators.

Processing runs locally. Optional aggregate usage reporting is enabled by default and can be turned off in Settings; it does not collect recordings, filenames, events, workflow settings or results.

For numerical details, preset implementation, citations, QC thresholds and local development instructions, see [METHODS.md](METHODS.md).
