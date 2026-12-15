// Rules of Space Shooter. Run: node tests/shooter-sim.test.js
const assert = require('assert');
const { C, Sim } = require('../js/shooter-sim.js');

const idle = { dx: 0, aim: null, fire: false };
const quiet = seed => { const s = new Sim(seed); s.spawnIn = 1e9; return s; };      // a game with nothing spawning on its own

// --- determinism: the same seed and the same inputs give the same game
{
  const run = seed => {
    const s = new Sim(seed);
    for (let i = 0; i < 60 * 40 && !s.over; i++) s.step(1 / 60, { dx: Math.sin(i / 50), aim: null, fire: i % 7 < 4 });
    return JSON.stringify([s.t.toFixed(4), s.score, s.lives, s.kills, s.enemies.length, s.bullets.length, s.ammo.toFixed(4)]);
  };
  assert.strictEqual(run(5), run(5)); assert.notStrictEqual(run(5), run(6));
  console.log('determinism ok');
}

// --- ship: top speed for keyboard AND hand, clamped at the edges, never teleports
{
  const s = quiet(1);
  s.step(0.1, { dx: 1 }); assert(Math.abs(s.x - (C.W / 2 + C.SHIP_SPEED * 0.1)) < 1e-6, 'keyboard moves at the top speed');
  for (let i = 0; i < 120; i++) s.step(1 / 60, { dx: 1 }); assert.strictEqual(s.x, C.W - C.MARGIN, 'clamped on the right');
  for (let i = 0; i < 240; i++) s.step(1 / 60, { dx: -1 }); assert.strictEqual(s.x, C.MARGIN, 'clamped on the left');
  const a = quiet(1); a.x = 100;
  a.step(0.05, { aim: 700 }); assert(Math.abs(a.x - (100 + C.SHIP_SPEED * 0.05)) < 1e-6, 'a hand cursor far away only gets the top speed');
  a.x = C.MARGIN; let t = 0; while (a.x < C.W - C.MARGIN - 1e-6 && t < 10) { a.step(1 / 60, { aim: 1e6 }); t += 1 / 60; }
  const edge = (C.W - 2 * C.MARGIN) / C.SHIP_SPEED;
  assert(Math.abs(t - edge) < 0.05, 'edge to edge takes ' + edge.toFixed(2) + ' s, not a jump: ' + t.toFixed(2));
  // a big frame (dt = 0.05) cannot skip the limit either
  const b = quiet(1); b.x = 100; b.step(0.05, { aim: 790 }); assert(b.x - 100 <= C.SHIP_SPEED * 0.05 + 1e-6, 'big frames respect it too');
  a.x = 400; a.step(1 / 60, { aim: -5000 }); a.step(1 / 60, { aim: 1e9 }); assert(a.x >= C.MARGIN && a.x <= C.W - C.MARGIN, 'a cursor off screen is clamped');
  const c = quiet(1); c.x = 400; for (let i = 0; i < 120; i++) c.step(1 / 60, { aim: 700 }); assert(Math.abs(c.x - 700) < 1e-6, 'and it arrives');
  console.log('ship ok');
}

// --- ammo: a full magazine, one bullet per shot, recharge once you stop, nothing happens when it is empty
{
  const s = quiet(1);
  assert(s.ammo === C.AMMO_MAX, 'starts full');
  let shots = 0; for (let i = 0; i < 60; i++) { s.step(1 / 60, { fire: true }); shots += s.events.filter(e => e.type === 'shoot').length; }
  assert(Math.abs(shots - Math.ceil(1 / C.COOLDOWN)) <= 1, 'one shot per cooldown: ' + shots);
  assert(Math.abs(s.ammo - (C.AMMO_MAX - shots)) < 1e-6, 'one bullet of ammo per shot (no recharge while you keep firing)');
  // keep holding fire for a long time: the sustained rate is the recharge rate, and ammo never goes negative
  const l = quiet(2); let n = 0, dry = 0, minAmmo = 99;
  for (let i = 0; i < 60 * 20; i++) { l.step(1 / 60, { fire: true }); n += l.events.filter(e => e.type === 'shoot').length; dry += l.events.filter(e => e.type === 'dry').length; minAmmo = Math.min(minAmmo, l.ammo); }
  assert(minAmmo >= 0, 'ammo never negative');
  assert(dry > 0, 'holding fire runs the magazine dry');
  const maxPossible = C.AMMO_MAX + C.AMMO_REGEN * 20;
  assert(n <= maxPossible + 1, 'sustained fire is limited by the recharge: ' + n + ' shots in 20 s (limit ' + maxPossible.toFixed(0) + ')');
  assert(n >= C.AMMO_REGEN * 20 * 0.6, 'but it does keep shooting: ' + n);
  // empty: no bullet leaves the gun
  const e = quiet(3); e.ammo = 0.5; e.sinceShot = 0; e.step(1 / 60, { fire: true });
  assert(e.bullets.length === 0 && e.events.some(x => x.type === 'dry'), 'a dry gun does not fire');
  // recharge: starts after a short pause, then comes back at AMMO_REGEN per second, up to the maximum
  const r = quiet(4); r.ammo = 2; r.sinceShot = 0;
  for (let i = 0; i < 12; i++) r.step(1 / 60, idle); assert(r.ammo === 2, 'no recharge during the short pause after a shot (' + r.ammo.toFixed(2) + ')');
  for (let i = 0; i < 60; i++) r.step(1 / 60, idle); assert(r.ammo > 2 + C.AMMO_REGEN * 0.7 && r.ammo < 2 + C.AMMO_REGEN * 1.1, 'about AMMO_REGEN back per second: ' + r.ammo.toFixed(2));
  for (let i = 0; i < 60 * 10; i++) r.step(1 / 60, idle); assert(r.ammo === C.AMMO_MAX, 'refills to the maximum and no further');
  // firing again interrupts the recharge
  const q = quiet(5); q.ammo = 5; q.step(1 / 60, { fire: true }); assert(q.sinceShot < 0.02, 'a shot restarts the pause');
  console.log('ammo ok');
}

// --- shooting: a bullet kills a small asteroid, a big one takes three, a missed bullet disappears
{
  const t = quiet(1); t.step(1 / 60, idle); t.addEnemy({ x: t.x, y: 300, vy: 0 });
  let killed = false; for (let i = 0; i < 90 && !killed; i++) { t.step(1 / 60, { fire: true }); killed = t.events.some(e => e.type === 'kill'); }
  assert(killed && t.score === 1 && t.kills === 1, 'a small asteroid dies to one bullet and scores 1');
  const u = quiet(1); u.addEnemy({ x: u.x, y: 200, vy: 0, big: true });
  let hits = 0, k2 = false; for (let i = 0; i < 240 && !k2; i++) { u.step(1 / 60, { fire: true }); hits += u.events.filter(e => e.type === 'hit').length; k2 = u.events.some(e => e.type === 'kill'); }
  assert(k2 && hits === 3 && u.score === 3, 'a big asteroid takes three hits and scores 3: ' + hits);
  const m = quiet(1); m.step(1 / 60, { fire: true }); for (let i = 0; i < 90; i++) m.step(1 / 60, idle);
  assert(m.bullets.length === 0 && m.misses === 1, 'a missed bullet is removed');
  console.log('shooting ok');
}

// --- asteroids move: they fall, drift sideways, bounce off the walls, weave, spin and stay inside the field
{
  const s = quiet(1);
  const d = s.addEnemy({ x: 400, y: 100, vy: 100, vx: 120, spin: 1 });
  for (let i = 0; i < 60; i++) s.step(1 / 60, idle);
  assert(Math.abs(d.x - 520) < 2 && d.y > 190 && Math.abs(d.rot - 1) < 0.02, 'falls, drifts and spins: x=' + d.x.toFixed(0) + ' y=' + d.y.toFixed(0));
  const b = quiet(1); const w = b.addEnemy({ x: 700, y: 50, vy: 40, vx: 300 });
  let bounced = false; for (let i = 0; i < 180; i++) { b.step(1 / 60, idle); if (w.vx < 0) bounced = true; assert(w.x <= C.W - C.MARGIN - w.size / 2 + 1e-6 && w.x >= C.MARGIN + w.size / 2 - 1e-6, 'stays inside the field'); }
  assert(bounced, 'bounces off the right wall');
  const z = quiet(1); const wz = z.addEnemy({ x: 400, y: 50, vy: 20, zig: true, amp: 60, phase: 0 });
  let lo = 1e9, hi = -1e9; for (let i = 0; i < 240; i++) { z.step(1 / 60, idle); lo = Math.min(lo, wz.x); hi = Math.max(hi, wz.x); }
  assert(hi - lo > 100, 'a weaving asteroid swings from side to side: ' + (hi - lo).toFixed(0) + ' px');
  // the spawner makes moving asteroids, and not many of them
  const g = new Sim(7); const seen = []; for (let i = 0; i < 60 * 30 && !g.over; i++) { g.step(1 / 60, { aim: 400 }); }
  const sp = new Sim(9); for (let k = 0; k < 40; k++) sp.spawn();
  assert(sp.enemies.every(e => Math.abs(e.vx) >= 15 && Math.abs(e.vx) <= 60), 'every new asteroid drifts gently sideways');
  assert(sp.enemies.every(e => !e.zig && e.amp === 0), 'none of them weaves: they keep their course');
  assert(sp.enemies.some(e => e.big) && sp.enemies.some(e => !e.big), 'a mix of kinds');
  assert(sp.enemies.every(e => e.vy <= (e.big ? 70 : 120)), 'slow');
  assert(new Sim(1).level(0).every >= 2, 'few asteroids: at least ' + new Sim(1).level(0).every + ' s apart at the start');
  console.log('movement ok');
}

// --- lives: a crash costs a life and gives a short grace period; a leak costs a life; zero lives ends the game
{
  const s = quiet(1);
  s.addEnemy({ x: s.x, y: C.SHIP_Y, vy: 0 });
  s.step(1 / 60, idle); assert(s.lives === C.LIVES - 1 && s.events.some(e => e.type === 'crash') && s.enemies.length === 0, 'crash');
  s.addEnemy({ x: s.x, y: C.SHIP_Y, vy: 0 });
  s.step(1 / 60, idle); assert(s.lives === C.LIVES - 1, 'no second crash during the grace period');
  s.inv = 0; s.step(1 / 60, idle); assert(s.lives === C.LIVES - 2, 'and one after it');
  const l = quiet(1);
  l.addEnemy({ x: 50, y: C.H + 60, vy: 0 });
  l.step(1 / 60, idle); assert(l.lives === C.LIVES - 1 && l.events.some(e => e.type === 'leak'), 'leak');
  l.lives = 1; l.addEnemy({ x: 50, y: C.H + 60, vy: 0 });
  l.step(1 / 60, idle); assert(l.over && l.events.some(e => e.type === 'over'), 'game over at zero lives');
  const before = l.t; l.step(1, idle); assert(l.t === before, 'nothing moves after game over');
  console.log('lives ok');
}

// --- difficulty only ever gets harder, and is capped
{
  const s = new Sim(1); let prev = s.level(0);
  for (let t = 5; t <= 600; t += 5) {
    const lv = s.level(t);
    assert(lv.every <= prev.every && lv.speed >= prev.speed && lv.big >= prev.big, 'monotonic at ' + t);
    prev = lv;
  }
  const end = s.level(1e6); assert(end.every === C.SPAWN_MIN && end.speed === C.SPEED_CAP && end.big === C.BIG_CAP, 'capped');
  console.log('difficulty ok');
}

// --- balance: do nothing and you lose fast; a good player lasts a good while but not forever.
// The bot knows where every asteroid is and where it will be, but has the same top speed and the same ammo as you.
{
  const play = (seed, policy, limit) => {
    const s = new Sim(seed);
    for (let i = 0; i < 60 * limit && !s.over; i++) s.step(1 / 60, policy(s));
    return s;
  };
  const target = s => s.enemies.filter(e => e.y < C.SHIP_Y - 20).sort((a, b) => b.y - a.y)[0];
  const bot = s => {
    const e = target(s); if (!e) return { aim: null, fire: false };
    const tt = Math.max(0, (C.SHIP_Y - 20 - e.y)) / C.BULLET_V, lead = e.x + e.vx * tt;       // aim where it will be when the bullet gets there
    return { aim: lead, fire: Math.abs(lead - s.x) < e.size / 2 - 4 };
  };
  const nothing = [], botT = [], botS = [];
  for (let seed = 1; seed <= 12; seed++) {
    nothing.push(play(seed, () => idle, 120).t);
    const b = play(seed, bot, 400); botT.push(b.t); botS.push(b.score);
  }
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  console.log('doing nothing lasts on average ' + avg(nothing).toFixed(1) + ' s');
  console.log('a bot with perfect aim lasts on average ' + avg(botT).toFixed(1) + ' s (min ' + Math.min.apply(null, botT).toFixed(0) + ', max ' + Math.max.apply(null, botT).toFixed(0) + ') and scores ' + avg(botS).toFixed(0));
  assert(avg(nothing) < 30, 'idle players lose quickly');
  assert(avg(botT) > 45, 'a good player lasts a good while');
  console.log('balance ok');
}

console.log('shooter tests passed');
