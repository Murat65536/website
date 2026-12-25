// Turning rendered frames into ASCII text in a <pre>, in the page's own text color.

// Sparse to dense, darkest to brightest on a dark background
const RAMP = ' .,:;i1tfLCG08@';

export interface AsciiOptions {
  cols: number;
  rows: number;
  supersampling: number;
  /**
   * Keep the surfaces facing the light densest on either page, so shapes read as
   * solid. Otherwise ink stands for shadow on a light page, as a drawing would.
   */
  solid?: boolean;
}

export class AsciiScreen {
  readonly width: number;
  readonly height: number;
  private cellAspect = 0.5;
  private darkText = false;
  private cellLight: Float32Array;
  private cellCoverage: Float32Array;
  private range = { lo: 0, hi: 0 };
  private listeners: (() => void)[] = [];

  constructor(private pre: HTMLElement, private options: AsciiOptions) {
    const { cols, rows, supersampling } = options;
    this.width = cols * supersampling;
    this.height = rows * supersampling;
    this.cellLight = new Float32Array(cols * rows);
    this.cellCoverage = new Float32Array(cols * rows);
    const remeasure = () => {
      this.measure();
      for (const listener of this.listeners) listener();
    };
    this.measure();
    // Follow theme switches and font loading
    new MutationObserver(remeasure).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => requestAnimationFrame(remeasure));
    document.fonts?.ready.then(remeasure);
  }

  /** Called after the theme or font changes, for scenes that don't redraw on their own */
  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** Width over height of the whole screen, for the projection */
  get aspect(): number {
    return (this.options.cols * this.cellAspect) / this.options.rows;
  }

  private measure(): void {
    const style = getComputedStyle(this.pre);
    // Glyph width over line height, so the projection can undo the cells' tall shape
    const probe = document.createElement('span');
    probe.textContent = 'M'.repeat(this.options.cols);
    this.pre.append(probe);
    this.cellAspect = probe.getBoundingClientRect().width / this.options.cols / parseFloat(style.lineHeight);
    probe.remove();
    const [r, g, b] = style.color.match(/\d+/g)!.map(Number);
    this.darkText = 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
  }

  /** Show a frame of RGBA pixels, bottom row first, as text. */
  show(pixels: Uint8Array): void {
    const { cols, rows, supersampling: ss } = this.options;
    const { width, height, cellLight, cellCoverage, range } = this;
    const lit: number[] = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        let light = 0;
        let coverage = 0;
        for (let sy = 0; sy < ss; sy++) {
          // readPixels returns the bottom row first
          let i = ((height - 1 - (row * ss + sy)) * width + col * ss) * 4;
          for (let sx = 0; sx < ss; sx++, i += 4) {
            if (!pixels[i + 3]) continue;
            coverage++;
            light += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
          }
        }
        const cell = row * cols + col;
        cellCoverage[cell] = coverage / ss ** 2;
        cellLight[cell] = coverage ? light / coverage / 255 : 0;
        if (cellCoverage[cell] >= 0.5) lit.push(cellLight[cell]);
      }
    }

    // Stretch the frame's brightness over the whole ramp, ignoring outliers,
    // and ease the range between frames so the shading doesn't flicker
    if (lit.length) {
      lit.sort((a, b) => a - b);
      const lo = lit[Math.floor(lit.length * 0.03)];
      const hi = lit[Math.floor(lit.length * 0.97)];
      const ease = range.hi ? 0.1 : 1;
      range.lo += (lo - range.lo) * ease;
      range.hi += (hi - range.hi) * ease;
    }
    const span = Math.max(0.05, range.hi - range.lo);
    const shadowInk = this.darkText && !this.options.solid;

    let text = '';
    for (let cell = 0; cell < rows * cols; cell++) {
      const level = Math.min(1, Math.max(0, (cellLight[cell] - range.lo) / span));
      // The floor keeps the darkest parts of a model from vanishing
      const ink = (0.08 + 0.92 * (shadowInk ? 1 - level : level)) * cellCoverage[cell];
      text += RAMP[Math.round(ink * (RAMP.length - 1))];
      if (cell % cols === cols - 1) text += '\n';
    }
    this.pre.textContent = text;
  }
}
