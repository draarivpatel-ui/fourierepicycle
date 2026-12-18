/*
 * FourierEpicycle deterministic complex DFT, epicycle, validation, metrics,
 * export, and workspace engine. Dependency-free universal build for browsers
 * and Node CommonJS consumers.
 */
(function universalFourierEpicycleEngine(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.FourierEpicycleEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function buildFourierEpicycleEngine() {
  'use strict';

  const ENGINE_VERSION = '1.0.0';
  const WORKSPACE_SCHEMA = 'fourierepicycle-workspace';
  const WORKSPACE_VERSION = 1;
  const TAU = Math.PI * 2;
  const EPSILON = 1e-12;
  const MIN_SAMPLE_COUNT = 8;
  const MAX_SAMPLE_COUNT = 4096;
  const SVG_XMLNS = ['http', '://', 'www.w3.org/2000/svg'].join('');

  function fail(message) {
    throw new Error(`FourierEpicycle: ${message}`);
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function requireFinite(value, name) {
    if (!isFiniteNumber(value)) fail(`${name} must be a finite number`);
    return value;
  }

  function requirePositive(value, name) {
    requireFinite(value, name);
    if (value <= 0) fail(`${name} must be positive`);
    return value;
  }

  function requireNonnegative(value, name) {
    requireFinite(value, name);
    if (value < 0) fail(`${name} must be nonnegative`);
    return value;
  }

  function requireInteger(value, name) {
    requireFinite(value, name);
    if (!Number.isSafeInteger(value)) fail(`${name} must be a safe integer`);
    return value;
  }

  function requirePositiveInteger(value, name) {
    requireInteger(value, name);
    if (value <= 0) fail(`${name} must be a positive integer`);
    return value;
  }

  function requireSampleCount(value, name) {
    const count = requirePositiveInteger(value, name || 'sample count');
    if (count < MIN_SAMPLE_COUNT || count > MAX_SAMPLE_COUNT) {
      fail(`${name || 'sample count'} must be between ${MIN_SAMPLE_COUNT} and ${MAX_SAMPLE_COUNT}`);
    }
    return count;
  }

  function requirePhase(value, name) {
    requireFinite(value, name || 'phase t');
    if (value < 0 || value >= 1) fail(`${name || 'phase t'} must be in [0, 1)`);
    return value;
  }

  function requireBoolean(value, name) {
    if (typeof value !== 'boolean') fail(`${name} must be a boolean`);
    return value;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function normalizedPhaseRotation(freq, phase) {
    const turns = ((freq * phase) % 1 + 1) % 1;
    return TAU * turns;
  }

  function trigTables(count) {
    const cos = new Float64Array(count);
    const sin = new Float64Array(count);
    for (let index = 0; index < count; index += 1) {
      const angle = (TAU * index) / count;
      cos[index] = Math.cos(angle);
      sin[index] = Math.sin(angle);
    }
    return Object.freeze({ cos, sin });
  }

  function sumCompensated(values, projector) {
    let sum = 0;
    let compensation = 0;
    for (const value of values) {
      const contribution = projector ? projector(value) : value;
      const y = contribution - compensation;
      const t = sum + y;
      compensation = (t - sum) - y;
      sum = t;
    }
    return sum;
  }

  function requireOptions(options, name, allowedKeys) {
    const label = name || 'options';
    if (options === undefined) return {};
    if (!options || typeof options !== 'object' || Array.isArray(options)) fail(`${label} must be an object`);
    const allowed = new Set(allowedKeys);
    for (const key of Object.keys(options)) {
      if (!allowed.has(key)) fail(`${label}.${key} is not a supported option`);
    }
    return options;
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function normalizePoint(point, index, name) {
    if (!point || typeof point !== 'object' || Array.isArray(point)) {
      fail(`${name}[${index}] must be an object with finite x and y values`);
    }
    const x = point.x;
    const y = point.y;
    if (!isFiniteNumber(x) || !isFiniteNumber(y)) {
      fail(`${name}[${index}] must contain finite x and y values`);
    }
    return { x, y };
  }

  function normalizeClosedContour(points, name) {
    const label = name || 'points';
    if (!Array.isArray(points)) fail(`${label} must be an array of point objects`);
    if (points.length < 3) fail(`${label} requires at least three points`);
    if (points.length > 20000) fail(`${label} supports at most 20000 input points`);
    const raw = points.map((point, index) => normalizePoint(point, index, label));
    const clean = [];
    for (const point of raw) {
      if (!clean.length || distance(clean[clean.length - 1], point) > EPSILON) {
        clean.push(point);
      }
    }
    if (clean.length > 1 && distance(clean[0], clean[clean.length - 1]) <= EPSILON) {
      clean.pop();
    }
    if (clean.length < 3) fail(`${label} needs at least three distinct vertices`);
    let perimeter = 0;
    for (let i = 0; i < clean.length; i += 1) {
      perimeter += distance(clean[i], clean[(i + 1) % clean.length]);
    }
    if (!Number.isFinite(perimeter) || perimeter <= EPSILON) fail(`${label} has zero or nonfinite closed length`);
    return clean;
  }

  function resampleClosedCurve(points, sampleCount) {
    const count = requireSampleCount(sampleCount, 'uniform arclength sample count');
    const vertices = normalizeClosedContour(points, 'points');
    const lengths = new Array(vertices.length);
    let totalLength = 0;
    for (let i = 0; i < vertices.length; i += 1) {
      const length = distance(vertices[i], vertices[(i + 1) % vertices.length]);
      if (!Number.isFinite(length)) fail('closed contour segment length is nonfinite');
      lengths[i] = length;
      totalLength += length;
    }
    if (!Number.isFinite(totalLength) || totalLength <= EPSILON) fail('closed contour has zero or nonfinite perimeter');

    const result = new Array(count);
    let segmentIndex = 0;
    let segmentStartDistance = 0;
    for (let sampleIndex = 0; sampleIndex < count; sampleIndex += 1) {
      const target = (totalLength * sampleIndex) / count;
      while (
        segmentIndex < vertices.length - 1 &&
        segmentStartDistance + lengths[segmentIndex] < target - EPSILON
      ) {
        segmentStartDistance += lengths[segmentIndex];
        segmentIndex += 1;
      }
      const a = vertices[segmentIndex];
      const b = vertices[(segmentIndex + 1) % vertices.length];
      const length = lengths[segmentIndex];
      const local = length <= EPSILON ? 0 : clamp((target - segmentStartDistance) / length, 0, 1);
      const x = a.x + (b.x - a.x) * local;
      const y = a.y + (b.y - a.y) * local;
      if (!Number.isFinite(x) || !Number.isFinite(y)) fail('uniform resampling produced a nonfinite point');
      result[sampleIndex] = Object.freeze({ x, y });
    }
    return Object.freeze(result);
  }

  function signedFrequencyRange(sampleCount) {
    const count = requirePositiveInteger(sampleCount, 'sample count');
    return Object.freeze({
      min: -Math.floor(count / 2),
      max: Math.floor((count - 1) / 2)
    });
  }

  function signedFrequencyForIndex(index, sampleCount) {
    const count = requirePositiveInteger(sampleCount, 'sample count');
    requireInteger(index, 'coefficient index');
    if (index < 0 || index >= count) fail('coefficient index must be in [0, N)');
    const positiveMax = Math.floor((count - 1) / 2);
    return index <= positiveMax ? index : index - count;
  }

  function validateSamples(samples, name) {
    const label = name || 'samples';
    if (!Array.isArray(samples)) fail(`${label} must be an array`);
    const count = samples.length;
    if (count < MIN_SAMPLE_COUNT || count > MAX_SAMPLE_COUNT) {
      fail(`${label} length must be between ${MIN_SAMPLE_COUNT} and ${MAX_SAMPLE_COUNT}`);
    }
    return samples.map((point, index) => normalizePoint(point, index, label));
  }

  function validateCoefficient(coefficient, index, name) {
    const label = name || 'coefficient';
    if (!coefficient || typeof coefficient !== 'object') fail(`${label}[${index}] must be an object`);
    if (!Number.isSafeInteger(coefficient.freq)) fail(`${label}[${index}].freq must be a safe integer`);
    requireFinite(coefficient.re, `${label}[${index}].re`);
    requireFinite(coefficient.im, `${label}[${index}].im`);
    requireFinite(coefficient.amplitude, `${label}[${index}].amplitude`);
    requireFinite(coefficient.phase, `${label}[${index}].phase`);
    requireFinite(coefficient.energy, `${label}[${index}].energy`);
    return coefficient;
  }

  function computeDFT(samples, tables) {
    const points = validateSamples(samples, 'DFT samples');
    const count = points.length;
    const trig = tables || trigTables(count);
    const coefficients = new Array(count);
    for (let k = 0; k < count; k += 1) {
      let re = 0;
      let im = 0;
      let reCompensation = 0;
      let imCompensation = 0;
      for (let n = 0; n < count; n += 1) {
        const residue = (k * n) % count;
        const c = trig.cos[residue];
        const s = -trig.sin[residue];
        const reContribution = points[n].x * c - points[n].y * s;
        const imContribution = points[n].x * s + points[n].y * c;
        const reY = reContribution - reCompensation;
        const reT = re + reY;
        reCompensation = (reT - re) - reY;
        re = reT;
        const imY = imContribution - imCompensation;
        const imT = im + imY;
        imCompensation = (imT - im) - imY;
        im = imT;
      }
      re /= count;
      im /= count;
      if (!Number.isFinite(re) || !Number.isFinite(im)) fail('DFT produced a nonfinite coefficient');
      const amplitude = Math.hypot(re, im);
      coefficients[k] = Object.freeze({
        index: k,
        freq: signedFrequencyForIndex(k, count),
        frequency: signedFrequencyForIndex(k, count),
        re,
        im,
        amplitude,
        phase: Math.atan2(im, re),
        energy: re * re + im * im
      });
    }
    return Object.freeze(coefficients);
  }

  function validateCoefficientsByIndex(coefficients, name) {
    const label = name || 'coefficientsByIndex';
    if (!Array.isArray(coefficients) || coefficients.length < MIN_SAMPLE_COUNT || coefficients.length > MAX_SAMPLE_COUNT) {
      fail(`${label} must contain between ${MIN_SAMPLE_COUNT} and ${MAX_SAMPLE_COUNT} entries`);
    }
    coefficients.forEach((coefficient, index) => {
      validateCoefficient(coefficient, index, label);
      if (coefficient.index !== index) fail(`${label}[${index}].index must equal its zero-based transform position`);
      if (coefficient.freq !== signedFrequencyForIndex(index, coefficients.length)) {
        fail(`${label}[${index}].freq does not match the signed transform frequency`);
      }
    });
    return coefficients;
  }

  function inverseDFT(coefficients) {
    const coefficientsByIndex = validateCoefficientsByIndex(coefficients, 'inverse DFT coefficients');
    const count = coefficientsByIndex.length;
    const trig = trigTables(count);
    const points = new Array(count);
    for (let n = 0; n < count; n += 1) {
      let x = 0;
      let y = 0;
      let xCompensation = 0;
      let yCompensation = 0;
      for (let k = 0; k < count; k += 1) {
        const coefficient = coefficientsByIndex[k];
        const residue = (k * n) % count;
        const c = trig.cos[residue];
        const s = trig.sin[residue];
        const xContribution = coefficient.re * c - coefficient.im * s;
        const xY = xContribution - xCompensation;
        const xT = x + xY;
        xCompensation = (xT - x) - xY;
        x = xT;
        const yContribution = coefficient.re * s + coefficient.im * c;
        const yY = yContribution - yCompensation;
        const yT = y + yY;
        yCompensation = (yT - y) - yY;
        y = yT;
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) fail('inverse DFT produced a nonfinite point');
      points[n] = Object.freeze({ x, y });
    }
    return Object.freeze(points);
  }

  function coefficientSortCompare(a, b) {
    if (b.amplitude !== a.amplitude) return b.amplitude - a.amplitude;
    const absA = Math.abs(a.freq);
    const absB = Math.abs(b.freq);
    if (absA !== absB) return absA - absB;
    if (a.freq !== b.freq) return a.freq - b.freq;
    return a.index - b.index;
  }

  function sortCoefficients(coefficients) {
    if (!Array.isArray(coefficients) || coefficients.length < MIN_SAMPLE_COUNT) {
      fail('coefficients must be an array of at least eight entries');
    }
    coefficients.forEach((coefficient, index) => validateCoefficient(coefficient, index, 'coefficient'));
    return Object.freeze(coefficients.slice().sort(coefficientSortCompare).map((coefficient, order) => Object.freeze({
      index: coefficient.index,
      freq: coefficient.freq,
      frequency: coefficient.freq,
      re: coefficient.re,
      im: coefficient.im,
      amplitude: coefficient.amplitude,
      phase: coefficient.phase,
      energy: coefficient.energy,
      rank: order + 1
    })));
  }

  function validateHarmonics(harmonics, name) {
    const label = name || 'harmonics';
    if (!Array.isArray(harmonics) || harmonics.length < MIN_SAMPLE_COUNT || harmonics.length > MAX_SAMPLE_COUNT) {
      fail(`${label} must contain between ${MIN_SAMPLE_COUNT} and ${MAX_SAMPLE_COUNT} entries`);
    }
    harmonics.forEach((harmonic, index) => {
      validateCoefficient(harmonic, index, label);
      if (!Number.isSafeInteger(harmonic.rank) || harmonic.rank !== index + 1) {
        fail(`${label}[${index}].rank must equal its one-based sorted position`);
      }
    });
    return harmonics;
  }

  function validateAnalysis(analysis) {
    if (!analysis || typeof analysis !== 'object') fail('analysis must be an object');
    const count = requireSampleCount(analysis.sampleCount, 'analysis sampleCount');
    if (!Array.isArray(analysis.samples) || analysis.samples.length !== count) fail('analysis samples length mismatch');
    if (!Array.isArray(inputPointsOrSamples(analysis)) || inputPointsOrSamples(analysis).length < 3) fail('analysis input points are missing');
    if (!Array.isArray(analysis.coefficients) || analysis.coefficients.length !== count) fail('analysis coefficient length mismatch');
    if (!Array.isArray(analysis.coefficientsByIndex) || analysis.coefficientsByIndex.length !== count) fail('analysis coefficientsByIndex length mismatch');
    if (!Array.isArray(analysis.truncation) || analysis.truncation.length !== count) fail('analysis truncation length mismatch');
    validateHarmonics(analysis.coefficients, 'analysis coefficients');
    validateCoefficientsByIndex(analysis.coefficientsByIndex, 'analysis coefficientsByIndex');
    analysis.samples.forEach((point, index) => normalizePoint(point, index, 'analysis samples'));
    requireFinite(analysis.totalEnergy, 'analysis totalEnergy');
    requireFinite(analysis.sampleEnergy, 'analysis sampleEnergy');
    requireFinite(analysis.parsevalError, 'analysis parsevalError');
    return analysis;
  }

  function inputPointsOrSamples(analysis) {
    return analysis.inputPoints || analysis.samples;
  }

  function requireK(K, count) {
    const harmonicCount = requirePositiveInteger(K, 'harmonic count K');
    if (harmonicCount > count) fail('harmonic count K cannot exceed sample count N');
    return harmonicCount;
  }

  function buildTruncationCurve(harmonics, samples, totalEnergy, tables) {
    const count = samples.length;
    const reconstructedX = new Float64Array(count);
    const reconstructedY = new Float64Array(count);
    const compensationX = new Float64Array(count);
    const compensationY = new Float64Array(count);
    const trig = tables || trigTables(count);
    const rows = new Array(count);
    let capturedEnergy = 0;
    let capturedCompensation = 0;
    for (let rank = 0; rank < count; rank += 1) {
      const harmonic = harmonics[rank];
      const energyY = harmonic.energy - capturedCompensation;
      const energyT = capturedEnergy + energyY;
      capturedCompensation = (energyT - capturedEnergy) - energyY;
      capturedEnergy = energyT;
      for (let n = 0; n < count; n += 1) {
        const residue = ((harmonic.freq * n) % count + count) % count;
        const c = trig.cos[residue];
        const s = trig.sin[residue];
        const xContribution = harmonic.re * c - harmonic.im * s;
        const xY = xContribution - compensationX[n];
        const xT = reconstructedX[n] + xY;
        compensationX[n] = (xT - reconstructedX[n]) - xY;
        reconstructedX[n] = xT;
        const yContribution = harmonic.re * s + harmonic.im * c;
        const yY = yContribution - compensationY[n];
        const yT = reconstructedY[n] + yY;
        compensationY[n] = (yT - reconstructedY[n]) - yY;
        reconstructedY[n] = yT;
      }
      let squaredError = 0;
      let squaredCompensation = 0;
      let maxPointError = 0;
      for (let n = 0; n < count; n += 1) {
        const dx = reconstructedX[n] - samples[n].x;
        const dy = reconstructedY[n] - samples[n].y;
        const pointError = Math.hypot(dx, dy);
        const squareContribution = dx * dx + dy * dy;
        const squareY = squareContribution - squaredCompensation;
        const squareT = squaredError + squareY;
        squaredCompensation = (squareT - squaredError) - squareY;
        squaredError = squareT;
        if (pointError > maxPointError) maxPointError = pointError;
      }
      const fraction = totalEnergy <= EPSILON ? 1 : capturedEnergy / totalEnergy;
      rows[rank] = Object.freeze({
        K: rank + 1,
        energyCaptured: capturedEnergy,
        energyFraction: fraction,
        energyPct: 100 * fraction,
        rmsError: Math.sqrt(squaredError / count),
        maxPointError,
        hausdorffSampleError: maxPointError
      });
    }
    return Object.freeze(rows);
  }

  function analyzeCurve(points, options) {
    const settings = requireOptions(options, 'analysis options', ['sampleCount']);
    const sampleCount = requireSampleCount(settings.sampleCount === undefined ? 256 : settings.sampleCount, 'sampleCount');
    const inputPoints = normalizeClosedContour(points, 'points');
    const samples = resampleClosedCurve(inputPoints, sampleCount);
    const tables = trigTables(sampleCount);
    const coefficientsByIndex = computeDFT(samples, tables);
    const harmonics = sortCoefficients(coefficientsByIndex);
    const sampleSquareSum = sumCompensated(samples, (sample) => sample.x * sample.x + sample.y * sample.y);
    const sampleEnergy = sampleSquareSum / sampleCount;
    const totalEnergy = sumCompensated(coefficientsByIndex, (coefficient) => coefficient.energy);
    const parsevalError = Math.abs(sampleEnergy - totalEnergy);
    const truncation = buildTruncationCurve(harmonics, samples, totalEnergy, tables);
    return Object.freeze({
      engine: 'FourierEpicycle',
      version: ENGINE_VERSION,
      sampleCount,
      inputPointCount: inputPoints.length,
      inputPoints: Object.freeze(inputPoints.map((point) => Object.freeze(point))),
      samples,
      coefficients: harmonics,
      coefficientsByIndex,
      totalEnergy,
      sampleEnergy,
      parsevalError,
      parsevalRelativeError: sampleEnergy <= EPSILON ? parsevalError : parsevalError / sampleEnergy,
      truncation,
      frequencyRange: signedFrequencyRange(sampleCount)
    });
  }

  function verifyParseval(analysis) {
    const checked = validateAnalysis(analysis);
    const sampleSquareSum = sumCompensated(checked.samples, (sample) => sample.x * sample.x + sample.y * sample.y);
    const meanSamplePower = sampleSquareSum / checked.sampleCount;
    const spectralPower = sumCompensated(checked.coefficientsByIndex, (coefficient) => coefficient.energy);
    const absoluteError = Math.abs(meanSamplePower - spectralPower);
    return Object.freeze({
      meanSamplePower,
      spectralPower,
      absoluteError,
      relativeError: meanSamplePower <= EPSILON ? absoluteError : absoluteError / meanSamplePower,
      passes: absoluteError < 1e-10
    });
  }

  function selectedHarmonics(analysisOrHarmonics, K) {
    let harmonics;
    if (Array.isArray(analysisOrHarmonics)) {
      harmonics = validateHarmonics(analysisOrHarmonics, 'harmonics');
    } else {
      harmonics = validateAnalysis(analysisOrHarmonics).coefficients;
    }
    const count = requireK(K, harmonics.length);
    return harmonics.slice(0, count);
  }

  function reconstruct(analysisOrHarmonics, K, t) {
    const phase = requirePhase(t, 'phase t');
    const harmonics = selectedHarmonics(analysisOrHarmonics, K);
    let x = 0;
    let y = 0;
    let xCompensation = 0;
    let yCompensation = 0;
    for (const harmonic of harmonics) {
      const angle = normalizedPhaseRotation(harmonic.freq, phase);
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const xContribution = harmonic.re * c - harmonic.im * s;
      const xY = xContribution - xCompensation;
      const xT = x + xY;
      xCompensation = (xT - x) - xY;
      x = xT;
      const yContribution = harmonic.re * s + harmonic.im * c;
      const yY = yContribution - yCompensation;
      const yT = y + yY;
      yCompensation = (yT - y) - yY;
      y = yT;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) fail('reconstruction produced a nonfinite point');
    return Object.freeze({ x, y });
  }

  function reconstructPoints(analysisOrHarmonics, K, count) {
    let sampleCount;
    if (Array.isArray(analysisOrHarmonics)) {
      sampleCount = requireSampleCount(count === undefined ? analysisOrHarmonics.length : count, 'reconstruction sample count');
    } else {
      const analysis = validateAnalysis(analysisOrHarmonics);
      sampleCount = requireSampleCount(count === undefined ? analysis.sampleCount : count, 'reconstruction sample count');
    }
    const points = new Array(sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
      points[i] = reconstruct(analysisOrHarmonics, K, i / sampleCount);
    }
    return Object.freeze(points);
  }

  function epicycleSnapshot(analysisOrHarmonics, K, t) {
    const phase = requirePhase(t, 'phase t');
    const harmonics = selectedHarmonics(analysisOrHarmonics, K);
    let centerX = 0;
    let centerY = 0;
    let centerXCompensation = 0;
    let centerYCompensation = 0;
    const arms = harmonics.map((harmonic, order) => {
      const rotation = normalizedPhaseRotation(harmonic.freq, phase);
      const c = Math.cos(rotation);
      const s = Math.sin(rotation);
      const vectorX = harmonic.re * c - harmonic.im * s;
      const vectorY = harmonic.re * s + harmonic.im * c;
      const startX = centerX;
      const startY = centerY;
      const centerXY = vectorX - centerXCompensation;
      const centerXT = centerX + centerXY;
      centerXCompensation = (centerXT - centerX) - centerXY;
      centerX = centerXT;
      const centerYY = vectorY - centerYCompensation;
      const centerYT = centerY + centerYY;
      centerYCompensation = (centerYT - centerY) - centerYY;
      centerY = centerYT;
      return Object.freeze({
        order,
        rank: harmonic.rank,
        index: harmonic.index,
        freq: harmonic.freq,
        frequency: harmonic.freq,
        amplitude: harmonic.amplitude,
        radius: harmonic.amplitude,
        coefficientPhase: harmonic.phase,
        rotation,
        angle: Math.atan2(vectorY, vectorX),
        unwrappedAngle: harmonic.phase + rotation,
        center: Object.freeze({ x: startX, y: startY }),
        vector: Object.freeze({ x: vectorX, y: vectorY }),
        end: Object.freeze({ x: centerX, y: centerY })
      });
    });
    return Object.freeze({
      phase,
      K: harmonics.length,
      arms: Object.freeze(arms),
      centers: Object.freeze(arms.map((arm) => arm.center)),
      penTip: Object.freeze({ x: centerX, y: centerY })
    });
  }

  function cumulativeEnergy(analysis, K) {
    const checked = validateAnalysis(analysis);
    const count = requireK(K, checked.sampleCount);
    const row = checked.truncation[count - 1];
    return Object.freeze({
      K: count,
      totalEnergy: checked.totalEnergy,
      capturedEnergy: row.energyCaptured,
      fraction: row.energyFraction,
      percent: row.energyPct,
      rmsError: row.rmsError,
      maxPointError: row.maxPointError,
      hausdorffSampleError: row.hausdorffSampleError
    });
  }

  function boundingBox(points) {
    const clean = normalizeClosedContour(points, 'points');
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of clean) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    return Object.freeze({
      minX,
      minY,
      maxX,
      maxY,
      width: maxX - minX,
      height: maxY - minY,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2
    });
  }

  function computePathMetrics(points, options) {
    const settings = requireOptions(options, 'path metric options', ['mmPerUnit']);
    const mmPerUnit = settings.mmPerUnit === undefined ? 1 : requirePositive(settings.mmPerUnit, 'mmPerUnit');
    const clean = normalizeClosedContour(points, 'points');
    let length = 0;
    let shoelaceTwice = 0;
    for (let i = 0; i < clean.length; i += 1) {
      const a = clean[i];
      const b = clean[(i + 1) % clean.length];
      length += distance(a, b);
      shoelaceTwice += a.x * b.y - b.x * a.y;
    }
    const box = boundingBox(clean);
    const signedArea = shoelaceTwice / 2;
    return Object.freeze({
      pointCount: clean.length,
      totalArcLengthMm: length * mmPerUnit,
      perimeterMm: length * mmPerUnit,
      boundingBoxMm: Object.freeze({
        minX: box.minX * mmPerUnit,
        minY: box.minY * mmPerUnit,
        maxX: box.maxX * mmPerUnit,
        maxY: box.maxY * mmPerUnit,
        width: box.width * mmPerUnit,
        height: box.height * mmPerUnit,
        centerX: box.centerX * mmPerUnit,
        centerY: box.centerY * mmPerUnit
      }),
      signedAreaMm2: signedArea * mmPerUnit * mmPerUnit,
      absoluteAreaMm2: Math.abs(signedArea) * mmPerUnit * mmPerUnit,
      orientation: signedArea > 0 ? 'ccw' : signedArea < 0 ? 'cw' : 'degenerate'
    });
  }

  function escapeXML(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function formatNumber(value, digits) {
    requireFinite(value, 'formatted number');
    const precision = digits === undefined ? 4 : requirePositiveInteger(digits, 'format digits');
    let text = value.toFixed(precision);
    text = text.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
    if (text === '-0') text = '0';
    return text;
  }

  function plainNumber(value) {
    requireFinite(value, 'numeric export value');
    if (Object.is(value, -0)) return '0';
    return String(value);
  }

  function csvSafeCell(value) {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) fail('CSV numeric cells must be finite');
      return plainNumber(value);
    }
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (value === null || value === undefined) return '';
    let text = String(value);
    if (/^[\s=+\-@]/.test(text)) text = `'${text}`;
    if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
    return text;
  }

  function csvRows(rows) {
    if (!Array.isArray(rows)) fail('CSV rows must be an array');
    return rows.map((row, rowIndex) => {
      if (!Array.isArray(row)) fail(`CSV row ${rowIndex + 1} must be an array`);
      return row.map(csvSafeCell).join(',');
    }).join('\n') + '\n';
  }

  function exportHarmonicsCSV(analysis) {
    const checked = validateAnalysis(analysis);
    const rows = [
      ['rank', 'freq', 'amplitude', 'phase_rad', 'energy_pct']
    ];
    for (const harmonic of checked.coefficients) {
      rows.push([
        harmonic.rank,
        harmonic.freq,
        harmonic.amplitude,
        harmonic.phase,
        checked.totalEnergy <= EPSILON ? 0 : (100 * harmonic.energy) / checked.totalEnergy
      ]);
    }
    rows.push([]);
    rows.push(['K', 'energy_captured_pct', 'rms_error', 'max_point_error']);
    for (const row of checked.truncation) {
      rows.push([row.K, row.energyPct, row.rmsError, row.maxPointError]);
    }
    return csvRows(rows);
  }

  function escapeMarkdownCell(value) {
    return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  }

  function markdownNumber(value, digits) {
    return formatNumber(value, digits === undefined ? 6 : digits);
  }

  function exportMarkdownBrief(analysis, options) {
    const checked = validateAnalysis(analysis);
    const settings = requireOptions(options, 'Markdown brief options', ['title', 'K', 'mmPerUnit']);
    const title = settings.title === undefined ? 'FourierEpicycle Studio Brief' : String(settings.title);
    const K = settings.K === undefined ? checked.sampleCount : requireK(settings.K, checked.sampleCount);
    const metrics = computePathMetrics(checked.inputPoints, { mmPerUnit: settings.mmPerUnit === undefined ? 1 : settings.mmPerUnit });
    const energy = cumulativeEnergy(checked, K);
    const harmonicLimit = Math.min(12, checked.sampleCount);
    const milestoneSet = new Set([1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, checked.sampleCount].filter((value) => value <= checked.sampleCount));
    milestoneSet.add(K);
    const milestones = Array.from(milestoneSet).sort((a, b) => a - b);
    const lines = [];
    lines.push(`# ${escapeMarkdownCell(title)}`);
    lines.push('');
    lines.push('## Curve and transform');
    lines.push('');
    lines.push(`- Samples N: ${checked.sampleCount}`);
    lines.push(`- Input vertices: ${checked.inputPointCount}`);
    lines.push(`- Frequency span: ${checked.frequencyRange.min} to ${checked.frequencyRange.max}`);
    lines.push(`- Parseval mean sample power: ${plainNumber(checked.sampleEnergy)}`);
    lines.push(`- Parseval spectral power: ${plainNumber(checked.totalEnergy)}`);
    lines.push(`- Parseval absolute error: ${plainNumber(checked.parsevalError)}`);
    lines.push(`- Harmonic count K: ${K}`);
    lines.push(`- Energy captured at K: ${markdownNumber(energy.percent, 6)} percent`);
    lines.push(`- RMS reconstruction error at K: ${plainNumber(energy.rmsError)}`);
    lines.push(`- Max point reconstruction error at K: ${plainNumber(energy.maxPointError)}`);
    lines.push('');
    lines.push('## Pen plotter metrics');
    lines.push('');
    lines.push(`- Closed path length: ${markdownNumber(metrics.totalArcLengthMm, 4)} mm`);
    lines.push(`- Bounding box: ${markdownNumber(metrics.boundingBoxMm.width, 4)} mm by ${markdownNumber(metrics.boundingBoxMm.height, 4)} mm`);
    lines.push(`- Signed shoelace area: ${markdownNumber(metrics.signedAreaMm2, 4)} square mm`);
    lines.push(`- Orientation: ${metrics.orientation}`);
    lines.push('');
    lines.push('## Leading harmonic epicycles');
    lines.push('');
    lines.push('| rank | freq | amplitude | phase rad | energy pct |');
    lines.push('| ---: | ---: | ---: | ---: | ---: |');
    for (let i = 0; i < harmonicLimit; i += 1) {
      const harmonic = checked.coefficients[i];
      const pct = checked.totalEnergy <= EPSILON ? 0 : (100 * harmonic.energy) / checked.totalEnergy;
      lines.push(`| ${harmonic.rank} | ${harmonic.freq} | ${markdownNumber(harmonic.amplitude, 8)} | ${markdownNumber(harmonic.phase, 8)} | ${markdownNumber(pct, 6)} |`);
    }
    lines.push('');
    lines.push('## K truncation milestones');
    lines.push('');
    lines.push('| K | energy pct | RMS error | max point error |');
    lines.push('| ---: | ---: | ---: | ---: |');
    for (const milestone of milestones) {
      const row = checked.truncation[milestone - 1];
      lines.push(`| ${row.K} | ${markdownNumber(row.energyPct, 6)} | ${plainNumber(row.rmsError)} | ${plainNumber(row.maxPointError)} |`);
    }
    lines.push('');
    lines.push('All values are computed locally by the deterministic complex DFT engine.');
    lines.push('');
    return lines.join('\n');
  }

  function geometryBoundsForSVG(checked, reconstructed, snapshot, K) {
    const points = checked.inputPoints.concat(reconstructed);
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
    for (const point of points) include(point.x, point.y);
    for (let i = 0; i < K; i += 1) {
      const arm = snapshot.arms[i];
      include(arm.center.x - arm.radius, arm.center.y - arm.radius);
      include(arm.center.x + arm.radius, arm.center.y + arm.radius);
      include(arm.end.x, arm.end.y);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      fail('SVG geometry bounds are nonfinite');
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(EPSILON, maxX - minX),
      height: Math.max(EPSILON, maxY - minY)
    };
  }

  function exportSVG(analysis, options) {
    const checked = validateAnalysis(analysis);
    const settings = requireOptions(options, 'SVG export options', ['K', 'phase', 'mmPerUnit', 'marginMm', 'digits', 'curveSegments', 'title', 'widthMm', 'heightMm']);
    const K = settings.K === undefined ? checked.sampleCount : requireK(settings.K, checked.sampleCount);
    const phase = settings.phase === undefined ? 0 : requirePhase(settings.phase, 'SVG phase t');
    const mmPerUnit = settings.mmPerUnit === undefined ? 1 : requirePositive(settings.mmPerUnit, 'mmPerUnit');
    const marginMm = settings.marginMm === undefined ? 8 : requireNonnegative(settings.marginMm, 'marginMm');
    const digits = settings.digits === undefined ? 4 : requirePositiveInteger(settings.digits, 'SVG digits');
    const denseCount = settings.curveSegments === undefined
      ? Math.max(180, Math.min(720, checked.sampleCount * 2))
      : requireSampleCount(settings.curveSegments, 'curveSegments');
    const title = settings.title === undefined ? 'FourierEpicycle plotter drawing' : String(settings.title);
    const snapshot = epicycleSnapshot(checked, K, phase);
    const reconstructed = reconstructPoints(checked, K, denseCount);
    const bounds = geometryBoundsForSVG(checked, reconstructed, snapshot, K);
    const naturalWidth = bounds.width * mmPerUnit + marginMm * 2;
    const naturalHeight = bounds.height * mmPerUnit + marginMm * 2;
    const widthMm = settings.widthMm === undefined ? naturalWidth : requirePositive(settings.widthMm, 'widthMm');
    const heightMm = settings.heightMm === undefined ? naturalHeight : requirePositive(settings.heightMm, 'heightMm');
    if (widthMm <= marginMm * 2 || heightMm <= marginMm * 2) fail('SVG dimensions must exceed twice the margin');
    const unitScale = mmPerUnit;
    const dimensionsAreNatural = settings.widthMm === undefined && settings.heightMm === undefined;
    const fitScale = dimensionsAreNatural ? 1 : Math.min(
      (widthMm - marginMm * 2) / (bounds.width * unitScale),
      (heightMm - marginMm * 2) / (bounds.height * unitScale)
    );
    const scale = unitScale * fitScale;
    const drawingWidth = bounds.width * scale;
    const drawingHeight = bounds.height * scale;
    const offsetX = (widthMm - drawingWidth) / 2;
    const offsetY = (heightMm - drawingHeight) / 2;
    function mapX(x) {
      return offsetX + (x - bounds.minX) * scale;
    }
    function mapY(y) {
      return offsetY + (bounds.maxY - y) * scale;
    }
    function pointText(point) {
      return `${formatNumber(mapX(point.x), digits)} ${formatNumber(mapY(point.y), digits)}`;
    }
    function pathFrom(points, close) {
      const commands = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${pointText(point)}`);
      return `${commands.join(' ')}${close === false ? '' : ' Z'}`;
    }
    const widthText = formatNumber(widthMm, digits);
    const heightText = formatNumber(heightMm, digits);
    const circles = snapshot.arms.map((arm) => {
      const cx = mapX(arm.center.x);
      const cy = mapY(arm.center.y);
      const radius = arm.radius * scale;
      return `    <circle cx="${formatNumber(cx, digits)}" cy="${formatNumber(cy, digits)}" r="${formatNumber(radius, digits)}"/>`;
    }).join('\n');
    const arms = snapshot.arms.map((arm) => {
      const x1 = mapX(arm.center.x);
      const y1 = mapY(arm.center.y);
      const x2 = mapX(arm.end.x);
      const y2 = mapY(arm.end.y);
      return `    <line x1="${formatNumber(x1, digits)}" y1="${formatNumber(y1, digits)}" x2="${formatNumber(x2, digits)}" y2="${formatNumber(y2, digits)}"/>`;
    }).join('\n');
    const penX = mapX(snapshot.penTip.x);
    const penY = mapY(snapshot.penTip.y);
    const exportScaleMmPerUnit = scale;
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="${SVG_XMLNS}" width="${widthText}mm" height="${heightText}mm" viewBox="0 0 ${widthText} ${heightText}" role="img" aria-labelledby="title desc">
  <title id="title">${escapeXML(title)}</title>
  <desc id="desc">Layered closed-curve reconstruction, original contour, and epicycle constellation at phase ${formatNumber(phase, 6)}. Drawing scale ${formatNumber(exportScaleMmPerUnit, 8)} mm per input unit.</desc>
  <g id="original-reference" fill="none" stroke="#9a6b64" stroke-width="0.28" stroke-linejoin="round" stroke-linecap="round" opacity="0.55">
    <path d="${pathFrom(checked.inputPoints, true)}"/>
  </g>
  <g id="reconstructed-curve" fill="none" stroke="#0d6f8d" stroke-width="0.48" stroke-linejoin="round" stroke-linecap="round">
    <path d="${pathFrom(reconstructed, true)}"/>
  </g>
  <g id="epicycle-constellation" fill="none" stroke="#b78a2e" stroke-width="0.22" opacity="0.9">
${circles}
  </g>
  <g id="epicycle-arms" fill="none" stroke="#383f51" stroke-width="0.34" stroke-linecap="round">
${arms}
  </g>
  <g id="pen-tip">
    <circle cx="${formatNumber(penX, digits)}" cy="${formatNumber(penY, digits)}" r="${formatNumber(Math.max(0.8, 0.8 * scale), digits)}" fill="#c43d24"/>
  </g>
</svg>
`;
  }

  function regularStarVertices(pointCount, outerRadius, innerRadius) {
    const vertices = [];
    for (let i = 0; i < pointCount * 2; i += 1) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = -Math.PI / 2 + (Math.PI * i) / pointCount;
      vertices.push({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
    }
    return vertices;
  }

  function centerPoints(points) {
    const box = boundingBox(points);
    return points.map((point) => ({ x: point.x - box.centerX, y: point.y - box.centerY }));
  }

  function ellipseArc(cx, cy, rx, ry, start, end, count, rotation) {
    const points = [];
    const turn = rotation || 0;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    for (let i = 0; i < count; i += 1) {
      const u = start + ((end - start) * i) / (count - 1);
      const ex = rx * Math.cos(u);
      const ey = ry * Math.sin(u);
      points.push({
        x: cx + ex * c - ey * s,
        y: cy + ex * s + ey * c
      });
    }
    return points;
  }

  function cubicBezier(p0, p1, p2, p3, count) {
    const points = [];
    for (let i = 0; i < count; i += 1) {
      const u = i / (count - 1);
      const v = 1 - u;
      points.push({
        x: v * v * v * p0.x + 3 * v * v * u * p1.x + 3 * v * u * u * p2.x + u * u * u * p3.x,
        y: v * v * v * p0.y + 3 * v * v * u * p1.y + 3 * v * u * u * p2.y + u * u * u * p3.y
      });
    }
    return points;
  }

  function joinPolyline(parts) {
    const result = [];
    for (const part of parts) {
      for (const point of part) {
        if (!result.length || distance(result[result.length - 1], point) > EPSILON) result.push(point);
      }
    }
    return result;
  }

  function musicNoteContour() {
    const headBottom = cubicBezier(
      { x: 3, y: -56 },
      { x: -8, y: -76 },
      { x: -30, y: -88 },
      { x: -51, y: -76 },
      24
    );
    const headLeftTop = cubicBezier(
      { x: -51, y: -76 },
      { x: -76, y: -62 },
      { x: -78, y: -37 },
      { x: -55, y: -29 },
      26
    );
    const headTopJoin = cubicBezier(
      { x: -55, y: -29 },
      { x: -38, y: -22 },
      { x: -18, y: -29 },
      { x: -6, y: -43 },
      22
    );
    const stemLeft = cubicBezier(
      { x: -6, y: -43 },
      { x: -4, y: 5 },
      { x: -1, y: 45 },
      { x: 1, y: 78 },
      32
    );
    const flagOuter = cubicBezier(
      { x: 10, y: 78 },
      { x: 43, y: 78 },
      { x: 68, y: 60 },
      { x: 72, y: 30 },
      30
    );
    const flagInnerA = cubicBezier(
      { x: 72, y: 30 },
      { x: 55, y: 32 },
      { x: 41, y: 38 },
      { x: 30, y: 49 },
      20
    );
    const flagInnerB = cubicBezier(
      { x: 30, y: 49 },
      { x: 24, y: 55 },
      { x: 18, y: 58 },
      { x: 12, y: 58 },
      12
    );
    const stemRight = cubicBezier(
      { x: 12, y: 58 },
      { x: 11, y: 20 },
      { x: 7, y: -20 },
      { x: 3, y: -56 },
      34
    );
    return centerPoints(joinPolyline([
      headBottom,
      headLeftTop,
      headTopJoin,
      stemLeft,
      [{ x: 10, y: 78 }],
      flagOuter,
      flagInnerA,
      flagInnerB,
      stemRight
    ]));
  }

  function origamiCraneContour() {
    return [
      { x: -104, y: 20 },
      { x: -52, y: -8 },
      { x: -13, y: -1 },
      { x: 13, y: -37 },
      { x: 30, y: -91 },
      { x: 41, y: -37 },
      { x: 83, y: -58 },
      { x: 57, y: -11 },
      { x: 104, y: 20 },
      { x: 45, y: 18 },
      { x: 22, y: 63 },
      { x: 3, y: 29 },
      { x: -24, y: 76 },
      { x: -31, y: 28 },
      { x: -67, y: 42 }
    ];
  }

  function hilbertRotate(n, x, y, rx, ry) {
    if (ry === 0) {
      if (rx === 1) {
        x = n - 1 - x;
        y = n - 1 - y;
      }
      const swap = x;
      x = y;
      y = swap;
    }
    return { x, y };
  }

  function hilbertD2XY(n, d) {
    let x = 0;
    let y = 0;
    for (let s = 1; s < n; s *= 2) {
      const rx = 1 & Math.floor(d / 2);
      const ry = 1 & Math.floor(d ^ rx);
      const rotated = hilbertRotate(s, x, y, rx, ry);
      x = rotated.x + s * rx;
      y = rotated.y + s * ry;
      d = Math.floor(d / 4);
    }
    return { x, y };
  }

  function hilbertMeanderContour(order) {
    const level = order || 3;
    const n = Math.pow(2, level);
    const spacing = 180 / (n - 1);
    const points = [];
    for (let d = 0; d < n * n; d += 1) {
      const cell = hilbertD2XY(n, d);
      points.push({
        x: (cell.x - (n - 1) / 2) * spacing,
        y: (cell.y - (n - 1) / 2) * spacing
      });
    }
    return points;
  }

  function mapleLeafContour() {
    return [
      { x: 0, y: -104 },
      { x: 12, y: -70 },
      { x: 34, y: -82 },
      { x: 29, y: -51 },
      { x: 58, y: -64 },
      { x: 49, y: -31 },
      { x: 84, y: -30 },
      { x: 61, y: -8 },
      { x: 91, y: 13 },
      { x: 54, y: 19 },
      { x: 65, y: 51 },
      { x: 32, y: 37 },
      { x: 22, y: 73 },
      { x: 9, y: 43 },
      { x: 4, y: 96 },
      { x: -4, y: 96 },
      { x: -9, y: 43 },
      { x: -22, y: 73 },
      { x: -32, y: 37 },
      { x: -65, y: 51 },
      { x: -54, y: 19 },
      { x: -91, y: 13 },
      { x: -61, y: -8 },
      { x: -84, y: -30 },
      { x: -49, y: -31 },
      { x: -58, y: -64 },
      { x: -29, y: -51 },
      { x: -34, y: -82 },
      { x: -12, y: -70 }
    ];
  }

  function heartContour(count) {
    const points = [];
    const n = count || 96;
    for (let i = 0; i < n; i += 1) {
      const u = (TAU * i) / n;
      points.push({
        x: 4.7 * 16 * Math.pow(Math.sin(u), 3),
        y: 4.7 * (13 * Math.cos(u) - 5 * Math.cos(2 * u) - 2 * Math.cos(3 * u) - Math.cos(4 * u))
      });
    }
    return centerPoints(points);
  }

  const PRESET_DEFINITIONS = [
    {
      id: 'classic-star',
      title: 'Classic 5-Pointed Geometric Star',
      description: 'A crisp concave star polygon with alternating outer and inner vertices.',
      points: regularStarVertices(5, 100, 42)
    },
    {
      id: 'music-note',
      title: 'Music Note Silhouette',
      description: 'A continuous music-note outer contour with a tilted head, stem, and curved flag.',
      points: musicNoteContour()
    },
    {
      id: 'origami-crane',
      title: 'Origami Crane Contour',
      description: 'Angular folded-paper wings, beak, neck, and tail in one closed silhouette.',
      points: origamiCraneContour()
    },
    {
      id: 'hilbert-meander',
      title: 'Hilbert-Style Meander Motif',
      description: 'A third-order rectilinear space-filling meander closed along its base.',
      points: hilbertMeanderContour(3)
    },
    {
      id: 'maple-leaf',
      title: 'Botanical Maple Leaf',
      description: 'A pointed botanical leaf with deep lobes, serration-inspired corners, and stem.',
      points: mapleLeafContour()
    },
    {
      id: 'square-gibbs',
      title: 'Minimalist Square Gibbs Showcase',
      description: 'A sharp-cornered square that makes harmonic overshoot and truncation visible.',
      points: [
        { x: -82, y: -82 },
        { x: 82, y: -82 },
        { x: 82, y: 82 },
        { x: -82, y: 82 }
      ]
    },
    {
      id: 'heart-curve',
      title: 'Parametric Heart Curve',
      description: 'A smooth mathematical heart used as a gentle low-frequency comparison contour.',
      points: heartContour(96)
    }
  ];

  const PRESETS = Object.freeze(PRESET_DEFINITIONS.map((preset) => Object.freeze({
    id: preset.id,
    title: preset.title,
    description: preset.description,
    points: Object.freeze(preset.points.map((point) => Object.freeze({ x: point.x, y: point.y })))
  })));

  function listPresets() {
    return PRESETS.map((preset) => Object.freeze({
      id: preset.id,
      title: preset.title,
      description: preset.description,
      pointCount: preset.points.length
    }));
  }

  function getPreset(id) {
    const key = String(id || '');
    const preset = PRESETS.find((entry) => entry.id === key);
    if (!preset) fail(`unknown preset "${key}"`);
    return Object.freeze({
      id: preset.id,
      title: preset.title,
      description: preset.description,
      points: Object.freeze(preset.points.map((point) => Object.freeze({ x: point.x, y: point.y })))
    });
  }

  function validateWorkspaceInput(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('workspace input must be an object');
    const keys = Object.keys(input).sort();
    const type = input.type;
    if (type === 'preset') {
      if (keys.length !== 2 || !keys.includes('type') || !keys.includes('presetId')) fail('preset workspace input has an invalid schema');
      if (typeof input.presetId !== 'string' || !input.presetId) fail('workspace presetId must be a nonempty string');
      getPreset(input.presetId);
      return { type: 'preset', presetId: input.presetId };
    }
    if (type === 'freehand') {
      if (keys.length !== 2 || !keys.includes('type') || !keys.includes('points')) fail('freehand workspace input has an invalid schema');
      const points = normalizeClosedContour(input.points, 'workspace freehand points');
      return { type: 'freehand', points };
    }
    fail('workspace input type must be preset or freehand');
  }

  function normalizeWorkspaceState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) fail('workspace state must be an object');
    const expected = ['schema', 'version', 'input', 'sampleCount', 'K', 'phase', 'speed', 'showCircles', 'showArms', 'showOriginal', 'theme'].sort();
    const actual = Object.keys(state).sort();
    if (actual.length !== expected.length || !expected.every((key, index) => key === actual[index])) {
      fail('workspace state has an invalid top-level schema');
    }
    if (state.schema !== WORKSPACE_SCHEMA) fail('workspace schema marker mismatch');
    if (state.version !== WORKSPACE_VERSION) fail('workspace version must be 1');
    const input = validateWorkspaceInput(state.input);
    const sampleCount = requireSampleCount(state.sampleCount, 'workspace sampleCount');
    const K = requireK(state.K, sampleCount);
    const phase = requirePhase(state.phase, 'workspace phase');
    const speed = requirePositive(state.speed, 'workspace speed');
    if (speed > 8) fail('workspace speed must not exceed 8 cycles per second');
    const showCircles = requireBoolean(state.showCircles, 'workspace showCircles');
    const showArms = requireBoolean(state.showArms, 'workspace showArms');
    const showOriginal = requireBoolean(state.showOriginal, 'workspace showOriginal');
    if (state.theme !== 'dark' && state.theme !== 'light') fail('workspace theme must be dark or light');
    return {
      schema: WORKSPACE_SCHEMA,
      version: WORKSPACE_VERSION,
      input,
      sampleCount,
      K,
      phase,
      speed,
      showCircles,
      showArms,
      showOriginal,
      theme: state.theme
    };
  }

  function createWorkspace(state) {
    return Object.freeze(normalizeWorkspaceState(state));
  }

  function serializeWorkspace(state) {
    return `${JSON.stringify(normalizeWorkspaceState(state), null, 2)}\n`;
  }

  function parseWorkspace(text) {
    if (typeof text !== 'string') fail('workspace JSON must be a string');
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      fail(`workspace JSON is invalid: ${error.message}`);
    }
    return Object.freeze(normalizeWorkspaceState(parsed));
  }

  function singleFrequencyCircle(radius, frequency, sampleCount, phase) {
    const r = requirePositive(radius, 'circle radius');
    const count = requireSampleCount(sampleCount, 'sample count');
    requireInteger(frequency, 'circle frequency');
    const offset = phase === undefined ? 0 : requireFinite(phase, 'circle phase');
    const points = [];
    for (let n = 0; n < count; n += 1) {
      const angle = offset + (TAU * frequency * n) / count;
      points.push({ x: r * Math.cos(angle), y: r * Math.sin(angle) });
    }
    return Object.freeze(points);
  }

  return Object.freeze({
    ENGINE_VERSION,
    WORKSPACE_SCHEMA,
    WORKSPACE_VERSION,
    TAU,
    EPSILON,
    MIN_SAMPLE_COUNT,
    MAX_SAMPLE_COUNT,
    PRESETS,
    listPresets,
    getPreset,
    normalizeClosedContour,
    resampleClosedCurve,
    signedFrequencyRange,
    signedFrequencyForIndex,
    computeDFT,
    inverseDFT,
    sortCoefficients,
    analyzeCurve,
    verifyParseval,
    reconstruct,
    reconstructPoints,
    epicycleSnapshot,
    cumulativeEnergy,
    computePathMetrics,
    boundingBox,
    exportSVG,
    exportHarmonicsCSV,
    csvSafeCell,
    csvRows,
    exportMarkdownBrief,
    createWorkspace,
    serializeWorkspace,
    parseWorkspace,
    singleFrequencyCircle,
    _private: Object.freeze({
      formatNumber,
      escapeXML,
      centerPoints,
      hilbertMeanderContour,
      musicNoteContour
    })
  });
});
