// Big-screen effects drawn on canvas: the chequered flag for the transition to the podium
// and the finish chequered flag on each driver's row. Approved in the lab (/lab).

const PAPEL = [242, 238, 230], NOITE = [11, 10, 9];
const clamp = (x) => Math.max(0, Math.min(1, x));

/** pal (optional) = { light: [r,g,b], dark: [r,g,b] } for flags in a brand's colors. */
function shade(dark, light, lift, pal) {
  const col = dark
    ? (pal?.dark ?? NOITE).map((x) => Math.max(0, Math.min(255, x + lift * Math.max(0, light))))
    : (pal?.light ?? PAPEL).map((x) => Math.min(255, x * (0.78 + 0.2 * light)));
  return `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
}

function quad(ctx, vx, vy, a, b, c, d, rgb, lw) {
  ctx.fillStyle = rgb; ctx.strokeStyle = rgb; ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(vx[a], vy[a]); ctx.lineTo(vx[b], vy[b]); ctx.lineTo(vx[c], vy[c]); ctx.lineTo(vx[d], vy[d]);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}

// ---------------------------------------------------------------------------------------------
// Transition: a waving flag that sweeps across the screen in an arc (2 s) and covers everything halfway.
// ---------------------------------------------------------------------------------------------
const W = 1920, H = 1080;
export const FLAG_MS = 2000;                       // sweep duration
export const FLAG_SWAP_MS = FLAG_MS / 2;           // moment when the screen is fully covered
const CELL = 215, FW = W * 1.15, FH = H * 1.45, TOP = -H * 0.22;
const NX = Math.ceil(FW / CELL) + 1, NY = Math.ceil(FH / CELL) + 1;
const R = W * 2;                                   // arc radius
const CX = W / 2, CY = TOP + FH / 2;
const THETA0 = Math.asin(2400 / R);                // starts fully off-screen
const easeSine = (p) => (1 - Math.cos(Math.PI * p)) / 2;

/** Draws the transition flag `age` ms after it starts. Returns false when finished. */
export function drawTransitionFlag(ctx, age, pal) {
  ctx.clearRect(0, 0, W, H);
  const p = age / FLAG_MS;
  if (p <= 0) return true;
  if (p >= 1) return false;
  const th = THETA0 * (1 - 2 * easeSine(p));      // enters from the right, exits to the left
  const cx = CX + R * Math.sin(th), cy = CY + R * (1 - Math.cos(th));
  const cos = Math.cos(th), sin = Math.sin(th);
  const vx = [], vy = [], sh = [];
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const u = i * CELL, v = j * CELL;
      const ph = u * 0.0042 + v * 0.0015 - age * 0.011;
      const ph2 = u * 0.009 - v * 0.003 - age * 0.016;
      const z = Math.sin(ph) + 0.35 * Math.sin(ph2);
      const free = 0.4 + 0.6 * (i / (NX - 1));     // pole side waves less
      const lx = -FW / 2 + u + z * 56 * free, ly = -FH / 2 + v + z * 120 * free;
      vx.push(cx + lx * cos - ly * sin);
      vy.push(cy + lx * sin + ly * cos);
      sh.push(Math.cos(ph) * 0.8 + 0.35 * Math.cos(ph2));
    }
  }
  for (let j = 0; j < NY - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
      const xs = [vx[a], vx[b], vx[c], vx[d]], ys = [vy[a], vy[b], vy[c], vy[d]];
      if (Math.max(...xs) < -10 || Math.min(...xs) > W + 10 || Math.max(...ys) < -10 || Math.min(...ys) > H + 10) continue;
      quad(ctx, vx, vy, a, b, c, d, shade((i + j) % 2 === 0, (sh[a] + sh[b] + sh[c] + sh[d]) / 4, 34, pal), 1.5);
    }
  }
  return true;
}

/** Waving chequered cloth (no mask) covering the rectangle x,y,w,h. Also used in the results
 *  image. `age` freezes the wave at an instant; `amp` controls the strength of the folds. */
export function drawCloth(ctx, x, y, w, h, cell, age = 1200, amp = 1, pal) {
  const nx = Math.ceil(w / cell) + 2, ny = Math.ceil(h / cell) + 2;
  const vx = [], vy = [], sh = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i * cell - cell, v = j * cell - cell;
      const ph = u * (0.5 / cell) + v * (0.35 / cell) - age * 0.011;
      const ph2 = u * (1.1 / cell) - v * (0.8 / cell) - age * 0.017;
      const z = (Math.sin(ph) + 0.35 * Math.sin(ph2)) * amp;
      vx.push(x + u + z * cell * 0.22); vy.push(y + v + z * cell * 0.32);
      sh.push((Math.cos(ph) * 0.8 + 0.3 * Math.cos(ph2)) * amp);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
      quad(ctx, vx, vy, a, b, c, d, shade((i + j) % 2 === 0, (sh[a] + sh[b] + sh[c] + sh[d]) / 4, 50, pal), 1.2);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Finish: a waving flag that emerges from the left edge, behind the driver's number and name,
// clipped by a gradient that fades to the right. Stays on the row after the driver crosses.
// ---------------------------------------------------------------------------------------------
const CELLR = 42;
export const ROW_FLAG_PAD = 14;                    // vertical canvas padding (the wave is clipped to the row)
const PW = 470;                                    // mark width
const SURGE_MS = 700;
const ALPHA = 0.45;

/** `age` in ms since the driver crossed; w/h = canvas size (h includes the padding). */
export function drawRowFlag(ctx, w, h, age, pal) {
  ctx.clearRect(0, 0, w, h);
  const amp = 0.35 + 0.65 * Math.exp(-age / 900);  // waves strongly and calms down smoothly
  const x1 = PW + 40, nx = Math.ceil(x1 / CELLR) + 1, ny = Math.ceil(h / CELLR) + 1;
  const vx = [], vy = [], sh = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i * CELLR, v = j * CELLR - CELLR / 2;
      const ph = u * 0.012 + v * 0.01 - age * 0.011;
      const ph2 = u * 0.027 - v * 0.02 - age * 0.017;
      const z = (Math.sin(ph) + 0.35 * Math.sin(ph2)) * amp;
      vx.push(u + z * 10); vy.push(v + z * 14);
      sh.push((Math.cos(ph) * 0.8 + 0.3 * Math.cos(ph2)) * amp);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
      quad(ctx, vx, vy, a, b, c, d, shade((i + j) % 2 === 0, (sh[a] + sh[b] + sh[c] + sh[d]) / 4, 50, pal), 1.2);
    }
  }
  // mask: the final gradient slides in from the edge (no mask swap at the end)
  const p = 1 - Math.pow(1 - clamp(age / SURGE_MS), 3);
  const edge = p * PW;
  const g = ctx.createLinearGradient(0, 0, w, 0);
  const stop = (x, al) => g.addColorStop(clamp(x / w), `rgba(0,0,0,${clamp(al) * ALPHA})`);
  stop(0, 1); stop(edge - PW * 0.65, 1); stop(edge, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  // don't exceed the row height
  ctx.clearRect(0, 0, w, ROW_FLAG_PAD + 1);
  ctx.clearRect(0, h - ROW_FLAG_PAD, w, ROW_FLAG_PAD);
}
