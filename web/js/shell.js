/*
 * Shared game shell: loop, joystick-driven panels (start / pause / game over / settings),
 * countdown, high score, utilities and effects. Colours come from Theme.p;
 * anything that is only decoration checks Settings.full first.
 *
 * A game is an object:
 *   { id, title, help:[one goal line], controls?:{keyboard, joystick, tilt}, more?:[detail lines, shown on request],
 *     score, over, reset(), update(dt, input), draw(ctx),
 *     finalText?(), resultTitle?(), intro?(t 0..1 during the countdown),
 *     options?: [{ label, values(), index(), set(i) }] }
 */
(function (global) {
  'use strict';

  const ease = function (t) { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };

  const Util = {
    ease: ease,
    clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); },
    rand: function (a, b) { return a + Math.random() * (b - a); },
    randInt: function (a, b) { return Math.floor(a + Math.random() * (b - a + 1)); },
    pick: function (arr) { return arr[Math.floor(Math.random() * arr.length)]; },
    shuffle: function (arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
      }
      return arr;
    },
    // weight '700' means "the theme's bold".
    text: function (ctx, str, x, y, o) {
      o = o || {};
      const w = (o.weight || '700') === '700' ? Theme.bold : o.weight;
      ctx.font = w + ' ' + (o.size || 16) + 'px ' + Theme.font;
      ctx.fillStyle = o.color || Theme.p.ink;
      ctx.textAlign = o.align || 'left';
      ctx.textBaseline = o.baseline || 'alphabetic';
      ctx.letterSpacing = (o.spacing || 0) + 'px';
      ctx.fillText(str, x, y);
    },
    scaledText: function (ctx, str, x, y, o, k) {
      ctx.save(); ctx.translate(x, y); ctx.scale(k, k); Util.text(ctx, str, 0, 0, o); ctx.restore();
    },
    roundRect: function (ctx, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  };

  // Score "pop": the HUD number swells briefly when it goes up (full motion only).
  function Bump() { this.v = 0; this.last = 0; }
  Bump.prototype.reset = function () { this.v = 0; this.last = 0; };
  Bump.prototype.update = function (dt, val) {
    if (val > this.last && Settings.full) this.v = 1;
    this.last = val;
    this.v = Math.max(0, this.v - dt * 3.5);
  };
  Bump.prototype.k = function () { return 1 + 0.3 * this.v; };
  Util.Bump = Bump;

  // Particles and expanding rings. Both do nothing in reduced motion.
  function Particles() { this.list = []; this.rings = []; }
  Particles.prototype.clear = function () { this.list.length = 0; this.rings.length = 0; };
  Particles.prototype.burst = function (x, y, n, o) {
    if (Settings.reduced) return;
    o = o || {};
    const speed = o.speed || 200, life = o.life || 0.6, size = o.size || 3;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.25 + Math.random() * 0.75);
      const l = life * (0.5 + Math.random() * 0.5);
      this.list.push({
        x: x, y: y,
        vx: Math.cos(a) * s + (o.vx || 0),
        vy: Math.sin(a) * s + (o.vy || 0),
        life: l, max: l,
        size: size * (0.5 + Math.random()),
        color: Array.isArray(o.color) ? o.color[Math.floor(Math.random() * o.color.length)] : (o.color || '#fff'),
        g: o.gravity || 0
      });
    }
  };
  Particles.prototype.ring = function (x, y, color, maxR, life) {
    if (Settings.reduced) return;
    this.rings.push({ x: x, y: y, color: color, maxR: maxR || 60, life: life || 0.45, max: life || 0.45 });
  };
  Particles.prototype.update = function (dt) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) { L.splice(i, 1); continue; }
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
    const R = this.rings;
    for (let i = R.length - 1; i >= 0; i--) { R[i].life -= dt; if (R[i].life <= 0) R.splice(i, 1); }
  };
  Particles.prototype.draw = function (ctx) {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    const R = this.rings;
    ctx.lineWidth = 3;
    for (let i = 0; i < R.length; i++) {
      const r = R[i], t = 1 - r.life / r.max;
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = r.color;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.maxR * ease(t), 0, 6.3); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  const NEUTRAL = { x: 0, y: 0, action: false, actionPressed: false, menu: false };
  const COUNTDOWN = 1.8;        // seconds for 3 - 2 - 1

  function run(opts) {
    const canvas = document.getElementById('game');
    const overlay = document.getElementById('overlay');
    const ctx = canvas.getContext('2d');
    const W = (opts.size || [800, 600])[0], H = (opts.size || [800, 600])[1];   // the game's own drawing units
    const deco = Deco.create();

    // The canvas fills the window; the game field (W x H) sits centred in it, between the top and bottom
    // strips. Everything outside the field is background, so shadows can run to the edge of the window.
    const TOP = 52, BOTTOM = 44;
    const view = { x0: 0, y0: 0, x1: W, y1: H };
    let k = 1, left = 0, top = 0, dpr = 1;
    function resize() {
      const vw = innerWidth, vh = innerHeight;
      dpr = window.devicePixelRatio || 1;
      const s = Math.min(vw / W, Math.max(100, vh - TOP - BOTTOM) / H);
      left = (vw - W * s) / 2; top = TOP + (vh - TOP - BOTTOM - H * s) / 2;
      k = s * dpr;
      canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
      canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
      Object.assign(view, { x0: -left / s, y0: -top / s, x1: (vw - left) / s, y1: (vh - top) / s });
      Shadow.view(Math.max(vw, vh) / s + 80);
    }
    addEventListener('resize', resize);
    resize();
    const game = opts.create(W, H);
    const bestKey = 'piarcade.best.' + game.id;
    let best = 0;
    try { best = +localStorage.getItem(bestKey) || 0; } catch (e) {}

    // ready | countdown | playing | paused | dying | over
    let state = 'ready';
    let cd = 0, overAt = 0, newBest = false;
    let last = performance.now();
    const T = Util.text;

    game.reset();

    // ---------- panels ----------
    function el(tag, cls, text) {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }

    function panel(o) {
      const p = el('div', 'panel');
      if (o.kicker) p.appendChild(el('div', 'kicker', o.kicker));
      p.appendChild(el('h2', null, o.title));
      p.appendChild(el('div', 'rule'));
      if (o.lines) {
        const h = el('div', 'help');
        o.lines.forEach(function (l) { h.appendChild(el('div', null, l)); });
        p.appendChild(h);
      }
      if (o.controls) p.appendChild(el('div', 'help controls', o.controls));
      let moreEl = null;                                   // details, hidden until asked for (progressive disclosure)
      if (o.more) {
        moreEl = el('div', 'help more');
        o.more.forEach(function (l) { moreEl.appendChild(el('div', null, l)); });
        moreEl.hidden = true;
        p.appendChild(moreEl);
      }
      (o.stats || []).forEach(function (s, i) { p.appendChild(el('div', i === 0 ? 'stat' : 'stat sub', s)); });
      const m = el('div', 'menu');
      const sels = o.selectors || [];
      sels.forEach(function (x) { m.appendChild(x); });
      o.buttons.forEach(function (b, i) {
        const btn = Menu.button(b[0], b[1] === 'more' ? function () {} : b[1], i + sels.length);
        if (b[1] === 'more' && moreEl) {
          btn.addEventListener('click', function () { moreEl.hidden = !moreEl.hidden; p.classList.toggle('expanded', !moreEl.hidden); btn.textContent = moreEl.hidden ? b[0] : 'Hide details'; });
        }
        if (b[1] !== 'more' || moreEl) m.appendChild(btn);
      });
      p.appendChild(m);
      if (o.hint) p.appendChild(el('div', 'hint', o.hint));
      return p;
    }

    function mount(p, mo) {
      overlay.innerHTML = '';
      overlay.appendChild(p);
      Menu.open(p, mo);
    }
    function unmount() { overlay.innerHTML = ''; Menu.close(); }

    function toMenu() {
      document.body.classList.add('leaving');
      setTimeout(function () { location.href = 'index.html'; }, Settings.reduced ? 0 : 200);
    }
    function start() {
      unmount();
      game.reset();
      if (game.intro) game.intro(0);
      state = 'countdown'; cd = 0;
      Input.suppressAction();
      if (global.Pad) Pad.recentre();                    // the countdown is the time to hold the Pi level
    }
    function resume() { unmount(); state = 'playing'; Input.suppressAction(); }

    // game.options: [{ label, values(): [names], index(), set(i) }]  -> selectors on the start / game-over panels
    function optionSelectors() {
      return (game.options || []).map(function (op, i) { return Menu.selector(op.label, op.values, op.index, op.set, i); });
    }
    const FIRST_BUTTON = { focus: '.btn:not(.sel)' };

    function showSettings(back) { mount(Menu.settingsPanel(back), { onBack: back }); }

    function showReady() {
      state = 'ready';
      const ctl = Settings.controllers[Settings.controller].id;
      mount(panel({
        kicker: 'Pi Arcade', title: game.title, lines: game.help,
        controls: game.controls ? (game.controls[ctl] || game.controls.keyboard) : null,
        more: game.more,
        stats: best ? ['Best  ' + best] : [],
        selectors: optionSelectors(),
        buttons: [['Start', start]].concat(game.more ? [['How to play', 'more']] : [], [['Main menu', toMenu]]),
        hint: ctl === 'keyboard' ? '' : 'Hold the stick for 2 s to pause'
      }), FIRST_BUTTON);
    }
    function showPause() {
      state = 'paused';
      mount(panel({
        title: 'Paused',
        buttons: [['Resume', resume], ['Restart', start], ['Main menu', toMenu]]
      }), { onBack: resume });
    }
    function showOver() {
      state = 'over';
      mount(panel({
        title: game.resultTitle ? game.resultTitle() : 'Game over',
        stats: [game.finalText ? game.finalText() : 'Score  ' + game.score, newBest ? 'New best!' : 'Best  ' + best],
        selectors: optionSelectors(),
        buttons: [['Play again', start], ['Main menu', toMenu]]
      }), FIRST_BUTTON);
      Menu.lockUntil = performance.now() + 600;      // don't select by accident while still mashing
    }

    document.addEventListener('visibilitychange', function () { if (document.hidden && state === 'playing') showPause(); });

    // ---------- countdown (drawn on the canvas) ----------
    // the ring that fills while the stick is held, so the pause is not a surprise
    function drawHold() {
      const P = Theme.p;
      ctx.save();
      ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.strokeStyle = P.ink; ctx.globalAlpha = 0.2;
      ctx.beginPath(); ctx.arc(W - 40, H - 40, 16, 0, 6.2832); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(W - 40, H - 40, 16, -1.5708, -1.5708 + 6.2832 * Input.hold); ctx.stroke();
      ctx.restore();
    }
    function drawCountdown() {
      const P = Theme.p;
      const n = 3 - Math.floor(cd / 0.6);
      if (n < 1) return;
      const t = (cd % 0.6) / 0.6;
      const full = Settings.full;
      const kk = full ? 1.5 - 0.5 * ease(t * 2) : 1;
      const a = full ? 1 - Math.max(0, t - 0.75) * 4 : 1;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(W / 2, H / 2);
      ctx.scale(kk, kk);
      Shadow.circle(ctx, 0, 0, 80);
      ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(0, 0, 80, 0, 6.3); ctx.fill();
      T(ctx, String(n), 0, 0, { size: 96, color: P.bg, align: 'center', baseline: 'middle' });
      ctx.restore();
    }

    // ---------- loop ----------
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const inp = Input.read(dt);
      const navs = Input.nav();

      if (state === 'playing') {
        if (navs.indexOf('back') >= 0 || inp.menu) {      // inp.menu: the stick was held for 2 s
          showPause();
        } else {
          game.update(dt, inp);
          if (game.over) {
            state = 'dying'; overAt = now; newBest = false;
            if (game.score > best) {
              best = game.score; newBest = true;
              try { localStorage.setItem(bestKey, String(best)); } catch (e) {}
            }
          }
        }
      } else if (state === 'countdown') {
        cd += dt;
        if (game.intro) game.intro(Math.min(1, cd / COUNTDOWN));
        if (cd >= COUNTDOWN) { if (game.intro) game.intro(1); state = 'playing'; }
      } else if (state === 'dying') {
        game.update(dt, NEUTRAL);                        // let the crash play out
        if (now - overAt > (Settings.reduced ? 350 : 1000)) showOver();
      } else {
        if (state === 'over') game.update(dt, NEUTRAL);
        navs.forEach(Menu.handle);
      }

      // background, drifting squares, then the game (shadows first, then shapes) in its own units
      ctx.setTransform(k, 0, 0, k, left * dpr, top * dpr);
      ctx.fillStyle = Theme.p.bg; ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
      deco.update(dt, view); deco.draw(ctx);
      game.draw(ctx);
      if (state === 'countdown') drawCountdown();
      if (state === 'playing' && Input.hold > Input.TAP_MAX / Input.LONG_PRESS) drawHold();      // not on a quick tap
      Input.endFrame();
      requestAnimationFrame(frame);
    }

    showReady();
    requestAnimationFrame(frame);
  }

  global.PiGames = { Util: Util, Particles: Particles, run: run };
})(window);
