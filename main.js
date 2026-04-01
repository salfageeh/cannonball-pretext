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
const LINE_HEIGHT = FONT_SIZE * 1.55;
const FONT        = `italic ${FONT_SIZE}px 'IM Fell English', serif`;
const PAD         = 48;   // canvas edge padding

// ─── Canvas setup ────────────────────────────────────────────────────────────
const canvas = document.getElementById('c');
const ctx    = canvas.getContext('2d');

function resize() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
  render();
}
window.addEventListener('resize', resize);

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
// Returns, for each pixel row (0..imgH-1), the leftmost non-black column
// "black" = r<40 && g<40 && b<40 (the JPEG background).
function buildSilhouetteMap(img) {
  const off    = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
  const octx   = off.getContext('2d');
  octx.drawImage(img, 0, 0);
  const { data, width, height } = octx.getImageData(0, 0, img.naturalWidth, img.naturalHeight);

  const leftEdge = new Float32Array(height).fill(width); // leftmost non-bg pixel per row

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i+1], b = data[i+2];
      // treat dark pixels as background
      if (r > 40 || g > 40 || b > 40) {
        leftEdge[y] = x;
        break;
      }
    }
  }
  return leftEdge;
}

// ─── Draggable state ─────────────────────────────────────────────────────────
let charImg, bgImg, silhouette;
let charW, charH;    // rendered size of character
let charX, charY;    // top-left position on canvas
let dragging = false, dragOffX = 0, dragOffY = 0;

canvas.addEventListener('mousedown', e => {
  const { offsetX: mx, offsetY: my } = e;
  if (mx >= charX && mx <= charX + charW && my >= charY && my <= charY + charH) {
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

// Touch support
canvas.addEventListener('touchstart', e => {
  const t = e.touches[0];
  const rect = canvas.getBoundingClientRect();
  const mx = t.clientX - rect.left, my = t.clientY - rect.top;
  if (mx >= charX && mx <= charX + charW && my >= charY && my <= charY + charH) {
    dragging = true;
    dragOffX = mx - charX;
    dragOffY = my - charY;
    document.getElementById('hint').style.display = 'none';
    e.preventDefault();
  }
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  if (!dragging) return;
  const t = e.touches[0];
  const rect = canvas.getBoundingClientRect();
  charX = t.clientX - rect.left - dragOffX;
  charY = t.clientY - rect.top  - dragOffY;
  render();
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', () => { dragging = false; });

// ─── Render ──────────────────────────────────────────────────────────────────
let prepared = null;

function render() {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // 1. Background
  ctx.drawImage(bgImg, 0, 0, W, H);

  // 2. Character image
  ctx.drawImage(charImg, charX, charY, charW, charH);

  // 3. Build per-row obstacle: where is the left edge of the character silhouette?
  //    silhouette[row] gives leftmost non-bg pixel (0..charImgH).
  //    We need to map from canvas-row → character-image-row.
  const scaleY = charImg.naturalHeight / charH;
  const scaleX = charImg.naturalWidth  / charW;

  // For every canvas row y, compute the right boundary imposed by the character
  // (text must stay to the LEFT of that boundary).
  function charObstacleAtRow(canvasY) {
    // Is this row even inside the character bounding box?
    if (canvasY < charY || canvasY > charY + charH) return null;
    const imgRow = Math.floor((canvasY - charY) * scaleY);
    if (imgRow < 0 || imgRow >= silhouette.length) return null;
    const imgEdge = silhouette[imgRow];
    if (imgEdge >= charImg.naturalWidth) return null; // fully bg row
    // convert image-x back to canvas-x
    const canvasEdge = charX + imgEdge / scaleX;
    return canvasEdge;
  }

  // 4. Lay out poem with Pretext, flowing around the character
  if (!prepared) return;

  ctx.font      = FONT;
  ctx.fillStyle = 'white';
  ctx.textBaseline = 'top';

  let cursor = { segmentIndex: 0, graphemeIndex: 0 };
  let y = PAD;

  while (y < H + LINE_HEIGHT) {
    const obstacle = charObstacleAtRow(y + LINE_HEIGHT * 0.4); // mid-line sample
    let x     = PAD;
    let maxW  = W - PAD * 2;

    if (obstacle !== null) {
      // Text flows to the left of the silhouette
      const available = obstacle - PAD - 8;
      if (available < 60) {
        // Too narrow — skip this line (let text resume below character)
        cursor = advanceCursorByPixels(cursor, 0); // no-op, just skip row
        y += LINE_HEIGHT;
        continue;
      }
      maxW = available;
    }

    const line = layoutNextLine(prepared, cursor, maxW);
    if (line === null) break;

    ctx.fillText(line.text, x, y);
    cursor = line.end;
    y += LINE_HEIGHT;
  }
}

// Helper: when a row is too narrow we still need to advance the cursor.
// We do this by trying with a very small width to consume at least one word,
// or we just keep the cursor where it is and skip the visual row.
function advanceCursorByPixels(cursor, _unused) {
  return cursor; // cursor unchanged; visual row skipped
}

// ─── Init ────────────────────────────────────────────────────────────────────
async function init() {
  [charImg, bgImg] = await Promise.all([
    loadImage('Character dive.png'),
    loadImage('poster background.png'),
  ]);

  silhouette = buildSilhouetteMap(charImg);

  // Scale character to ~40% of canvas height, preserve aspect ratio
  const targetH = Math.round(window.innerHeight * 0.72);
  const aspect  = charImg.naturalWidth / charImg.naturalHeight;
  charH = targetH;
  charW = Math.round(targetH * aspect);

  // Start: character on the right side, vertically centered
  charX = window.innerWidth  - charW - PAD;
  charY = Math.round((window.innerHeight - charH) / 2);

  // Prepare text once (expensive, ~19ms)
  prepared = prepareWithSegments(POEM, FONT);

  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
  render();
}

init().catch(console.error);
