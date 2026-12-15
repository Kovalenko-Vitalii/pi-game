/*
 * ShooterSim: the rules of Space Shooter, with no drawing. Deterministic for a seed, so it can be tested in node.
 *
 *   const sim = new ShooterSim.Sim(seed);
 *   sim.step(dt, { dx, aim, fire })      (aim is only used by the tests' bot)
 *       dx    keyboard steering, -1..1 (null when unused)
 *       aim   absolute x in field units the ship should head for (a hand cursor), or null
 *       fire  true while the fire button (or a pinch) is held
 *   sim.events   what happened during the last step: shoot, dry, hit, kill, crash, leak, over
 *
 * Rules: slide along the bottom and shoot the asteroids that fall from the top. The ship has a top speed (so a hand
 * cannot teleport it), and the gun has limited ammo that recharges while you ease off. You have 3 lives. An asteroid
 * that hits you or slips past the bottom costs one. There are few asteroids, and they are slow. Each keeps a steady course
 * (a gentle drift, bouncing off the walls) and they get a little faster the longer you last.
 * `fire` is true for the frames the gun should fire: held for a keyboard, a single frame for each tap of the Sense HAT stick.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShooterSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const C = {
    W: 800, H: 600,
    SHIP_Y: 530, SHIP_W: 46, SHIP_H: 40, MARGIN: 34,
    SHIP_SPEED: 520,           // top speed of the ship (px/s), for the keyboard and for a hand cursor alike
    BULLET_V: 780, BULLET_W: 6, BULLET_H: 18, COOLDOWN: 0.17,
    AMMO_MAX: 10, AMMO_REGEN: 3, REGEN_DELAY: 0.3,   // bullets in the magazine, bullets per second back, pause after a shot
    LIVES: 3, INVULN: 1.4,
    SPAWN0: 2.2, SPAWN_MIN: 1.2, SPAWN_RAMP: 0.007,    // seconds between asteroids, and how fast that shrinks per second played
    SPEED_RAMP: 1 / 260, SPEED_CAP: 1.6,
    BIG0: 0.1, BIG_RAMP: 1 / 450, BIG_CAP: 0.3       // chance that an asteroid is a big one
  };

  // small seeded generator (mulberry32)
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function Sim(seed) {
    this.seed = seed == null ? (Math.random() * 4294967296) >>> 0 : seed >>> 0;
    this.rand = rng(this.seed);
    this.reset();
  }

  Sim.prototype.reset = function () {
    this.t = 0;
    this.x = C.W / 2;
    this.lives = C.LIVES;
    this.score = 0; this.kills = 0; this.shots = 0; this.misses = 0;
    this.bullets = []; this.enemies = [];
    this.cd = 0; this.inv = 0; this.spawnIn = 0.6;
    this.ammo = C.AMMO_MAX; this.sinceShot = 99;
    this.over = false;
    this.events = [];
  };

  // difficulty at time t: [seconds between asteroids, speed multiplier, chance of a big one]
  Sim.prototype.level = function (t) {
    t = t == null ? this.t : t;
    return {
      every: Math.max(C.SPAWN_MIN, C.SPAWN0 - C.SPAWN_RAMP * t),
      speed: Math.min(C.SPEED_CAP, 1 + t * C.SPEED_RAMP),
      big: Math.min(C.BIG_CAP, C.BIG0 + t * C.BIG_RAMP)
    };
  };

  // Put an asteroid in play. Anything not given gets a default (the tests use this to set up a situation).
  Sim.prototype.addEnemy = function (o) {
    const big = !!o.big, size = o.size || (big ? 58 : 34);
    const e = Object.assign({
      x: C.W / 2, y: -size, size: size, big: big, hp: big ? 3 : 1, points: big ? 3 : 1,
      vy: 100, vx: 0, zig: false, amp: 0, phase: 0, rot: 0, spin: 0, age: 0, flash: 0
    }, o);
    e.maxHp = o.maxHp || e.hp;
    e.bx = e.x;                       // where it would be without the weave
    this.enemies.push(e);
    return e;
  };

  Sim.prototype.spawn = function () {
    const lv = this.level(), r = this.rand;
    const big = r() < lv.big;
    const size = big ? 58 : 34, side = r() < 0.5 ? -1 : 1;
    this.addEnemy({
      x: C.MARGIN + size / 2 + r() * (C.W - 2 * C.MARGIN - size),
      size: size, big: big,
      vy: (big ? 45 + r() * 25 : 70 + r() * 50) * lv.speed,
      vx: side * (15 + r() * 45),                    // a steady drift: it keeps the same course, apart from bouncing off the sides
      phase: r() * 6.283,
      rot: r() * 6.283, spin: (r() - 0.5) * 3
    });
  };

  Sim.prototype.step = function (dt, inp) {
    this.events.length = 0;
    if (this.over) return;
    inp = inp || {};
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
    for (let i = 0; i < n && !this.over; i++) this.sub(h, inp);
  };

  Sim.prototype.sub = function (h, inp) {
    const ev = this.events;
    this.t += h;

    // ship: never faster than SHIP_SPEED, whatever is asking
    const lo = C.MARGIN, hi = C.W - C.MARGIN, step = C.SHIP_SPEED * h;
    if (inp.aim != null && isFinite(inp.aim)) {
      const d = Math.max(lo, Math.min(hi, inp.aim)) - this.x;
      this.x += Math.abs(d) <= step ? d : Math.sign(d) * step;
    } else if (inp.dx) {
      this.x = Math.max(lo, Math.min(hi, this.x + Math.max(-1, Math.min(1, inp.dx)) * step));
    }
    this.cd = Math.max(0, this.cd - h);
    this.inv = Math.max(0, this.inv - h);

    // ammo comes back at AMMO_REGEN per second, once you have stopped shooting for REGEN_DELAY
    this.sinceShot += h;
    if (this.sinceShot >= C.REGEN_DELAY) this.ammo = Math.min(C.AMMO_MAX, this.ammo + C.AMMO_REGEN * h);

    // fire: hold to keep firing, one shot per cooldown, one bullet of ammo each
    if (inp.fire && this.cd <= 0) {
      if (this.ammo >= 1) {
        this.ammo -= 1; this.cd = C.COOLDOWN; this.sinceShot = 0; this.shots++;
        this.bullets.push({ x: this.x, y: C.SHIP_Y - C.SHIP_H * 0.55 });
        ev.push({ type: 'shoot', x: this.x, y: C.SHIP_Y - C.SHIP_H * 0.55 });
      } else {
        this.cd = C.COOLDOWN;
        ev.push({ type: 'dry' });
      }
    }

    // spawn
    this.spawnIn -= h;
    if (this.spawnIn <= 0) { this.spawn(); this.spawnIn += this.level().every; }

    // bullets
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.y -= C.BULLET_V * h;
      if (b.y < -C.BULLET_H) { this.misses++; this.bullets.splice(i, 1); }
    }

    // asteroids: fall, drift, bounce off the walls, weave, spin, get hit
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.age += h; e.y += e.vy * h; e.rot += e.spin * h; e.flash = Math.max(0, e.flash - h * 6);
      const half = e.size / 2;
      e.bx += e.vx * h;
      if (e.bx < C.MARGIN + half) { e.bx = C.MARGIN + half; e.vx = Math.abs(e.vx); }
      else if (e.bx > C.W - C.MARGIN - half) { e.bx = C.W - C.MARGIN - half; e.vx = -Math.abs(e.vx); }
      e.x = e.zig ? Math.max(C.MARGIN + half, Math.min(C.W - C.MARGIN - half, e.bx + Math.sin(e.age * 2.4 + e.phase) * e.amp)) : e.bx;

      for (let j = this.bullets.length - 1; j >= 0; j--) {
        const b = this.bullets[j];
        if (Math.abs(b.x - e.x) < half + C.BULLET_W / 2 && b.y - C.BULLET_H / 2 < e.y + half && b.y + C.BULLET_H / 2 > e.y - half) {
          this.bullets.splice(j, 1);
          e.hp--; e.flash = 1;
          ev.push({ type: 'hit', x: e.x, y: e.y + half, big: e.big });
          if (e.hp <= 0) break;
        }
      }
      if (e.hp <= 0) {
        this.score += e.points; this.kills++;
        ev.push({ type: 'kill', x: e.x, y: e.y, size: e.size, points: e.points, big: e.big });
        this.enemies.splice(i, 1);
        continue;
      }

      // ship collision
      if (this.inv <= 0 && Math.abs(e.x - this.x) < half + C.SHIP_W * 0.36 && Math.abs(e.y - C.SHIP_Y) < half + C.SHIP_H * 0.4) {
        this.lives--; this.inv = C.INVULN;
        ev.push({ type: 'crash', x: e.x, y: e.y, size: e.size });
        this.enemies.splice(i, 1);
        if (this.lives <= 0) { this.over = true; ev.push({ type: 'over' }); return; }
        continue;
      }

      // slipped past the bottom
      if (e.y - half > C.H + 10) {
        this.lives--;
        ev.push({ type: 'leak', x: e.x, y: C.H, size: e.size });
        this.enemies.splice(i, 1);
        if (this.lives <= 0) { this.over = true; ev.push({ type: 'over' }); return; }
      }
    }
  };

  return { C: C, Sim: Sim, rng: rng };
});
