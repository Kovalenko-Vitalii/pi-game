// Run: node tests/sumo-sim.test.js
const assert = require('assert');
const { Sim, C } = require('../js/sumo-sim.js');
const AI = require('../js/sumo-ai.js');
const { Mlp } = require('../js/mlp.js');

const rnd = seed => { const r = require('../js/sumo-sim.js').mulberry32(seed); let t = 0, a = 0;
  return { act: (o, dt) => { t -= dt; if (t <= 0) { t = 0.3; a = Math.floor(r() * 9); } return a; } }; };
const lvl = (i, seed) => new AI.Scripted(AI.LEVELS[i], seed);

function play(a, b, seed, swap) {
  const s = new Sim(seed), ag = swap ? [b, a] : [a, b];
  let n = 0, last = [0, 0];
  const keep = [0, 0];
  while (s.winner < 0 && n++ < 60 * 60 * 20) {
    // agents decide every 4 frames (15 Hz), like the game
    if (n % 4 === 1) for (let i = 0; i < 2; i++) keep[i] = ag[i].act(s.observe(i), 4 * C.DT);
    s.step(s.decode(0, keep[0]), s.decode(1, keep[1]));
  }
  assert(s.winner >= 0, 'match did not finish');
  return { winner: swap ? 1 - s.winner : s.winner, score: swap ? [s.score[1], s.score[0]] : s.score.slice(), steps: n, bumps: s.bumps };
}
function winRate(mkA, mkB, n = 40) {
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) { const r = play(mkA(i), mkB(i + 900), 300 + i, i % 2 === 1); if (r.winner === 0) a++; else b++; }
  return { a, b };
}

// 1. determinism
const m1 = play(lvl(1, 1), lvl(2, 2), 5), m2 = play(lvl(1, 1), lvl(2, 2), 5);
assert.deepStrictEqual(m1, m2); console.log('determinism ok      ', JSON.stringify(m1));

// 2. rules
let s = new Sim(1); s.phase = 'play'; s.p[0] = { x: C.CX + C.R0 - 1, y: C.CY }; s.v[0] = { x: 300, y: 0 };
s.step({ ax: 0, ay: 0 }, { ax: 0, ay: 0 }); assert(s.out[0] && s.roundWinner === 1 && s.score[1] === 1, 'off the edge loses');
s = new Sim(1); s.phase = 'play';                                   // collision conserves momentum direction, pushes apart
s.p[0] = { x: 350, y: 332 }; s.p[1] = { x: 390, y: 332 }; s.v[0] = { x: 300, y: 0 }; s.v[1] = { x: 0, y: 0 };
s.step({ ax: 0, ay: 0 }, { ax: 0, ay: 0 }); assert(s.v[1].x > 100 && s.v[0].x < 150, 'bump transfers speed'); assert(s.events.some(e => e.t === 'bump'));
assert(C.NACT === 9 && C.OBS_DIM === 9, 'same action and observation sizes as the Python env');
s = new Sim(1); s.phase = 'play'; s.t = C.GRACE + 4; s.step({}, {}); assert(s.R < C.R0, 'platform shrinks after the grace period');
console.log('rules ok');

// 3. the observation is rotated for side 1, and decode mirrors the action
s = new Sim(3); const o0 = s.observe(0), o1 = s.observe(1);
for (let i = 0; i < C.OBS_DIM; i++) assert(Math.abs(o0[i] - o1[i]) < 1e-9, 'both sides see the same thing at a mirrored start (index ' + i + ')');
const d0 = s.decode(0, 1), d1 = s.decode(1, 1); assert(d0.ax > 0.99 && d1.ax < -0.99 && o0.length === 9 && s.decode(0, 0).ax === 0);
console.log('observation ok');

// the game can raise the win target and count duels itself: the sim then keeps starting new rounds
{
  const s = new Sim(3); s.win = Infinity; let points = 0, guard = 0;
  while (points < 4 && guard++ < 60 * 60 * 20) { s.step({ ax: 0, ay: 0 }, s.decode(1, 0)); points += s.events.filter(e => e.t === 'point').length; }
  assert(points === 4 && s.phase !== 'done' && s.winner === -1 && s.score[0] + s.score[1] <= 4, 'with win = Infinity the match never ends by itself');
  console.log('win target ok');
}

// 4. ladder
const rows = [
  ['Easy   vs random', () => winRate(i => lvl(0, i), i => rnd(i))],
  ['Medium vs Easy  ', () => winRate(i => lvl(1, i), i => lvl(0, i))],
  ['Hard   vs Medium', () => winRate(i => lvl(2, i), i => lvl(1, i))],
  ['Hard   vs Easy  ', () => winRate(i => lvl(2, i), i => lvl(0, i))]
];
const res = rows.map(([n, f]) => { const r = f(); console.log(n, JSON.stringify(r)); return r; });
assert(res[0].a > res[0].b, 'Easy should beat random'); assert(res[1].a > res[1].b, 'Medium should beat Easy'); assert(res[2].a > res[2].b, 'Hard should beat Medium');
console.log('difficulty ladder ok');

// 5. policy plumbing: a network that always picks action 3
const W = Array.from({ length: 9 }, () => new Array(9).fill(0)), b = new Array(9).fill(0); b[3] = 6;
const net = new Mlp({ frame_skip: 4, layers: [{ W, b, act: 'linear' }] });
assert.strictEqual(net.act(s.observe(0)), 3); assert(net.conf > 0.9); console.log('mlp policy ok');
