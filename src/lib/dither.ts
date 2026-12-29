// The page's background: a faint grid of dots behind the content, thickening
// into drifts of mist away from it. One color, shaded with ordered dithering.

const PIXEL = 2; // CSS pixels to a dot
const GRID = 1 / 64; // the lightest shade there is: one dot in every 8x8 tile
const MIST = 0.5; // how dense the mist can get
// How far the noise stretches past full and empty, for solid drifts with real gaps between
const THICKEST = 1.1;
const THINNEST = 0.4;
const CLEARING = 24; // CSS pixels around the content before the mist starts
const FADE = 420; // and how many more until it's at its thickest
// Dots right behind the text are fainter, so they don't read as punctuation
const FAINT = 0.45;

/** An 8x8 Bayer matrix: the order in which the dots of each tile fill in, from 0 to 1. */
const BAYER = Array.from({ length: 64 }, (_, i) => {
  let order = 0;
  for (let bit = 0; bit < 3; bit++) {
    const x = (i >> bit) & 1;
    const y = (i >> (bit + 3)) & 1;
    order = order * 4 + (x ^ y) * 2 + y;
  }
  return (order + 0.5) / 64;
});

const smooth = (t: number) => t * t * (3 - 2 * t);

function hash(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 2 ** 32;
}

/** Smooth noise from 0 to 1. */
function noise(x: number, y: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smooth(x - i);
  const v = smooth(y - j);
  const top = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u;
  const bottom = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
  return top + (bottom - top) * v;
}

/** Keep a canvas filled with the texture, in its own CSS color, thinning out around the content. */
export function mountDither(canvas: HTMLCanvasElement, content: HTMLElement): void {
  const context = canvas.getContext('2d');
  const parent = canvas.parentElement;
  if (!context || !parent) return;

  const draw = () => {
    const cols = Math.ceil(parent.clientWidth / PIXEL);
    const rows = Math.ceil(parent.clientHeight / PIXEL);
    if (!cols || !rows) return;
    canvas.width = cols;
    canvas.height = rows;
    canvas.style.width = `${cols * PIXEL}px`;
    canvas.style.height = `${rows * PIXEL}px`;

    // The texture stays put while the page scrolls. That's fine for the clearing: a
    // page long enough to scroll has nothing but content from top to bottom.
    const { left, right, bottom } = content.getBoundingClientRect();
    const contentBottom = bottom + scrollY;

    const [r, g, b] = getComputedStyle(canvas).color.match(/\d+/g)!.map(Number);
    const image = context.createImageData(cols, rows);
    for (let row = 0; row < rows; row++) {
      const y = row * PIXEL;
      const dy = Math.max(0, y - contentBottom);
      for (let col = 0; col < cols; col++) {
        const x = col * PIXEL;
        const dx = Math.max(left - x, 0, x - right);
        const distance = Math.sqrt(dx * dx + dy * dy);
        const away = smooth(Math.min(1, Math.max(0, (distance - CLEARING) / FADE)));
        const threshold = BAYER[(row % 8) * 8 + (col % 8)];
        if (threshold >= GRID) {
          // Most dots stay empty however thick the mist, so skip the noise for those
          if (threshold >= GRID + away * MIST * THICKEST) continue;
          const drift = (noise(x / 340, y / 340) + 0.5 * noise(x / 150 + 7, y / 150 + 3) + 0.25 * noise(x / 70 + 2, y / 70 + 9)) / 1.75;
          if (threshold >= GRID + away * MIST * (THICKEST * drift - THINNEST * (1 - drift))) continue;
        }
        const i = (row * cols + col) * 4;
        image.data[i] = r;
        image.data[i + 1] = g;
        image.data[i + 2] = b;
        image.data[i + 3] = 255 * (FAINT + (1 - FAINT) * away);
      }
    }
    context.putImageData(image, 0, 0);
  };

  // Also draws the first time
  const observer = new ResizeObserver(draw);
  observer.observe(parent);
  observer.observe(content);
  new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => requestAnimationFrame(draw));
}
