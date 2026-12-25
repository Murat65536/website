import { Box, Edge, World, type Body } from 'planck';
import { AsciiScreen } from './ascii';
import { glyphBoxes, glyphMesh, GLYPH_ROWS } from './font';
import { Renderer } from './gl';
import { lookAt, multiply, normalize, perspective, placeInPlane, type Vec3 } from './math';

const COLS = 96;
const ROWS = 32;
const SUPERSAMPLING = 3;
const FOV = (30 * Math.PI) / 180;
const PITCH = 0.12; // looking down a little, to see the tops of the digits
const WIDTH = 38; // across the view, in font cells
const DEPTH = 1.5;
const GRAVITY = -35;
const STEP = 1 / 60;
const CHARS = ['4', '0'];
// Two 4s for every 0, in random order, one every so often
const FOURS = 8;
const ZEROS = 4;
const DROP_EVERY = 1.1; // seconds
// Each digit a little lighter or darker than the last, so neighbours stand apart
const SHADE_MIN = 0.55;
// Light mostly from the front, so the faces are drawn densest, with a little
// from the upper left to set the tops and sides apart
const LIGHT: Vec3 = normalize([-0.3, 0.45, 1]);

/** Drop 4s and 0s into a <pre>, where they land, tumble and pile up. */
export function mountAsciiPile(pre: HTMLElement): void {
  const renderer = Renderer.create(CHARS.map((ch) => glyphMesh(ch, DEPTH)));
  if (!renderer) throw new Error('no WebGL');
  const screen = new AsciiScreen(pre, { cols: COLS, rows: ROWS, supersampling: SUPERSAMPLING, solid: true });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const world = new World({ gravity: { x: 0, y: GRAVITY } });
  // A floor along the bottom of the view and walls just inside its sides
  const half = WIDTH / 2 - 1;
  const ground = world.createBody();
  ground.createFixture(new Edge({ x: -half, y: 0 }, { x: half, y: 0 }), { friction: 0.6 });
  ground.createFixture(new Edge({ x: -half, y: 0 }, { x: -half, y: 500 }));
  ground.createFixture(new Edge({ x: half, y: 0 }, { x: half, y: 500 }));

  const digits: { body: Body; mesh: number; shade: number }[] = [];
  const drop = (ch: string, x: number, y: number, angle: number, spin: number) => {
    const body = world.createDynamicBody({ position: { x, y }, angle });
    for (const box of glyphBoxes(ch)) {
      body.createFixture(new Box(box.halfWidth, 0.5, { x: box.x, y: box.y }), {
        density: 1,
        friction: 0.6,
        restitution: 0.05,
      });
    }
    body.setAngularVelocity(spin);
    // Stepping by the golden ratio spreads the shades out, never repeating
    const shade = SHADE_MIN + (1 - SHADE_MIN) * ((digits.length * 0.618034) % 1);
    digits.push({ body, mesh: CHARS.indexOf(ch), shade });
  };
  const random = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

  // Frame the view so the floor sits on its bottom edge and the walls on its sides
  let camera = { eye: [0, 0, 0] as Vec3, target: [0, 0, 0] as Vec3 };
  let top = 0;
  const frame = () => {
    const d = WIDTH / 2 / (Math.tan(FOV / 2) * screen.aspect);
    // The lowest ray of the view meets the digits' front faces at the floor
    const targetY = (d * Math.cos(PITCH) - DEPTH / 2) * Math.tan(PITCH + FOV / 2) - d * Math.sin(PITCH);
    camera = {
      target: [0, targetY, 0],
      eye: [0, targetY + d * Math.sin(PITCH), d * Math.cos(PITCH)],
    };
    top = targetY + d * Math.tan(FOV / 2);
  };
  const spawnHeight = () => top + GLYPH_ROWS;

  const draw = () => {
    frame();
    const projection = perspective(FOV, screen.aspect, 1, 1000);
    screen.show(
      renderer.render(screen.width, screen.height, {
        viewProjection: multiply(projection, lookAt(camera.eye, camera.target, [0, 1, 0])),
        cameraPosition: camera.eye,
        lightDirection: LIGHT,
        draws: digits.map(({ body, mesh, shade }) => {
          const { x, y } = body.getPosition();
          return { mesh, shade, model: placeInPlane(x, y, body.getAngle()) };
        }),
      }),
    );
  };

  // What's still to fall, and when, in seconds of simulated time
  frame();
  const deck = [...'4'.repeat(FOURS), ...'0'.repeat(ZEROS)];
  // Shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const schedule = deck.map((ch, i) => ({
    at: i * DROP_EVERY,
    run: () => drop(ch, random(-half + 4, half - 4), spawnHeight(), random(-0.7, 0.7), random(-2, 2)),
  }));
  let clock = 0;

  const advance = () => {
    while (schedule.length && schedule[0].at <= clock) schedule.shift()!.run();
    world.step(STEP);
    clock += STEP;
  };
  const settled = () => !schedule.length && digits.every(({ body }) => !body.isAwake());
  // Run until everything rests, without drawing, up to a limit
  const settle = (limit: number) => {
    for (let i = 0; i < limit && !settled(); i++) advance();
  };

  if (still) {
    // Show only how it ends
    settle(60 / STEP);
    draw();
    screen.onChange(draw);
    return;
  }

  // Animate while anything moves and the view is on screen; once the pile
  // rests, stop for good
  let visible = false;
  let running = false;
  let last = 0;
  let lag = 0;
  const tick = (time: number) => {
    if (!visible) {
      running = false;
      return;
    }
    lag += last ? Math.min(0.1, (time - last) / 1000) : 0;
    last = time;
    for (; lag >= STEP; lag -= STEP) advance();
    draw();
    if (settled()) {
      running = false;
      return;
    }
    requestAnimationFrame(tick);
  };
  const start = () => {
    if (running || !visible) return;
    running = true;
    last = 0;
    requestAnimationFrame(tick);
  };

  screen.onChange(() => running || draw());
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    start();
  }).observe(pre);
}
