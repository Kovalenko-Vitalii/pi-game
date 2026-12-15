/*
 * Balance Board: ported from the Tilt & Shake demo's ROLL mode.
 * Tilt the board to roll the ball. Collect green squares, avoid the holes (each pickup and the passing
 * seconds open new ones). The action key sends a shockwave that pops nearby holes (5 s cooldown).
 * Three lives. The game shell handles start, pause, game over and best score.
 */
(function () {
  'use strict';
  const U = PiGames.Util, Particles = PiGames.Particles, T = U.text, clamp = U.clamp;

  const W = 540, H = 800;                         // portrait field, like the demo
  const ARENA = { x: 24, y: 128, w: W - 48, h: H - 128 - 44 };
  const BALL_R = 20, ROLL_ACC = 1150, ROLL_DRAG = 2.1, WAVE_COOLDOWN = 5, WAVE_RADIUS = 240, LIVES = 3;
  const WAVE_TIME = 0.45;

  PiGames.run({
    size: [W, H],
    create: function () {
      const particles = new Particles();
      const bump = new U.Bump();
      const g = {
        id: 'balance',
        title: 'Balance Board',
        help: ['Collect the green squares. Avoid the holes.'],
        controls: { keyboard: 'Arrows tilt · Space = shockwave', joystick: 'Stick tilts the board · tap = shockwave', tilt: 'Tilt the Pi · tap the stick = shockwave' },
        more: [
          'Every pickup, and every few seconds, opens a new hole.',
          'The shockwave pops nearby holes (5 s cooldown).',
          'Your score is the squares you collect. You have 3 lives.'
        ],
        score: 0, over: false,
        finalText: function () { return 'Squares collected  ' + g.score; }
      };
      let s;

      const rnd = function (a, b) { return a + Math.random() * (b - a); };

      function spawnPickup() {
        let x, y;
        for (let i = 0; i < 40; i++) {
          x = rnd(ARENA.x + 44, ARENA.x + ARENA.w - 44); y = rnd(ARENA.y + 44, ARENA.y + ARENA.h - 44);
          if (Math.hypot(x - s.bx, y - s.by) > 170 && s.holes.every(function (h) { return Math.hypot(h.x - x, h.y - y) > h.r + 40; })) break;
        }
        s.pick = { x: x, y: y, t: 0 };
      }
      function spawnHole() {
        if (s.holes.length >= 12) return;
        for (let i = 0; i < 40; i++) {
          const r = rnd(22, 34);
          const x = rnd(ARENA.x + r + 14, ARENA.x + ARENA.w - r - 14), y = rnd(ARENA.y + r + 14, ARENA.y + ARENA.h - r - 14);
          if (Math.hypot(x - s.bx, y - s.by) < 180) continue;
          if (s.pick && Math.hypot(x - s.pick.x, y - s.pick.y) < r + 60) continue;
          if (s.holes.some(function (h) { return Math.hypot(h.x - x, h.y - y) < h.r + r + 16; })) continue;
          s.holes.push({ x: x, y: y, r: r, g: Settings.reduced ? 1 : 0 });   // g: grows in, unless motion is reduced
          return;
        }
      }

      g.reset = function () {
        s = {
          bx: W / 2, by: ARENA.y + ARENA.h / 2, vx: 0, vy: 0, lives: LIVES, inv: 0, shake: 0,
          holes: [], pick: null, holeT: 3, waveCD: 0, wave: null, t: 0, intro: 1
        };
        g.score = 0; g.over = false;
        particles.clear(); bump.reset();
        spawnPickup(); spawnHole(); spawnHole();
      };
      g.intro = function (t) { s.intro = Settings.full ? U.ease(t) : 1; };

      function shockwave() {
        s.waveCD = WAVE_COOLDOWN;
        s.wave = Settings.reduced ? null : { t: 0, x: s.bx, y: s.by };
        s.holes = s.holes.filter(function (h) {
          const hit = Math.hypot(h.x - s.bx, h.y - s.by) < WAVE_RADIUS + h.r;
          if (hit) particles.burst(h.x, h.y, 7, { color: Theme.p.dark, speed: 160, life: 0.45, size: 6 });
          return !hit;
        });
      }

      g.update = function (dt, inp) {
        particles.update(dt);
        bump.update(dt, g.score);
        s.inv -= dt; s.shake = Math.max(0, s.shake - dt);
        s.waveCD = Math.max(0, s.waveCD - dt);
        if (s.wave) { s.wave.t += dt; if (s.wave.t > WAVE_TIME) s.wave = null; }
        s.holes.forEach(function (h) { if (h.g < 1) h.g = Math.min(1, h.g + dt * 2.2); });
        if (g.over) return;
        s.t += dt;

        if ((inp.actionPressed || inp.tap) && s.waveCD <= 0) shockwave();      // the stick: a tap (press and let go), never while it is held

        // physics: tilt accelerates the ball, drag slows it, walls bounce it
        s.vx += (inp.x * ROLL_ACC - ROLL_DRAG * s.vx) * dt;
        s.vy += (inp.y * ROLL_ACC - ROLL_DRAG * s.vy) * dt;
        s.bx += s.vx * dt; s.by += s.vy * dt;
        const x0 = ARENA.x + BALL_R, x1 = ARENA.x + ARENA.w - BALL_R, y0 = ARENA.y + BALL_R, y1 = ARENA.y + ARENA.h - BALL_R;
        if (s.bx < x0) { s.bx = x0; s.vx = Math.abs(s.vx) * 0.45; }
        if (s.bx > x1) { s.bx = x1; s.vx = -Math.abs(s.vx) * 0.45; }
        if (s.by < y0) { s.by = y0; s.vy = Math.abs(s.vy) * 0.45; }
        if (s.by > y1) { s.by = y1; s.vy = -Math.abs(s.vy) * 0.45; }

        if (s.pick) s.pick.t += dt;
        if (s.pick && Math.hypot(s.pick.x - s.bx, s.pick.y - s.by) < BALL_R + 16) {
          g.score += 1;
          particles.burst(s.pick.x, s.pick.y, 7, { color: Theme.p.accent, speed: 160, life: 0.45, size: 6 });
          spawnPickup(); spawnHole();
        }
        s.holeT -= dt;
        if (s.holeT <= 0) { spawnHole(); s.holeT = Math.max(2.4, 5.5 - s.t * 0.03); }

        if (s.inv <= 0) {
          const hole = s.holes.find(function (h) { return h.g >= 0.8 && Math.hypot(h.x - s.bx, h.y - s.by) < h.r - 4; });
          if (hole) {
            particles.burst(s.bx, s.by, 10, { color: Theme.p.ink, speed: 200, life: 0.45, size: 6 });
            s.lives -= 1; s.inv = 1.2; s.shake = Settings.reduced ? 0 : 0.25;
            if (s.lives <= 0) { g.over = true; return; }
            s.bx = W / 2; s.by = ARENA.y + ARENA.h / 2; s.vx = s.vy = 0;
            s.holes = s.holes.filter(function (h) { return Math.hypot(h.x - s.bx, h.y - s.by) > 170; });
          }
        }
      };

      function ballAlpha() {
        if (s.lives <= 0) return 0;
        if (s.inv <= 0) return 1;
        if (Settings.reduced) return 0.5;                       // steady dim instead of flashing
        return Math.floor(s.inv * 12) % 2 === 0 ? 0 : 1;
      }

      g.draw = function (ctx) {
        const P = Theme.p, a = ballAlpha(), full = Settings.full;
        const br = BALL_R * s.intro;
        ctx.save();
        if (s.shake > 0 && full) ctx.translate((Math.random() - 0.5) * 48 * s.shake, (Math.random() - 0.5) * 48 * s.shake);

        // shadows first: they only ever fall on the background
        if (s.pick) Shadow.rect(ctx, s.pick.x - 12, s.pick.y - 12, 24, 24);
        if (a && br > 0.5) { ctx.globalAlpha = a; Shadow.circle(ctx, s.bx, s.by, br); ctx.globalAlpha = 1; }

        // the board
        ctx.fillStyle = P.floor; U.roundRect(ctx, ARENA.x, ARENA.y, ARENA.w, ARENA.h, 26); ctx.fill();
        s.holes.forEach(function (h) {                          // dark discs sunk into the floor (no shadow)
          const r = h.r * (full ? 0.25 + 0.75 * h.g : 1);
          ctx.fillStyle = P.dark; ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, 6.3); ctx.fill();
          ctx.fillStyle = P.deep; ctx.beginPath(); ctx.arc(h.x, h.y, r * 0.66, 0, 6.3); ctx.fill();
        });
        if (s.pick) {
          const pulse = full ? 1 + 0.08 * Math.sin(s.pick.t * 6) : 1;
          ctx.save(); ctx.translate(s.pick.x, s.pick.y); ctx.scale(pulse, pulse);
          ctx.fillStyle = P.accent; U.roundRect(ctx, -12, -12, 24, 24, 5); ctx.fill();
          ctx.restore();
        }
        if (a && br > 0.5) { ctx.globalAlpha = a; ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(s.bx, s.by, br, 0, 6.3); ctx.fill(); ctx.globalAlpha = 1; }
        if (s.wave) {
          const t = s.wave.t / WAVE_TIME;
          ctx.strokeStyle = P.ink; ctx.globalAlpha = 1 - t; ctx.lineWidth = 6;
          ctx.beginPath(); ctx.arc(s.wave.x, s.wave.y, WAVE_RADIUS * (1 - Math.pow(1 - t, 3)), 0, 6.3); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        particles.draw(ctx);
        ctx.restore();

        // HUD
        U.scaledText(ctx, String(g.score), 32, 46, { size: 52, color: P.ink, baseline: 'middle' }, bump.k());
        T(ctx, 'LIVES', W - 190, 20, { size: 13, color: P.dim, baseline: 'middle', spacing: 2 });
        for (let i = 0; i < LIVES; i++) {
          const bx = W - 190 + i * 28, by = 34;
          if (i < s.lives) { ctx.fillStyle = P.ink; ctx.fillRect(bx, by, 16, 16); }
          else { ctx.strokeStyle = P.dim; ctx.lineWidth = 2; ctx.strokeRect(bx + 1, by + 1, 14, 14); }
        }
        const f = 1 - s.waveCD / WAVE_COOLDOWN;                  // shockwave meter
        ctx.fillStyle = P.track; U.roundRect(ctx, W - 190, 66, 96, 8, 4); ctx.fill();
        ctx.fillStyle = f >= 1 ? P.ink : P.dim; U.roundRect(ctx, W - 190, 66, Math.max(8, 96 * f), 8, 4); ctx.fill();
        T(ctx, f >= 1 ? 'SHOCKWAVE READY' : 'SHOCKWAVE', W - 190, 90, { size: 11, color: P.dim, baseline: 'middle', spacing: 2 });
      };

      return g;
    }
  });
})();
