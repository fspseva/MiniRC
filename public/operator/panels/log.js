// Server log, newest first.

export default {
  id: 'log',
  mount(el, ctx) {
    el.innerHTML = '<header class="w-head"><h2>Log</h2></header><div id="log"></div>';
    const log = el.querySelector('#log');
    ctx.on('log', (m) => {
      log.textContent = `${new Date().toLocaleTimeString('en-GB')}  ${m}\n${log.textContent}`.slice(0, 6000);
    });
  },
};
