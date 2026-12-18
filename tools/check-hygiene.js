/* Byte-level project hygiene scanner. Uses only Node built-in modules. */
(function checkHygiene() {
  'use strict';

  const fs = require('node:fs');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');

  const root = path.dirname(__dirname);
  const skipDirs = new Set(['.git', 'node_modules']);
  const forbidden = [
    { name: 'insecure URL scheme', bytes: Buffer.from('http' + '://', 'ascii') },
    { name: 'secure URL scheme', bytes: Buffer.from('https' + '://', 'ascii') },
    { name: 'em dash bytes', bytes: Buffer.from([0xe2, 0x80, 0x94]) },
    { name: 'en dash bytes', bytes: Buffer.from([0xe2, 0x80, 0x93]) }
  ];

  function walk(dir, out) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && skipDirs.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (entry.isFile()) out.push(path.relative(root, full));
    }
  }

  function filesToScan() {
    try {
      const listed = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      if (listed.length) return listed;
    } catch (error) {
      // A pre-commit working tree has no repository yet. Scan its files instead.
    }
    const out = [];
    walk(root, out);
    return out.sort();
  }

  function containsBytes(haystack, needle) {
    return haystack.indexOf(needle) !== -1;
  }

  const files = filesToScan();
  const violations = [];
  for (const file of files) {
    const bytes = fs.readFileSync(path.join(root, file));
    for (const rule of forbidden) {
      if (containsBytes(bytes, rule.bytes)) {
        violations.push(`${file}: ${rule.name}`);
      }
    }
  }

  if (violations.length) {
    console.error('HYGIENE_FAIL');
    for (const violation of violations) console.error(violation);
    process.exitCode = 1;
    return;
  }
  console.log(`HYGIENE_OK files=${files.length}`);
})();
