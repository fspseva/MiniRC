// Server log, newest first.

export default {
  id: 'log',
  mount(el, ctx) {
    el.innerHTML = '<div id="log"></div>';
    const log = el.querySelector('#log');
    ctx.on('log', (m) => {
      log.textContent = `${new Date().toLocaleTimeString('en-GB')}  ${m}\n${log.textContent}`.slice(0, 6000);
    });
  },
};
