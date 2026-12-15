/*
 * Menu navigation with joystick-style events: up / down / left / right / select / back.
 *
 * Anything with class "mi" inside the active root can take focus. Focus moves
 * spatially (whichever item is nearest in that direction), so it works for lists,
 * rows of cards and mixed layouts. A "selector" (.mi.sel) changes value on left/right.
 * The mouse works too.
 */
(function (global) {
  'use strict';

  const Menu = { root: null, cur: null, onBack: null, lockUntil: 0 };

  function items() {
    if (!Menu.root) return [];
    return Array.prototype.filter.call(Menu.root.querySelectorAll('.mi'), function (el) {
      return !el.hasAttribute('aria-disabled') && el.getClientRects().length > 0;
    });
  }

  Menu.setFocus = function (el) {
    if (Menu.cur) Menu.cur.classList.remove('focus');
    Menu.cur = el || null;
    if (el) {
      el.classList.add('focus');
      el.dispatchEvent(new CustomEvent('menufocus', { bubbles: true }));       // lets a panel show a hint for the focused row
      if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  // Make `root` the active menu. opts: { focus: css selector, onBack: fn }
  Menu.open = function (root, opts) {
    opts = opts || {};
    Menu.root = root;
    Menu.onBack = opts.onBack || null;
    const first = opts.focus ? root.querySelector(opts.focus) : null;
    const list = items();
    Menu.setFocus(first || list[0] || null);
  };

  Menu.close = function () { Menu.root = null; Menu.onBack = null; Menu.setFocus(null); };

  function center(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  Menu.move = function (dir) {
    const list = items();
    if (!list.length) return;
    if (!Menu.cur || list.indexOf(Menu.cur) < 0) { Menu.setFocus(list[0]); return; }
    const c = center(Menu.cur.getBoundingClientRect());
    let best = null, bestScore = Infinity;
    list.forEach(function (el) {
      if (el === Menu.cur) return;
      const p = center(el.getBoundingClientRect());
      const dx = p.x - c.x, dy = p.y - c.y;
      let prim, cross;
      if (dir === 'up') { prim = -dy; cross = Math.abs(dx); }
      else if (dir === 'down') { prim = dy; cross = Math.abs(dx); }
      else if (dir === 'left') { prim = -dx; cross = Math.abs(dy); }
      else { prim = dx; cross = Math.abs(dy); }
      if (prim <= 4) return;
      const score = prim + cross * 2;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    if (!best && (dir === 'up' || dir === 'down')) {      // wrap around vertical lists
      let ext = dir === 'down' ? Infinity : -Infinity;
      list.forEach(function (el) {
        const y = center(el.getBoundingClientRect()).y;
        if (dir === 'down' ? y < ext : y > ext) { ext = y; best = el; }
      });
    }
    if (best) Menu.setFocus(best);
  };

  Menu.handle = function (n) {
    if (!Menu.root) return;
    if (n === 'up' || n === 'down') { Menu.move(n); return; }
    if (n === 'left' || n === 'right') {
      if (Menu.cur && Menu.cur.classList.contains('sel')) {
        Menu.cur.dispatchEvent(new CustomEvent('adjust', { detail: { dir: n === 'left' ? -1 : 1 } }));
      } else Menu.move(n);
      return;
    }
    if (n === 'select') {
      if (performance.now() < Menu.lockUntil) return;
      if (Menu.cur) Menu.cur.click();
      return;
    }
    if (n === 'back' && Menu.onBack) Menu.onBack();
  };

  document.addEventListener('mouseover', function (e) {
    const el = e.target.closest && e.target.closest('.mi');
    if (el && Menu.root && Menu.root.contains(el) && !el.hasAttribute('aria-disabled')) Menu.setFocus(el);
  });

  // ---------- builders ----------
  Menu.button = function (label, fn, i) {
    const el = document.createElement('div');
    el.className = 'mi btn';
    el.setAttribute('role', 'button');
    el.style.setProperty('--i', i || 0);
    el.textContent = label;
    el.addEventListener('click', fn);
    return el;
  };

  // Value picker: left/right (or click) cycles through options.
  Menu.selector = function (label, options, getIndex, setIndex, i) {
    const el = document.createElement('div');
    el.className = 'mi btn sel';
    el.setAttribute('role', 'button');
    el.style.setProperty('--i', i || 0);
    el.innerHTML = '<span class="k"></span><span class="v"><i class="l">◂</i><b></b><i class="r">▸</i></span>';
    el.querySelector('.k').textContent = label;
    const b = el.querySelector('b');
    // options may be a function, so a list that grows after the panel is built (the DQN policy loads from a file) is picked up
    function list() { return typeof options === 'function' ? options() : options; }
    function render() { b.textContent = list()[getIndex()]; }
    function step(d) { const n = list().length; setIndex((getIndex() + d + n) % n); render(); }
    el.addEventListener('adjust', function (e) { step(e.detail.dir); });
    el.addEventListener('click', function (e) { step(e.target.classList.contains('l') ? -1 : 1); });
    render();
    return el;
  };

  Menu.settingsPanel = function (onBack) {
    const p = document.createElement('div');
    p.className = 'panel wide';
    p.innerHTML = '<div class="kicker">Pi Arcade</div><h2>Settings</h2>';
    const list = document.createElement('div');
    list.className = 'menu';
    // the sensitivity only means something for Tilt, so only Tilt shows it (a hidden row is skipped by the joystick navigation)
    let sens = null;
    const showSens = function () { if (sens) sens.style.display = Settings.controllers[Settings.controller].id === 'tilt' ? '' : 'none'; };
    list.appendChild(Menu.selector('Controller', Settings.controllers.map(function (c) { return c.name; }),
      function () { return Settings.controller; },
      function (i) { Settings.setController(i); showSens(); }, 0));
    sens = Menu.selector('Tilt sensitivity', Settings.sensitivities,
      function () { return Settings.sensitivity; },
      function (i) { Settings.setSensitivity(i); }, 1);
    list.appendChild(sens);
    showSens();
    list.appendChild(Menu.selector('Motion', ['Full', 'Reduced'],
      function () { return Settings.reduced ? 1 : 0; },
      function (i) { Settings.setReduced(i === 1); }, 2));
    list.appendChild(Menu.button('Back', onBack, 3));
    p.appendChild(list);
    // one short hint, for the row that is focused (progressive disclosure: nothing else to read)
    const HINTS = ['Menus always use the joystick. Tilt only steers the game.', 'Higher: a smaller tilt is enough.', 'Reduced: no shake, flashes or particles.', ''];
    const note = document.createElement('div');
    note.className = 'hint';
    note.textContent = HINTS[0];
    list.addEventListener('menufocus', function (e) {
      const rows = Array.prototype.slice.call(list.children);
      const i = rows.indexOf(e.target);
      if (i >= 0) note.textContent = HINTS[i] || '';
    });
    p.appendChild(note);
    return p;
  };

  global.Menu = Menu;
})(window);
