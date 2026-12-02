// Colour picker pop-up: a palette, a hex field and "Any colour…", confirmed with OK (or Enter), dropped with
// Cancel (or Esc, or a click outside). allowNone adds "None" (a car's second colour).

import { esc } from '/client.js';

const PALETTE = [
  '#E5484D', '#B91C1C', '#F97316', '#E8B923', '#FACC15', '#84CC16', '#3FB27F', '#15803D',
  '#14B8A6', '#0EA5E9', '#2F6FDF', '#1E3A8A', '#A855F7', '#6D28D9', '#EC4899', '#9F1239',
  '#F2EEE6', '#C0C0C0', '#9CA3AF', '#4B5563', '#1F2937', '#0B0B0C', '#A16207', '#78350F',
];
const HEX = /^#[0-9a-f]{6}$/i;

let open = null;   // the pop-up on screen (one at a time)

/** Opens the picker under `anchor`. done(colour) gets '#RRGGBB', or null for None. */
export function pickColor(anchor, { title, value, allowNone = false, done }) {
  open?.close();
  let current = HEX.test(value ?? '') ? value.toUpperCase() : null;
  const pop = document.createElement('div');
  pop.className = 'cpick';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', title);
  pop.innerHTML = `
    <div class="cp-title">${esc(title)}</div>
    <div class="cp-grid">${PALETTE.map((c) => `<button type="button" class="cp-sw" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>
    <div class="cp-row">
      <span class="cp-prev"></span>
      <input class="cp-hex" maxlength="7" spellcheck="false" aria-label="colour code">
      <label class="btn sm cp-any">Any colour…<input type="color" hidden></label>
    </div>
    <div class="cp-acts">
      ${allowNone ? '<button type="button" class="btn sm" data-none>None</button>' : ''}
      <span style="flex:1"></span>
      <button type="button" class="btn sm" data-cancel>Cancel</button>
      <button type="button" class="btn sm primary" data-ok>OK</button>
    </div>`;
  document.body.append(pop);
  const $ = (s) => pop.querySelector(s);

  function show() {
    $('.cp-prev').classList.toggle('none', !current);
    $('.cp-prev').style.background = current ?? '';
    if (document.activeElement !== $('.cp-hex')) $('.cp-hex').value = current ?? '';
    for (const b of pop.querySelectorAll('.cp-sw')) b.classList.toggle('on', b.dataset.c === current);
    $('[data-ok]').disabled = !current && !allowNone;
  }
  function close() {
    pop.remove();
    removeEventListener('pointerdown', outside, true);
    removeEventListener('keydown', keys, true);
    open = null;
    anchor.focus?.();
  }
  const ok = () => { close(); done(current); };
  const outside = (e) => { if (!pop.contains(e.target) && e.target !== anchor) close(); };
  const keys = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'Enter' && (current || allowNone)) { e.preventDefault(); ok(); }
  };

  pop.addEventListener('click', (e) => {
    const sw = e.target.closest('.cp-sw');
    if (sw) { current = sw.dataset.c; show(); return; }
    if (e.target.closest('[data-none]')) { current = null; ok(); }
    else if (e.target.closest('[data-cancel]')) close();
    else if (e.target.closest('[data-ok]')) ok();
  });
  $('.cp-hex').addEventListener('input', () => {
    let v = $('.cp-hex').value.trim();
    if (v && !v.startsWith('#')) v = `#${v}`;
    if (HEX.test(v)) { current = v.toUpperCase(); show(); }
  });
  // the system picker updates the preview live; OK here confirms it
  $('.cp-any input').addEventListener('input', (e) => { current = e.target.value.toUpperCase(); show(); });

  // place it under the anchor, kept on screen
  const r = anchor.getBoundingClientRect();
  const w = 300;
  pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
  const below = r.bottom + 6;
  pop.style.top = `${below + 330 > innerHeight ? Math.max(8, r.top - 336) : below}px`;
  show();
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', keys, true);
  open = { close };
  pop.querySelector('.cp-sw.on, .cp-sw')?.focus();
}
