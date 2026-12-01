// Canvas confetti, driven by the lab clock (respects pause and slow motion).
// Styles: 'chuva' (rain, falls from the top), 'canhoes' (cannons, two shots from the bottom corners),
// 'explosao' (burst from the winner's number), 'quadriculado' (checkered, black and white squares falling).

export const STYLES = [
  ['nenhum', 'None'],
  ['chuva', 'Rain'],
  ['canhoes', 'Cannons'],
  ['explosao', 'Burst'],
  ['quadriculado', 'Checkered'],
];

const W = 1920, H = 1080;

/** Rain parameters (the big screen uses these; tune them in /lab/confete.html and paste here). */
export const CHUVA = {
  quantidade: 240,      // paper pieces
  duracao: 10,           // seconds over which pieces are released
  velMin: 60,           // initial fall speed (px/s)
  velMax: 200,
  gravidade: 220,
  arrasto: 1.2,         // air drag (higher = slower and floatier)
  vento: 50,            // max lateral speed (±)
  balanco: 60,          // lateral sway amplitude (px/s)
  balancoFreq: 3,       // sway frequency
  tamMin: 16,           // paper width (px)
  tamMax: 30,
  proporcao: 0.55,      // paper height / width
  fitas: 25,            // % of long ribbons
  giro: 14,             // "flicker" speed (spin on its axis)
  rotacao: 8,           // rotation speed
  opacidade: 1,
  corVencedor: false,   // winner's car color (off: confetti uses the theme colors)
  corAreia: true,
  corPapel: true,
};
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function createConfetti(canvas) {
  const ctx = canvas.getContext('2d');
  let parts = [];
  let lastT = null;

  function piece(x, y, vx, vy, color, o = {}) {
    const w = o.w ?? rnd(12, 22);
    return {
      x, y, vx, vy, color, w,
      h: o.h ?? (o.ratio != null ? w * o.ratio : rnd(7, 12)),
      rot: rnd(0, Math.PI * 2), vr: rnd(-1, 1) * (o.vr ?? 8),
      flip: rnd(0, Math.PI * 2), vflip: o.vflip != null ? rnd(o.vflip * 0.4, o.vflip) : rnd(6, 14),   // spin on its axis: makes the paper "flicker"
      sway: rnd(0, Math.PI * 2), swayAmp: o.swayAmp ?? rnd(20, 60), swayFreq: o.swayFreq ?? 3,
      drag: o.drag ?? 1.6, gravity: o.gravity ?? 900, delay: o.delay ?? 0, alpha: o.alpha ?? 1,
      shape: o.shape ?? (Math.random() < (o.ribbons ?? 0.25) ? 'fita' : 'papel'),
    };
  }

  /** Fires the confetti. `origin` = center of the winner's number, in stage coordinates. */
  /** theme (optional) = { accent, fg, extra: [colors] }: replaces sand and paper with the brand colors;
   *  extra = the brand's third color, if any. */
  function fire(style, { colors = [], origin, params, theme } = {}) {
    const AREIA = theme?.accent ?? '#CBB892', PAPEL = theme?.fg ?? '#F2EEE6';
    const pal = [...colors, AREIA, PAPEL];
    if (style === 'chuva') {
      const c = { ...CHUVA, ...params };
      const cp = [...(c.corVencedor ? colors : []), ...(c.corAreia ? [AREIA] : []), ...(c.corPapel ? [PAPEL] : []), ...(theme?.extra ?? [])];
      const cpal = cp.length ? cp : ['#F2EEE6'];
      for (let i = 0; i < c.quantidade; i++) {
        parts.push(piece(rnd(-40, W + 40), rnd(-120, -20), rnd(-c.vento, c.vento), rnd(c.velMin, Math.max(c.velMin, c.velMax)), pick(cpal), {
          gravity: c.gravidade, drag: c.arrasto, delay: rnd(0, c.duracao),
          w: rnd(c.tamMin, Math.max(c.tamMin, c.tamMax)), ratio: c.proporcao,
          swayAmp: rnd(c.balanco / 3, c.balanco), swayFreq: c.balancoFreq,
          ribbons: c.fitas / 100, vflip: c.giro, vr: c.rotacao, alpha: c.opacidade,
        }));
      }
    } else if (style === 'canhoes') {
      for (const side of [-1, 1]) {
        const x0 = side < 0 ? 40 : W - 40;
        for (let i = 0; i < 150; i++) {
          const ang = (-Math.PI / 2) + side * -rnd(0.18, 0.6);   // aims up and toward the center
          const sp = rnd(1300, 2300);
          parts.push(piece(x0, H + 10, Math.cos(ang) * sp, Math.sin(ang) * sp, pick(pal),
            { drag: 2.2, gravity: 1000, delay: rnd(0, 0.12) }));
        }
      }
    } else if (style === 'explosao') {
      for (let i = 0; i < 240; i++) {
        const ang = rnd(0, Math.PI * 2), sp = rnd(500, 1700);
        parts.push(piece(origin.x, origin.y, Math.cos(ang) * sp, Math.sin(ang) * sp - 300, pick(pal),
          { drag: 2.6, gravity: 800 }));
      }
    } else if (style === 'quadriculado') {
      for (let i = 0; i < 220; i++) {
        const s = rnd(14, 24);
        parts.push(piece(rnd(-40, W + 40), rnd(-500, -20), rnd(-40, 40), rnd(60, 220),
          i % 2 ? '#F2EEE6' : '#0B0A09', { w: s, h: s, shape: 'papel', gravity: 240, drag: 1.1, delay: rnd(0, 0.9) }));
      }
    }
  }

  function clear() { parts = []; lastT = null; ctx.clearRect(0, 0, W, H); }

  /** Called every frame with the cycle time (ms). */
  function frame(t) {
    const dt = lastT == null || t < lastT ? 0 : Math.min((t - lastT) / 1000, 0.05);
    lastT = t;
    ctx.clearRect(0, 0, W, H);
    if (!parts.length) return;
    for (const p of parts) {
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.vx -= p.vx * p.drag * dt;
      p.vy += p.gravity * dt - p.vy * p.drag * dt * 0.5;
      p.sway += dt * p.swayFreq;
      p.x += (p.vx + Math.sin(p.sway) * p.swayAmp) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.flip += p.vflip * dt;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.flip));               // squashes and unsquashes like spinning paper
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      if (p.color === '#0B0A09') { ctx.strokeStyle = 'rgba(242,238,230,.35)'; ctx.lineWidth = 1.5; }
      if (p.shape === 'fita') ctx.fillRect(-p.w * 0.9, -2.5, p.w * 1.8, 5);
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      if (p.color === '#0B0A09') ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    parts = parts.filter((p) => p.y < H + 80 && p.x > -200 && p.x < W + 200);
  }

  return { fire, clear, frame };
}
