// Small UI helpers shared by the Operator shell and its panels.

let toastT;
/** Message at the bottom of the screen for 5 s. */
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('on'), 5000);
}

/** Two-step confirmation on the same button (no browser dialogs). Returns true on the second click. */
export function confirmTwice(btn, msg) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1';
  const label = btn.textContent;
  btn.textContent = 'Sure?';
  toast(msg);
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = label; }, 3000);
  return false;
}

export const COPY_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

/** A heat is counting down or running. */
/** Warning mark for a car without a transponder (it won't count laps). */
export const BANG = '<span class="bang" title="no transponder: this car won’t count laps" aria-label="no transponder">!</span>';

export const isLive = (state) => ['countdown', 'running', 'finishing'].includes(state?.phase);
