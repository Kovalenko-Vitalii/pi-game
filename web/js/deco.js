/*
 * Soft squares that drift down the background. Part of the look; switched off by Reduced motion
 * (they stay where they are, so the page looks the same, just still).
 *
 *   const deco = Deco.create();
 *   deco.update(dt, view)     view = { x0, y0, x1, y1 } visible area in drawing units
 *   deco.draw(ctx)
 */
(function (global) {
  'use strict';

  function make(view, anywhere) {
    const s = 18 + Math.random() * 40;
    return {
      x: view.x0 + Math.random() * Math.max(1, view.x1 - view.x0 - s),
      y: anywhere ? view.y0 + Math.random() * (view.y1 - view.y0) : view.y0 - s,
      s: s, v: 18 + Math.random() * 30
    };
  }

  const Deco = {
    create: function (n) {
      const list = [];
      let ready = false;
      return {
        update: function (dt, view) {
          if (!ready) { for (let i = 0; i < (n || 9); i++) list.push(make(view, true)); ready = true; }
          if (Settings.reduced) return;
          list.forEach(function (d) {
            d.y += d.v * dt;
            if (d.y > view.y1) Object.assign(d, make(view, false));
          });
        },
        draw: function (ctx) {
          ctx.fillStyle = Theme.p.deco;
          list.forEach(function (d) { ctx.beginPath(); ctx.roundRect(d.x, d.y, d.s, d.s, 5); ctx.fill(); });
        }
      };
    }
  };

  global.Deco = Deco;
})(window);
