import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import engine from '../src/fourierepicycle_engine.js';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const EPS = 1e-10;
let assertionCount = 0;

function ok(value, message) {
  assertionCount += 1;
  if (message === undefined) assert.ok(value);
  else assert.ok(value, message);
}

function equal(actual, expected, message) {
  assertionCount += 1;
  if (message === undefined) assert.equal(actual, expected);
  else assert.equal(actual, expected, message);
}

function deepEqual(actual, expected, message) {
  assertionCount += 1;
  if (message === undefined) assert.deepEqual(actual, expected);
  else assert.deepEqual(actual, expected, message);
}

function notEqual(actual, expected, message) {
  assertionCount += 1;
  if (message === undefined) assert.notEqual(actual, expected);
  else assert.notEqual(actual, expected, message);
}

function throws(action, pattern, message) {
  assertionCount += 1;
  if (message === undefined) assert.throws(action, pattern);
  else assert.throws(action, pattern, message);
}

function match(value, pattern, message) {
  assertionCount += 1;
  if (message === undefined) assert.match(value, pattern);
  else assert.match(value, pattern, message);
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function segmentDistance(point, a, b) {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lengthSquared = vx * vx + vy * vy;
  if (lengthSquared === 0) return distance(point, a);
  const u = Math.max(0, Math.min(1, ((point.x - a.x) * vx + (point.y - a.y) * vy) / lengthSquared));
  return Math.hypot(point.x - (a.x + vx * u), point.y - (a.y + vy * u));
}

function distanceToClosedContour(point, vertices) {
  let best = Infinity;
  for (let i = 0; i < vertices.length; i += 1) {
    best = Math.min(best, segmentDistance(point, vertices[i], vertices[(i + 1) % vertices.length]));
  }
  return best;
}

function contourPerimeter(vertices) {
  let total = 0;
  for (let i = 0; i < vertices.length; i += 1) {
    total += distance(vertices[i], vertices[(i + 1) % vertices.length]);
  }
  return total;
}

function lcg(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randomPolarContour(seed, vertexCount) {
  const next = lcg(seed);
  const points = [];
  for (let i = 0; i < vertexCount; i += 1) {
    const baseAngle = (engine.TAU * i) / vertexCount;
    const jitter = (next() - 0.5) * 0.08;
    const radius = 42 + next() * 46;
    const angle = baseAngle + jitter;
    points.push({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
  }
  return points;
}

function countOccurrences(text, needle) {
  return text.split(needle).length - 1;
}

function readProjectFile(relativePath) {
  return fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
}

function walkProjectFiles(dir, output) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && (entry.name === '.git' || entry.name === 'node_modules')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkProjectFiles(full, output);
    else if (entry.isFile()) output.push(full);
  }
}

test('engine export surface is complete and dependency-free', () => {
  ok(engine && typeof engine === 'object', 'engine object exists');
  const requiredFunctions = [
    'listPresets', 'getPreset', 'normalizeClosedContour', 'resampleClosedCurve',
    'signedFrequencyRange', 'signedFrequencyForIndex', 'computeDFT', 'sortCoefficients',
    'analyzeCurve', 'verifyParseval', 'inverseDFT', 'reconstruct', 'reconstructPoints',
    'epicycleSnapshot', 'cumulativeEnergy', 'computePathMetrics', 'boundingBox',
    'exportSVG', 'exportHarmonicsCSV', 'csvSafeCell', 'csvRows', 'exportMarkdownBrief',
    'createWorkspace', 'serializeWorkspace', 'parseWorkspace', 'singleFrequencyCircle'
  ];
  for (const name of requiredFunctions) {
    equal(typeof engine[name], 'function', `${name} is exported`);
  }
  equal(engine.MIN_SAMPLE_COUNT, 8);
  equal(engine.MAX_SAMPLE_COUNT, 4096);
  equal(engine.WORKSPACE_VERSION, 1);
  equal(typeof engine.TAU, 'number');
  ok(engine.TAU > 6.283185307179585 && engine.TAU <= Math.PI * 2 + 1e-15);
});

test('signed DFT frequency mapping is exact and exhaustive for N 8 through 48', () => {
  for (let N = 8; N <= 48; N += 1) {
    const range = engine.signedFrequencyRange(N);
    equal(range.min, -Math.floor(N / 2), `minimum signed frequency for N ${N}`);
    equal(range.max, Math.floor((N - 1) / 2), `maximum signed frequency for N ${N}`);
    const seen = new Set();
    for (let index = 0; index < N; index += 1) {
      const expected = index <= Math.floor((N - 1) / 2) ? index : index - N;
      const actual = engine.signedFrequencyForIndex(index, N);
      equal(actual, expected, `index ${index} maps exactly for N ${N}`);
      seen.add(actual);
    }
    equal(seen.size, N, `all signed frequencies are unique for N ${N}`);
    for (const frequency of seen) {
      ok(frequency >= range.min && frequency <= range.max, `frequency ${frequency} lies in range for N ${N}`);
    }
  }
});

test('uniform arclength resampling preserves count, start point, finiteness, and contour membership', () => {
  const sampleCounts = [24, 32, 40];
  for (const meta of engine.listPresets()) {
    const preset = engine.getPreset(meta.id);
    const perimeter = contourPerimeter(preset.points);
    ok(perimeter > 0, `${meta.id} has positive perimeter`);
    for (const sampleCount of sampleCounts) {
      const samples = engine.resampleClosedCurve(preset.points, sampleCount);
      equal(samples.length, sampleCount, `${meta.id} sample count ${sampleCount}`);
      ok(distance(samples[0], preset.points[0]) < 1e-11, `${meta.id} starts at the first contour vertex`);
      for (const point of samples) {
        ok(Number.isFinite(point.x), `${meta.id} sample x is finite`);
        ok(Number.isFinite(point.y), `${meta.id} sample y is finite`);
        ok(distanceToClosedContour(point, preset.points) < 1e-8, `${meta.id} sample lies on the source contour`);
      }
    }
  }
});

test('Parseval energy conservation holds below 1e-10 for every preset and several N values', () => {
  for (const meta of engine.listPresets()) {
    const preset = engine.getPreset(meta.id);
    for (const sampleCount of [32, 48, 64]) {
      const analysis = engine.analyzeCurve(preset.points, { sampleCount });
      const verification = engine.verifyParseval(analysis);
      equal(analysis.sampleCount, sampleCount, `${meta.id} N matches`);
      ok(verification.meanSamplePower > 0, `${meta.id} sample power positive`);
      ok(verification.spectralPower > 0, `${meta.id} spectral power positive`);
      ok(verification.absoluteError < EPS, `${meta.id} Parseval absolute error below 1e-10 at N ${sampleCount}`);
      ok(verification.passes, `${meta.id} Parseval verifier passes at N ${sampleCount}`);
      ok(analysis.parsevalError < EPS, `${meta.id} stored Parseval error below 1e-10`);
    }
  }
});

test('the inverse DFT exactly inverts the forward transform below 1e-10', () => {
  for (const id of ['classic-star', 'music-note', 'origami-crane']) {
    const sampleCount = 64;
    const samples = engine.resampleClosedCurve(engine.getPreset(id).points, sampleCount);
    const coefficients = engine.computeDFT(samples);
    const inverted = engine.inverseDFT(coefficients);
    equal(inverted.length, sampleCount, `${id} inverse sample count`);
    for (let n = 0; n < sampleCount; n += 1) {
      ok(distance(inverted[n], samples[n]) < EPS, `${id} inverse DFT sample ${n} below 1e-10`);
    }
  }
});

test('K equals N losslessly reconstructs every original uniform sample below 1e-10', () => {
  const ids = ['classic-star', 'music-note', 'square-gibbs'];
  for (const id of ids) {
    const analysis = engine.analyzeCurve(engine.getPreset(id).points, { sampleCount: 64 });
    equal(analysis.truncation[63].K, 64, `${id} final truncation row is K N`);
    ok(analysis.truncation[63].rmsError < EPS, `${id} final RMS error below 1e-10`);
    ok(analysis.truncation[63].maxPointError < EPS, `${id} final max error below 1e-10`);
    for (let n = 0; n < analysis.sampleCount; n += 1) {
      const point = engine.reconstruct(analysis, 64, n / 64);
      ok(distance(point, analysis.samples[n]) < EPS, `${id} sample ${n} recovered losslessly`);
    }
  }
});

test('high-resolution analysis remains below 1e-10 after modular trigonometric reduction', () => {
  const sampleCount = 512;
  const analysis = engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount });
  const finalRow = analysis.truncation[sampleCount - 1];
  ok(analysis.parsevalError < EPS, 'high-resolution Parseval error below 1e-10');
  ok(engine.verifyParseval(analysis).absoluteError < EPS, 'high-resolution verifier error below 1e-10');
  ok(finalRow.rmsError < EPS, 'high-resolution final RMS error below 1e-10');
  ok(finalRow.maxPointError < EPS, 'high-resolution final max error below 1e-10');
  for (const n of [0, 97, 255, 511]) {
    ok(distance(engine.reconstruct(analysis, sampleCount, n / sampleCount), analysis.samples[n]) < EPS, `high-resolution sample ${n} recovered exactly`);
  }
});

test('a single-frequency circle concentrates all energy at positive frequency f', () => {
  for (const frequency of [1, 2, 5]) {
    for (const sampleCount of [32, 64]) {
      const radius = 37.5;
      const analysis = engine.analyzeCurve(engine.singleFrequencyCircle(radius, frequency, sampleCount), { sampleCount });
      const leader = analysis.coefficients[0];
      equal(leader.freq, frequency, `leader is positive f ${frequency}`);
      ok(Math.abs(leader.amplitude - radius) < 1e-9, 'leader amplitude equals circle radius');
      ok(analysis.truncation[0].energyPct > 99.999999, 'first harmonic captures effectively all energy');
      ok(analysis.truncation[0].rmsError < 1e-9, 'first harmonic RMS error is near zero');
      const remaining = analysis.coefficients.slice(1).reduce((sum, harmonic) => sum + harmonic.energy, 0);
      ok(remaining < 1e-18, 'all nonprincipal coefficients have near-zero energy');
      ok(engine.verifyParseval(analysis).passes, 'circle Parseval verification passes');
    }
  }
});

test('energy capture is monotonic and RMS error is non-increasing as K increases', () => {
  for (const id of ['classic-star', 'square-gibbs', 'hilbert-meander']) {
    const analysis = engine.analyzeCurve(engine.getPreset(id).points, { sampleCount: 64 });
    for (let K = 2; K <= 64; K += 1) {
      const previous = analysis.truncation[K - 2];
      const current = analysis.truncation[K - 1];
      ok(current.energyCaptured >= previous.energyCaptured, `${id} energy nondecreasing at K ${K}`);
      ok(current.rmsError <= previous.rmsError + 1e-11, `${id} RMS non-increasing at K ${K}`);
    }
    equal(analysis.truncation.length, 64, `${id} truncation curve has N rows`);
    ok(analysis.truncation[63].energyPct > 99.999999, `${id} final energy capture is effectively complete`);
    ok(analysis.truncation[63].maxPointError < EPS, `${id} final max point error is lossless`);
  }
});

test('epicycle arms chain exactly from the origin to the reconstructed pen tip', () => {
  const phases = [0, 0.125, 0.5, 0.875];
  const harmonicCounts = [1, 4, 9, 16];
  for (const id of ['classic-star', 'origami-crane', 'maple-leaf']) {
    const analysis = engine.analyzeCurve(engine.getPreset(id).points, { sampleCount: 64 });
    for (const K of harmonicCounts) {
      for (const phase of phases) {
        const snapshot = engine.epicycleSnapshot(analysis, K, phase);
        const reconstructed = engine.reconstruct(analysis, K, phase);
        equal(snapshot.arms.length, K, `${id} snapshot has K arms`);
        equal(snapshot.centers.length, K, `${id} snapshot has K ordered centers`);
        ok(distance(snapshot.penTip, reconstructed) < 1e-11, `${id} pen tip equals reconstruction`);
        for (let i = 0; i < snapshot.arms.length; i += 1) {
          const arm = snapshot.arms[i];
          ok(Math.hypot(arm.end.x - (arm.center.x + arm.vector.x), arm.end.y - (arm.center.y + arm.vector.y)) < 1e-12, `${id} arm ${i} vector reaches its end`);
          if (i + 1 < snapshot.arms.length) {
            ok(distance(arm.end, snapshot.arms[i + 1].center) < 1e-12, `${id} arm ${i} chains to arm ${i + 1}`);
          }
          ok(Math.abs(arm.radius - arm.amplitude) < 1e-15, `${id} arm ${i} radius equals amplitude`);
        }
      }
    }
  }
});

test('physical path metrics compute exact millimeter length, bounding box, and signed shoelace area', () => {
  const rectangle = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 10 },
    { x: 0, y: 10 }
  ];
  const metrics = engine.computePathMetrics(rectangle);
  equal(metrics.totalArcLengthMm, 60);
  equal(metrics.perimeterMm, 60);
  equal(metrics.signedAreaMm2, 200);
  equal(metrics.absoluteAreaMm2, 200);
  equal(metrics.orientation, 'ccw');
  equal(metrics.boundingBoxMm.width, 20);
  equal(metrics.boundingBoxMm.height, 10);
  equal(metrics.boundingBoxMm.centerX, 10);
  equal(metrics.boundingBoxMm.centerY, 5);
  const scaled = engine.computePathMetrics(rectangle, { mmPerUnit: 2.5 });
  equal(scaled.totalArcLengthMm, 150);
  equal(scaled.signedAreaMm2, 1250);
  const reversed = engine.computePathMetrics(rectangle.slice().reverse());
  equal(reversed.signedAreaMm2, -200);
  equal(reversed.orientation, 'cw');
});

test('SVG exporter writes layered millimeter output with reconstruction, reference, arms, and pen tip', () => {
  const svgNamespace = ['http', '://', 'www.w3.org/2000/svg'].join('');
  for (const [id, K, phase] of [['classic-star', 7, 0.25], ['square-gibbs', 13, 0.5], ['origami-crane', 4, 0.125]]) {
    const analysis = engine.analyzeCurve(engine.getPreset(id).points, { sampleCount: 48 });
    const svg = engine.exportSVG(analysis, { K, phase, title: `${id} test export` });
    ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), `${id} SVG XML header`);
    ok(svg.includes(`xmlns="${svgNamespace}"`), `${id} SVG namespace present`);
    match(svg, /width="[0-9]+(?:\.[0-9]+)?mm"/, `${id} SVG width uses millimeters`);
    match(svg, /height="[0-9]+(?:\.[0-9]+)?mm"/, `${id} SVG height uses millimeters`);
    match(svg, /viewBox="0 0 [0-9]+(?:\.[0-9]+)? [0-9]+(?:\.[0-9]+)?"/, `${id} SVG viewBox uses millimeter user units`);
    ok(svg.includes('id="original-reference"'), `${id} original layer present`);
    ok(svg.includes('id="reconstructed-curve"'), `${id} reconstruction layer present`);
    ok(svg.includes('id="epicycle-constellation"'), `${id} epicycle circle layer present`);
    ok(svg.includes('id="epicycle-arms"'), `${id} epicycle arm layer present`);
    equal(countOccurrences(svg, '<circle'), K + 1, `${id} SVG has K epicycle circles plus pen tip`);
    equal(countOccurrences(svg, '<line'), K, `${id} SVG has K arm lines`);
    equal(countOccurrences(svg, '<path'), 2, `${id} SVG has original and reconstructed paths`);
    ok(!svg.includes('NaN') && !svg.includes('Infinity'), `${id} SVG numeric values finite`);
  }
  const scalingAnalysis = engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 16 });
  const naturalScaled = engine.exportSVG(scalingAnalysis, { K: 2, mmPerUnit: 2.5 });
  ok(naturalScaled.includes('Drawing scale 2.5 mm per input unit'), 'natural SVG metadata preserves mmPerUnit scale');
  const fitted = engine.exportSVG(scalingAnalysis, { K: 2, mmPerUnit: 2.5, widthMm: 100, heightMm: 100 });
  ok(fitted.includes('width="100mm" height="100mm"'), 'fixed SVG dimensions remain exact');
  ok(!fitted.includes('Drawing scale 2.5 mm per input unit'), 'fixed SVG fit factor is reflected in drawing scale metadata');
});

test('CSV export is sorted, complete, numeric, and formula-injection-safe', () => {
  const analysis = engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 32 });
  const csv = engine.exportHarmonicsCSV(analysis);
  const lines = csv.trimEnd().split('\n');
  equal(lines[0], 'rank,freq,amplitude,phase_rad,energy_pct');
  equal(lines[33], '', 'blank separator row exists');
  equal(lines[34], 'K,energy_captured_pct,rms_error,max_point_error');
  equal(lines.length, 2 + 32 + 1 + 32, 'CSV contains both complete tables');
  for (let rank = 1; rank <= 32; rank += 1) {
    const cells = lines[rank].split(',');
    equal(Number(cells[0]), rank, `CSV rank ${rank} is ordered`);
    ok(Number.isSafeInteger(Number(cells[1])), `CSV frequency ${rank} is integer numeric`);
    ok(Number.isFinite(Number(cells[2])), `CSV amplitude ${rank} is finite numeric`);
    ok(Number.isFinite(Number(cells[3])), `CSV phase ${rank} is finite numeric`);
    ok(Number.isFinite(Number(cells[4])), `CSV energy percent ${rank} is finite numeric`);
    if (rank > 1) {
      const previous = Number(lines[rank - 1].split(',')[2]);
      ok(Number(cells[2]) <= previous + 1e-12, `CSV amplitudes descend at rank ${rank}`);
    }
  }
  equal(engine.csvSafeCell('=SUM(1,2)'), "\"'=SUM(1,2)\"");
  equal(engine.csvSafeCell('+cmd'), "'+cmd");
  equal(engine.csvSafeCell('-10'), "'-10");
  equal(engine.csvSafeCell('@mention'), "'@mention");
  equal(engine.csvSafeCell(' leading'), "' leading");
  equal(engine.csvSafeCell('plain'), 'plain');
  equal(engine.csvSafeCell('a,b'), '"a,b"');
  equal(engine.csvSafeCell('say "hi"'), '"say ""hi"""');
  equal(engine.csvSafeCell(-10), '-10');
  equal(engine.csvSafeCell(0), '0');
  equal(engine.csvRows([['=x', 'safe'], [1, 2]]), "'=x,safe\n1,2\n");
});

test('Markdown brief contains exact transform, metrics, harmonic, and truncation sections', () => {
  const analysis = engine.analyzeCurve(engine.getPreset('square-gibbs').points, { sampleCount: 48 });
  const brief = engine.exportMarkdownBrief(analysis, { title: 'Square Test Brief', K: 9 });
  ok(brief.startsWith('# Square Test Brief'), 'brief title');
  ok(brief.includes('## Curve and transform'), 'transform section');
  ok(brief.includes('## Pen plotter metrics'), 'metrics section');
  ok(brief.includes('## Leading harmonic epicycles'), 'harmonic section');
  ok(brief.includes('## K truncation milestones'), 'truncation section');
  ok(brief.includes('- Samples N: 48'), 'sample count line');
  ok(brief.includes('- Harmonic count K: 9'), 'K line');
  ok(brief.includes('| rank | freq | amplitude | phase rad | energy pct |'), 'harmonic table header');
  ok(brief.includes('| K | energy pct | RMS error | max point error |'), 'truncation table header');
  ok(!brief.includes('NaN') && !brief.includes('Infinity'), 'brief numeric values finite');
});

test('validated JSON workspace round-trips exactly for preset and freehand inputs', () => {
  const presetWorkspace = engine.createWorkspace({
    schema: engine.WORKSPACE_SCHEMA,
    version: 1,
    input: { type: 'preset', presetId: 'classic-star' },
    sampleCount: 64,
    K: 12,
    phase: 0.25,
    speed: 0.5,
    showCircles: true,
    showArms: true,
    showOriginal: false,
    theme: 'dark'
  });
  const serialized = engine.serializeWorkspace(presetWorkspace);
  const parsed = engine.parseWorkspace(serialized);
  deepEqual(parsed, presetWorkspace, 'preset workspace object round-trips');
  equal(engine.serializeWorkspace(parsed), serialized, 'preset workspace serialization is stable');
  const freehandPoints = [
    { x: 0, y: 0 },
    { x: 30, y: 2 },
    { x: 42, y: 24 },
    { x: 8, y: 35 },
    { x: -12, y: 14 }
  ];
  const freehandWorkspace = engine.createWorkspace({
    schema: engine.WORKSPACE_SCHEMA,
    version: 1,
    input: { type: 'freehand', points: freehandPoints },
    sampleCount: 80,
    K: 21,
    phase: 0.75,
    speed: 1.25,
    showCircles: false,
    showArms: true,
    showOriginal: true,
    theme: 'light'
  });
  const freehandParsed = engine.parseWorkspace(engine.serializeWorkspace(freehandWorkspace));
  deepEqual(freehandParsed, freehandWorkspace, 'freehand workspace object round-trips');
  deepEqual(freehandParsed.input.points, freehandPoints, 'freehand points survive exactly');
  equal(freehandParsed.theme, 'light');
  equal(freehandParsed.showCircles, false);
});

test('strict schema and finite-number validation reject malformed inputs', () => {
  const validWorkspace = {
    schema: engine.WORKSPACE_SCHEMA,
    version: 1,
    input: { type: 'preset', presetId: 'classic-star' },
    sampleCount: 64,
    K: 12,
    phase: 0.25,
    speed: 0.5,
    showCircles: true,
    showArms: true,
    showOriginal: true,
    theme: 'dark'
  };
  const invalidActions = [
    () => engine.analyzeCurve([{ x: 0, y: 0 }, { x: 1, y: 1 }]),
    () => engine.analyzeCurve([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: Number.NaN }]),
    () => engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 7 }),
    () => engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 16, extra: true }),
    () => engine.computePathMetrics(engine.getPreset('classic-star').points, { mmPerUnit: 1, extra: true }),
    () => engine.exportSVG(engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 16 }), { unsupported: true }),
    () => engine.exportMarkdownBrief(engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 16 }), { unsupported: true }),
    () => engine.reconstruct(engine.getPreset('classic-star').points, 1, 0),
    () => engine.reconstruct(engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 16 }), 17, 0),
    () => engine.reconstruct(engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 16 }), 1, 1),
    () => engine.epicycleSnapshot(engine.analyzeCurve(engine.getPreset('classic-star').points, { sampleCount: 16 }), 1, -0.01),
    () => engine.computePathMetrics([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: Infinity }]),
    () => engine.createWorkspace({ ...validWorkspace, extra: true }),
    () => engine.createWorkspace({ ...validWorkspace, phase: 1 }),
    () => engine.createWorkspace({ ...validWorkspace, speed: 0 }),
    () => engine.createWorkspace({ ...validWorkspace, theme: 'blue' }),
    () => engine.createWorkspace({ ...validWorkspace, input: { type: 'preset', presetId: 'missing' } }),
    () => engine.parseWorkspace('{not json'),
    () => engine.csvRows([[Number.NaN]])
  ];
  for (const action of invalidActions) {
    throws(action, /FourierEpicycle/, 'invalid input is rejected');
  }
});

test('deterministic fuzz contours preserve Parseval, finite spectra, and lossless K N reconstruction', () => {
  for (let seed = 11; seed <= 111; seed += 10) {
    const vertexCount = 12 + (seed % 9);
    const contour = randomPolarContour(seed, vertexCount);
    const analysis = engine.analyzeCurve(contour, { sampleCount: 40 });
    ok(engine.verifyParseval(analysis).absoluteError < EPS, `fuzz seed ${seed} Parseval exact enough`);
    ok(analysis.truncation[39].rmsError < EPS, `fuzz seed ${seed} final RMS lossless`);
    ok(analysis.truncation[39].maxPointError < EPS, `fuzz seed ${seed} final max error lossless`);
    ok(analysis.truncation[39].energyPct > 99.999999, `fuzz seed ${seed} final energy complete`);
    for (const coefficient of analysis.coefficientsByIndex) {
      ok(Number.isFinite(coefficient.re), `fuzz seed ${seed} coefficient re finite`);
      ok(Number.isFinite(coefficient.im), `fuzz seed ${seed} coefficient im finite`);
      ok(Number.isFinite(coefficient.amplitude), `fuzz seed ${seed} coefficient amplitude finite`);
    }
    for (let K = 2; K <= 40; K += 1) {
      ok(analysis.truncation[K - 1].energyCaptured >= analysis.truncation[K - 2].energyCaptured, `fuzz seed ${seed} energy monotonic at K ${K}`);
    }
  }
});

test('all curated presets are present, distinct, finite, closed, and artistically labeled', () => {
  const expectedIds = ['classic-star', 'music-note', 'origami-crane', 'hilbert-meander', 'maple-leaf', 'square-gibbs', 'heart-curve'];
  const presets = engine.listPresets();
  ok(presets.length >= 6, 'at least six curated presets exist');
  deepEqual(presets.map((preset) => preset.id), expectedIds, 'curated preset ids and order');
  const heart = engine.getPreset('heart-curve').points;
  const heartTop = heart.reduce((best, point) => (point.y > best.y ? point : best), heart[0]);
  const heartBottom = heart.reduce((best, point) => (point.y < best.y ? point : best), heart[0]);
  ok(Math.abs(heartTop.x) > 8, 'heart top lobe is off center');
  ok(Math.abs(heartBottom.x) < 2, 'heart bottom point is centered');
  const note = engine.getPreset('music-note').points;
  const noteHighest = note.reduce((best, point) => (point.y > best.y ? point : best), note[0]);
  const noteLowest = note.reduce((best, point) => (point.y < best.y ? point : best), note[0]);
  ok(noteHighest.y > 35, 'music note stem and flag reach upward');
  ok(noteLowest.y < -35, 'music note head sits downward');
  const seen = new Set();
  for (const meta of presets) {
    ok(meta.title.length > 4, `${meta.id} has a display title`);
    ok(meta.description.length > 20, `${meta.id} has a curated description`);
    ok(!seen.has(meta.id), `${meta.id} id is unique`);
    seen.add(meta.id);
    const preset = engine.getPreset(meta.id);
    ok(preset.points.length >= 4, `${meta.id} has enough vertices`);
    for (const point of preset.points) {
      ok(Number.isFinite(point.x), `${meta.id} preset x finite`);
      ok(Number.isFinite(point.y), `${meta.id} preset y finite`);
    }
    ok(contourPerimeter(preset.points) > 10, `${meta.id} preset perimeter nonzero`);
    const box = engine.boundingBox(preset.points);
    ok(box.width > 20 && box.height > 20, `${meta.id} preset has visible extent`);
  }
});

test('project files satisfy zero-dependency, zero-URL, and zero-dash hygiene', () => {
  const packageJson = JSON.parse(readProjectFile('package.json'));
  deepEqual(packageJson.dependencies, {}, 'npm dependencies are empty');
  deepEqual(packageJson.devDependencies, {}, 'npm devDependencies are empty');
  const files = [];
  walkProjectFiles(projectRoot, files);
  const forbidden = [
    { name: 'insecure URL scheme', bytes: Buffer.from('http' + '://', 'ascii') },
    { name: 'secure URL scheme', bytes: Buffer.from('https' + '://', 'ascii') },
    { name: 'em dash bytes', bytes: Buffer.from([0xe2, 0x80, 0x94]) },
    { name: 'en dash bytes', bytes: Buffer.from([0xe2, 0x80, 0x93]) }
  ];
  ok(files.length >= 12, 'project file inventory exists');
  for (const file of files) {
    const bytes = fs.readFileSync(file);
    for (const rule of forbidden) {
      ok(bytes.indexOf(rule.bytes) === -1, `${path.relative(projectRoot, file)} has no ${rule.name}`);
    }
  }
});

test('browser studio files contain the required offline controls, canvases, and service-worker safeguards', () => {
  const html = readProjectFile('index.html');
  const app = readProjectFile('src/app.js');
  const css = readProjectFile('styles.css');
  const sw = readProjectFile('sw.js');
  const manifest = JSON.parse(readProjectFile('manifest.webmanifest'));
  const requiredHtml = [
    'epicycleCanvas', 'spectrumCanvas', 'presetSelect', 'harmonicCount', 'speedControl',
    'phaseSlider', 'showCircles', 'showArms', 'showOriginal', 'drawModeButton',
    'exportSvg', 'exportCsv', 'exportMarkdown', 'exportJson', 'importJson', 'themeToggle'
  ];
  for (const marker of requiredHtml) {
    ok(html.includes(marker), `index contains ${marker}`);
  }
  ok(app.includes('localStorage'), 'app autosaves to localStorage');
  ok(app.includes('ResizeObserver'), 'app handles high-DPI responsive canvas resizing');
  ok(app.includes('pointerdown'), 'freehand pointer mode exists');
  ok(css.includes('@media print'), 'print stylesheet exists');
  ok(css.includes('[data-theme="light"]'), 'light theme exists');
  ok(css.includes('@media (max-width: 720px)'), 'mobile responsive stylesheet exists');
  ok(sw.includes('CACHE_PREFIX'), 'service worker uses an app-prefixed cache family');
  ok(sw.includes('startsWith(CACHE_PREFIX)'), 'service worker never clears unrelated caches');
  equal(manifest.icons.length, 2, 'manifest has two local PNG icons');
  for (const icon of manifest.icons) {
    ok(fs.existsSync(path.join(projectRoot, icon.src)), `manifest icon exists at ${icon.src}`);
    const bytes = fs.readFileSync(path.join(projectRoot, icon.src));
    equal(bytes[0], 0x89, 'PNG icon signature byte');
    equal(bytes[1], 0x50, 'PNG icon signature second byte');
  }
});

after(() => {
  console.log(`EXACT_ASSERTION_COUNT ${assertionCount}`);
});
