/* Main menu page: joystick-style navigation over the game cards and Settings. */
(function () {
  'use strict';
  const home = document.getElementById('home');
  const modal = document.getElementById('modal');
  const cards = home.querySelectorAll('[data-href]');

  function go(href) {
    try { sessionStorage.setItem('piarcade.last', href); } catch (e) {}
    document.body.classList.add('leaving');
    setTimeout(function () { location.href = href; }, Settings.reduced ? 0 : 200);
  }
  Array.prototype.forEach.call(cards, function (c) {
    c.addEventListener('click', function () { go(c.dataset.href); });
  });

  // which controller is selected (shown top-right; changed in Settings)
  function showController() {
    const c = Settings.controllers[Settings.controller];
    const gone = c.id !== 'keyboard' && !(window.Pad && Pad.online);                 // glanceable: say it only when something is wrong
    document.getElementById('ctl-name').textContent = c.name + (gone ? ' · not connected' : '');
    document.getElementById('ctl-icon').innerHTML = document.querySelector('template[data-ctl="' + c.id + '"]').innerHTML;
  }
  showController();
  setInterval(showController, 1000);

  function closeSettings() {
    showController();
    modal.hidden = true; modal.innerHTML = '';
    Menu.open(home, { focus: '#open-settings' });
  }
  document.getElementById('open-settings').addEventListener('click', function () {
    const p = Menu.settingsPanel(closeSettings);
    modal.innerHTML = ''; modal.appendChild(p); modal.hidden = false;
    Menu.open(p, { onBack: closeSettings });
  });

  // come back focused on the game you just left
  let last = null;
  try { last = sessionStorage.getItem('piarcade.last'); } catch (e) {}
  Menu.open(home, { focus: last ? '[data-href="' + last + '"]' : '[data-href]' });

  // background: flat colour with drifting squares (still when motion is reduced)
  const bg = document.getElementById('bg'), bctx = bg.getContext('2d'), deco = Deco.create();
  const view = { x0: 0, y0: 0, x1: innerWidth, y1: innerHeight };
  function fit() {
    const dpr = window.devicePixelRatio || 1;
    bg.width = Math.round(innerWidth * dpr); bg.height = Math.round(innerHeight * dpr);
    bg.style.width = innerWidth + 'px'; bg.style.height = innerHeight + 'px';
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    view.x1 = innerWidth; view.y1 = innerHeight;
  }
  addEventListener('resize', fit); fit();

  // best scores (written by the games into localStorage)
  Array.prototype.forEach.call(home.querySelectorAll('[data-best]'), function (b) {
    let v = 0;
    try { v = +localStorage.getItem('piarcade.best.' + b.dataset.best) || 0; } catch (e) {}
    b.textContent = v ? String(v) : '–';
  });

  // the circle for the focused game lights up
  let lit = -1;
  function syncDots() {
    let f = -1;
    Array.prototype.forEach.call(cards, function (c, i) { if (c.classList.contains('focus')) f = i; });
    if (f < 0 || f === lit) return; lit = f;
    home.dataset.focus = String(f);
  }

  let t0 = performance.now();
  (function frame(now) {
    const dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
    bctx.fillStyle = Theme.p.bg; bctx.fillRect(0, 0, view.x1, view.y1);
    deco.update(dt, view); deco.draw(bctx);
    syncDots();
    Input.read(dt);
    Input.nav().forEach(Menu.handle);
    Input.endFrame();
    requestAnimationFrame(frame);
  })(t0);
})();
