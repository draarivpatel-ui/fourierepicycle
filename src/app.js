/* FourierEpicycle offline browser studio. Classic script wrapped in one IIFE. */
(function fourierEpicycleStudio() {
  'use strict';

  const engine = window.FourierEpicycleEngine;
  if (!engine) throw new Error('FourierEpicycle engine failed to load');

  const STORAGE_KEY = 'fourierepicycle.workspace.v1';
  const TRACE_SEGMENTS = 420;
  const AUTOSAVE_DELAY = 180;

  const state = {
    input: { type: 'preset', presetId: 'classic-star' },
    sampleCount: 192,
    K: 32,
    phase: 0,
    speed: 0.35,
    playing: true,
    showCircles: true,
    showArms: true,
    showOriginal: true,
    theme: 'dark',
    drawMode: false
  };

  const els = {};
  const canvasGeometry = new WeakMap();
  let analysis = null;
  let tracePoints = [];
  let drawingSession = null;
  let viewTransform = null;
  let autosaveTimer = 0;
  let lastFrameTime = 0;
  let paletteCache = null;
  const printMediaQuery = window.matchMedia ? window.matchMedia('print') : null;

  function byId(id) {
    return document.getElementById(id);
  }

  function collectElements() {
    [
      'offlineState', 'themeToggle', 'artworkTitle', 'harmonicBadge', 'parsevalBadge',
      'epicycleCanvas', 'playPause', 'phaseSlider', 'phaseOut',
      'speedControl', 'speedOut', 'metricEnergy', 'metricRms', 'metricMaxError',
      'metricLength', 'metricArea', 'metricParseval', 'presetSelect', 'sampleCount',
      'sampleCountOut', 'harmonicCount', 'harmonicCountOut', 'drawModeButton',
      'cancelDrawingButton', 'showCircles', 'showArms', 'showOriginal', 'exportSvg',
      'exportCsv', 'exportMarkdown', 'exportJson', 'importJson', 'importFile',
      'printStudio', 'statusMessage', 'spectrumCanvas'
    ].forEach((id) => {
      els[id] = byId(id);
    });
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function formatSignedDecimal(value, digits) {
    if (!Number.isFinite(value)) return 'not finite';
    return value.toFixed(digits);
  }

  function formatScientific(value) {
    if (!Number.isFinite(value)) return 'not finite';
    if (value === 0) return '0';
    return value.toExponential(2);
  }

  function setStatus(message, isError) {
    els.statusMessage.textContent = message;
    els.statusMessage.classList.toggle('is-error', Boolean(isError));
  }

  function palette() {
    const printMode = Boolean(printMediaQuery && printMediaQuery.matches);
    if (paletteCache && paletteCache.printMode === printMode) return paletteCache;
    const styles = getComputedStyle(document.documentElement);
    function read(name, fallback) {
      const value = styles.getPropertyValue(name).trim();
      return value || fallback;
    }
    paletteCache = {
      background: read('--canvas-bg', '#111820'),
      grid: read('--grid-line', 'rgba(130, 155, 170, 0.14)'),
      original: read('--original-line', '#b9847b'),
      reconstructed: read('--ink-line', '#57c6d8'),
      trace: read('--trace-line', '#dca13f'),
      circle: read('--circle-line', 'rgba(220, 161, 63, 0.48)'),
      arm: read('--arm-line', '#e7edf0'),
      pen: read('--pen-dot', '#e45f45'),
      text: read('--text', '#edf3f4'),
      muted: read('--muted', '#a8b6bd'),
      panel: read('--surface', '#171e26'),
      error: read('--error-line', '#e45f45'),
      energy: read('--energy-line', '#7cc98f'),
      printMode
    };
    return paletteCache;
  }

  function resizeCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const geometry = { ctx, width, height, dpr };
    canvasGeometry.set(canvas, geometry);
    return geometry;
  }

  function resizeAllCanvases() {
    resizeCanvas(els.epicycleCanvas);
    resizeCanvas(els.spectrumCanvas);
    renderSpectrum();
  }

  function inputPoints() {
    if (state.input.type === 'freehand') {
      return state.input.points.map((point) => ({ x: point.x, y: point.y }));
    }
    return engine.getPreset(state.input.presetId).points.map((point) => ({ x: point.x, y: point.y }));
  }

  function inputTitle() {
    if (state.input.type === 'freehand') return 'Freehand Closed Loop';
    return engine.getPreset(state.input.presetId).title;
  }

  function rebuildTrace() {
    tracePoints = engine.reconstructPoints(analysis, state.K, TRACE_SEGMENTS);
  }

  function rebuildAnalysis(message) {
    try {
      state.sampleCount = Math.round(state.sampleCount);
      state.K = clamp(Math.round(state.K), 1, state.sampleCount);
      analysis = engine.analyzeCurve(inputPoints(), { sampleCount: state.sampleCount });
      rebuildTrace();
      syncControls();
      updateMeasurements();
      renderSpectrum();
      setStatus(message || 'Analysis ready. Parseval energy conservation is verified locally.', false);
    } catch (error) {
      setStatus(error.message, true);
    }
  }

  function workspaceState() {
    return engine.createWorkspace({
      schema: engine.WORKSPACE_SCHEMA,
      version: engine.WORKSPACE_VERSION,
      input: state.input.type === 'freehand'
        ? { type: 'freehand', points: state.input.points.map((point) => ({ x: point.x, y: point.y })) }
        : { type: 'preset', presetId: state.input.presetId },
      sampleCount: state.sampleCount,
      K: state.K,
      phase: state.phase,
      speed: state.speed,
      showCircles: state.showCircles,
      showArms: state.showArms,
      showOriginal: state.showOriginal,
      theme: state.theme
    });
  }

  function persistWorkspaceNow() {
    try {
      window.localStorage.setItem(STORAGE_KEY, engine.serializeWorkspace(workspaceState()));
    } catch (error) {
      setStatus(`Autosave skipped. ${error.message}`, true);
    }
  }

  function scheduleAutosave() {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(persistWorkspaceNow, AUTOSAVE_DELAY);
  }

  function flushAutosave() {
    window.clearTimeout(autosaveTimer);
    persistWorkspaceNow();
  }

  function copyInput(input) {
    if (input.type === 'freehand') {
      return {
        type: 'freehand',
        points: input.points.map((point) => ({ x: point.x, y: point.y }))
      };
    }
    return { type: 'preset', presetId: input.presetId };
  }

  function applyWorkspace(workspace) {
    state.input = copyInput(workspace.input);
    state.sampleCount = workspace.sampleCount;
    state.K = workspace.K;
    state.phase = workspace.phase;
    state.speed = workspace.speed;
    state.showCircles = workspace.showCircles;
    state.showArms = workspace.showArms;
    state.showOriginal = workspace.showOriginal;
    state.theme = workspace.theme;
    applyTheme();
  }

  function restoreWorkspace() {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (!saved) return false;
      applyWorkspace(engine.parseWorkspace(saved));
      setStatus('Saved workspace restored.', false);
      return true;
    } catch (error) {
      setStatus(`Saved workspace could not be loaded. ${error.message}`, true);
      return false;
    }
  }

  function syncControls() {
    els.presetSelect.value = state.input.type === 'preset' ? state.input.presetId : 'freehand';
    els.sampleCount.value = String(state.sampleCount);
    els.sampleCountOut.value = String(state.sampleCount);
    els.harmonicCount.max = String(state.sampleCount);
    els.harmonicCount.value = String(state.K);
    els.harmonicCountOut.value = String(state.K);
    els.speedControl.value = String(state.speed);
    els.speedOut.value = `${formatSignedDecimal(state.speed, 2)}x`;
    els.phaseSlider.value = String(Math.round(state.phase * 999));
    els.phaseOut.value = formatSignedDecimal(state.phase, 3);
    els.showCircles.checked = state.showCircles;
    els.showArms.checked = state.showArms;
    els.showOriginal.checked = state.showOriginal;
    els.playPause.textContent = state.playing ? 'Pause' : 'Resume';
    els.playPause.setAttribute('aria-pressed', String(state.playing));
    els.artworkTitle.textContent = inputTitle();
    els.harmonicBadge.textContent = `K ${state.K} / ${analysis ? analysis.sampleCount : state.sampleCount}`;
  }

  function updateMeasurements() {
    if (!analysis) return;
    const truncation = engine.cumulativeEnergy(analysis, state.K);
    const metrics = engine.computePathMetrics(analysis.inputPoints);
    els.metricEnergy.textContent = `${truncation.percent.toFixed(4)}%`;
    els.metricRms.textContent = formatScientific(truncation.rmsError);
    els.metricMaxError.textContent = formatScientific(truncation.maxPointError);
    els.metricLength.textContent = `${metrics.totalArcLengthMm.toFixed(2)} mm`;
    els.metricArea.textContent = `${metrics.signedAreaMm2.toFixed(2)} mm2`;
    els.metricParseval.textContent = formatScientific(analysis.parsevalError);
    els.parsevalBadge.textContent = `Parseval ${formatScientific(analysis.parsevalError)}`;
    els.harmonicBadge.textContent = `K ${state.K} / ${analysis.sampleCount}`;
  }

  function updateAfterKChange() {
    if (!analysis) return;
    rebuildTrace();
    syncControls();
    updateMeasurements();
    renderSpectrum();
    scheduleAutosave();
  }

  function modelBounds(snapshot) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    function include(x, y) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    for (const point of analysis.samples) include(point.x, point.y);
    for (const point of tracePoints) include(point.x, point.y);
    if (state.showOriginal) {
      for (const point of analysis.inputPoints) include(point.x, point.y);
    }
    if ((state.showCircles || state.showArms) && snapshot) {
      for (const arm of snapshot.arms) {
        include(arm.end.x, arm.end.y);
        if (state.showCircles) {
          include(arm.center.x - arm.radius, arm.center.y - arm.radius);
          include(arm.center.x + arm.radius, arm.center.y + arm.radius);
        }
      }
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      minX = -1;
      minY = -1;
      maxX = 1;
      maxY = 1;
    }
    let width = maxX - minX;
    let height = maxY - minY;
    if (width <= 1e-9) width = 1;
    if (height <= 1e-9) height = 1;
    const pad = Math.max(width, height) * 0.075;
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
      width: width + pad * 2,
      height: height + pad * 2
    };
  }

  function makeTransform(bounds, width, height) {
    const padding = Math.max(18, Math.min(width, height) * 0.045);
    const usableWidth = Math.max(1, width - padding * 2);
    const usableHeight = Math.max(1, height - padding * 2);
    const scale = Math.min(usableWidth / bounds.width, usableHeight / bounds.height);
    const drawnWidth = bounds.width * scale;
    const drawnHeight = bounds.height * scale;
    return {
      scale,
      minX: bounds.minX,
      maxY: bounds.maxY,
      offsetX: (width - drawnWidth) / 2,
      offsetY: (height - drawnHeight) / 2
    };
  }

  function project(point, transform) {
    return {
      x: transform.offsetX + (point.x - transform.minX) * transform.scale,
      y: transform.offsetY + (transform.maxY - point.y) * transform.scale
    };
  }

  function unproject(point, transform) {
    return {
      x: transform.minX + (point.x - transform.offsetX) / transform.scale,
      y: transform.maxY - (point.y - transform.offsetY) / transform.scale
    };
  }

  function strokePolyline(ctx, points, transform, options) {
    if (!points.length) return;
    const close = options.close !== false;
    ctx.save();
    ctx.strokeStyle = options.color;
    ctx.lineWidth = options.width || 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = options.alpha === undefined ? 1 : options.alpha;
    if (options.dash) ctx.setLineDash(options.dash);
    ctx.beginPath();
    points.forEach((point, index) => {
      const projected = project(point, transform);
      if (index === 0) ctx.moveTo(projected.x, projected.y);
      else ctx.lineTo(projected.x, projected.y);
    });
    if (close && points.length > 2) ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  function drawGrid(ctx, width, height, colors) {
    ctx.save();
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    const step = 42;
    ctx.beginPath();
    for (let x = 0.5; x < width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0.5; y < height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawEpicycles(ctx, snapshot, transform, colors) {
    if (state.showCircles) {
      ctx.save();
      ctx.strokeStyle = colors.circle;
      ctx.lineWidth = 1;
      for (const arm of snapshot.arms) {
        const center = project(arm.center, transform);
        const radius = Math.max(0.15, arm.radius * transform.scale);
        ctx.beginPath();
        ctx.arc(center.x, center.y, radius, 0, engine.TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (state.showArms) {
      ctx.save();
      ctx.strokeStyle = colors.arm;
      ctx.lineWidth = 1.25;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      for (const arm of snapshot.arms) {
        const center = project(arm.center, transform);
        const end = project(arm.end, transform);
        ctx.moveTo(center.x, center.y);
        ctx.lineTo(end.x, end.y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawScene() {
    if (!analysis) return;
    const geometry = resizeCanvas(els.epicycleCanvas);
    const ctx = geometry.ctx;
    const width = geometry.width;
    const height = geometry.height;
    const colors = palette();
    const snapshot = engine.epicycleSnapshot(analysis, state.K, state.phase);
    const bounds = modelBounds(snapshot);
    const transform = makeTransform(bounds, width, height);
    viewTransform = transform;

    drawGrid(ctx, width, height, colors);

    if (state.showOriginal) {
      strokePolyline(ctx, analysis.inputPoints, transform, {
        color: colors.original,
        width: 2.2,
        alpha: 0.66,
        dash: [7, 5]
      });
    }

    strokePolyline(ctx, tracePoints, transform, {
      color: colors.reconstructed,
      width: 1.3,
      alpha: 0.24
    });

    const traceCount = Math.floor(state.phase * (tracePoints.length - 1));
    const partialTrace = tracePoints.slice(0, traceCount + 1);
    partialTrace.push(snapshot.penTip);
    strokePolyline(ctx, partialTrace, transform, {
      color: colors.trace,
      width: 3.1,
      alpha: 0.96
    });

    drawEpicycles(ctx, snapshot, transform, colors);

    const pen = project(snapshot.penTip, transform);
    ctx.save();
    ctx.fillStyle = colors.pen;
    ctx.strokeStyle = colors.background;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pen.x, pen.y, 5.5, 0, engine.TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (drawingSession && drawingSession.points.length) {
      strokePolyline(ctx, drawingSession.points, drawingSession.transform || transform, {
        color: colors.pen,
        width: 3,
        alpha: 0.95,
        close: false
      });
    }
  }

  function drawLine(ctx, x1, y1, x2, y2, color, width) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function renderSpectrum() {
    if (!analysis || !els.spectrumCanvas) return;
    const geometry = resizeCanvas(els.spectrumCanvas);
    const ctx = geometry.ctx;
    const width = geometry.width;
    const height = geometry.height;
    const colors = palette();
    ctx.save();
    ctx.fillStyle = colors.panel;
    ctx.fillRect(0, 0, width, height);
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';

    const left = 48;
    const right = 18;
    const top = 18;
    const bottom = 28;
    const plotWidth = Math.max(20, width - left - right);
    const amplitudeHeight = Math.max(56, (height - top - bottom) * 0.46);
    const errorTop = top + amplitudeHeight + 42;
    const errorHeight = Math.max(44, height - errorTop - bottom);
    const count = analysis.coefficients.length;
    const maxAmplitude = Math.max(engine.EPSILON, analysis.coefficients[0].amplitude);

    ctx.fillStyle = colors.muted;
    ctx.fillText('rank ordered amplitude |C_k|', left, top + 2);
    ctx.fillText('cumulative energy and normalized RMS error versus K', left, errorTop - 16);

    drawLine(ctx, left, top + amplitudeHeight, left + plotWidth, top + amplitudeHeight, colors.grid, 1);
    drawLine(ctx, left, top + 10, left, top + amplitudeHeight, colors.grid, 1);
    drawLine(ctx, left, errorTop + errorHeight, left + plotWidth, errorTop + errorHeight, colors.grid, 1);
    drawLine(ctx, left, errorTop, left, errorTop + errorHeight, colors.grid, 1);

    const barWidth = Math.max(1, plotWidth / count);
    for (let i = 0; i < count; i += 1) {
      const harmonic = analysis.coefficients[i];
      const normalized = harmonic.amplitude / maxAmplitude;
      const barHeight = normalized <= 0 ? 0 : Math.max(1, normalized * (amplitudeHeight - 15));
      const x = left + (i / count) * plotWidth;
      ctx.fillStyle = i < state.K ? colors.trace : colors.muted;
      ctx.globalAlpha = i < state.K ? 0.92 : 0.36;
      ctx.fillRect(x, top + amplitudeHeight - barHeight, Math.max(1, barWidth * 0.78), barHeight);
    }
    ctx.globalAlpha = 1;

    function energyY(value) {
      return errorTop + errorHeight - (clamp(value, 0, 100) / 100) * errorHeight;
    }
    const initialError = Math.max(engine.EPSILON, analysis.truncation[0].rmsError);
    function drawSeries(values, color) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      values.forEach((value, index) => {
        const x = left + ((index + 1) / count) * plotWidth;
        const y = energyY(value);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }
    drawSeries(analysis.truncation.map((row) => row.energyPct), colors.energy);
    drawSeries(analysis.truncation.map((row) => (100 * row.rmsError) / initialError), colors.error);

    const selectedX = left + (state.K / count) * plotWidth;
    drawLine(ctx, selectedX, top + 8, selectedX, errorTop + errorHeight, colors.arm, 1.2);
    ctx.fillStyle = colors.text;
    ctx.fillText(`K ${state.K}`, Math.min(width - 52, selectedX + 6), top + amplitudeHeight + 12);
    ctx.fillStyle = colors.muted;
    ctx.fillText('100', 12, errorTop + 4);
    ctx.fillText('0', 24, errorTop + errorHeight);
    ctx.fillText(maxAmplitude.toFixed(2), 8, top + 12);
    ctx.restore();
  }

  function animationFrame(now) {
    if (!lastFrameTime) lastFrameTime = now;
    const elapsed = Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    if (state.playing && !drawingSession) {
      state.phase = (state.phase + elapsed * state.speed) % 1;
      els.phaseSlider.value = String(Math.round(state.phase * 999));
      els.phaseOut.value = formatSignedDecimal(state.phase, 3);
    }
    drawScene();
    window.requestAnimationFrame(animationFrame);
  }

  function canvasPointerPosition(event) {
    const rect = els.epicycleCanvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
  }

  function finishDrawing(cancelled) {
    if (!drawingSession) return;
    const points = drawingSession.points.map((point) => ({ x: point.x, y: point.y }));
    drawingSession = null;
    els.epicycleCanvas.classList.remove('is-capturing');
    if (cancelled) {
      setStatus('Stroke cancelled.', false);
      return;
    }
    const distinct = [];
    for (const point of points) {
      const last = distinct[distinct.length - 1];
      if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 1e-9) distinct.push(point);
    }
    if (distinct.length < 12) {
      setStatus('Draw a longer closed loop before releasing the stroke.', true);
      return;
    }
    state.input = { type: 'freehand', points: distinct };
    state.drawMode = false;
    els.epicycleCanvas.classList.remove('draw-mode');
    els.drawModeButton.textContent = 'Start drawing';
    els.drawModeButton.setAttribute('aria-pressed', 'false');
    rebuildAnalysis('Freehand loop closed, resampled, and decomposed.');
    scheduleAutosave();
  }

  function handlePointerDown(event) {
    if (!state.drawMode || !viewTransform) return;
    event.preventDefault();
    els.epicycleCanvas.setPointerCapture(event.pointerId);
    const screen = canvasPointerPosition(event);
    const model = unproject(screen, viewTransform);
    drawingSession = {
      pointerId: event.pointerId,
      lastScreenX: screen.x,
      lastScreenY: screen.y,
      transform: { ...viewTransform },
      points: [model]
    };
    els.epicycleCanvas.classList.add('is-capturing');
    setStatus('Drawing. Keep the pointer down and finish near the start of the loop.', false);
  }

  function handlePointerMove(event) {
    if (!drawingSession || event.pointerId !== drawingSession.pointerId || !viewTransform) return;
    event.preventDefault();
    const screen = canvasPointerPosition(event);
    const moved = Math.hypot(screen.x - drawingSession.lastScreenX, screen.y - drawingSession.lastScreenY);
    if (moved < 1.6) return;
    drawingSession.lastScreenX = screen.x;
    drawingSession.lastScreenY = screen.y;
    drawingSession.points.push(unproject(screen, drawingSession.transform || viewTransform));
  }

  function handlePointerUp(event) {
    if (!drawingSession || event.pointerId !== drawingSession.pointerId) return;
    event.preventDefault();
    finishDrawing(false);
  }

  function setDrawMode(enabled) {
    state.drawMode = enabled;
    els.drawModeButton.textContent = enabled ? 'Drawing armed' : 'Start drawing';
    els.drawModeButton.setAttribute('aria-pressed', String(enabled));
    els.epicycleCanvas.classList.toggle('draw-mode', enabled);
    setStatus(enabled
      ? 'Draw mode is armed. Press and drag one loop on the main canvas.'
      : 'Draw mode is off.', false);
  }

  function downloadText(filename, text, mimeType) {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function safeFileStem() {
    return inputTitle().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'fourierepicycle';
  }

  function exportSvgFile() {
    if (!analysis) return;
    const svg = engine.exportSVG(analysis, {
      K: state.K,
      phase: state.phase,
      title: `${inputTitle()} FourierEpicycle export`
    });
    downloadText(`fourierepicycle-${safeFileStem()}-k${state.K}.svg`, svg, 'image/svg+xml;charset=utf-8');
    setStatus('Layered millimeter SVG exported.', false);
  }

  function exportCsvFile() {
    if (!analysis) return;
    downloadText(`fourierepicycle-${safeFileStem()}-harmonics.csv`, engine.exportHarmonicsCSV(analysis), 'text/csv;charset=utf-8');
    setStatus('Formula-safe harmonic CSV exported.', false);
  }

  function exportMarkdownFile() {
    if (!analysis) return;
    const brief = engine.exportMarkdownBrief(analysis, {
      title: `${inputTitle()} FourierEpicycle Brief`,
      K: state.K
    });
    downloadText(`fourierepicycle-${safeFileStem()}-brief.md`, brief, 'text/markdown;charset=utf-8');
    setStatus('Markdown studio brief exported.', false);
  }

  function exportJsonFile() {
    try {
      downloadText(`fourierepicycle-${safeFileStem()}-workspace.json`, engine.serializeWorkspace(workspaceState()), 'application/json;charset=utf-8');
      setStatus('Validated JSON workspace exported.', false);
    } catch (error) {
      setStatus(error.message, true);
    }
  }

  function importJsonFile(file) {
    if (!file) return;
    file.text().then((text) => {
      const workspace = engine.parseWorkspace(text);
      applyWorkspace(workspace);
      rebuildAnalysis('Imported workspace loaded and validated.');
      scheduleAutosave();
    }).catch((error) => {
      setStatus(`Import failed. ${error.message}`, true);
    }).finally(() => {
      els.importFile.value = '';
    });
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.theme;
    const dark = state.theme === 'dark';
    els.themeToggle.textContent = dark ? 'Light theme' : 'Dark theme';
    els.themeToggle.setAttribute('aria-pressed', String(dark));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#101419' : '#f2eee4');
    paletteCache = null;
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    renderSpectrum();
    scheduleAutosave();
  }

  function registerOfflineSupport() {
    const supportsOffline = 'serviceWorker' in navigator && /^https?:$/.test(window.location.protocol);
    if (!supportsOffline) {
      els.offlineState.textContent = 'Local file mode';
      return;
    }
    if (!document.querySelector('link[rel="manifest"]')) {
      const manifest = document.createElement('link');
      manifest.rel = 'manifest';
      manifest.href = 'manifest.webmanifest';
      document.head.appendChild(manifest);
    }
    navigator.serviceWorker.register('sw.js').then(() => {
      els.offlineState.textContent = navigator.onLine ? 'Offline ready' : 'Offline active';
    }).catch(() => {
      els.offlineState.textContent = 'Local engine';
    });
    window.addEventListener('online', () => {
      els.offlineState.textContent = 'Offline ready';
    });
    window.addEventListener('offline', () => {
      els.offlineState.textContent = 'Offline active';
    });
  }

  function populatePresets() {
    const fragment = document.createDocumentFragment();
    for (const preset of engine.listPresets()) {
      const option = document.createElement('option');
      option.value = preset.id;
      option.textContent = preset.title;
      fragment.appendChild(option);
    }
    const custom = document.createElement('option');
    custom.value = 'freehand';
    custom.textContent = 'Freehand Closed Loop';
    fragment.appendChild(custom);
    els.presetSelect.appendChild(fragment);
  }

  function bindEvents() {
    els.presetSelect.addEventListener('change', () => {
      if (els.presetSelect.value === 'freehand') {
        if (state.input.type !== 'freehand') {
          setDrawMode(true);
          setStatus('Freehand input selected. Draw a loop before analysis can change.', false);
          els.presetSelect.value = state.input.presetId;
          return;
        }
      } else {
        state.input = { type: 'preset', presetId: els.presetSelect.value };
        rebuildAnalysis('Preset loaded and decomposed.');
        scheduleAutosave();
      }
    });

    els.sampleCount.addEventListener('input', () => {
      const previewCount = Number(els.sampleCount.value);
      els.sampleCountOut.value = String(previewCount);
      els.harmonicCount.max = String(previewCount);
      const previewK = clamp(state.K, 1, previewCount);
      els.harmonicCount.value = String(previewK);
      els.harmonicCountOut.value = String(previewK);
    });
    els.sampleCount.addEventListener('change', () => {
      state.sampleCount = Number(els.sampleCount.value);
      state.K = clamp(state.K, 1, state.sampleCount);
      rebuildAnalysis('Uniform arclength sample count updated.');
      scheduleAutosave();
    });

    els.harmonicCount.addEventListener('input', () => {
      state.K = Number(els.harmonicCount.value);
      updateAfterKChange();
    });

    els.speedControl.addEventListener('input', () => {
      state.speed = Number(els.speedControl.value);
      els.speedOut.value = `${formatSignedDecimal(state.speed, 2)}x`;
      scheduleAutosave();
    });

    els.phaseSlider.addEventListener('input', () => {
      state.phase = Number(els.phaseSlider.value) / 999;
      if (state.phase >= 1) state.phase = 0.999;
      state.playing = false;
      syncControls();
      scheduleAutosave();
    });

    els.playPause.addEventListener('click', () => {
      state.playing = !state.playing;
      syncControls();
    });

    els.showCircles.addEventListener('change', () => {
      state.showCircles = els.showCircles.checked;
      scheduleAutosave();
    });
    els.showArms.addEventListener('change', () => {
      state.showArms = els.showArms.checked;
      scheduleAutosave();
    });
    els.showOriginal.addEventListener('change', () => {
      state.showOriginal = els.showOriginal.checked;
      scheduleAutosave();
    });

    els.drawModeButton.addEventListener('click', () => {
      setDrawMode(!state.drawMode);
    });
    els.cancelDrawingButton.addEventListener('click', () => {
      finishDrawing(true);
      setDrawMode(false);
    });

    els.epicycleCanvas.addEventListener('pointerdown', handlePointerDown);
    els.epicycleCanvas.addEventListener('pointermove', handlePointerMove);
    els.epicycleCanvas.addEventListener('pointerup', handlePointerUp);
    els.epicycleCanvas.addEventListener('pointercancel', () => finishDrawing(true));
    els.epicycleCanvas.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 0.004 : -0.004;
      state.phase = (state.phase + delta + 1) % 1;
      state.playing = false;
      syncControls();
      scheduleAutosave();
    });

    els.exportSvg.addEventListener('click', exportSvgFile);
    els.exportCsv.addEventListener('click', exportCsvFile);
    els.exportMarkdown.addEventListener('click', exportMarkdownFile);
    els.exportJson.addEventListener('click', exportJsonFile);
    els.importJson.addEventListener('click', () => els.importFile.click());
    els.importFile.addEventListener('change', () => importJsonFile(els.importFile.files[0]));
    els.printStudio.addEventListener('click', () => window.print());
    function redrawForPrintMode() {
      paletteCache = null;
      drawScene();
      renderSpectrum();
    }
    window.addEventListener('beforeprint', redrawForPrintMode);
    window.addEventListener('afterprint', redrawForPrintMode);
    if (printMediaQuery) {
      if (typeof printMediaQuery.addEventListener === 'function') {
        printMediaQuery.addEventListener('change', redrawForPrintMode);
      } else if (typeof printMediaQuery.addListener === 'function') {
        printMediaQuery.addListener(redrawForPrintMode);
      }
    }
    els.themeToggle.addEventListener('click', toggleTheme);
    window.addEventListener('pagehide', flushAutosave);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAutosave();
    });

    window.addEventListener('resize', resizeAllCanvases);
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(resizeAllCanvases);
      observer.observe(els.epicycleCanvas);
      observer.observe(els.spectrumCanvas);
    }
  }

  function init() {
    collectElements();
    populatePresets();
    const restored = restoreWorkspace();
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      state.playing = false;
    }
    applyTheme();
    bindEvents();
    rebuildAnalysis(restored ? 'Saved workspace restored.' : undefined);
    resizeAllCanvases();
    registerOfflineSupport();
    window.requestAnimationFrame(animationFrame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
