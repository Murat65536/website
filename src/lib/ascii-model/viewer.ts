import { Renderer } from './gl';
import { loadModel } from './model';
import { lookAt, multiply, perspective, scaleTranslate, type Vec3 } from './math';

const COLS = 96;
const ROWS = 40;
const SUPERSAMPLING = 3;
const FOV = (40 * Math.PI) / 180;
const DISTANCE = 1.0;
const SPIN_SPEED = 0.3; // radians per second
const DRAG_SPEED = 0.01; // radians per CSS pixel
const MAX_PITCH = 1.2;
// Sparse to dense, darkest to brightest on a dark background
const RAMP = ' .,:;i1tfLCG08@';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`could not load ${src}`));
    image.src = src;
  });
}

/** Spin a model in a <pre>, drawn as ASCII in the page's own text color. */
export async function mountAsciiModel(pre: HTMLElement): Promise<void> {
  const { model: modelUrl, baseColor, emissive } = pre.dataset;
  const [model, baseImage, emissiveImage] = await Promise.all([
    loadModel(modelUrl!),
    loadImage(baseColor!),
    loadImage(emissive!),
  ]);
  const renderer = Renderer.create(model, baseImage, emissiveImage);
  if (!renderer) {
    // Without WebGL there's nothing to show, credit included
    pre.closest('figure')!.hidden = true;
    return;
  }

  // Unit diagonal centered on the origin
  const modelMatrix = scaleTranslate(1 / model.diagonal, [-model.center[0], -model.center[1], -model.center[2]]);
  const width = COLS * SUPERSAMPLING;
  const height = ROWS * SUPERSAMPLING;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let yaw = 0.6;
  let pitch = 0.12;
  let cellAspect = 0.5;
  const cellLight = new Float32Array(COLS * ROWS);
  const cellCoverage = new Float32Array(COLS * ROWS);
  const range = { lo: 0, hi: 0 };
  let darkText = false;

  const measure = () => {
    const style = getComputedStyle(pre);
    // Glyph width over line height, so the projection can undo the cells' tall shape
    const probe = document.createElement('span');
    probe.textContent = 'M'.repeat(COLS);
    pre.append(probe);
    cellAspect = probe.getBoundingClientRect().width / COLS / parseFloat(style.lineHeight);
    probe.remove();
    const [r, g, b] = style.color.match(/\d+/g)!.map(Number);
    darkText = 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
    if (still) draw();
  };

  const draw = () => {
    const eye: Vec3 = [
      DISTANCE * Math.cos(pitch) * Math.sin(yaw),
      DISTANCE * Math.sin(pitch),
      DISTANCE * Math.cos(pitch) * Math.cos(yaw),
    ];
    const projection = perspective(FOV, (COLS * cellAspect) / ROWS, 0.01, 100);
    const pixels = renderer.render(width, height, {
      viewProjection: multiply(projection, lookAt(eye, [0, 0, 0], [0, 1, 0])),
      model: modelMatrix,
      cameraPosition: eye,
      // A headlight, as in dcat
      lightDirection: eye,
    });

    const lit: number[] = [];
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        let light = 0;
        let coverage = 0;
        for (let sy = 0; sy < SUPERSAMPLING; sy++) {
          // readPixels returns the bottom row first
          let i = ((height - 1 - (row * SUPERSAMPLING + sy)) * width + col * SUPERSAMPLING) * 4;
          for (let sx = 0; sx < SUPERSAMPLING; sx++, i += 4) {
            if (!pixels[i + 3]) continue;
            coverage++;
            light += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
          }
        }
        const cell = row * COLS + col;
        cellCoverage[cell] = coverage / SUPERSAMPLING ** 2;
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

    let text = '';
    for (let cell = 0; cell < ROWS * COLS; cell++) {
      const level = Math.min(1, Math.max(0, (cellLight[cell] - range.lo) / span));
      // Ink stands for light on a dark page and for shadow on a light one; the
      // floor keeps the darkest parts of the model from vanishing
      const ink = (0.08 + 0.92 * (darkText ? 1 - level : level)) * cellCoverage[cell];
      text += RAMP[Math.round(ink * (RAMP.length - 1))];
      if (cell % COLS === COLS - 1) text += '\n';
    }
    pre.textContent = text;
  };

  measure();
  // Follow theme switches and font loading
  new MutationObserver(measure).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => requestAnimationFrame(measure));
  document.fonts?.ready.then(measure);

  // Drag to turn the model; it holds still while held
  let drag: { x: number; y: number; id: number } | null = null;
  let pending = false;
  pre.addEventListener('pointerdown', (event) => {
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
    pre.setPointerCapture(event.pointerId);
  });
  pre.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    yaw -= (event.clientX - drag.x) * DRAG_SPEED;
    pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch + (event.clientY - drag.y) * DRAG_SPEED));
    drag.x = event.clientX;
    drag.y = event.clientY;
    // Without the spin loop running, draw on the next frame
    if (still && !pending) {
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        draw();
      });
    }
  });
  const release = () => (drag = null);
  pre.addEventListener('pointerup', release);
  pre.addEventListener('pointercancel', release);

  if (still) return;

  let visible = false;
  let last = 0;
  const frame = (time: number) => {
    if (!visible) return;
    if (!drag && last) yaw += (SPIN_SPEED * Math.min(100, time - last)) / 1000;
    last = time;
    draw();
    requestAnimationFrame(frame);
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = 0;
    if (visible) requestAnimationFrame(frame);
  }).observe(pre);
}
