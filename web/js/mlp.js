/*
 * ArcadeMlp: a tiny feed-forward network for trained DQN policies (no libraries).
 *
 *   spec = { name, frame_skip, actions?, layers: [ { W: [out][in], b: [out], act: 'relu' | 'linear' }, ... ] }
 *
 * `actions` maps the output index to what the game expects. If it is left out, the
 * action is simply the output index (0..n-1).
 * act(obs) returns that action and keeps `q` (Q-values) and `conf` (softmax share of the
 * best action, 0..1) so the game can show how sure the network is.
 * frame_skip = N means: decide once, hold the action for N calls.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArcadeMlp = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function Mlp(spec) {
    this.layers = spec.layers;
    this.actions = Array.isArray(spec.actions) ? spec.actions : null;   // a list that maps output -> game action; a plain count (as rl/ exports it) means identity
    this.skip = spec.frame_skip || 1;
    this.name = spec.name || 'DQN';
    this.speed = 1;
    this.reset();
  }
  Mlp.prototype.reset = function () { this.n = 0; this.last = 0; this.q = null; this.conf = 0; };
  Mlp.prototype.forward = function (x) {
    let h = x;
    for (let l = 0; l < this.layers.length; l++) {
      const L = this.layers[l], out = new Array(L.b.length);
      for (let o = 0; o < out.length; o++) {
        let s = L.b[o]; const w = L.W[o];
        for (let i = 0; i < h.length; i++) s += w[i] * h[i];
        out[o] = L.act === 'relu' ? Math.max(0, s) : s;
      }
      h = out;
    }
    return h;
  };
  Mlp.prototype.act = function (obs) {
    if (this.n++ % this.skip === 0) {
      const q = this.forward(obs);
      let best = 0;
      for (let i = 1; i < q.length; i++) if (q[i] > q[best]) best = i;
      const mx = q[best]; let sum = 0;
      const e = q.map(function (v) { const x = Math.exp(v - mx); sum += x; return x; });
      this.q = q; this.conf = e[best] / sum;
      this.last = this.actions ? this.actions[best] : best;
    }
    return this.last;
  };

  return { Mlp: Mlp };
});
