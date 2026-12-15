(function () {
  'use strict';
  const U = PiGames.Util, Particles = PiGames.Particles, T = U.text;
  const C = SumoSim.C, AI = SumoAI;
  const LEVEL_KEY = 'piarcade.sumo.opponent2';
  const STEP = 4;                         // opponent decides every 4 sim steps (15 Hz), like a trained policy would

  PiGames.run({
    create: function (W, H) {
      const particles = new Particles();
      const bump = new U.Bump();
      const policies = [];
      const seedParam = new URLSearchParams(location.search).get('seed');

      // Two opponents. Simple = the network trained with reinforcement learning (rl/). Hard = the hand-written rules (sumo-ai.js).
      // Hard is the default. If the network file did not load, Simple falls back to the scripted Medium so the game still works.
      const NAMES = ['Simple', 'Hard'], HARD = 1;
      let level = HARD;
      try { const v = localStorage.getItem(LEVEL_KEY); if (v !== null && (+v === 0 || +v === 1)) level = +v; } catch (e) {}
      function makeOpp(seed) {
        let o;
        if (level === HARD) o = new AI.Scripted(AI.LEVELS[2], seed);
        else if (policies.length) o = new ArcadeMlp.Mlp(Object.assign({}, policies[0], { frame_skip: 1 }));   // one decision per STEP, as in training
        else o = new AI.Scripted(AI.LEVELS[1], seed);
        o.name = NAMES[level];
        return o;
      }
      if (/^https?:/.test(location.protocol)) try {
        fetch('policies/sumo_dqn.json').then(function (r) { return r.ok ? r.json() : Promise.reject(); })
          .then(function (j) { policies.push(j); }).catch(function () {});
      } catch (e) {}

      const g = {
        id: 'sumo',
        title: 'Sumo Bumpers',
        help: ['Knock the other disc off the platform.'],
        controls: { keyboard: 'Arrows push', joystick: 'Joystick pushes', tilt: 'Tilt pushes' },
        more: [
          'Each match is one duel. Win it to score 1, lose it and you lose a life (3 lives).',
          'The platform shrinks after a few seconds, so someone has to go.'
        ],
        options: [{
          label: 'Opponent',
          values: NAMES,
          index: function () { return level; },
          set: function (i) { level = i; try { localStorage.setItem(LEVEL_KEY, String(i)); } catch (e) {} }
        }],
        score: 0, over: false,
        finalText: function () { return 'Matches won  ' + g.score + '  ·  vs ' + opp.name; }
      };

      let sim, opp, acc, frame, act1, shake, banner, bannerT, intro, doneT;

      g.reset = function () {
        sim = new SumoSim.Sim(seedParam != null ? +seedParam : undefined);
        sim.win = Infinity;                                   // the game does its own scoring: duels won, three lives
        opp = makeOpp(sim.seed);
        acc = 0; frame = 0; act1 = 0; shake = 0; banner = ''; bannerT = 0; intro = 1; doneT = 0;
        g.score = 0; g.over = false;
        particles.clear(); bump.reset();
      };
      g.intro = function (t) { intro = Settings.full ? U.ease(t) : 1; };

      function onEvent(e) {
        const P = Theme.p;
        if (e.t === 'bump') {
          particles.burst(e.x, e.y, 4 + Math.round(e.s * 10), { color: [P.ink, P.accent], speed: 120 + 240 * e.s, life: 0.4, size: 3 });
          if (e.s > 0.25) particles.ring(e.x, e.y, P.ink, 30 + 40 * e.s, 0.3);
          if (Settings.full) shake = Math.max(shake, e.s * 9);
        } else if (e.t === 'fall') {
          const col = e.side === 0 ? P.player : P.dark;
          particles.burst(e.x, e.y, 26, { color: [col, P.accent], speed: 260, life: 0.9, size: 5 });
          particles.ring(e.x, e.y, col, 90, 0.6);
          if (Settings.full) shake = 12;
        } else if (e.t === 'point') {
          banner = e.side === 2 ? 'DRAW' : (e.side === 0 ? 'MATCH WON' : 'MATCH LOST');
          bannerT = 1;
        }
      }

      const LIVES = 3;
      function lost() { return sim.score[1] >= LIVES; }              // out of lives

      g.update = function (dt, inp) {
        particles.update(dt);
        shake = Math.max(0, shake - dt * 30);
        bannerT = Math.max(0, bannerT - dt / 1.6);
        if (g.over) return;
        acc = Math.min(acc + dt, 0.1);
        while (acc >= C.DT && !(lost() && sim.phase === 'point')) {
          acc -= C.DT;
          if (frame++ % STEP === 0) act1 = opp.act(sim.observe(1), C.DT * STEP);
          sim.step({ ax: inp.x, ay: inp.y }, sim.decode(1, act1));
          for (let i = 0; i < sim.events.length; i++) onEvent(sim.events[i]);
        }
        if (lost() && sim.phase === 'point') { doneT += dt; if (doneT > 1.0) g.over = true; }
        g.score = sim.score[0];                                       // matches won
        bump.update(dt, g.score);
      };

      function disc(ctx, P, i, col) {
        const p = sim.p[i], v = sim.v[i], r = C.DISC, full = Settings.full;
        if (full) {                                            // squash along the direction of travel
          const sp = Math.min(1, Math.hypot(v.x, v.y) / C.VMAX);
          const a = Math.atan2(v.y, v.x);
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a);
          ctx.scale(1 + 0.14 * sp, 1 - 0.10 * sp);
          ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.3); ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.3); ctx.fill();
        }
        // facing nub
        const sp = Math.hypot(v.x, v.y);
        if (sp > 20) {
          ctx.fillStyle = P.accent; ctx.beginPath();
          ctx.arc(p.x + v.x / sp * r * 0.55, p.y + v.y / sp * r * 0.55, r * 0.28, 0, 6.3); ctx.fill();
        }
      }

      g.draw = function (ctx) {
        const P = Theme.p, full = Settings.full;
        const alive0 = !sim.out[0] || sim.phase !== 'point', alive1 = !sim.out[1] || sim.phase !== 'point';
        ctx.save();
        if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

        // shadows first (discs only; the platform is a flat floor)
        if (alive0) Shadow.circle(ctx, sim.p[0].x, sim.p[0].y, C.DISC);
        if (alive1) Shadow.circle(ctx, sim.p[1].x, sim.p[1].y, C.DISC);

        // platform: faint outline of the original size, solid current size
        ctx.strokeStyle = P.lines; ctx.lineWidth = 2; ctx.setLineDash([6, 8]);
        ctx.beginPath(); ctx.arc(C.CX, C.CY, C.R0, 0, 6.3); ctx.stroke(); ctx.setLineDash([]);
        const R = sim.R;
        ctx.fillStyle = P.surface; ctx.beginPath(); ctx.arc(C.CX, C.CY, R, 0, 6.3); ctx.fill();
        const shrinking = sim.t > C.GRACE && R > C.RMIN + 0.5;
        ctx.strokeStyle = shrinking ? P.dark : P.lines; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(C.CX, C.CY, R, 0, 6.3); ctx.stroke();

        // discs
        if (alive0) disc(ctx, P, 0, P.player);
        if (alive1) disc(ctx, P, 1, P.dark);
        if (sim.phase === 'serve' && full) {
          ctx.strokeStyle = P.ink; ctx.lineWidth = 2;
          for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.arc(sim.p[i].x, sim.p[i].y, C.DISC + 6 + 30 * (sim.timer / C.SERVE), 0, 6.3); ctx.stroke(); }
        }
        particles.draw(ctx);
        ctx.restore();

        // hud
        U.scaledText(ctx, String(g.score), W / 2, 40, { size: 30, color: P.ink, align: 'center' }, bump.k());
        T(ctx, 'MATCHES WON', W / 2, 12, { size: 12, color: P.dim, align: 'center', spacing: 2 });
        T(ctx, 'VS ' + opp.name.toUpperCase(), 24, 17, { size: 11, color: P.dim, align: 'left', weight: '700', spacing: 2 });
        if (opp.q) T(ctx, 'confidence ' + Math.round(opp.conf * 100) + '%', 24, 36, { size: 11, color: P.dim, align: 'left', weight: '700', spacing: 2 });
        T(ctx, 'LIVES', W - 24, 17, { size: 11, color: P.dim, align: 'right', weight: '700', spacing: 2 });
        for (let i = 0; i < LIVES; i++) {                              // one disc per life left
          const x = W - 34 - i * 26, y = 40, on = i < LIVES - sim.score[1];
          ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.3);
          if (on) { ctx.fillStyle = P.ink; ctx.fill(); } else { ctx.strokeStyle = P.dim; ctx.lineWidth = 2; ctx.stroke(); }
        }
        if (shrinking) T(ctx, 'PLATFORM SHRINKING', W / 2, H - 22, { size: 12, color: P.ink, align: 'center', spacing: 3 });
        else if (sim.phase === 'serve') T(ctx, 'GET READY', W / 2, C.CY - 90, { size: 22, color: P.hi, align: 'center', spacing: 3 });

        if (bannerT > 0 && banner) {
          ctx.globalAlpha = Math.min(1, bannerT * 2);
          T(ctx, banner, W / 2, C.CY - 18 - (full ? (1 - bannerT) * 14 : 0), { size: 30, color: P.hi, align: 'center', spacing: 3 });
          ctx.globalAlpha = 1;
        }
      };

      return g;
    }
  });
})();
