(function () {
  'use strict';
  const U = PiGames.Util, Particles = PiGames.Particles, T = U.text;
  const C = ShooterSim.C;

  PiGames.run({
    create: function (W, H) {
      const particles = new Particles();
      const bump = new U.Bump();
      const g = {
        id: 'shooter',
        title: 'Space Shooter',
        help: ['Shoot the asteroids before they get past.'],
        controls: { keyboard: 'Arrows move · hold Space to fire', joystick: 'Stick moves · tap to fire, one shot each', tilt: 'Tilt to move · tap the stick, one shot each' },
        more: [
          'Asteroids drift and bounce, so lead your shots.',
          'The gun holds 10 bullets and recharges when you ease off.',
          'A small one scores 1, a big one (three hits) scores 3. You have 3 lives.'
        ],
        score: 0, over: false,
        finalText: function () { return 'Score  ' + g.score; }
      };

      let sim, intro = 1, shake = 0, aim = null, clock = 0, flash = 0, dry = 0;

      g.reset = function () {
        sim = new ShooterSim.Sim();
        g.score = 0; g.over = false; shake = 0; flash = 0; dry = 0; aim = null;
        particles.clear(); bump.reset();
      };
      g.intro = function (t) { intro = Settings.full ? U.ease(t) : 1; };

      function onEvent(e) {
        const P = Theme.p, full = Settings.full;
        if (e.type === 'kill') {
          particles.burst(e.x, e.y, e.big ? 34 : 18, { color: [P.ink, P.dark, P.accent], speed: e.big ? 300 : 220, life: 0.7, size: e.big ? 7 : 5 });
          particles.ring(e.x, e.y, P.ink, e.size * 1.5, 0.4);
          if (full && e.big) shake = Math.max(shake, 5);
        } else if (e.type === 'hit') {
          particles.burst(e.x, e.y, 5, { color: [P.ink], speed: 140, life: 0.25, size: 3 });
        } else if (e.type === 'crash') {
          particles.burst(sim.x, C.SHIP_Y, 30, { color: [P.ink, P.dark], speed: 320, life: 0.8, size: 6 });
          particles.ring(sim.x, C.SHIP_Y, P.ink, 110, 0.5);
          if (full) { shake = 16; flash = 1; }
        } else if (e.type === 'dry') {
          dry = 1;
        } else if (e.type === 'leak') {
          particles.ring(e.x, H - 8, P.dark, 90, 0.5);
          if (full) { shake = Math.max(shake, 9); flash = 0.6; }
        }
      }

      g.update = function (dt, inp) {
        clock += dt;
        particles.update(dt);
        shake = Math.max(0, shake - dt * 30);
        flash = Math.max(0, flash - dt * 3);
        dry = Math.max(0, dry - dt * 4);
        if (g.over) return;
        sim.step(dt, { dx: inp.x, fire: !!inp.action || inp.tap });      // keyboard: hold to fire. Stick: one shot for each tap
        for (let i = 0; i < sim.events.length; i++) onEvent(sim.events[i]);
        g.score = sim.score;
        if (sim.over) g.over = true;
        bump.update(dt, g.score);
      };

      function corners(e, k) {                                   // the four corners of a rotated square, for its shadow
        const h = e.size * k / 2, c = Math.cos(e.rot), s = Math.sin(e.rot);
        return [[-h, -h], [h, -h], [h, h], [-h, h]].map(function (p) { return [e.x + p[0] * c - p[1] * s, e.y + p[0] * s + p[1] * c]; });
      }

      function ship(ctx, P, x, y, s, alpha) {
        const w = C.SHIP_W * s, h = C.SHIP_H * s;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = P.player;
        ctx.beginPath(); ctx.moveTo(x, y - h * 0.55); ctx.lineTo(x + w / 2, y + h * 0.45); ctx.lineTo(x - w / 2, y + h * 0.45); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
      }

      g.draw = function (ctx) {
        const P = Theme.p, full = Settings.full;
        const blink = sim.inv > 0 && (full ? Math.floor(clock * 14) % 2 === 0 : true);
        const sy = C.SHIP_Y + (1 - intro) * 140;                  // the ship flies in during the countdown
        const alive = !sim.over;
        ctx.save();
        if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

        // shadows first, then the shapes
        sim.enemies.forEach(function (e) { Shadow.poly(ctx, corners(e, 0.84)); });
        sim.bullets.forEach(function (b) { Shadow.rect(ctx, b.x - C.BULLET_W / 2, b.y - C.BULLET_H / 2, C.BULLET_W, C.BULLET_H, 90); });
        if (alive) Shadow.poly(ctx, [[sim.x, sy - C.SHIP_H * 0.55], [sim.x + C.SHIP_W / 2, sy + C.SHIP_H * 0.45], [sim.x - C.SHIP_W / 2, sy + C.SHIP_H * 0.45]]);

        // asteroids: a dark spinning square; big ones show how many hits are left as a smaller square inside
        sim.enemies.forEach(function (e) {
          const side = e.size * 0.84, r = side * 0.16;
          ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.rot);
          ctx.fillStyle = e.flash > 0 ? P.ink : P.dark;
          U.roundRect(ctx, -side / 2, -side / 2, side, side, r); ctx.fill();
          if (e.big && e.flash <= 0) {
            const q = side * 0.62 * (e.hp / e.maxHp);
            ctx.fillStyle = P.deep; U.roundRect(ctx, -q / 2, -q / 2, q, q, r * 0.6); ctx.fill();
          }
          ctx.restore();
        });

        // bullets
        ctx.fillStyle = P.ink;
        sim.bullets.forEach(function (b) { U.roundRect(ctx, b.x - C.BULLET_W / 2, b.y - C.BULLET_H / 2, C.BULLET_W, C.BULLET_H, 3); ctx.fill(); });

        // the ship (blinks while it cannot be hit)
        if (alive) {
          if (full && sim.inv <= 0) {                               // a small flame
            const f = 8 + 4 * Math.sin(clock * 40);
            ctx.fillStyle = P.accent; ctx.beginPath();
            ctx.moveTo(sim.x - 6, sy + C.SHIP_H * 0.45); ctx.lineTo(sim.x + 6, sy + C.SHIP_H * 0.45); ctx.lineTo(sim.x, sy + C.SHIP_H * 0.45 + f); ctx.closePath(); ctx.fill();
          }
          ship(ctx, P, sim.x, sy, 1, blink ? (full ? 0.25 : 0.5) : 1);
        }
        particles.draw(ctx);
        ctx.restore();

        // a short red-out when you lose a life
        if (flash > 0) { ctx.fillStyle = P.dark; ctx.globalAlpha = 0.35 * flash; ctx.fillRect(-4000, -4000, 9000, 9000); ctx.globalAlpha = 1; }

        // HUD: score in the middle, lives on the right
        U.scaledText(ctx, String(g.score), W / 2, 40, { size: 30, color: P.ink, align: 'center' }, bump.k());
        T(ctx, 'DESTROYED', W / 2, 12, { size: 12, color: P.dim, align: 'center', spacing: 2 });
        T(ctx, 'LIVES', W - 24, 17, { size: 11, color: P.dim, align: 'right', weight: '700', spacing: 2 });
        for (let i = 0; i < C.LIVES; i++) {
          const x = W - 34 - i * 26, y = 40, on = i < sim.lives;
          ctx.globalAlpha = on ? 1 : 0.25; ctx.fillStyle = P.ink;
          ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x + 9, y + 8); ctx.lineTo(x - 9, y + 8); ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 1;
        }
        // ammo: ten pips, the next one fills up as the gun recharges
        T(ctx, 'AMMO', 24, 17, { size: 11, color: P.dim, align: 'left', weight: '700', spacing: 2 });
        for (let i = 0; i < C.AMMO_MAX; i++) {
          const x = 24 + i * 13, fill = U.clamp(sim.ammo - i, 0, 1);
          ctx.fillStyle = P.track; U.roundRect(ctx, x, 26, 9, 20, 3); ctx.fill();
          if (fill > 0) { ctx.fillStyle = P.ink; ctx.globalAlpha = fill < 1 ? 0.45 + 0.4 * fill : 1; U.roundRect(ctx, x, 46 - 20 * fill, 9, Math.max(3, 20 * fill), 3); ctx.fill(); ctx.globalAlpha = 1; }
          if (dry > 0) { ctx.strokeStyle = P.ink; ctx.globalAlpha = dry; ctx.lineWidth = 2; U.roundRect(ctx, x, 26, 9, 20, 3); ctx.stroke(); ctx.globalAlpha = 1; }
        }
        const lv = sim.level();
        T(ctx, 'SPEED ×' + lv.speed.toFixed(1), W / 2, H - 22, { size: 12, color: P.dim, align: 'center', weight: '700', spacing: 3 });
      };

      return g;
    }
  });
})();
