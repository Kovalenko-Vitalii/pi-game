/*
 * Sumo Bumpers simulation: pure, deterministic, no DOM. Browser + Node.
 * Single source of truth for the rules; the RL environment must mirror it.
 *
 * Two discs on a round platform that starts to shrink after a grace period. Push the other
 * one off. A disc is out when its centre leaves the platform. First to WIN rounds.
 *
 *   sim.step(in0, in1)      in = { ax, ay }   ax, ay in [-1, 1] (a push direction)
 *   sim.decode(side, idx)   discrete action 0..8 -> input in WORLD coordinates
 *   sim.observe(side)       vector rotated 180 degrees for side 1, so one network can play both sides
 *
 * There is no brace: you can only push. The physics is identical to the Python training env (sumo_env.py).
 *
 * Discrete actions (for DQN): 0 = stay, 1..8 = push in direction (d-1) * 45 degrees.
 *
 * Observation (9 numbers, agent's point of view):
 *   0,1  own position from the platform centre   (/ R0)
 *   2,3  own velocity                             (/ VMAX)
 *   4,5  opponent position                        (/ R0)
 *   6,7  opponent velocity                        (/ VMAX)
 *   8    current platform radius                  (/ R0)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SumoSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const C = {
    W: 800, H: 600, CX: 400, CY: 332,
    R0: 250, RMIN: 90, DISC: 22,
    ACC: 1500, DAMP: 1.5, VMAX: 420, REST: 0.9, M: 1,
    GRACE: 4, SHRINK: 14, ROUND_MAX: 60,
    START: 120, WIN: 3,
    SERVE: 1.0, POINT: 1.4,
    DT: 1 / 60,
    OBS_VERSION: 2, OBS_DIM: 9, NACT: 9
  };

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function Sim(seed) { this.reset(seed); }

  Sim.prototype.reset = function (seed) {
    this.seed = seed == null ? (Date.now() & 0x7fffffff) : seed;
    this.rng = mulberry32(this.seed);
    this.score = [0, 0];
    this.win = C.WIN;                       // rounds needed to win the match; the game can raise it and do its own scoring
    this.round = 0;
    this.winner = -1;
    this.bumps = 0;
    this.newRound();
  };

  Sim.prototype.newRound = function () {
    const a = this.rng() * Math.PI * 2, c = Math.cos(a) * C.START, s = Math.sin(a) * C.START;
    this.p = [{ x: C.CX - c, y: C.CY - s }, { x: C.CX + c, y: C.CY + s }];
    this.v = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    this.R = C.R0;
    this.t = 0;                       // time since the round started playing
    this.out = [false, false];
    this.roundWinner = -1;            // -1 running, 0/1 winner, 2 draw
    this.phase = 'serve';             // serve | play | point | done
    this.timer = C.SERVE;
    this.events = [];
  };

  Sim.prototype.decode = function (side, idx) {
    const d = idx | 0, s = side === 0 ? 1 : -1;
    if (d <= 0 || d > 8) return { ax: 0, ay: 0 };
    const ang = (d - 1) * Math.PI / 4;
    return { ax: Math.cos(ang) * s, ay: Math.sin(ang) * s };
  };

  Sim.prototype.step = function (in0, in1) {
    const dt = C.DT, ev = this.events, inputs = [in0, in1];
    ev.length = 0;
    if (this.phase === 'serve') { this.timer -= dt; if (this.timer <= 0) this.phase = 'play'; return; }
    if (this.phase === 'point') {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.score[0] >= this.win || this.score[1] >= this.win) { this.phase = 'done'; }
        else { this.round++; this.newRound(); }
      }
      return;
    }
    if (this.phase === 'done') return;

    this.t += dt;
    if (this.t > C.GRACE) this.R = Math.max(C.RMIN, C.R0 - (this.t - C.GRACE) * C.SHRINK);

    for (let i = 0; i < 2; i++) {
      const inp = inputs[i] || { ax: 0, ay: 0 };
      let ax = +inp.ax || 0, ay = +inp.ay || 0;
      const m = Math.hypot(ax, ay);
      if (m > 1) { ax /= m; ay /= m; }
      const k = C.ACC * dt;
      const v = this.v[i];
      v.x += ax * k; v.y += ay * k;
      const damp = Math.exp(-C.DAMP * dt);
      v.x *= damp; v.y *= damp;
      const sp = Math.hypot(v.x, v.y);
      if (sp > C.VMAX) { v.x *= C.VMAX / sp; v.y *= C.VMAX / sp; }
      this.p[i].x += v.x * dt; this.p[i].y += v.y * dt;
    }

    // disc against disc
    const a = this.p[0], b = this.p[1];
    let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    const minD = C.DISC * 2;
    if (d < minD) {
      if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
      const nx = dx / d, ny = dy / d, m0 = C.M, m1 = C.M;
      const over = minD - d, w0 = m1 / (m0 + m1), w1 = m0 / (m0 + m1);
      a.x -= nx * over * w0; a.y -= ny * over * w0; b.x += nx * over * w1; b.y += ny * over * w1;
      const vn = (this.v[1].x - this.v[0].x) * nx + (this.v[1].y - this.v[0].y) * ny;
      if (vn < 0) {
        const j = -(1 + C.REST) * vn / (1 / m0 + 1 / m1);
        this.v[0].x -= j / m0 * nx; this.v[0].y -= j / m0 * ny;
        this.v[1].x += j / m1 * nx; this.v[1].y += j / m1 * ny;
        this.bumps++;
        ev.push({ t: 'bump', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, s: Math.min(1, -vn / C.VMAX) });
      }
    }

    // falling off
    for (let i = 0; i < 2; i++) {
      const p = this.p[i];
      if (Math.hypot(p.x - C.CX, p.y - C.CY) > this.R) {
        this.out[i] = true;
        ev.push({ t: 'fall', side: i, x: p.x, y: p.y });
      }
    }
    if (this.out[0] || this.out[1]) this.endRound(this.out[0] && this.out[1] ? 2 : (this.out[0] ? 1 : 0));
    else if (this.t > C.ROUND_MAX) this.endRound(2);
  };

  Sim.prototype.endRound = function (w) {
    this.roundWinner = w;
    if (w < 2) this.score[w]++;
    this.events.push({ t: 'point', side: w });
    if (this.score[0] >= this.win) this.winner = 0; else if (this.score[1] >= this.win) this.winner = 1;
    this.phase = 'point'; this.timer = C.POINT;
  };

  Sim.prototype.observe = function (side) {
    const s = side === 0 ? 1 : -1, me = side, op = 1 - side;
    const P = this.p, V = this.v;
    return [
      (P[me].x - C.CX) / C.R0 * s, (P[me].y - C.CY) / C.R0 * s,
      V[me].x / C.VMAX * s, V[me].y / C.VMAX * s,
      (P[op].x - C.CX) / C.R0 * s, (P[op].y - C.CY) / C.R0 * s,
      V[op].x / C.VMAX * s, V[op].y / C.VMAX * s,
      this.R / C.R0
    ];
  };

  return { Sim: Sim, C: C, mulberry32: mulberry32 };
});
