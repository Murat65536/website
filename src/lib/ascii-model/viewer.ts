import { AsciiScreen } from './ascii';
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
  const renderer = Renderer.create([model], baseImage, emissiveImage);
  if (!renderer) {
    // Without WebGL there's nothing to show, credit included
    pre.closest('figure')!.hidden = true;
    return;
  }

  // Unit diagonal centered on the origin
  const modelMatrix = scaleTranslate(1 / model.diagonal, [-model.center[0], -model.center[1], -model.center[2]]);
  const screen = new AsciiScreen(pre, { cols: COLS, rows: ROWS, supersampling: SUPERSAMPLING });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let yaw = 0.6;
  let pitch = 0.12;

  const draw = () => {
    const eye: Vec3 = [
      DISTANCE * Math.cos(pitch) * Math.sin(yaw),
      DISTANCE * Math.sin(pitch),
      DISTANCE * Math.cos(pitch) * Math.cos(yaw),
    ];
    const projection = perspective(FOV, screen.aspect, 0.01, 100);
    screen.show(
      renderer.render(screen.width, screen.height, {
        viewProjection: multiply(projection, lookAt(eye, [0, 0, 0], [0, 1, 0])),
        cameraPosition: eye,
        // A headlight, as in dcat
        lightDirection: eye,
        draws: [{ mesh: 0, model: modelMatrix }],
      }),
    );
  };

  // The spin loop redraws on its own; a still frame needs redrawing by hand
  if (still) {
    screen.onChange(draw);
    draw();
  }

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
