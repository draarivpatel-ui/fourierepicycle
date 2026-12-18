/* Generate local PNG icons with only Node built-in modules. */
(function generateIcons() {
  'use strict';

  const fs = require('node:fs');
  const path = require('node:path');
  const zlib = require('node:zlib');

  const root = path.dirname(__dirname);
  const assetsDir = path.join(root, 'assets');

  function crcTable() {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[n] = c >>> 0;
    }
    return table;
  }

  const CRC_TABLE = crcTable();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function uint32(value) {
    const out = Buffer.alloc(4);
    out.writeUInt32BE(value >>> 0, 0);
    return out;
  }

  function chunk(type, data) {
    const typeBuffer = Buffer.from(type, 'ascii');
    const crcInput = Buffer.concat([typeBuffer, data]);
    return Buffer.concat([uint32(data.length), typeBuffer, data, uint32(crc32(crcInput))]);
  }

  function encodePng(width, height, rgba) {
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y += 1) {
      const row = y * (stride + 1);
      raw[row] = 0;
      rgba.copy(raw, row + 1, y * stride, (y + 1) * stride);
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 6;
    header[10] = 0;
    header[11] = 0;
    header[12] = 0;
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
      chunk('IEND', Buffer.alloc(0))
    ]);
  }

  function color(hex) {
    return {
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16),
      a: 255
    };
  }

  function blend(pixels, width, height, x, y, rgba) {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= width || yi >= height) return;
    const offset = (yi * width + xi) * 4;
    const alpha = rgba.a / 255;
    const inverse = 1 - alpha;
    pixels[offset] = Math.round(rgba.r * alpha + pixels[offset] * inverse);
    pixels[offset + 1] = Math.round(rgba.g * alpha + pixels[offset + 1] * inverse);
    pixels[offset + 2] = Math.round(rgba.b * alpha + pixels[offset + 2] * inverse);
    pixels[offset + 3] = 255;
  }

  function fill(pixels, width, height, rgba) {
    for (let offset = 0; offset < pixels.length; offset += 4) {
      pixels[offset] = rgba.r;
      pixels[offset + 1] = rgba.g;
      pixels[offset + 2] = rgba.b;
      pixels[offset + 3] = rgba.a;
    }
  }

  function disk(pixels, width, height, cx, cy, radius, rgba) {
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(width - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(height - 1, Math.ceil(cy + radius));
    const r2 = radius * radius;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) blend(pixels, width, height, x, y, rgba);
      }
    }
  }

  function ring(pixels, width, height, cx, cy, radius, thickness, rgba) {
    const outer = radius + thickness / 2;
    const inner = Math.max(0, radius - thickness / 2);
    const minX = Math.max(0, Math.floor(cx - outer));
    const maxX = Math.min(width - 1, Math.ceil(cx + outer));
    const minY = Math.max(0, Math.floor(cy - outer));
    const maxY = Math.min(height - 1, Math.ceil(cy + outer));
    const outer2 = outer * outer;
    const inner2 = inner * inner;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 <= outer2 && d2 >= inner2) blend(pixels, width, height, x, y, rgba);
      }
    }
  }

  function line(pixels, width, height, x1, y1, x2, y2, thickness, rgba) {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.ceil(length * 2));
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      disk(pixels, width, height, x1 + (x2 - x1) * u, y1 + (y2 - y1) * u, thickness / 2, rgba);
    }
  }

  function drawIcon(size) {
    const pixels = Buffer.alloc(size * size * 4);
    const bg = color('#101419');
    const grid = { ...color('#3a4a55'), a: 72 };
    const amber = color('#dca13f');
    const cyan = color('#57c6d8');
    const ink = color('#e45f45');
    const arm = color('#eef3f4');
    fill(pixels, size, size, bg);

    const spacing = size / 8;
    for (let x = spacing; x < size; x += spacing) {
      line(pixels, size, size, x, 0, x, size, Math.max(1, size / 512), grid);
    }
    for (let y = spacing; y < size; y += spacing) {
      line(pixels, size, size, 0, y, size, y, Math.max(1, size / 512), grid);
    }

    const cx = size / 2;
    const cy = size / 2;
    const largeRadius = size * 0.28;
    const smallRadius = size * 0.15;
    const angle = -0.72;
    const jointX = cx + Math.cos(angle) * largeRadius;
    const jointY = cy + Math.sin(angle) * largeRadius;
    const tipAngle = 2.35;
    const tipX = jointX + Math.cos(tipAngle) * smallRadius;
    const tipY = jointY + Math.sin(tipAngle) * smallRadius;

    ring(pixels, size, size, cx, cy, largeRadius, size * 0.018, amber);
    ring(pixels, size, size, jointX, jointY, smallRadius, size * 0.014, cyan);
    line(pixels, size, size, cx, cy, jointX, jointY, size * 0.016, arm);
    line(pixels, size, size, jointX, jointY, tipX, tipY, size * 0.014, arm);
    disk(pixels, size, size, tipX, tipY, size * 0.036, ink);
    disk(pixels, size, size, cx, cy, size * 0.024, amber);
    return encodePng(size, size, pixels);
  }

  fs.mkdirSync(assetsDir, { recursive: true });
  for (const size of [192, 512]) {
    fs.writeFileSync(path.join(assetsDir, `icon-${size}.png`), drawIcon(size));
  }
})();
