// Dashboard grid maths, no DOM: widgets are boxes { id, x, y, w, h } on a 12-column grid (x, w in columns;
// y, h in rows). Moving or resizing one pushes the ones it lands on down; then everything floats up to
// close the gaps. Used by public/operator/canvas.js and tested in test/grid.test.ts.

export const COLS = 12;
export const MIN_W = 2;
export const MIN_H = 3;

const overlaps = (a, b) => a !== b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A box that fits the grid: whole numbers, inside the 12 columns, not too small. */
export function clampBox(b) {
  const w = Math.max(MIN_W, Math.min(COLS, Math.round(b.w) || MIN_W));
  const h = Math.max(MIN_H, Math.round(b.h) || MIN_H);
  const x = Math.max(0, Math.min(COLS - w, Math.round(b.x) || 0));
  const y = Math.max(0, Math.round(b.y) || 0);
  return { ...b, x, y, w, h };
}

/** Pushes every box that overlaps `moved` below it, and so on down the chain. Changes boxes in place. */
function pushDown(boxes, moved, depth = 0) {
  if (depth > boxes.length) return;
  for (const b of boxes) {
    if (overlaps(moved, b)) {
      b.y = moved.y + moved.h;
      pushDown(boxes, b, depth + 1);
    }
  }
}

/** Floats every box up as far as it goes (top to bottom), except `pinned` (the one being dragged). */
export function compact(boxes, pinned = null) {
  const order = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const b of order) {
    if (b === pinned) continue;
    while (b.y > 0) {
      b.y--;
      if (boxes.some((o) => overlaps(b, o))) { b.y++; break; }
    }
  }
  return boxes;
}

/** Puts box `id` at a new place/size: clamps it, pushes what it lands on, closes the gaps. Returns a new list. */
export function place(boxes, id, patch) {
  const next = boxes.map((b) => ({ ...b }));
  const moved = next.find((b) => b.id === id);
  if (!moved) return next;
  Object.assign(moved, clampBox({ ...moved, ...patch }));
  pushDown(next, moved);
  return compact(next, moved);
}

/** Adds a widget at the bottom, full width of its default size. */
export function add(boxes, id, size = {}) {
  if (boxes.some((b) => b.id === id)) return boxes.map((b) => ({ ...b }));
  const bottom = boxes.reduce((m, b) => Math.max(m, b.y + b.h), 0);
  return compact([...boxes.map((b) => ({ ...b })), clampBox({ id, x: 0, y: bottom, w: size.w ?? 4, h: size.h ?? 8 })]);
}

export const remove = (boxes, id) => compact(boxes.filter((b) => b.id !== id).map((b) => ({ ...b })));

/** A saved dashboard from localStorage or a preset file: keeps valid boxes only, each widget once, no overlaps. */
export function clean(list) {
  const seen = new Set();
  const out = [];
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || typeof b.id !== 'string' || seen.has(b.id)) continue;
    seen.add(b.id);
    out.push(clampBox(b));
  }
  // settle overlaps in reading order: a box that lands on an earlier one moves down
  const settled = [];
  for (const b of out.sort((a, c) => a.y - c.y || a.x - c.x)) {
    while (settled.some((o) => overlaps(b, o))) b.y++;
    settled.push(b);
  }
  return compact(settled);
}
