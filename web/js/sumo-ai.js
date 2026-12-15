/*
 * Sumo opponents. act(obs, dt) -> discrete action 0..8 (see sumo-sim.js). They only use the
 * observation, exactly like a trained network would.
 *
 *   Easy    charges straight at you, slowly.
 *   Medium  gets onto the centre side of you, then pushes you outward, off the platform.
 *   Hard    does the same but steers clear of the edge using its own speed (it brakes early
 *           when it is moving outward fast) and leads your movement a little.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sumo-sim.js'));
  else root.SumoAI = factory(root.SumoSim);
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';
  const C = S.C;

  const LEVELS = [
    { name: 'Easy',   kind: 'easy',   think: 0.30, sigma: 0.70 },
    { name: 'Medium', kind: 'medium', think: 0.16, sigma: 0.30 },
    { name: 'Hard',   kind: 'hard',   think: 0.09, sigma: 0.30, lead: 0.08, care: true }
  ];

  function idxFromVec(vx, vy) {
    if (Math.hypot(vx, vy) < 1e-6) return 0;
    let k = Math.round(Math.atan2(vy, vx) / (Math.PI / 4));
    k = ((k % 8) + 8) % 8;
    return 1 + k;
  }

  function Scripted(level, seed) {
    this.lv = level; this.name = level.name; this.speed = 1;
    this.rng = S.mulberry32((seed || 1) + 4241);
    this.reset();
  }
  Scripted.prototype.reset = function () { this.timer = 0; this.last = 0; };
  Scripted.prototype.gauss = function () {
    const u = Math.max(1e-9, this.rng()), v = this.rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  Scripted.prototype.act = function (obs, dt) {
    this.timer -= dt;
    if (this.timer > 0) return this.last;
    this.timer = this.lv.think;

    const R0 = C.R0, VM = C.VMAX, r = C.DISC;
    const px = obs[0] * R0, py = obs[1] * R0, vx = obs[2] * VM, vy = obs[3] * VM;
    let ox = obs[4] * R0, oy = obs[5] * R0;
    const ovx = obs[6] * VM, ovy = obs[7] * VM, R = obs[8] * R0;
    const kind = this.lv.kind;
    let dx, dy;

    if (kind === 'easy') {
      dx = ox - px; dy = oy - py;
    } else {
      if (this.lv.lead) { ox += ovx * this.lv.lead; oy += ovy * this.lv.lead; }         // aim where it is going
      const oR = Math.hypot(ox, oy) || 1, ux = ox / oR, uy = oy / oR;      // outward direction at the opponent
      const along = px * ux + py * uy, oAlong = ox * ux + oy * uy;
      const lat = (px - ox) * -uy + (py - oy) * ux;                        // sideways offset from the line through the opponent
      const behind = along < oAlong - r * 0.6 && Math.abs(lat) < r * 1.4;
      if (behind) { dx = ux * 1.0 + (ox - px) * 0.01; dy = uy * 1.0 + (oy - py) * 0.01; }     // push outward
      else { dx = ox - ux * (r * 2 + 12) - px; dy = oy - uy * (r * 2 + 12) - py; }          // get to the centre side of them
    }

    // stay on the platform
    const pr = Math.hypot(px, py) || 1, outSpeed = (px * vx + py * vy) / pr;
    let margin = R - pr;
    let careful = kind === 'easy' ? margin < 10 : margin < 34 + (this.lv.care ? Math.max(0, outSpeed) * Math.max(0, outSpeed) / 2400 : 0);
    if (careful && (outSpeed > -10 || margin < 14)) { dx = -px; dy = -py; }

    const ang = Math.atan2(dy, dx) + this.gauss() * this.lv.sigma, m = Math.hypot(dx, dy);
    this.last = idxFromVec(m < 1e-6 ? 0 : Math.cos(ang), m < 1e-6 ? 0 : Math.sin(ang));
    return this.last;
  };

  return { LEVELS: LEVELS, Scripted: Scripted, idxFromVec: idxFromVec };
});
