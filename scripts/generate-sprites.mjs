/**
 * Pocket Paws — Handcrafted 2D Pixel-Art Golden Retriever Sprite & Icon Generator
 *
 * Generates transparent 48x48 pixel-art sprite strips for all 11 animation states,
 * accessory overlays, an inspection contact sheet, manifest.json, and Windows
 * app/tray PNG + ICO icons using zero external dependencies (Node built-in zlib).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const FRAME_SIZE = 48;

// Warm, cohesive Golden Retriever pixel-art palette (RGBA)
const PAL = {
  _: [0, 0, 0, 0],                // transparent
  OUT: [64, 42, 28, 255],         // warm espresso outline (softer than pure black)
  OUT_SOFT: [96, 65, 42, 255],    // inner warm line / subtle contour
  FUR_HI: [246, 206, 126, 255],   // sunlit golden highlight
  FUR_MID: [226, 171, 88, 255],   // primary golden retriever coat
  FUR_WARM: [208, 146, 66, 255],  // rich warm golden shading
  FUR_SHAD: [176, 114, 46, 255],  // deep honey shadow (ears, underbelly, back legs)
  FUR_DARK: [145, 89, 34, 255],   // darkest ear fold / paw separation
  CREAM_HI: [252, 238, 204, 255], // fluffy chest ruff & snout highlight
  CREAM: [242, 219, 168, 255],    // warm cream belly & feathering
  NOSE: [52, 34, 26, 255],        // espresso nose
  NOSE_HI: [112, 86, 72, 255],    // moist nose highlight
  EYE: [38, 24, 18, 255],         // expressive dark eye
  EYE_HI: [255, 252, 245, 255],   // crisp white eye catchlight
  TONGUE: [232, 128, 132, 255],   // happy soft pink tongue
  TONGUE_HI: [246, 166, 168, 255],
  BLUSH: [236, 152, 134, 120],    // subtle warm cheek blush
  SHADOW: [48, 36, 28, 52],       // soft ground shadow
  // Props & Accessories
  BALL_R: [204, 88, 72, 255],     // terracotta-red ball
  BALL_HI: [236, 132, 112, 255],
  BALL_SH: [152, 58, 46, 255],
  BALL_ST: [246, 232, 204, 255],  // cream stripe on ball
  TREAT_HI: [228, 188, 132, 255], // dog biscuit
  TREAT_MID: [198, 150, 92, 255],
  TREAT_SH: [154, 108, 58, 255],
  // Collars / Accessories
  SAGE: [135, 155, 131, 255],     // muted sage collar
  SAGE_SH: [98, 116, 94, 255],
  RED: [188, 76, 64, 255],        // cozy bandana red
  RED_HI: [216, 106, 92, 255],
  RED_SH: [138, 48, 40, 255],
  GOLD_TAG: [244, 202, 104, 255], // brass collar tag
  CARAMEL: [196, 147, 88, 255],   // bow tie caramel
  SCARF_A: [122, 146, 164, 255],  // slate blue cozy scarf
  SCARF_B: [236, 224, 200, 255],  // cream stripe
};

// Minimal pixel canvas helper
class PixelCanvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 4);
  }

  set(x, y, col) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    const [r, g, b, a] = col;
    if (a === 0) return;
    const idx = (iy * this.w + ix) * 4;
    if (a === 255 || this.data[idx + 3] === 0) {
      this.data[idx] = r;
      this.data[idx + 1] = g;
      this.data[idx + 2] = b;
      this.data[idx + 3] = a;
    } else {
      const sa = a / 255;
      const da = this.data[idx + 3] / 255;
      const outA = sa + da * (1 - sa);
      this.data[idx] = Math.round((r * sa + this.data[idx] * da * (1 - sa)) / outA);
      this.data[idx + 1] = Math.round((g * sa + this.data[idx + 1] * da * (1 - sa)) / outA);
      this.data[idx + 2] = Math.round((b * sa + this.data[idx + 2] * da * (1 - sa)) / outA);
      this.data[idx + 3] = Math.round(outA * 255);
    }
  }

  getAlpha(x, y) {
    if (x < 0 || x >= this.w || y < 0 || y >= this.h) return 0;
    return this.data[(y * this.w + x) * 4 + 3];
  }

  ellipse(cx, cy, rx, ry, col) {
    const x0 = Math.floor(cx - rx - 1);
    const x1 = Math.ceil(cx + rx + 1);
    const y0 = Math.floor(cy - ry - 1);
    const y1 = Math.ceil(cy + ry + 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1.0) {
          this.set(x, y, col);
        }
      }
    }
  }

  rect(x, y, w, h, col) {
    for (let py = Math.floor(y); py < Math.floor(y + h); py++) {
      for (let px = Math.floor(x); px < Math.floor(x + w); px++) {
        this.set(px, py, col);
      }
    }
  }

  line(x0, y0, x1, y1, col, thickness = 1) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      if (thickness <= 1) {
        this.set(x, y, col);
      } else {
        this.ellipse(x, y, thickness / 2, thickness / 2, col);
      }
    }
  }

  // Adds a crisp 1px warm espresso outline around all opaque pixels (excluding shadow)
  addOutline(outlineCol = PAL.OUT) {
    const mask = new Uint8Array(this.w * this.h);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.getAlpha(x, y) >= 200) {
          mask[y * this.w + x] = 1;
        }
      }
    }
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
    ];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (mask[y * this.w + x]) continue;
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < this.w && ny >= 0 && ny < this.h && mask[ny * this.w + nx]) {
            this.set(x, y, outlineCol);
            break;
          }
        }
      }
    }
  }

  blit(other, ox, oy) {
    for (let y = 0; y < other.h; y++) {
      for (let x = 0; x < other.w; x++) {
        const idx = (y * other.w + x) * 4;
        const a = other.data[idx + 3];
        if (a > 0) {
          this.set(ox + x, oy + y, [
            other.data[idx],
            other.data[idx + 1],
            other.data[idx + 2],
            a,
          ]);
        }
      }
    }
  }

  scale(factor) {
    const out = new PixelCanvas(this.w * factor, this.h * factor);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const idx = (y * this.w + x) * 4;
        const col = [this.data[idx], this.data[idx + 1], this.data[idx + 2], this.data[idx + 3]];
        if (col[3] === 0) continue;
        for (let sy = 0; sy < factor; sy++) {
          for (let sx = 0; sx < factor; sx++) {
            out.set(x * factor + sx, y * factor + sy, col);
          }
        }
      }
    }
    return out;
  }
}

// ---------- PNG & ICO Encoders ----------

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(canvas) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(canvas.w, 0);
  ihdr.writeUInt32BE(canvas.h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((canvas.w * 4 + 1) * canvas.h);
  for (let y = 0; y < canvas.h; y++) {
    const rowStart = y * (canvas.w * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < canvas.w * 4; x++) {
      raw[rowStart + 1 + x] = canvas.data[y * canvas.w * 4 + x];
    }
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIcoDibEntry(canvas) {
  const w = canvas.w;
  const h = canvas.h;
  const xorSize = w * h * 4;
  const andRowSize = Math.ceil(w / 32) * 4;
  const andSize = andRowSize * h;
  const headerSize = 40;
  const buf = Buffer.alloc(headerSize + xorSize + andSize);

  // BITMAPINFOHEADER (height is doubled for XOR + AND masks per ICO spec)
  buf.writeUInt32LE(headerSize, 0);
  buf.writeInt32LE(w, 4);
  buf.writeInt32LE(h * 2, 8);
  buf.writeUInt16LE(1, 12);
  buf.writeUInt16LE(32, 14);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(xorSize + andSize, 20);

  // Bottom-up 32-bit BGRA XOR bitmap
  for (let y = 0; y < h; y++) {
    const srcY = h - 1 - y;
    for (let x = 0; x < w; x++) {
      const srcIdx = (srcY * w + x) * 4;
      const dstIdx = headerSize + (y * w + x) * 4;
      buf[dstIdx] = canvas.data[srcIdx + 2];     // B
      buf[dstIdx + 1] = canvas.data[srcIdx + 1]; // G
      buf[dstIdx + 2] = canvas.data[srcIdx];     // R
      buf[dstIdx + 3] = canvas.data[srcIdx + 3]; // A

      // 1-bit AND mask (1 = transparent, 0 = opaque)
      if (canvas.data[srcIdx + 3] === 0) {
        const maskOffset = headerSize + xorSize + y * andRowSize + (x >> 3);
        buf[maskOffset] |= 0x80 >> (x & 7);
      }
    }
  }
  return buf;
}

function encodeICO(entriesWithData) {
  const count = entriesWithData.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(count, 4);

  let offset = 6 + count * 16;
  const entries = [];
  for (const { size, data } of entriesWithData) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(entry);
  }
  return Buffer.concat([header, ...entries, ...entriesWithData.map((e) => e.data)]);
}

function encodeBMP(canvas) {
  const rowSize = Math.ceil((canvas.w * 3) / 4) * 4;
  const pixelBytes = rowSize * canvas.h;
  const fileSize = 54 + pixelBytes;
  const buf = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER (14 bytes)
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);

  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(canvas.w, 18);
  buf.writeInt32LE(canvas.h, 22); // positive = bottom-up
  buf.writeUInt16LE(1, 26); // planes
  buf.writeUInt16LE(24, 28); // 24-bit RGB
  buf.writeUInt32LE(0, 30); // BI_RGB
  buf.writeUInt32LE(pixelBytes, 34);
  buf.writeInt32LE(2835, 38); // 72 DPI
  buf.writeInt32LE(2835, 42);

  for (let y = 0; y < canvas.h; y++) {
    const srcY = canvas.h - 1 - y;
    const rowOffset = 54 + y * rowSize;
    for (let x = 0; x < canvas.w; x++) {
      const idx = (srcY * canvas.w + x) * 4;
      const a = canvas.data[idx + 3] / 255;
      // Blend over warm cream (#F4EFE5)
      const r = Math.round(canvas.data[idx] * a + 244 * (1 - a));
      const g = Math.round(canvas.data[idx + 1] * a + 239 * (1 - a));
      const b = Math.round(canvas.data[idx + 2] * a + 229 * (1 - a));
      buf[rowOffset + x * 3] = b;
      buf[rowOffset + x * 3 + 1] = g;
      buf[rowOffset + x * 3 + 2] = r;
    }
  }
  return buf;
}

// ---------- Golden Retriever Modular Pixel-Art Drawing ----------

function drawGroundShadow(c, cx, cy, rx, ry) {
  c.ellipse(cx, cy, rx, ry, PAL.SHADOW);
}

/**
 * Draws the feathered golden retriever tail attached at (tx, ty)
 * wag: -2 to +2 angle/curl offset
 */
function drawTail(c, tx, ty, wag = 0, low = false) {
  const baseY = low ? ty + 2 : ty;
  const tipX = tx - 7 + wag * 1.4;
  const tipY = baseY - (low ? 2 : 7) + Math.abs(wag) * 0.6;
  // Plumed feathered tail (wider in middle, soft golden-cream feathering underneath)
  c.line(tx, baseY, (tx + tipX) / 2, (baseY + tipY) / 2 + 1, PAL.FUR_WARM, 3.2);
  c.line((tx + tipX) / 2, (baseY + tipY) / 2, tipX, tipY, PAL.FUR_MID, 2.8);
  c.line((tx + tipX) / 2, (baseY + tipY) / 2 + 1.5, tipX + 1, tipY + 1.5, PAL.CREAM, 1.8);
  c.set(tipX, tipY, PAL.FUR_HI);
}

/**
 * Draws a fluffy Golden Retriever head with recognizable retriever muzzle,
 * expressive eyes, warm nose, and floppy caramel-gold ears.
 */
function drawHead(c, hx, hy, opts = {}) {
  const {
    eyeState = 'open',   // 'open' | 'half' | 'closed' | 'happy' | 'sleep'
    mouth = 'smile',     // 'smile' | 'pant' | 'chomp' | 'closed'
    earLift = 0,         // -1..2
    tilt = 0,            // -1..1 (curious head tilt)
    lookDir = 0,         // -1 left, 0 forward, 1 right/up
  } = opts;

  const ty = tilt;

  // Back ear (peeking subtly on far side of head)
  c.ellipse(hx + 4, hy - 2 - earLift * 0.5 + ty, 2.6, 4.0, PAL.FUR_SHAD);
  c.ellipse(hx + 4.5, hy - 0.5 - earLift * 0.5 + ty, 2.2, 2.8, PAL.FUR_DARK);

  // Cranium / broad friendly retriever head
  c.ellipse(hx, hy + ty, 6.8, 6.0, PAL.FUR_MID);
  // Warm golden top-of-head highlight
  c.ellipse(hx - 0.5, hy - 2.6 + ty, 4.6, 2.6, PAL.FUR_HI);
  // Soft cheek fluff
  c.ellipse(hx - 1.2, hy + 2.2 + ty, 5.2, 3.2, PAL.FUR_MID);
  c.ellipse(hx + 1.2, hy + 3.0 + ty, 3.8, 2.2, PAL.CREAM);

  // Retriever snout / muzzle (distinct, friendly, slightly squared)
  c.ellipse(hx + 5.6, hy + 1.4 - ty * 0.5, 3.8, 2.9, PAL.FUR_HI);
  c.ellipse(hx + 5.8, hy + 2.4 - ty * 0.5, 3.4, 2.0, PAL.CREAM_HI);
  // Subtle snout bridge shadow
  c.set(hx + 3, hy - 0.5, PAL.FUR_WARM);

  // Nose (warm espresso with tiny moist specular)
  c.ellipse(hx + 8.3, hy + 0.6 - ty * 0.5, 1.5, 1.2, PAL.NOSE);
  c.set(hx + 8.0, hy - 0.1 - ty * 0.5, PAL.NOSE_HI);

  // Mouth / smile / happy tongue
  if (mouth === 'pant') {
    c.line(hx + 4.5, hy + 3.4 - ty * 0.5, hx + 7.2, hy + 3.2 - ty * 0.5, PAL.OUT_SOFT, 1);
    // Warm pink tongue
    c.ellipse(hx + 6.0, hy + 4.9 - ty * 0.5, 1.5, 1.7, PAL.TONGUE);
    c.set(hx + 5.8, hy + 4.5 - ty * 0.5, PAL.TONGUE_HI);
  } else if (mouth === 'chomp') {
    c.ellipse(hx + 6.4, hy + 3.6, 1.8, 1.3, PAL.OUT);
    c.set(hx + 6.4, hy + 3.9, PAL.TONGUE);
  } else if (mouth === 'smile') {
    c.set(hx + 5, hy + 3.5 - ty * 0.5, PAL.OUT_SOFT);
    c.set(hx + 6, hy + 3.7 - ty * 0.5, PAL.OUT_SOFT);
    c.set(hx + 7, hy + 3.3 - ty * 0.5, PAL.OUT_SOFT);
  }

  // Expressive Eyes (front eye + partial far eye for 3/4 charm)
  const ex = hx + 2.2;
  const ey = hy - 0.6 + ty * 0.4;
  if (eyeState === 'open') {
    // Primary eye
    c.rect(ex, ey, 2, 2, PAL.EYE);
    c.set(ex + (lookDir > 0 ? 1 : 0), ey, PAL.EYE_HI); // catchlight
    // Far-side eye peek
    c.set(hx + 6.2, ey - 0.2 - ty * 0.6, PAL.EYE);
    // Gentle expressive brow highlight
    c.set(ex, ey - 1.5, PAL.CREAM_HI);
  } else if (eyeState === 'half') {
    c.rect(ex, ey + 1, 2, 1, PAL.EYE);
    c.set(ex, ey, PAL.FUR_WARM);
    c.set(hx + 6.2, ey + 0.5, PAL.EYE);
  } else if (eyeState === 'closed' || eyeState === 'sleep') {
    c.set(ex, ey + 1, PAL.OUT);
    c.set(ex + 1, ey + 1, PAL.OUT);
    c.set(ex + 2, ey + 0.5, PAL.OUT_SOFT);
  } else if (eyeState === 'happy') {
    // Joyful upward crescent ^ ^
    c.set(ex - 0.5, ey + 1, PAL.OUT);
    c.set(ex + 0.5, ey, PAL.OUT);
    c.set(ex + 1.5, ey + 1, PAL.OUT);
    // Warm blush cheek
    c.ellipse(ex + 1, ey + 2.4, 1.4, 0.8, PAL.BLUSH);
  }

  // Front Floppy Golden Retriever Ear (iconic warm caramel-gold triangle-oval)
  const earX = hx - 3.6;
  const earY = hy + 0.8 - earLift + ty * 1.1;
  c.ellipse(earX, earY, 3.0, 4.6, PAL.FUR_SHAD);
  c.ellipse(earX + 0.4, earY - 0.8, 2.2, 3.2, PAL.FUR_WARM);
  // Subtle ear fold line
  c.line(earX + 1.6, earY - 2.6, earX + 0.8, earY + 2.6, PAL.FUR_DARK, 1);
  // Fluffy ear tip
  c.set(earX - 0.5, earY + 4.0, PAL.FUR_SHAD);
}

/**
 * Draws a standing / walking golden retriever body
 */
function drawStandingDog(opts = {}) {
  const {
    breath = 0,          // 0 or 1 vertical subtle breathe
    tailWag = 0,
    legPhase = 0,        // 0 = standing, 1..6 = walk cycle
    eyeState = 'open',
    mouth = 'smile',
    earLift = 0,
    tilt = 0,
    headDx = 0,
    headDy = 0,
    lookDir = 0,
  } = opts;

  const dog = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);

  // Leg offsets for walk cycle
  let flX = 0, flY = 0, frX = 0, frY = 0;
  let blX = 0, blY = 0, brX = 0, brY = 0;
  let bodyBob = breath;

  if (legPhase > 0) {
    const p = (legPhase - 1) / 6 * Math.PI * 2;
    flX = Math.round(Math.sin(p) * 3.2);
    flY = Math.min(0, Math.round(-Math.cos(p) * 2.2));
    brX = Math.round(Math.sin(p) * 3.0);
    brY = Math.min(0, Math.round(-Math.cos(p) * 2.0));

    frX = Math.round(Math.sin(p + Math.PI) * 3.2);
    frY = Math.min(0, Math.round(-Math.cos(p + Math.PI) * 2.2));
    blX = Math.round(Math.sin(p + Math.PI) * 3.0);
    blY = Math.min(0, Math.round(-Math.cos(p + Math.PI) * 2.0));
    bodyBob = Math.abs(Math.sin(p)) > 0.65 ? -1 : 0;
  }

  // Tail behind body
  drawTail(dog, 13, 25 + bodyBob, tailWag);

  // Far legs (shaded slightly darker for depth)
  // Far back leg
  dog.rect(14 + brX, 30 + bodyBob * 0.3 + brY, 3, 9 - brY * 0.3, PAL.FUR_SHAD);
  dog.ellipse(16 + brX, 39 + brY * 0.5, 2.2, 1.3, PAL.FUR_DARK);
  // Far front leg
  dog.rect(27 + frX, 29 + bodyBob * 0.3 + frY, 3, 10 - frY * 0.3, PAL.FUR_SHAD);
  dog.ellipse(29 + frX, 39 + frY * 0.5, 2.2, 1.3, PAL.FUR_DARK);

  // Torso (warm golden retriever barrel chest + gentle taper)
  dog.ellipse(21, 27 + bodyBob, 9.6, 5.8, PAL.FUR_MID);
  // Sunlit golden back highlight
  dog.ellipse(20, 23.2 + bodyBob, 7.2, 2.2, PAL.FUR_HI);
  // Warm belly shadow & cream feathering
  dog.ellipse(21, 30.8 + bodyBob, 6.8, 2.2, PAL.CREAM);
  // Fluffy Golden Retriever chest ruff (signature creamy chest mane)
  dog.ellipse(28.5, 26.5 + bodyBob, 4.4, 4.8, PAL.CREAM_HI);
  dog.ellipse(27.5, 27.5 + bodyBob, 3.8, 4.0, PAL.CREAM);
  // Haunch fullness
  dog.ellipse(14.5, 27.5 + bodyBob, 4.4, 4.5, PAL.FUR_WARM);

  // Near legs (warm golden with creamy feathered backs & cute paws)
  // Near back leg
  dog.ellipse(14 + blX * 0.4, 31 + bodyBob * 0.5, 3.0, 3.6, PAL.FUR_MID);
  dog.rect(12 + blX, 32 + blY, 3, 8, PAL.FUR_MID);
  dog.rect(11 + blX, 33 + blY, 1, 5, PAL.CREAM); // feathered leg fluff
  dog.ellipse(14.2 + blX, 39.5 + blY * 0.5, 2.4, 1.4, PAL.CREAM_HI);

  // Near front leg
  dog.rect(25 + flX, 29 + bodyBob * 0.4 + flY, 3.4, 10, PAL.FUR_MID);
  dog.rect(24 + flX, 31 + flY, 1, 6, PAL.CREAM); // feathered leg fluff
  dog.ellipse(27.2 + flX, 39.5 + flY * 0.5, 2.4, 1.4, PAL.CREAM_HI);

  // Neck bridge
  dog.ellipse(27.5, 22.5 + bodyBob, 4.2, 3.6, PAL.FUR_MID);

  // Head
  drawHead(dog, 29.5 + headDx, 17.5 + bodyBob + headDy, {
    eyeState,
    mouth,
    earLift,
    tilt,
    lookDir,
  });

  dog.addOutline(PAL.OUT);

  // Compose over ground shadow
  const frame = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);
  drawGroundShadow(frame, 22, 41, 13, 2.6);
  frame.blit(dog, 0, 0);
  return frame;
}

/**
 * Sitting pose — warm, attentive, cozy golden retriever sitting on haunches
 */
function drawSittingDog(opts = {}) {
  const { breath = 0, tailWag = 0, eyeState = 'open', mouth = 'smile', earLift = 0, tilt = 0 } = opts;
  const dog = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);

  // Relaxed tail curled along the ground behind
  drawTail(dog, 15, 36, tailWag * 0.7, true);

  // Seated haunches / lower body
  dog.ellipse(20, 33 + breath * 0.5, 7.6, 6.2, PAL.FUR_WARM);
  dog.ellipse(21, 31 + breath * 0.5, 6.8, 5.5, PAL.FUR_MID);
  // Sunlit upper back
  dog.ellipse(18.5, 27.5 + breath * 0.5, 4.6, 3.4, PAL.FUR_HI);

  // Tall fluffy chest ruff
  dog.ellipse(26.5, 28 + breath * 0.8, 5.2, 6.2, PAL.CREAM_HI);
  dog.ellipse(25.8, 29.5 + breath * 0.8, 4.6, 5.0, PAL.CREAM);

  // Tucked back paw
  dog.ellipse(18.5, 38.5, 3.2, 1.8, PAL.FUR_MID);
  dog.ellipse(20.5, 39.2, 2.4, 1.3, PAL.CREAM_HI);

  // Straight front legs
  dog.rect(27, 30 + breath * 0.4, 3, 9, PAL.FUR_SHAD);
  dog.ellipse(29, 39.2, 2.1, 1.3, PAL.FUR_DARK);
  dog.rect(24, 30 + breath * 0.4, 3.2, 9.5, PAL.FUR_MID);
  dog.ellipse(26.2, 39.6, 2.4, 1.4, PAL.CREAM_HI);

  // Head slightly higher when sitting
  drawHead(dog, 27.5, 18.5 + breath, { eyeState, mouth, earLift, tilt });

  dog.addOutline(PAL.OUT);

  const frame = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);
  drawGroundShadow(frame, 22, 41, 12, 2.6);
  frame.blit(dog, 0, 0);
  return frame;
}

/**
 * Sleeping pose — curled snugly in a warm golden cinnamon-roll loaf
 */
function drawSleepingDog(breath = 0) {
  const dog = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);

  // Curled torso loaf
  dog.ellipse(22, 33.5 - breath * 0.5, 11.5, 6.2 + breath * 0.4, PAL.FUR_MID);
  // Warm sunlit back arc
  dog.ellipse(20, 29.5 - breath * 0.7, 8.6, 3.0, PAL.FUR_HI);
  // Cozy belly/haunch tuck
  dog.ellipse(15, 35, 5.4, 4.0, PAL.FUR_WARM);

  // Plumed tail curled around front of haunch
  dog.ellipse(14.5, 37.5, 5.2, 2.4, PAL.CREAM);
  dog.ellipse(12.5, 36.8, 3.6, 2.0, PAL.FUR_HI);

  // Front paws tucked under chin
  dog.ellipse(31.5, 38.5, 3.2, 1.5, PAL.CREAM_HI);
  dog.ellipse(28.5, 39.0, 2.8, 1.4, PAL.CREAM);

  // Resting head tucked peacefully on paws
  const hx = 28.5;
  const hy = 33.2 - breath * 0.3;
  dog.ellipse(hx, hy, 6.3, 4.9, PAL.FUR_MID);
  dog.ellipse(hx - 0.5, hy - 2.2, 4.4, 2.0, PAL.FUR_HI);
  // Resting muzzle
  dog.ellipse(hx + 4.8, hy + 1.4, 3.2, 2.2, PAL.CREAM_HI);
  dog.ellipse(hx + 7.2, hy + 1.2, 1.3, 1.0, PAL.NOSE);
  // Peaceful closed sleeping eye
  dog.set(hx + 1.5, hy + 0.5, PAL.OUT);
  dog.set(hx + 2.5, hy + 1.0, PAL.OUT);
  dog.set(hx + 3.5, hy + 0.5, PAL.OUT);
  // Draped floppy ear with warm inner shading
  dog.ellipse(hx - 3.0, hy + 1.4, 3.0, 4.0, PAL.FUR_SHAD);
  dog.ellipse(hx - 2.6, hy + 0.6, 2.1, 2.8, PAL.FUR_WARM);
  dog.line(hx - 1.4, hy - 1.2, hx - 1.8, hy + 3.2, PAL.FUR_DARK, 1);

  dog.addOutline(PAL.OUT);

  const frame = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);
  drawGroundShadow(frame, 23, 40.5, 15, 2.6);
  frame.blit(dog, 0, 0);
  return frame;
}

/**
 * Play-bow stretch pose — iconic dog morning stretch!
 * progress: 0 (standing) -> 1 (full play bow)
 */
function drawStretchingDog(progress) {
  const dog = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);

  // Hind end lifts high, front chest drops low
  const chestDrop = Math.round(progress * 7);
  const hipLift = Math.round(progress * 3);
  const frontReach = Math.round(progress * 5);

  drawTail(dog, 12, 22 - hipLift, progress * 1.5);

  // Back legs planted & tall
  dog.rect(14, 27 - hipLift, 3.2, 12 + hipLift, PAL.FUR_SHAD);
  dog.rect(12, 28 - hipLift, 3.4, 11.5 + hipLift, PAL.FUR_MID);
  dog.ellipse(14, 39.5, 2.4, 1.4, PAL.CREAM_HI);

  // Sloped torso from high hips to low chest
  dog.line(15, 24 - hipLift, 26, 27 + chestDrop, PAL.FUR_MID, 10);
  dog.line(15, 21 - hipLift, 25, 24 + chestDrop, PAL.FUR_HI, 4.5);
  dog.ellipse(27, 29 + chestDrop, 4.2, 3.8, PAL.CREAM_HI);

  // Stretched front paws forward along ground
  dog.line(26, 31 + chestDrop, 32 + frontReach, 38.5, PAL.FUR_MID, 3.4);
  dog.ellipse(33 + frontReach, 39, 2.6, 1.5, PAL.CREAM_HI);

  // Head lowered comfortably during stretch
  drawHead(dog, 29 + frontReach * 0.4, 19 + chestDrop, {
    eyeState: progress > 0.6 ? 'happy' : 'open',
    mouth: progress > 0.6 ? 'pant' : 'smile',
    earLift: progress * 1.2,
  });

  dog.addOutline(PAL.OUT);

  const frame = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);
  drawGroundShadow(frame, 23, 41, 14 + progress * 2, 2.6);
  frame.blit(dog, 0, 0);
  return frame;
}

/**
 * Draw small biscuit treat at (x, y)
 */
function drawTreat(c, x, y, eatenStage = 0) {
  if (eatenStage >= 2) return;
  const t = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);
  if (eatenStage === 0) {
    // Bone-shaped warm dog biscuit
    t.ellipse(x - 2.5, y - 0.8, 1.4, 1.4, PAL.TREAT_MID);
    t.ellipse(x - 2.5, y + 0.8, 1.4, 1.4, PAL.TREAT_SH);
    t.ellipse(x + 2.5, y - 0.8, 1.4, 1.4, PAL.TREAT_MID);
    t.ellipse(x + 2.5, y + 0.8, 1.4, 1.4, PAL.TREAT_SH);
    t.rect(x - 2.5, y - 1, 5, 2.2, PAL.TREAT_HI);
  } else {
    // Half-eaten crumbs
    t.ellipse(x, y, 1.8, 1.2, PAL.TREAT_MID);
    t.set(x - 2, y + 1, PAL.TREAT_HI);
    t.set(x + 2, y + 1, PAL.TREAT_SH);
  }
  t.addOutline(PAL.OUT);
  c.blit(t, 0, 0);
}

/**
 * Draw bouncing terracotta play ball at (x, y)
 */
function drawBall(c, x, y) {
  const b = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);
  b.ellipse(x, y, 3.2, 3.2, PAL.BALL_R);
  b.ellipse(x - 0.9, y - 0.9, 1.5, 1.5, PAL.BALL_HI);
  b.ellipse(x + 1.0, y + 1.2, 1.6, 1.2, PAL.BALL_SH);
  b.line(x - 2.2, y + 0.5, x + 2.2, y - 0.8, PAL.BALL_ST, 1);
  b.addOutline(PAL.OUT);
  c.blit(b, 0, 0);
}

// ---------- Build All 11 Animation Strips ----------

function buildStrip(frames) {
  const strip = new PixelCanvas(FRAME_SIZE * frames.length, FRAME_SIZE);
  frames.forEach((f, i) => strip.blit(f, i * FRAME_SIZE, 0));
  return strip;
}

const animations = {
  idle: {
    fps: 3,
    loop: true,
    frames: [
      drawStandingDog({ breath: 0, tailWag: -0.5 }),
      drawStandingDog({ breath: 0, tailWag: 0 }),
      drawStandingDog({ breath: 1, tailWag: 0.6, earLift: -0.3 }),
      drawStandingDog({ breath: 1, tailWag: 0 }),
    ],
  },
  blink: {
    fps: 8,
    loop: false,
    frames: [
      drawStandingDog({ eyeState: 'half', tailWag: 0 }),
      drawStandingDog({ eyeState: 'closed', tailWag: 0 }),
      drawStandingDog({ eyeState: 'half', tailWag: 0 }),
    ],
  },
  sit: {
    fps: 3,
    loop: true,
    frames: [
      drawSittingDog({ breath: 0, tailWag: -0.6 }),
      drawSittingDog({ breath: 0, tailWag: 0.2 }),
      drawSittingDog({ breath: 1, tailWag: 0.8 }),
      drawSittingDog({ breath: 1, tailWag: 0 }),
    ],
  },
  walk: {
    fps: 8,
    loop: true,
    frames: [1, 2, 3, 4, 5, 6].map((phase) =>
      drawStandingDog({
        legPhase: phase,
        tailWag: Math.sin((phase / 6) * Math.PI * 2) * 1.4,
        earLift: phase % 3 === 0 ? 1 : 0,
        mouth: 'smile',
      })
    ),
  },
  sleep: {
    fps: 2,
    loop: true,
    frames: [
      drawSleepingDog(0),
      drawSleepingDog(0.5),
      drawSleepingDog(1.1),
      drawSleepingDog(0.5),
    ],
  },
  tail_wag: {
    fps: 8,
    loop: true,
    frames: [
      drawStandingDog({ tailWag: -2.0, earLift: 0.5, mouth: 'smile' }),
      drawStandingDog({ tailWag: 0, earLift: 0.8, mouth: 'smile' }),
      drawStandingDog({ tailWag: 2.0, earLift: 0.5, mouth: 'pant' }),
      drawStandingDog({ tailWag: 0, earLift: 0.8, mouth: 'smile' }),
    ],
  },
  stretch: {
    fps: 4,
    loop: false,
    frames: [
      drawStretchingDog(0.25),
      drawStretchingDog(0.7),
      drawStretchingDog(1.0),
      drawStretchingDog(1.0),
      drawStretchingDog(0.4),
    ],
  },
  happy: {
    fps: 8,
    loop: true,
    frames: [
      drawStandingDog({ breath: -1, tailWag: -2.2, eyeState: 'happy', mouth: 'pant', earLift: 1.5 }),
      drawStandingDog({ breath: 0, tailWag: 0, eyeState: 'happy', mouth: 'pant', earLift: 0.5 }),
      drawStandingDog({ breath: -1, tailWag: 2.2, eyeState: 'happy', mouth: 'pant', earLift: 1.5 }),
      drawStandingDog({ breath: 0, tailWag: 0, eyeState: 'happy', mouth: 'pant', earLift: 0.5 }),
    ],
  },
  eating: {
    fps: 6,
    loop: false,
    frames: [
      (() => { const f = drawStandingDog({ headDx: 1, headDy: 3, tailWag: 1 }); drawTreat(f, 40, 39, 0); return f; })(),
      (() => { const f = drawStandingDog({ headDx: 2, headDy: 9, mouth: 'chomp', tailWag: 1.5 }); drawTreat(f, 40, 39, 0); return f; })(),
      (() => { const f = drawStandingDog({ headDx: 2, headDy: 10, mouth: 'smile', eyeState: 'happy', tailWag: -1.5 }); drawTreat(f, 40, 39, 1); return f; })(),
      (() => { const f = drawStandingDog({ headDx: 2, headDy: 8, mouth: 'chomp', eyeState: 'happy', tailWag: 1.8 }); drawTreat(f, 40, 39, 1); return f; })(),
      (() => { const f = drawStandingDog({ headDx: 1, headDy: 3, mouth: 'pant', eyeState: 'happy', tailWag: -1.8 }); return f; })(),
      (() => { const f = drawStandingDog({ headDx: 0, headDy: 0, mouth: 'pant', eyeState: 'happy', tailWag: 2.0 }); return f; })(),
    ],
  },
  playing: {
    fps: 8,
    loop: false,
    frames: [
      (() => { const f = drawStandingDog({ breath: 0, tailWag: 1.5, earLift: 1.2, lookDir: 1 }); drawBall(f, 43, 24); return f; })(),
      (() => { const f = drawStandingDog({ breath: -1, legPhase: 2, tailWag: -1.8, earLift: 1.6, mouth: 'pant' }); drawBall(f, 42, 36); return f; })(),
      (() => { const f = drawStandingDog({ breath: -2, legPhase: 4, tailWag: 2.0, earLift: 2.0, eyeState: 'happy', mouth: 'pant' }); drawBall(f, 43, 29); return f; })(),
      (() => { const f = drawStandingDog({ breath: -1, legPhase: 5, tailWag: -2.0, earLift: 1.4, eyeState: 'happy', mouth: 'pant' }); drawBall(f, 42, 37); return f; })(),
      (() => { const f = drawStandingDog({ breath: 0, headDx: 1, headDy: 4, tailWag: 1.8, mouth: 'chomp' }); drawBall(f, 41, 36); return f; })(),
      (() => { const f = drawStandingDog({ breath: -1, tailWag: -2.0, eyeState: 'happy', mouth: 'pant', earLift: 1.5 }); drawBall(f, 43, 21); return f; })(),
    ],
  },
  curious: {
    fps: 4,
    loop: true,
    frames: [
      drawStandingDog({ headDy: -1, tilt: -1.2, earLift: 2.2, lookDir: 1, tailWag: 0.4 }),
      drawStandingDog({ headDy: -1.5, tilt: -2.0, earLift: 2.8, lookDir: 1, tailWag: 1.0 }),
      drawStandingDog({ headDy: -1, tilt: -1.2, earLift: 2.2, lookDir: 1, tailWag: 0.2 }),
    ],
  },
};

// ---------- Unlockable Accessories (drawn at neck position for standing/sitting states) ----------

function drawAccessory(id) {
  const c = new PixelCanvas(FRAME_SIZE, FRAME_SIZE);
  if (id === 'sage-collar') {
    c.line(24.5, 22.5, 31.5, 24.5, PAL.SAGE, 2.2);
    c.line(24.5, 23.5, 31.5, 25.5, PAL.SAGE_SH, 1);
    // Tiny golden brass tag
    c.ellipse(30.5, 26.8, 1.3, 1.3, PAL.GOLD_TAG);
  } else if (id === 'red-bandana') {
    c.line(24.5, 22.5, 31.5, 24.5, PAL.RED, 2.2);
    // Triangular bandana kerchief over chest
    for (let dy = 0; dy < 5; dy++) {
      const w = 5 - dy;
      c.rect(28 - Math.floor(w / 2), 25 + dy, w, 1, dy % 2 === 0 ? PAL.RED : PAL.RED_HI);
    }
    c.set(28, 29, PAL.RED_SH);
  } else if (id === 'caramel-bowtie') {
    c.line(25, 23, 31, 24.5, PAL.FUR_DARK, 1.4);
    c.ellipse(27.2, 25.2, 1.8, 1.3, PAL.CARAMEL);
    c.ellipse(30.6, 25.4, 1.8, 1.3, PAL.CARAMEL);
    c.ellipse(29.0, 25.3, 1.0, 1.0, PAL.GOLD_TAG);
  } else if (id === 'cozy-scarf') {
    c.line(24, 22, 32, 24.5, PAL.SCARF_A, 2.8);
    c.set(26, 22.8, PAL.SCARF_B);
    c.set(29, 23.6, PAL.SCARF_B);
    // Dangling scarf tail
    c.rect(29, 25, 2.5, 5, PAL.SCARF_A);
    c.rect(29, 27, 2.5, 1, PAL.SCARF_B);
  }
  c.addOutline(PAL.OUT);
  return c;
}

// ---------- App & System Tray Portrait Icon (32x32 cozy golden retriever face) ----------

function drawPortraitIcon(size = 32) {
  const base = new PixelCanvas(32, 32);
  // Warm cream circular medallion background (clean radius with no stray cardinal pixels)
  base.ellipse(15.5, 15.5, 13.8, 13.8, [244, 239, 229, 255]);
  // Subtle sage border ring
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5);
      if (d >= 12.6 && d <= 14.1) {
        base.set(x, y, PAL.SAGE);
      }
    }
  }

  // Front-facing adorable golden retriever portrait
  const dog = new PixelCanvas(32, 32);
  // Floppy ears left & right
  dog.ellipse(8.2, 17.5, 3.6, 6.2, PAL.FUR_SHAD);
  dog.ellipse(8.8, 16.5, 2.4, 4.4, PAL.FUR_WARM);
  dog.ellipse(23.8, 17.5, 3.6, 6.2, PAL.FUR_SHAD);
  dog.ellipse(23.2, 16.5, 2.4, 4.4, PAL.FUR_WARM);

  // Head
  dog.ellipse(16, 16, 7.6, 7.2, PAL.FUR_MID);
  dog.ellipse(16, 12.2, 5.4, 3.0, PAL.FUR_HI);
  // Cream muzzle
  dog.ellipse(16, 19.2, 4.6, 3.4, PAL.CREAM_HI);
  // Nose
  dog.ellipse(16, 18.0, 2.1, 1.4, PAL.NOSE);
  dog.set(15.5, 17.3, PAL.NOSE_HI);
  // Smile
  dog.set(14.5, 20.4, PAL.OUT_SOFT);
  dog.set(16, 20.8, PAL.OUT_SOFT);
  dog.set(17.5, 20.4, PAL.OUT_SOFT);
  // Eyes
  dog.rect(12, 14, 2, 2, PAL.EYE);
  dog.set(12, 14, PAL.EYE_HI);
  dog.rect(18, 14, 2, 2, PAL.EYE);
  dog.set(18, 14, PAL.EYE_HI);

  dog.addOutline(PAL.OUT);
  base.blit(dog, 0, 0);

  if (size === 32) return base;
  if (size === 16) {
    // Crisp 16x16 downsample for Windows Explorer Details view & small tray icons
    const small = new PixelCanvas(16, 16);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const sx = x * 2;
        const sy = y * 2;
        let r = 0, g = 0, b = 0, a = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const idx = ((sy + dy) * 32 + (sx + dx)) * 4;
            const pa = base.data[idx + 3] / 255;
            r += base.data[idx] * pa;
            g += base.data[idx + 1] * pa;
            b += base.data[idx + 2] * pa;
            a += pa;
          }
        }
        if (a > 0.3) {
          small.set(x, y, [
            Math.round(r / a),
            Math.round(g / a),
            Math.round(b / a),
            Math.round(Math.min(1, a / 4) * 255),
          ]);
        }
      }
    }
    return small;
  }
  if (size === 48) {
    const out = new PixelCanvas(48, 48);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        const sx = Math.floor((x * 32) / 48);
        const sy = Math.floor((y * 32) / 48);
        const idx = (sy * 32 + sx) * 4;
        if (base.data[idx + 3] > 0) {
          out.set(x, y, [base.data[idx], base.data[idx + 1], base.data[idx + 2], base.data[idx + 3]]);
        }
      }
    }
    return out;
  }
  const factor = Math.max(1, Math.round(size / 32));
  return base.scale(factor);
}

// ---------- Write All Outputs ----------

const root = process.cwd();
const spritesDir = path.join(root, 'src', 'assets', 'sprites');
const iconsDir = path.join(root, 'src-tauri', 'icons');
fs.mkdirSync(spritesDir, { recursive: true });
fs.mkdirSync(iconsDir, { recursive: true });

const manifest = {
  version: 1,
  frameWidth: FRAME_SIZE,
  frameHeight: FRAME_SIZE,
  pixelArt: true,
  animations: {},
  accessories: {},
};

const stateEntries = Object.entries(animations);
for (const [name, anim] of stateEntries) {
  const strip = buildStrip(anim.frames);
  const fileName = `${name}.png`;
  fs.writeFileSync(path.join(spritesDir, fileName), encodePNG(strip));
  manifest.animations[name] = {
    file: `assets/sprites/${fileName}`,
    frames: anim.frames.length,
    fps: anim.fps,
    loop: anim.loop,
  };
}

const accessoryIds = ['sage-collar', 'red-bandana', 'caramel-bowtie', 'cozy-scarf'];
for (const id of accessoryIds) {
  const acc = drawAccessory(id);
  const fileName = `acc-${id}.png`;
  fs.writeFileSync(path.join(spritesDir, fileName), encodePNG(acc));
  manifest.accessories[id] = {
    file: `assets/sprites/${fileName}`,
  };
}

fs.writeFileSync(path.join(spritesDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

// Build a 3x scaled visual inspection sheet (warm cream bg) so we can verify every state
const maxFrames = Math.max(...stateEntries.map(([, a]) => a.frames.length));
const sheetW = maxFrames * FRAME_SIZE;
const sheetH = stateEntries.length * FRAME_SIZE;
const preview = new PixelCanvas(sheetW, sheetH);
preview.rect(0, 0, sheetW, sheetH, [244, 239, 229, 255]);
stateEntries.forEach(([, anim], row) => {
  anim.frames.forEach((frame, col) => {
    preview.blit(frame, col * FRAME_SIZE, row * FRAME_SIZE);
  });
});
const scaledPreview = preview.scale(3);
fs.writeFileSync(path.join(spritesDir, 'preview-sheet.png'), encodePNG(scaledPreview));

// Generate Tauri icons (16/32/48/64/128/256) with Windows DIB entries for NSIS & Explorer compatibility
const canvas16 = drawPortraitIcon(16);
const canvas32 = drawPortraitIcon(32);
const canvas48 = drawPortraitIcon(48);
const canvas64 = drawPortraitIcon(64);
const canvas128 = drawPortraitIcon(128);
const canvas256 = drawPortraitIcon(256);

const icon32 = encodePNG(canvas32);
const icon128 = encodePNG(canvas128);
const icon256 = encodePNG(canvas256);

fs.writeFileSync(path.join(iconsDir, '32x32.png'), icon32);
fs.writeFileSync(path.join(iconsDir, '128x128.png'), icon128);
fs.writeFileSync(path.join(iconsDir, '128x128@2x.png'), icon256);
fs.writeFileSync(path.join(iconsDir, 'icon.png'), icon256);
fs.writeFileSync(path.join(iconsDir, 'tray-icon.png'), icon32);
fs.writeFileSync(
  path.join(iconsDir, 'icon.ico'),
  encodeICO([
    { size: 16, data: encodeIcoDibEntry(canvas16) },
    { size: 32, data: encodeIcoDibEntry(canvas32) },
    { size: 48, data: encodeIcoDibEntry(canvas48) },
    { size: 64, data: encodeIcoDibEntry(canvas64) },
    { size: 128, data: encodeIcoDibEntry(canvas128) },
    { size: 256, data: icon256 },
  ])
);

// Generate NSIS Windows installer artwork (sidebar 164x314, header 150x57)
const sidebar = new PixelCanvas(164, 314);
sidebar.rect(0, 0, 164, 314, [244, 239, 229, 255]); // warm cream
sidebar.rect(0, 0, 164, 8, PAL.SAGE);                // top sage accent bar
sidebar.rect(0, 248, 164, 66, [232, 223, 207, 255]); // soft parchment ground band
sidebar.rect(0, 248, 164, 2, [212, 199, 178, 255]);  // subtle divider line
const sittingHero = drawSittingDog({ breath: 0, tailWag: 0.6, eyeState: 'open', mouth: 'smile' }).scale(3);
sidebar.blit(sittingHero, 10, 134);
const collarOverlay = drawAccessory('sage-collar').scale(3);
sidebar.blit(collarOverlay, 10, 134);
fs.writeFileSync(path.join(iconsDir, 'nsis-sidebar.bmp'), encodeBMP(sidebar));

const headerImg = new PixelCanvas(150, 57);
headerImg.rect(0, 0, 150, 57, [244, 239, 229, 255]);
headerImg.rect(0, 55, 150, 2, PAL.SAGE);
const smallEmblem = drawPortraitIcon(32);
headerImg.blit(smallEmblem, 106, 12);
fs.writeFileSync(path.join(iconsDir, 'nsis-header.bmp'), encodeBMP(headerImg));

console.log(`Generated ${stateEntries.length} animation strips, ${accessoryIds.length} accessories, manifest.json, preview-sheet.png, and Tauri icons.`);
