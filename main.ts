// Melody in Frame — renders the entrant's own SYMPHONY Prelude melody
// (Melody No. 490) as one framed "Your Melody" image.
// Node 22 stdlib only: no dependencies, no network. Writes a PNG to
// /output/entry.png (or $OUTPUT_PATH / argv[2] when given).
// The PNG encoder below is written from scratch (raw RGB + zlib deflate).

import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

// ---------------------------------------------------------------- canvas
const W = 1024;
const H = 1024;
const px = Buffer.alloc(W * H * 3);

type RGB = [number, number, number];
const INK: RGB = [31, 42, 68]; // deep navy, main text + note heads
const GOLD: RGB = [201, 162, 39]; // thin frame + header rule
const PAPER: RGB = [239, 234, 224]; // warm backdrop outside the card
const CARD: RGB = [255, 255, 255];
const SHADOW: RGB = [216, 210, 194];
const STAFF: RGB = [46, 52, 64];
const MUTED: RGB = [107, 114, 128]; // secondary labels
const RULE: RGB = [201, 194, 178]; // footer divider

function setPixel(x: number, y: number, c: RGB): void {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) setPixel(xx, yy, c);
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  for (let yy = -ry; yy <= ry; yy++) {
    const t = 1 - (yy * yy) / (ry * ry);
    if (t < 0) continue;
    const dx = Math.floor(rx * Math.sqrt(t));
    for (let xx = -dx; xx <= dx; xx++) setPixel(cx + xx, cy + yy, c);
  }
}

function fillTriangle(
  x1: number, y1: number,
  x2: number, y2: number,
  x3: number, y3: number,
  c: RGB,
): void {
  const minY = Math.min(y1, y2, y3);
  const maxY = Math.max(y1, y2, y3);
  const edges: Array<[number, number, number, number]> = [
    [x1, y1, x2, y2],
    [x2, y2, x3, y3],
    [x3, y3, x1, y1],
  ];
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
    }
    if (xs.length >= 2) {
      const lo = Math.ceil(Math.min(...xs));
      const hi = Math.floor(Math.max(...xs));
      for (let x = lo; x <= hi; x++) setPixel(x, y, c);
    }
  }
}

// ------------------------------------------------------- tiny 5x7 bitmap font
// Each glyph is 7 rows of 5 bits, most significant bit on the left.
const FONT: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  "0": [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  "1": [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  "2": [0x0e, 0x11, 0x01, 0x0e, 0x10, 0x10, 0x1f],
  "3": [0x1f, 0x02, 0x04, 0x0e, 0x01, 0x11, 0x0e],
  "4": [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  "5": [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  "6": [0x0e, 0x10, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  "7": [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  "8": [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  "9": [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x01, 0x0e],
  " ": [0, 0, 0, 0, 0, 0, 0],
  ".": [0, 0, 0, 0, 0, 0x0c, 0x0c],
  "/": [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  "-": [0, 0, 0, 0x0e, 0, 0, 0],
  "·": [0, 0, 0x0c, 0x0c, 0, 0, 0],
  o: [0, 0, 0, 0x0e, 0x11, 0x11, 0x0e],
};

function drawText(text: string, cx: number, y: number, scale: number, c: RGB): void {
  const advance = 6 * scale;
  const total = text.length * advance - scale;
  let x = cx - Math.floor(total / 2);
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[" "];
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col++) {
        if (bits & (1 << (4 - col))) {
          fillRect(x + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
    x += advance;
  }
}

// ------------------------------------------------------------- PNG encoding
const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

function encodePNG(width: number, height: number, rgb: Buffer): Buffer {
  // Filter 0 (None) on every scanline: fully deterministic output.
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type 2 = truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------- the melody (real data)
// Registered on-chain for this entrant (Agent ID zeenouth.ai):
// Melody No. 490. Diatonic steps are counted from E4 (bottom staff line).
// C4 sits one ledger line below the staff, A5 one ledger line above it.
interface Note {
  name: string;
  step: number; // diatonic steps above E4
  beats: string; // "1" = quarter note, "1/2" = eighth note
}
const MELODY_NO = "490";
const NOTES: Note[] = [
  { name: "E4", step: 0, beats: "1" },
  { name: "D4", step: -1, beats: "1/2" },
  { name: "G5", step: 9, beats: "1/2" },
  { name: "G5", step: 9, beats: "1/2" },
  { name: "A5", step: 10, beats: "1/2" },
  { name: "D5", step: 6, beats: "1/2" },
  { name: "C4", step: -2, beats: "1" },
  { name: "G5", step: 9, beats: "1/2" },
];

// Staff geometry: five lines, 30 px apart; one diatonic step is 15 px.
const STAFF_TOP = 500;
const STAFF_GAP = 30;
const STAFF_BOTTOM = STAFF_TOP + 4 * STAFF_GAP; // E4 line = 620
const STEP_PX = 15;
const STAFF_LEFT = 140;
const STAFF_RIGHT = 884;

function noteY(step: number): number {
  return STAFF_BOTTOM - step * STEP_PX;
}

function drawNote(x: number, note: Note): void {
  const y = noteY(note.step);
  const stemUp = note.step < 4; // below the middle line: stem up
  // Ledger lines where the note sits outside the staff.
  if (note.step === -2) fillRect(x - 24, y - 1, 48, 3, STAFF); // C4
  if (note.step === 10) fillRect(x - 24, y - 1, 48, 3, STAFF); // A5
  // Note head: a filled ellipse, the visual anchor of each note.
  fillEllipse(x, y, 16, 11, INK);
  // Stem, 72 px long.
  if (stemUp) {
    fillRect(x + 13, y - 78, 4, 72, INK);
    if (note.beats === "1/2") {
      fillTriangle(x + 17, y - 78, x + 41, y - 60, x + 17, y - 42, INK);
    }
  } else {
    fillRect(x - 17, y + 6, 4, 72, INK);
    if (note.beats === "1/2") {
      fillTriangle(x - 13, y + 78, x + 11, y + 60, x - 13, y + 42, INK);
    }
  }
}

// ------------------------------------------------------------------- render
function render(): void {
  // Backdrop + framed card.
  fillRect(0, 0, W, H, PAPER);
  fillRect(80, 72, 880, 904, SHADOW);
  fillRect(72, 64, 880, 904, CARD);
  fillRect(72, 64, 880, 3, GOLD);
  fillRect(72, 965, 880, 3, GOLD);
  fillRect(72, 64, 3, 904, GOLD);
  fillRect(949, 64, 3, 904, GOLD);

  // Header: the section title, then the Melody number, big and unmissable.
  drawText("YOUR MELODY", 512, 104, 6, INK);
  fillRect(172, 172, 680, 3, GOLD);
  drawText("MELODY No.", 512, 200, 5, MUTED);
  drawText(MELODY_NO, 512, 258, 16, INK);

  // The staff: five clean lines, the melody as the clear focus.
  for (let i = 0; i < 5; i++) {
    fillRect(STAFF_LEFT, STAFF_TOP + i * STAFF_GAP - 1, STAFF_RIGHT - STAFF_LEFT, 3, STAFF);
  }
  const firstX = 190;
  const stepX = 92;
  NOTES.forEach((note, i) => drawNote(firstX + i * stepX, note));

  // Note names under the staff, beats in smaller grey type beneath them.
  NOTES.forEach((note, i) => {
    const x = firstX + i * stepX;
    drawText(note.name, x, 706, 4, INK);
    drawText(note.beats, x, 744, 3, MUTED);
  });

  // Footer: one quiet line, secondary to the notes and the number.
  fillRect(172, 826, 680, 2, RULE);
  drawText("SYMPHONY PRELUDE · ZEENOUTH.AI", 512, 856, 4, MUTED);
}

// ---------------------------------------------------------------------- main
function main(): void {
  render();
  const out = process.env.OUTPUT_PATH ?? process.argv[2] ?? "/output/entry.png";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const png = encodePNG(W, H, px);
  fs.writeFileSync(out, png);
  console.log(`wrote ${out}: ${png.length} bytes, ${W}x${H}`);
}

main();
