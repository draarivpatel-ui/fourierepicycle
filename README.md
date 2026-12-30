# FourierEpicycle

FourierEpicycle is a standalone offline-first web studio for InnovArt 2027. It turns a closed two-dimensional contour into a complex discrete Fourier transform, orders the resulting harmonic circles by amplitude, animates the rotating epicycle chain, truncates the chain to K harmonics, and exports artifacts for plotting, cutting, analysis, and restoration.

## What it does

- Computes the exact sampled complex DFT formula C_k = (1/N) sum z_n exp(-i 2 pi k n/N).
- Maps coefficients to signed integer frequencies in the complete range from -floor(N/2) through floor((N-1)/2).
- Verifies Parseval energy conservation by comparing mean sample power with total spectral power.
- Sorts harmonic epicycles by descending amplitude with deterministic tie ordering.
- Reconstructs the curve at any harmonic count K and phase t in [0, 1).
- Reports cumulative energy capture, RMS error, and maximum point error for every K.
- Shows the rotating circle centers, radii, vectors, and pen tip as one live chain.
- Resamples every input contour uniformly by closed-loop arclength before transformation.
- Includes seven curated contours and a freehand closed-loop drawing mode.
- Exports layered millimeter SVG, formula-safe CSV, a Markdown studio brief, and validated JSON workspaces.
- Autosaves locally, supports dark and light themes, fits mobile screens, prints cleanly, and installs as an offline app when served locally.

## Run it

No install step exists because there are no dependencies. From this directory run

```sh
python3 -m http.server 8000
```

Then open `localhost:8000` in a browser. The core studio also works when `index.html` is opened directly as a local file, while service-worker installation and the web app manifest require a local server.

## Test and verify

```sh
npm test
npm run check
npm run hygiene
```

The test suite uses only the Node built-in test runner and assertion library. It prints an exact deterministic assertion count. The hygiene scan reads project bytes and rejects external URL schemes, em dash bytes, and en dash bytes.

## Export meanings

The SVG exporter writes width and height in millimeters. It contains separate layers for the original reference contour, the reconstructed curve, all selected epicycle circles, all rotating arms, and the frozen pen tip at the chosen phase.

The CSV exporter writes the sorted harmonic table with columns `rank`, `freq`, `amplitude`, `phase_rad`, and `energy_pct`, followed by the complete K truncation error curve. String cells that begin like spreadsheet formulas are apostrophe-prefixed before quoting.

The Markdown brief summarizes Parseval verification, physical path metrics, leading harmonics, and K truncation milestones.

The JSON workspace stores only validated local state. It records preset or freehand input, N, K, phase, speed, layer visibility, and theme.

## Project layout

- `index.html` is the offline studio shell.
- `styles.css` is the responsive dark, light, and print presentation.
- `src/fourierepicycle_engine.js` is the deterministic mathematics, validation, metrics, and export engine.
- `src/app.js` is the browser interaction and canvas renderer.
- `sw.js` is the offline application-shell service worker.
- `manifest.webmanifest` and `assets/` contain local install metadata and generated PNG icons.
- `PRODUCT.md` and `DESIGN.md` record product truth and the local visual system.
- `tests/fourierepicycle.test.mjs` is the deterministic verification suite.
- `tools/generate-icons.js` regenerates the local PNG icons.
- `tools/check-hygiene.js` performs the byte-level project hygiene scan.

## Mathematical notes

A closed input polyline is treated as one cyclic contour. The final vertex connects back to the first. Uniform samples z_n = x_n + i y_n are taken at arclength positions n/N of the perimeter for n = 0 through N-1.

For every signed frequency f_k, the forward coefficient is

```text
C_k = (1/N) sum_{n=0}^{N-1} z_n exp(-i 2 pi f_k n/N)
```

The truncated reconstruction is

```text
z_hat_K(t) = sum_{j=1}^K C_{k_j} exp(i 2 pi f_{k_j} t)
```

At K = N and t = n/N this is the exact inverse discrete transform up to floating-point rounding. The test suite requires every sample point to return within 1e-10.

Parseval conservation for this normalization is

```text
(1/N) sum_{n=0}^{N-1} |z_n|^2 = sum_k |C_k|^2
```

The engine computes both sides independently in floating point and exposes the absolute and relative error. Trigonometric phases are reduced modulo N before table lookup, and long spectral or spatial accumulations use compensated summation.

## Privacy and network behavior

The studio has no analytics, remote fonts, CDN assets, external API calls, or third-party packages. Exports are generated as local Blob downloads. Workspace persistence uses the browser's own localStorage on the same device.

## AI assistance

AI coding tools wrote most of the code and tests.
