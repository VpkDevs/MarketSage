#!/usr/bin/env node
/**
 * Generates the extension icons (public/icons/icon{16,48,128}.png).
 *
 * The manifest references these files but none were ever committed, which
 * by itself makes the extension unloadable. The design is deliberately
 * simple and drawn programmatically (no binary assets to license or lose):
 * a sage-green rounded square with a white magnifier — Scout's lens.
 *
 * PNG encoding is done by hand (zlib deflate + CRC32) so the script has
 * no dependencies. Run: node scripts/generate-icons.js
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// --- CRC32 ---------------------------------------------------------------
const crcTable = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(size, pixels) {
  // pixels: Uint8Array of RGBA, row-major
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    Buffer.from(pixels.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// --- Drawing ---------------------------------------------------------------
const FOREST = [20, 54, 40, 255];     // deep forest emerald (#143628)
const SAGE = [45, 106, 79, 255];      // rich sage green (#2d6a4f)
const GOLD = [217, 179, 92, 255];     // warm brass accent spark
const WHITE = [247, 245, 240, 255];   // warm ivory (#f7f5f0)
const CLEAR = [0, 0, 0, 0];

function blendOver(dst, src, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(dst[0] * (1 - a) + src[0] * a),
    Math.round(dst[1] * (1 - a) + src[1] * a),
    Math.round(dst[2] * (1 - a) + src[2] * a),
    255
  ];
}

function drawIcon(size) {
  const px = new Uint8Array(size * size * 4);
  const set = (x, y, [r, g, b, a]) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
  };

  const radius = size * 0.24;
  const cx = size * 0.43, cy = size * 0.43;
  const lensR = size * 0.255;
  const ringW = Math.max(1.6, size * 0.075);
  const hx = cx + lensR * 0.707, hy = cy + lensR * 0.707;
  const handleLen = size * 0.27;
  const handleW = ringW * 1.05;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Anti-aliased rounded-square badge
      const dx = Math.max(Math.abs(x + 0.5 - size / 2) - (size / 2 - radius), 0);
      const dy = Math.max(Math.abs(y + 0.5 - size / 2) - (size / 2 - radius), 0);
      const cornerDist = Math.hypot(dx, dy);
      if (cornerDist > radius + 0.7) { set(x, y, CLEAR); continue; }
      const edgeAlpha = cornerDist > radius - 0.7
        ? Math.max(0, Math.min(1, (radius + 0.7 - cornerDist) / 1.4))
        : 1;

      // Rich diagonal forest-to-sage gradient
      const t = (x * 0.35 + y * 0.65) / size;
      let color = [
        Math.round(FOREST[0] + (SAGE[0] - FOREST[0]) * t),
        Math.round(FOREST[1] + (SAGE[1] - FOREST[1]) * t),
        Math.round(FOREST[2] + (SAGE[2] - FOREST[2]) * t),
        255
      ];

      // Subtle inner rim highlight
      if (size >= 48 && cornerDist >= radius - size * 0.045) {
        color = blendOver(color, WHITE, 0.14);
      }

      // Soft tinted glass inside lens (properly alpha-blended — never leaves a hole!)
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dist < lensR - ringW / 2) {
        color = blendOver(color, WHITE, 0.18);
        // Subtle checkmark inside lens on 48px+ icons
        if (size >= 48) {
          const nx = (x + 0.5 - cx) / lensR;
          const ny = (y + 0.5 - cy) / lensR;
          const leg1 = Math.abs((ny - 0.08) - (nx + 0.34) * 1.05);
          const inLeg1 = nx >= -0.4 && nx <= -0.04;
          const leg2 = Math.abs((ny - 0.38) + (nx + 0.04) * 1.15);
          const inLeg2 = nx >= -0.06 && nx <= 0.44;
          const checkW = 0.15;
          if ((inLeg1 && leg1 < checkW) || (inLeg2 && leg2 < checkW)) {
            color = blendOver(color, GOLD, 0.95);
          }
        }
      }

      // Magnifier handle with rounded cap
      const rx = (x + 0.5 - hx);
      const ry = (y + 0.5 - hy);
      const tSeg = (rx + ry) * 0.7071;
      const perp = Math.abs(rx - ry) * 0.7071;
      const clampedT = Math.max(0, Math.min(handleLen, tSeg));
      const handleDist = Math.hypot(tSeg - clampedT, perp);
      if (handleDist <= handleW / 2 + 0.6) {
        const ha = Math.max(0, Math.min(1, (handleW / 2 + 0.6 - handleDist) / 1.2));
        color = blendOver(color, WHITE, ha);
      }

      // Anti-aliased magnifier lens ring
      const ringDist = Math.abs(dist - lensR);
      if (ringDist <= ringW / 2 + 0.6) {
        const ra = Math.max(0, Math.min(1, (ringW / 2 + 0.6 - ringDist) / 1.2));
        color = blendOver(color, WHITE, ra);
      }

      set(x, y, [color[0], color[1], color[2], Math.round(edgeAlpha * 255)]);
    }
  }
  return encodePNG(size, px);
}

const outDir = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const file = path.join(outDir, `icon${size}.png`);
  fs.writeFileSync(file, drawIcon(size));
  console.log(`wrote ${file}`);
}

const mobileIconDir = path.join(__dirname, '..', 'public', 'mobile', 'icons');
fs.mkdirSync(mobileIconDir, { recursive: true });
for (const size of [128, 192, 512]) {
  const file = path.join(mobileIconDir, `icon${size}.png`);
  fs.writeFileSync(file, drawIcon(size));
  console.log(`wrote ${file}`);
}
