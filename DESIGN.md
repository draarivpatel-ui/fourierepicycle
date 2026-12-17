---
name: FourierEpicycle
description: Offline complex DFT epicycle drawing and plotter export studio
colors:
  ink-dark: "#101419"
  panel-dark: "#171e26"
  panel-dark-raised: "#222d38"
  paper-light: "#f2eee4"
  panel-light: "#fbf8ef"
  text-dark-theme: "#eef3f4"
  text-light-theme: "#182229"
  amber-primary: "#dca13f"
  amber-print: "#c08218"
  cyan-reconstruction: "#57c6d8"
  green-energy: "#7cc98f"
  red-error: "#e45f45"
  line-dark: "#33414d"
  line-light: "#cfc8b8"
typography:
  display:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "clamp(1.7rem, 3vw, 2.55rem)"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.032em"
  title:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "clamp(1.05rem, 1.5vw, 1.35rem)"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.018em"
  body:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  data:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.82rem"
    fontWeight: 700
rounded:
  small: "9px"
  medium: "13px"
  large: "18px"
spacing:
  shell: "16px"
  section: "16px"
  compact: "8px"
components:
  button-primary:
    backgroundColor: "{colors.amber-primary}"
    textColor: "#201607"
    rounded: "{rounded.small}"
    padding: "10px 14px"
  button-secondary:
    backgroundColor: "{colors.panel-dark-raised}"
    textColor: "{colors.text-dark-theme}"
    rounded: "{rounded.small}"
    padding: "10px 14px"
  panel:
    backgroundColor: "{colors.panel-dark}"
    textColor: "{colors.text-dark-theme}"
    rounded: "{rounded.large}"
    padding: "16px"
---

# Design System: FourierEpicycle

## Overview

Creative North Star: "The Instrument Bed"

FourierEpicycle looks like a precise drafting instrument rather than a decorative math poster. The interface gives the largest continuous surface to the epicycle canvas, keeps controls in a narrow instrument rail, and uses measurement grids only where measurement is real. Amber marks the moving pen and selected harmonics, cyan marks reconstructed geometry, red marks error and the pen tip, and green marks captured energy.

Key characteristics:

- exact mathematical instruments before decoration
- one dominant canvas with a persistent analysis rail
- dark laboratory mode and warm paper light mode
- compact numeric readouts in monospace type
- print output that becomes a clean white plot sheet

## Colors

The palette is restrained so harmonic motion carries the visual intensity.

### Primary

- **Instrument Amber** (#dca13f): active controls, pen trace, selected spectrum bars, and the central brand mark.
- **Print Amber** (#c08218): light theme and print control or trace color with stronger contrast.

### Secondary

- **Reconstruction Cyan** (#57c6d8): reconstructed curve and secondary epicycle detail in dark mode.

### Tertiary

- **Energy Green** (#7cc98f): cumulative Parseval energy series.
- **Error Red** (#e45f45): reconstruction error, pen tip, and invalid status.

### Neutral

- **Ink Dark** (#101419): dark application background and icon field.
- **Panel Dark** (#171e26): dark cards and control rail.
- **Raised Dark** (#222d38): dark controls.
- **Paper Light** (#f2eee4): light application background.
- **Panel Light** (#fbf8ef): light cards and control rail.

**The Measurement Rule.** Grid lines belong on the plotting canvas, not as decoration across the whole page.

## Typography

Display and body type use the native system sans stack for offline reliability. Numeric evidence uses the native monospace stack so digits align in badges, statuses, and measurements.

### Hierarchy

- **Display** (700, clamp(1.7rem, 3vw, 2.55rem), line height 1): the single product title.
- **Title** (700, clamp(1.05rem, 1.5vw, 1.35rem), line height 1.15): panel and contour headings.
- **Body** (400, 1rem, line height 1.5): controls and status copy.
- **Data** (700 monospace, about 0.82rem): measurements, badges, outputs, and chart labels.

**The Standing Title Rule.** The product title stands alone with no eyebrow above it and no tagline beneath it.

## Layout

The desktop layout is a two-column instrument bench: the stage and spectrum occupy the large left column, while contour, drawing, visibility, export, and status controls occupy a narrow right rail. Below 1120px the rail becomes two columns under the stage. Below 720px everything becomes one column and the drawing canvas remains a fixed workable height.

Spacing is compact and regular. Panels use a 16px shell rhythm, small internal gaps sit near 8px, and controls stay at least 44px tall for touch use.

## Elevation & Depth

Depth is tonal rather than theatrical. Panels share one soft ambient shadow in screen mode, while controls rely on borders and raised surfaces. Print removes shadows entirely.

### Shadow vocabulary

- **Panel shadow** (`0 18px 44px rgba(0, 0, 0, 0.28)` in dark mode): separates the instrument bench from the dark page.
- **Light panel shadow** (`0 16px 38px rgba(71, 61, 38, 0.16)`): softer paper depth in light mode.

## Shapes

Large panels use an 18px radius, canvas frames and secondary surfaces use 13px, and controls use 9px. Pills are reserved for live state badges. The geometry inside the canvas stays exact and sharp; rounded UI never softens the plotted mathematics.

## Components

### Buttons

- **Shape:** small radius (9px), one-pixel strong border, minimum 44px height.
- **Primary:** amber fill with dark ink in dark mode, deeper amber with light ink in light mode.
- **Secondary:** raised surface fill with a visible border.
- **Hover:** one-pixel upward movement and amber border. Background color does not transition, so state changes never lag a frame.

### Panels

- **Shape:** large radius (18px), one-pixel boundary, tonal surface.
- **Use:** stage, spectrum, and the control rail. Panel headers separate titles from working surfaces with a thin rule.

### Range controls

- **Shape:** thin 6px track with a 20px amber thumb.
- **Behavior:** labels pair names with live numeric outputs. Sample count changes preview immediately and recompute when the control is committed.

### Canvases

- **Epicycle canvas:** filled plotting bed with a measurement grid, original contour, reconstruction trace, arm constellation, and pen tip. Touch scrolling remains enabled until draw mode is armed.
- **Spectrum canvas:** amplitude bars above cumulative energy and normalized error lines, with a vertical K marker.

### Status and badges

- **Badges:** pill outline, monospace data, no fill emphasis.
- **Status:** compact monospace copy in the control rail with red reserved for errors.

## Do's and Don'ts

- Do keep the mathematical canvas dominant.
- Do preserve exact numeric readouts beside visual controls.
- Do use amber only where attention should move.
- Do keep print output white, black-lined, and physically readable.
- Don't add remote fonts, images, scripts, or network-dependent ornament.
- Don't put a decorative grid across the whole page.
- Don't add an eyebrow above a title or a tagline beneath one.
- Don't hide errors behind animation or visual effects.
