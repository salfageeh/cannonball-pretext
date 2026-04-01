// ─── Pretext via unpkg ───────────────────────────────────────────────────────
import { prepareWithSegments, layoutNextLine } from
  'https://unpkg.com/@chenglou/pretext@latest/dist/layout.js';

// ─── Poem ────────────────────────────────────────────────────────────────────
const POEM = `Cannonball!
The summer called, it hollered loud,
"Come on in, don't be a crowd!"
So I ran and leaped and left the dock
And forgot to take off my left sock.
The water grabbed me, cold and bright,
It tickled, fizzled, felt just right,
The bubbles rushed past both my ears
And washed away my wintertime fears.
I sank down slow past wiggling weeds,
Past goggle-eyed fish doing fishy deeds,
Past a popsicle stick from 1984
And a sandal that someone won't look for anymore.
Then up I shot like a summer rocket,
With a crawdad stuffed in my pocket,
I gasped and grinned and shook my hair
And flung the wet on everyone there.
And they hollered "Hey!" and I hollered "Sorry!"
(But honestly, friends, I wasn't too worried.)
'Cause summer's too short and the sun's too bright
To stay on the dock and stay clean and stay right.
So CANNONBALL, kid. Just go.`;

// ─── Config ──────────────────────────────────────────────────────────────────
const FONT_SIZE   = 18;
const LINE_HEIGHT = FONT_SIZE * 1.6;
const FONT        = `italic ${FONT_SIZE}px 'IM Fell English', serif`;
const PAD         = 90;   // canvas edge padding (lots of buffer)
const SILO_GAP    = 28;   // px gap between silhouette and text
const MIN_COL     = 70;   // minimum column width to bother rendering into

// ─── Canvas setup ────────────────────────────────────────────────────────────
const canvas = document.getElementById('c');
const ctx    = canvas.getContext('2d');

window.addEventListener('resize', () => {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
  render();
});

// ─── Image loading ───────────────────────────────────────────────────────────
function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload  = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

// ─── Silhouette sampling ─────────────────────────────────────────────────────
// Returns { left[y], right[y] } — leftmost and rightmost non-black pixel per row.
// "Black" = r<45 && g<45 && b<45 (the JPEG bg).
function buildSilhouetteMap(img) {
  const off  = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
  const octx = off.getContext('2d');
  octx.drawImage(img, 0, 0);
  const { data, width, height } = octx.getImageData(0, 0, img.naturalWidth, img.naturalHeight);

  const left  = new Float32Array(height).fill(width);   // leftmost fg pixel
  const right = new Float32Array(height).fill(-1);      // rightmost fg pixel

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] > 45 || data[i+1] > 45 || data[i+2] > 45) {
        left[y] = x;
        break;
      }
    }
    for (let x = width - 1; x >= 0; x--) {
      const i = (y * width + x) * 4;
      if (data[i] > 45 || data[i+1] > 45 || data[i+2] > 45) {
        right[y] = x;
        break;
      }
    }
  }
  return { left, right };
}

// ─── Draggable state ─────────────────────────────────────────────────────────
let charImg, bgImg, silhouette;
let charW, charH, charX, charY;
let dragging = false, dragOffX = 0, dragOffY = 0;

canvas.addEventListener('mousedown', e => {
  const { offsetX: mx, offsetY: my } = e;
  if (mx >= charX && mx <= charX + charW && my >= charY && my <= charY + charH) {
    anim = null; // cancel any running animation
    dragging = true;
    dragOffX = mx - charX;
    dragOffY = my - charY;
    document.getElementById('hint').style.display = 'none';
  }
});
canvas.addEventListener('mousemove', e => {
  if (!dragging) return;
  charX = e.offsetX - dragOffX;
  charY = e.offsetY - dragOffY;
  render();
});
canvas.addEventListener('mouseup',   () => { dragging = false; });
canvas.addEventListener('mouseleave',() => { dragging = false; });

canvas.addEventListener('touchstart', e => {
  const t = e.touches[0];
  const r = canvas.getBoundingClientRect();
  const mx = t.clientX - r.left, my = t.clientY - r.top;
  if (mx >= charX && mx <= charX + charW && my >= charY && my <= charY + charH) {
    dragging = true; dragOffX = mx - charX; dragOffY = my - charY;
    document.getElementById('hint').style.display = 'none';
    e.preventDefault();
  }
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  if (!dragging) return;
  const t = e.touches[0];
  const r = canvas.getBoundingClientRect();
  charX = t.clientX - r.left - dragOffX;
  charY = t.clientY - r.top  - dragOffY;
  render();
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', () => { dragging = false; });

// ─── Animation ───────────────────────────────────────────────────────────────
let anim = null; // { startTime, fromX, fromY, toX, toY, duration, onDone }

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

function runAnim(frame) {
  if (!anim) return;
  const t = Math.min((frame - anim.startTime) / anim.duration, 1);
  charX = anim.fromX + (anim.toX - anim.fromX) * easeInOut(t);
  charY = anim.fromY + (anim.toY - anim.fromY) * easeInOut(t);
  render();
  if (t < 1) {
    requestAnimationFrame(runAnim);
  } else {
    const done = anim.onDone;
    anim = null;
    if (done) done();
  }
}

function startAnim(toX, toY, duration, onDone) {
  anim = { startTime: performance.now(), fromX: charX, fromY: charY, toX, toY, duration, onDone };
  requestAnimationFrame(runAnim);
}

function centerPos() {
  return {
    x: Math.round((canvas.width  - charW) / 2),
    y: Math.round((canvas.height - charH) / 2),
  };
}

function triggerSweep() {
  const W = canvas.width, H = canvas.height;
  // Jump to top-right (off-screen)
  charX =  W - charW * 0.15;
  charY = -charH * 0.75;
  render();

  // Sweep to bottom-left (off-screen), then return to center
  startAnim(
    -charW * 0.75, H - charH * 0.25,
    1800,
    () => {
      const c = centerPos();
      startAnim(c.x, c.y, 700, null);
    }
  );
}

// ─── Slot computation ────────────────────────────────────────────────────────
// For a given canvas-y (midline), return an array of {x, width} slots for text.
function getSlotsAtY(canvasY, W) {
  const scaleY = charImg.naturalHeight / charH;
  const scaleX = charImg.naturalWidth  / charW;

  const inCharVertically = canvasY >= charY && canvasY <= charY + charH;

  if (!inCharVertically) {
    // Full-width slot
    return [{ x: PAD, width: W - PAD * 2 }];
  }

  const imgRow  = Math.min(Math.floor((canvasY - charY) * scaleY), silhouette.left.length - 1);
  const imgLeft = silhouette.left[imgRow];
  const imgRight= silhouette.right[imgRow];

  // Fully-background row → full width
  if (imgLeft >= charImg.naturalWidth || imgRight < 0) {
    return [{ x: PAD, width: W - PAD * 2 }];
  }

  const canvasLeft  = charX + imgLeft  / scaleX;
  const canvasRight = charX + imgRight / scaleX;

  const slots = [];

  // Left slot: PAD → silhouette left edge
  const leftW = canvasLeft - SILO_GAP - PAD;
  if (leftW >= MIN_COL) slots.push({ x: PAD, width: leftW });

  // Right slot: silhouette right edge → W-PAD
  const rightX = canvasRight + SILO_GAP;
  const rightW = (W - PAD) - rightX;
  if (rightW >= MIN_COL) slots.push({ x: rightX, width: rightW });

  // If both slots are too narrow (character near edges), skip row entirely
  return slots;
}

// ─── Layout engine ───────────────────────────────────────────────────────────
// Runs the full layout starting at startY and returns positioned lines.
// Stops once all text is consumed or y exceeds limit.
function computeLines(W, startY, yLimit = Infinity) {
  let cursor = { segmentIndex: 0, graphemeIndex: 0 };
  let y = startY;
  const lines = [];

  while (y < yLimit) {
    const slots = getSlotsAtY(y + LINE_HEIGHT * 0.4, W);

    if (slots.length === 0) { y += LINE_HEIGHT; continue; }

    let done = false;
    for (const slot of slots) {
      const line = layoutNextLine(prepared, cursor, slot.width);
      if (line === null) { done = true; break; }
      lines.push({ text: line.text, x: slot.x, y });
      cursor = line.end;
    }
    if (done) break;
    y += LINE_HEIGHT;
  }

  return lines;
}

// ─── Render ──────────────────────────────────────────────────────────────────
let prepared = null;

function render() {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // 1. Background
  ctx.drawImage(bgImg, 0, 0, W, H);

  // 2. Character
  ctx.drawImage(charImg, charX, charY, charW, charH);

  if (!prepared) return;

  // 3. Dry-run at y=0 to measure total text height
  const dryLines  = computeLines(W, 0);
  const textH     = dryLines.length > 0
    ? (dryLines[dryLines.length - 1].y + LINE_HEIGHT) - dryLines[0].y
    : 0;

  // Vertically center the text block, respecting PAD
  const startY = Math.max(PAD, Math.round((H - textH) / 2));
  const offset = startY; // dryLines all started from y=0

  // 4. Re-run with the centered startY and draw
  const lines = computeLines(W, startY, H + LINE_HEIGHT);

  ctx.font         = FONT;
  ctx.fillStyle    = 'white';
  ctx.textBaseline = 'top';

  for (const { text, x, y } of lines) {
    ctx.fillText(text, x, y);
  }
}

// ─── Init ────────────────────────────────────────────────────────────────────
async function init() {
  [charImg, bgImg] = await Promise.all([
    loadImage('Character dive.png'),
    loadImage('poster background.png'),
  ]);

  silhouette = buildSilhouetteMap(charImg);

  // Scale character: 70% of viewport height, preserve aspect
  charH = Math.round(window.innerHeight * 0.70);
  charW = Math.round(charH * (charImg.naturalWidth / charImg.naturalHeight));

  // Center on screen
  charX = Math.round((window.innerWidth  - charW) / 2);
  charY = Math.round((window.innerHeight - charH) / 2);

  prepared = prepareWithSegments(POEM, FONT);

  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
  render();

  // Trigger diagonal sweep 3 s after load
  setTimeout(triggerSweep, 3000);
}

init().catch(console.error);
