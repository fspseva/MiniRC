// Driver result image: 1080×1920 (Stories format), content kept inside the Instagram safe zone.
import { fmtLap } from '/client.js';
import { drawCloth } from '/screen-fx.js';

// Palette: dark background, light text and the club accent colour.
export const DEFAULT_THEME = { bg: '#0B0B0C', fg: '#F2F0EC', accent: '#F5B400' };
const hexRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgba = (h, a) => `rgba(${hexRgb(h).join(',')},${a})`;
function palette(t = DEFAULT_THEME) {
  return { noite: t.bg, papel: t.fg, areia: t.accent, papel60: rgba(t.fg, 0.6), papel35: rgba(t.fg, 0.35), papel12: rgba(t.fg, 0.12),
    areia12: rgba(t.accent, 0.12), areia16: rgba(t.accent, 0.16), flag: t.flag ?? null };
}
let C = palette();

let fontsReady;
function loadFonts() {
  fontsReady ??= Promise.all([
    document.fonts.load('900 100px Archivo'), document.fonts.load('700 40px Archivo'),
    document.fonts.load('500 30px Archivo'), document.fonts.load('300 30px Archivo'),
  ]).catch(() => {});
  return fontsReady;
}

function font(ctx, weight, size, stretch = 'normal') {
  ctx.font = `${weight} ${size}px Archivo, system-ui, sans-serif`;
  try { ctx.fontStretch = stretch; } catch {}
}

/** Shrinks the font until the text fits the width. */
function fit(ctx, text, weight, size, maxW, stretch) {
  let s = size;
  font(ctx, weight, s, stretch);
  while (ctx.measureText(text).width > maxW && s > 20) { s -= 4; font(ctx, weight, s, stretch); }
  return s;
}

/** Waving chequered flag (the same as the big screen), fading into the image.
 *  fadeTo: 'down' = strong at the top, fading downwards; 'up' = the opposite. */
function flagBand(ctx, x, y, w, h, fadeTo, age, pal) {
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const t = tmp.getContext('2d');
  drawCloth(t, 0, 0, w, h, 64, age, 1, pal);
  const g = t.createLinearGradient(0, 0, 0, h);
  g.addColorStop(fadeTo === 'down' ? 0 : 1, 'rgba(0,0,0,0.9)');
  g.addColorStop(fadeTo === 'down' ? 0.45 : 0.55, 'rgba(0,0,0,0.55)');
  g.addColorStop(fadeTo === 'down' ? 1 : 0, 'rgba(0,0,0,0)');
  t.globalCompositeOperation = 'destination-in';
  t.fillStyle = g; t.fillRect(0, 0, w, h);
  ctx.drawImage(tmp, x, y);
}

/** Same format as the big screen: leader "—", time with 3 decimals, "+1 lap". */
function gapText(g) {
  if (!g) return '';
  if (g.kind === 'leader') return '—';
  if (g.kind === 'time') return `+${(g.ms / 1000).toFixed(3)}`;
  if (g.kind === 'laps') return `+${g.laps} lap${g.laps > 1 ? 's' : ''}`;
  return '';
}

/** Text with letterSpacing (when the canvas supports it). */
function spaced(ctx, text, x, y, px) {
  ctx.letterSpacing = `${px}px`;
  ctx.fillText(text, x, y);
  ctx.letterSpacing = '0px';
}

/** Loads an image (logo); null if missing. */
const imgCache = new Map();
function loadImg(url) {
  if (!url) return Promise.resolve(null);
  if (!imgCache.has(url)) {
    imgCache.set(url, new Promise((res) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = url;
    }));
  }
  return imgCache.get(url);
}

/** Draws the logo inside a box, keeping its aspect ratio. align: 'left' | 'right' | 'center'. */
function drawLogo(ctx, im, x, y, maxW, maxH, align = 'left') {
  const iw = im.naturalWidth || 300, ih = im.naturalHeight || 100; // SVG without a size: assume 3:1
  const k = Math.min(maxW / iw, maxH / ih);
  const w = iw * k, h = ih * k;
  const dx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  ctx.drawImage(im, dx, y + (maxH - h) / 2, w, h);
  return w;
}

// Instagram Stories: 1080×1920. The app UI covers ~250 px at the top, ~340 px at the bottom and the icons
// sit on the sides (mostly the right); everything important stays inside SAFE_*. Outside: decoration only.
// Side margins are equal so the layout stays centred.
export const CARD = { W: 1080, H: 1920, SAFE_TOP: 250, SAFE_BOTTOM: 1580, SAFE_SIDE: 140 };

/**
 * Driver image + the full heat result. r = null: the image of the whole heat, with no driver marked.
 * r: the driver's result { id, driver, pos, laps, bestMs, gap, carName, carColor }
 * h: heat { name, tag (from its format, '' for a plain race), rankBy, finishedAt, results: [...every driver] }
 *    rankBy 'laps': the lap count is the headline and the highlighted column; otherwise the fastest lap is
 * club: { clubName, tagline, accent, logo }
 * opts.guides: draws the safe zone (for checking only)
 *
 * Layout: each part is a block with its own height; blocks are spread over the whole safe zone
 * with equal gaps, so the page stays balanced with or without the badge and with 2 to 10 drivers.
 */
export async function renderCard(r, h, club = {}, opts = {}) {
  await loadFonts();
  C = palette({ ...DEFAULT_THEME, accent: /^#[0-9a-f]{6}$/i.test(club.accent ?? '') ? club.accent : DEFAULT_THEME.accent });
  const logo = await loadImg(club.logo);
  const { W, H, SAFE_TOP, SAFE_BOTTOM, SAFE_SIDE } = CARD;
  const P = SAFE_SIDE + 20;                         // breathing room inside the safe zone
  const IW = W - 2 * P;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = C.noite; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  const results = h.results?.length ? h.results : r ? [r] : [];
  const total = results.length;
  const heatBest = Math.min(...results.map((x) => x.bestMs ?? Infinity));
  const hadBest = r?.bestMs != null && r.bestMs === heatBest;
  const onLaps = h.rankBy === 'laps';

  // decoration in the bands Instagram covers: the waving flag from the big screen, fading out
  flagBand(ctx, 0, 0, W, 230, 'down', 900, C.flag);
  flagBand(ctx, 0, H - 300, W, 300, 'up', 2600, C.flag);

  // ---------- blocks ----------
  const blocks = [];

  // 1. club logo, centred (or the club name in two lines)
  blocks.push({
    h: 130,
    draw(y) {
      if (logo) {
        drawLogo(ctx, logo, W / 2, y, 560, 130, 'center');
      } else {
        ctx.textAlign = 'center';
        font(ctx, 900, 72, 'extra-condensed'); ctx.fillStyle = C.papel;
        spaced(ctx, String(club.clubName || 'Mini RC').toUpperCase(), W / 2, y + 62, 2);
        font(ctx, 900, 52, 'extra-condensed'); ctx.fillStyle = C.areia;
        spaced(ctx, String(club.tagline || '').toUpperCase(), W / 2, y + 122, 2);
        ctx.textAlign = 'left';
      }
    },
  });

  // 2. heat and date (the standings below are the highlight; the driver's own row is marked)
  blocks.push({
    h: 30,
    draw(y) {
      const date = new Date(h.finishedAt || Date.now()).toLocaleDateString();
      const title = `${h.tag ? `${h.tag} ` : ''}${h.name}`.toUpperCase();
      font(ctx, 600, 30); ctx.fillStyle = C.areia; spaced(ctx, title, P, y + 28, 8);
      font(ctx, 300, 30, 'expanded'); ctx.fillStyle = C.papel60; ctx.textAlign = 'right';
      ctx.fillText(date, W - P, y + 28); ctx.textAlign = 'left';
    },
  });

  // 3. badge, in the big-screen style: accent + shine. Heat ordered by laps: the driver's lap count (plus the
  // fastest lap, if theirs). Otherwise: fastest lap, only if it was theirs.
  if (r && (onLaps || hadBest)) {
    blocks.push({
      h: 116,
      draw(y) {
        ctx.fillStyle = C.areia12; ctx.fillRect(P, y, IW, 116);
        ctx.fillStyle = C.areia; ctx.fillRect(P, y, 10, 116);
        // frozen shine across the badge (the same reflection as the best lap on the big screen)
        ctx.save();
        ctx.beginPath(); ctx.rect(P, y, IW, 116); ctx.clip();
        ctx.translate(P + IW * 0.68, y + 58); ctx.transform(1, 0, -0.45, 1, 0, 0);
        const g = ctx.createLinearGradient(-130, 0, 130, 0);
        g.addColorStop(0, 'rgba(255,250,235,0)'); g.addColorStop(0.5, 'rgba(255,250,235,0.16)'); g.addColorStop(1, 'rgba(255,250,235,0)');
        ctx.fillStyle = g; ctx.fillRect(-130, -80, 260, 160);
        ctx.restore();
        font(ctx, 900, 76, 'extra-condensed'); ctx.fillStyle = C.areia;
        ctx.fillText(onLaps ? `${r.laps} ${r.laps === 1 ? 'LAP' : 'LAPS'}` : '★ FASTEST LAP', P + 44, y + 86);
        if (onLaps && hadBest) {
          ctx.textAlign = 'right';
          font(ctx, 900, 44, 'extra-condensed'); ctx.fillText('★ FASTEST LAP', P + IW - 32, y + 74);
          ctx.textAlign = 'left';
        }
      },
    });
  }

  // 4. standings: the highlight of the image; rows grow up to 150 px and shrink with many drivers
  const MIN_GAP = 36;
  const PAD = 32; // breathing room inside the safe zone
  const AREA = SAFE_BOTTOM - SAFE_TOP - 2 * PAD;
  const fixed = blocks.reduce((a, b) => a + b.h, 0);
  const nBlocks = blocks.length + 1;
  const tableMax = AREA - fixed - MIN_GAP * (nBlocks - 1);
  const headH = 44;
  const rowH = Math.max(52, Math.min(150, Math.floor((tableMax - headH) / Math.max(1, total))));
  const sc = Math.min(rowH / 120, 1.08);           // the row grows, the type only a little
  const R = W - P;                                  // right edge of the safe zone
  const cols = { pos: P + 6, bar: P + 66, name: P + 92, laps: R - 330, best: R - 136, gap: R - 6 };
  blocks.push({
    h: headH + rowH * total,
    draw(y) {
      font(ctx, 500, 17); ctx.fillStyle = C.papel35;
      spaced(ctx, 'DRIVER', cols.name, y + 22, 4);
      ctx.textAlign = 'right';
      ctx.fillStyle = onLaps ? C.areia : C.papel35;
      spaced(ctx, 'LAPS', cols.laps, y + 22, 4);
      ctx.fillStyle = C.papel35;
      spaced(ctx, 'BEST', cols.best, y + 22, 4);
      spaced(ctx, 'GAP', cols.gap, y + 22, 4);
      ctx.textAlign = 'left';
      results.forEach((x, i) => {
        const ry = y + headH + i * rowH;
        const me = r != null && (x.id != null ? x.id === r.id : x.pos === r.pos);
        if (me) { ctx.fillStyle = C.areia16; ctx.fillRect(P, ry, IW, rowH); }
        ctx.fillStyle = C.papel12; ctx.fillRect(P, ry, IW, 1);
        const base = ry + rowH * 0.66;
        font(ctx, 900, 66 * sc, 'extra-condensed'); ctx.fillStyle = C.papel;
        ctx.fillText(String(x.pos), cols.pos, base);
        ctx.fillStyle = x.carColor || C.papel35; ctx.fillRect(cols.bar, ry + rowH * 0.24, 10, rowH * 0.52);
        // two-colour livery: the bar's bottom half in the second colour
        if (x.carColor2) { ctx.fillStyle = x.carColor2; ctx.fillRect(cols.bar, ry + rowH * 0.5, 10, rowH * 0.26); }
        // long name: try "FIRST LAST" before shrinking the type
        const full = String(x.driver || '').toUpperCase().trim();
        const ps = full.split(/\s+/);
        const maxNW = cols.laps - 90 - cols.name;
        let nm = full;
        // "FIRST L. (NICK)" drops the nickname instead
        const short = full.includes('(') ? full.replace(/\s*\([^)]*\)/, '') : `${ps[0]} ${ps.at(-1)}`;
        if (fit(ctx, full, 800, 56 * sc, maxNW, 'condensed') < 56 * sc * 0.85 && ps.length > 2) nm = short;
        fit(ctx, nm, 800, 56 * sc, maxNW, 'condensed');
        ctx.fillStyle = me ? C.areia : C.papel; ctx.fillText(nm, cols.name, base);
        font(ctx, 700, 48 * sc, 'condensed'); ctx.textAlign = 'right';
        if (onLaps) font(ctx, 900, 58 * sc, 'condensed');   // the column that decided the order stands out
        ctx.fillStyle = onLaps ? C.areia : C.papel; ctx.fillText(String(x.laps ?? '—'), cols.laps, base);
        font(ctx, 700, 48 * sc, 'condensed');
        const isBest = x.bestMs != null && x.bestMs === heatBest;
        ctx.fillStyle = isBest ? C.areia : C.papel60;
        const bt = x.bestMs != null ? fmtLap(x.bestMs) : '—';
        ctx.fillText(bt, cols.best, base);
        if (isBest) {                                    // ★ for the best lap, as on the big screen
          const bw = ctx.measureText(bt).width;
          font(ctx, 700, 30 * sc); ctx.fillText('★', cols.best - bw - 10, base - 12 * sc);
        }
        const gt = gapText(x.gap);
        fit(ctx, gt, 700, 48 * sc, cols.gap - cols.best - 40, 'condensed');
        ctx.fillStyle = C.papel60; ctx.fillText(gt, cols.gap, base);
        ctx.textAlign = 'left';
      });
      ctx.fillStyle = C.papel12; ctx.fillRect(P, y + headH + rowH * total, IW, 1);
    },
  });

  // ---------- vertical distribution ----------
  const used = blocks.reduce((a, b) => a + b.h, 0);
  const free = AREA - used;
  const gap = Math.max(MIN_GAP, Math.min(110, free / Math.max(1, blocks.length - 1)));
  const extra = Math.max(0, free - gap * (blocks.length - 1));
  let y = SAFE_TOP + PAD + extra / 2;
  for (const b of blocks) {
    b.draw(y);
    y += b.h + gap;
  }

  if (opts.guides) {
    ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = 3; ctx.setLineDash([16, 12]);
    ctx.strokeRect(SAFE_SIDE, SAFE_TOP, W - 2 * SAFE_SIDE, SAFE_BOTTOM - SAFE_TOP);
    ctx.setLineDash([]);
  }

  return new Promise((res) => cv.toBlob(res, 'image/png'));
}
