// Kiosk sign-up screen. Connects as 'public': it can only join the queue and never receives anyone's contacts.

import { connect, esc } from '/client.js';

const $ = (id) => document.getElementById(id);
let resetT;

const api = connect({
  as: 'public',
  onStatus: (ok) => { $('offline').classList.toggle('on', !ok); $('go').disabled = !ok; },
  onSettings: (s) => {
    $('brand').innerHTML = s.logo ? `<img src="${esc(s.logo)}" alt="${esc(s.clubName)}">` : `<h1>${esc(s.clubName)}${s.tagline ? `<br><span>${esc(s.tagline)}</span>` : ''}</h1>`;
    document.title = `Join the race at ${s.clubName}`;
  },
  onError: (m) => { $('err').textContent = m; $('go').disabled = false; },
  onMessage: (m) => {
    if (m.type === 'kiosk.public') {
      $('title').textContent = m.settings.title;
      $('consent-t').textContent = m.settings.consentText;
      $('f-email').hidden = !m.settings.askEmail;
      $('waiting').textContent = m.waiting ? `${m.waiting} ${m.waiting === 1 ? 'person' : 'people'} in line` : 'No one in line: you could race next!';
    } else if (m.type === 'kiosk.joined') {
      $('d-name').textContent = m.name.split(' ')[0];
      $('d-pos').textContent = `#${m.position}`;
      $('form').hidden = true; $('done').hidden = false;
      $('form').reset(); $('go').disabled = false;
      clearTimeout(resetT);
      resetT = setTimeout(() => { $('done').hidden = true; $('form').hidden = false; }, 8000);   // ready for the next person
    }
  },
});

$('form').onsubmit = (e) => {
  e.preventDefault();
  $('err').textContent = '';
  $('go').disabled = true;
  api.send({ type: 'kiosk.join', name: $('name').value, whatsapp: $('whatsapp').value, email: $('email').value, consent: $('consent').checked });
  setTimeout(() => { $('go').disabled = false; }, 3000);
};
$('done').onclick = () => { clearTimeout(resetT); $('done').hidden = true; $('form').hidden = false; };
