// Car swap pop-up (Next heat): every car, with the driver in it. Picking one swaps the two cars' drivers;
// Esc, or a click outside, drops it.

import { esc } from '/client.js';
import { BANG } from './ui.js';

export const SWAP_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

let open = null;   // the pop-up on screen (one at a time)

export const closeSwap = () => open?.close();

/**
 * Opens the list under `anchor`. cars: [{ id, label, paint, tag, driver, out }] (paint: CSS background,
 * out: the driver's box is unticked); `from` is the car being swapped. done(id) gets the car picked.
 */
export function pickCar(anchor, { title, cars, from, done }) {
  closeSwap();
  const pop = document.createElement('div');
  pop.className = 'cswap';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', title);
  pop.innerHTML = `
    <div class="cp-title">${esc(title)}</div>
    ${cars.map((c) => `
      <button type="button" class="cs-car" data-car="${esc(c.id)}" ${c.id === from ? 'disabled' : ''}>
        <span class="sw" style="background:${esc(c.paint)}"></span>
        <span class="cs-name">${c.tag ? '' : BANG}${esc(c.label)}</span>
        <span class="cs-driver ${c.driver ? '' : 'free'}">${c.driver ? `${esc(c.driver)}${c.out ? ' (sitting out)' : ''}` : 'no driver'}</span>
      </button>`).join('')}`;
  document.body.append(pop);

  function close() {
    pop.remove();
    removeEventListener('pointerdown', outside, true);
    removeEventListener('keydown', keys, true);
    open = null;
    anchor.focus?.();
  }
  const outside = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
  const keys = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('.cs-car'); if (!b) return;
    close();
    done(b.dataset.car);
  });

  // under the anchor, or above it when there's more room there; a long list scrolls
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth))}px`;
  const below = innerHeight - r.bottom - 14;
  const above = r.top - 14;
  const up = pop.offsetHeight > below && above > below;
  pop.style.maxHeight = `${up ? above : below}px`;
  pop.style.top = `${up ? Math.max(8, r.top - 6 - pop.offsetHeight) : r.bottom + 6}px`;
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', keys, true);
  open = { close };
  pop.querySelector('.cs-car:not(:disabled)')?.focus();
}
