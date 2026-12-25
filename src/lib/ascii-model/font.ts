import type { Model } from './model';

// A 5x7 pixel font, just the digits a 404 needs
const FONT: Record<string, string[]> = {
  '0': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '..###'],
};

export const GLYPH_COLS = 5;
export const GLYPH_ROWS = 7;

function lit(ch: string): (x: number, y: number) => boolean {
  const glyph = FONT[ch];
  if (!glyph) throw new Error(`no glyph for ${ch}`);
  return (x, y) => y >= 0 && y < GLYPH_ROWS && x >= 0 && x < GLYPH_COLS && glyph[y][x] === '#';
}

/** A glyph's solid parts as boxes, one per horizontal run of cells, centred on the glyph. */
export function glyphBoxes(ch: string): { halfWidth: number; x: number; y: number }[] {
  const isLit = lit(ch);
  const boxes = [];
  for (let y = 0; y < GLYPH_ROWS; y++) {
    for (let x = 0; x < GLYPH_COLS; x++) {
      if (!isLit(x, y) || isLit(x - 1, y)) continue;
      let end = x;
      while (isLit(end + 1, y)) end++;
      boxes.push({
        halfWidth: (end - x + 1) / 2,
        x: (x + end + 1) / 2 - GLYPH_COLS / 2,
        // Rows count down from the top; y points up
        y: GLYPH_ROWS / 2 - y - 0.5,
      });
    }
  }
  return boxes;
}

/**
 * A glyph extruded into blocks, one unit per cell and centred on the origin,
 * keeping only the faces that can be seen so the blocks read as one shape.
 */
export function glyphMesh(ch: string, depth = 1.5): Model {
  const isLit = lit(ch);
  const vertices: number[] = [];
  const indices: number[] = [];
  // A quad from four corners, counter-clockwise seen from outside
  const quad = (corners: number[][], normal: number[]) => {
    const base = vertices.length / 8;
    for (const [x, y, z] of corners) vertices.push(x, y, z, ...normal, 0, 0);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let y = 0; y < GLYPH_ROWS; y++) {
    for (let x = 0; x < GLYPH_COLS; x++) {
      if (!isLit(x, y)) continue;
      const x0 = x - GLYPH_COLS / 2;
      const x1 = x0 + 1;
      const y1 = GLYPH_ROWS / 2 - y;
      const y0 = y1 - 1;
      const [z0, z1] = [-depth / 2, depth / 2];
      quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]);
      quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]);
      if (!isLit(x - 1, y)) quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]);
      if (!isLit(x + 1, y)) quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]);
      if (!isLit(x, y - 1)) quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]);
      if (!isLit(x, y + 1)) quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]);
    }
  }

  return {
    vertices: new Float32Array(vertices),
    indices: new Uint16Array(indices),
    center: [0, 0, 0],
    diagonal: Math.hypot(GLYPH_COLS, GLYPH_ROWS, depth),
  };
}
