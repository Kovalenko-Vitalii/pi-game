/*
 * Input layer.
 *
 * GAMEPLAY - every game reads ONE normalised object per frame:
 *   { x, y, action, actionPressed, menu }
 *     x: -1 (left) .. +1 (right)     y: -1 (up) .. +1 (down)
 *     action: held       menu: true on the frame the Sense HAT stick has been held down for LONG_PRESS seconds (= pause)
 *   tap: true on the frame the stick is let go after a quick press (under TAP_MAX). The stick fires one shot / one power-up per tap,
 *        never while it is held. A stick that is held longer shows the pause ring instead.
 *   Input.hold: 0..1, how far the long press has got (the game draws a ring while it is going)
 *
 * MENUS - everything is driven by five joystick-style events (+ back):
 *   'up' 'down' 'left' 'right' 'select' 'back'
 *   Input.nav() returns the events since the last call.
 *
 * A controller is an adapter { id, read(dt) -> {x, y, action} } pushed onto Input.adapters.
 * Adapters that are naturally event based (the Sense HAT joystick) also call
 * Input.pushNav('up' | 'down' | 'left' | 'right' | 'select' | 'back').
 *
 * The Sense HAT joystick has no spare buttons, so:
 *   - middle press  = action in games, 'select' in menus
 *   - long press (2 s, in a game) = pause (the `menu` flag). An adapter reports the stick as { stick: true }; the keyboard pauses with Esc.
 * When several adapters are active, the one with the biggest deflection wins.
 */
(function (global) {
  'use strict';

  const down = new Set();     // keys currently held
  const tapped = new Set();   // keys pressed this frame (edge)
  const navQueue = [];

  const PREVENT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace']);
  const NAVMAP = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    Enter: 'select', Space: 'select',
    Escape: 'back', KeyP: 'back', Backspace: 'back'
  };

  function pushNav(n) { navQueue.push(n); if (navQueue.length > 8) navQueue.shift(); }

  addEventListener('keydown', function (e) {
    if (PREVENT.has(e.code)) e.preventDefault();
    if (!e.repeat) tapped.add(e.code);
    down.add(e.code);
    const n = NAVMAP[e.code];
    if (n && (!e.repeat || n === 'up' || n === 'down' || n === 'left' || n === 'right')) pushNav(n);
  });
  addEventListener('keyup', function (e) { down.delete(e.code); });
  addEventListener('blur', function () { down.clear(); });

  function isDown() {
    for (let i = 0; i < arguments.length; i++) if (down.has(arguments[i])) return true;
    return false;
  }

  // Moves cur toward target. Keys are digital, so we ramp them to feel analogue
  // (which is what a tilt sensor or joystick gives us later).
  function ramp(cur, target, dt) {
    const reversing = cur !== 0 && Math.sign(cur) !== Math.sign(target);
    const rate = (target === 0 || reversing) ? 14 : 7;
    const d = target - cur, step = rate * dt;
    return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
  }

  const keyboard = {
    id: 'keyboard',
    x: 0, y: 0,
    read: function (dt) {
      const tx = (isDown('ArrowRight', 'KeyD') ? 1 : 0) - (isDown('ArrowLeft', 'KeyA') ? 1 : 0);
      const ty = (isDown('ArrowDown', 'KeyS') ? 1 : 0) - (isDown('ArrowUp', 'KeyW') ? 1 : 0);
      this.x = ramp(this.x, tx, dt);
      this.y = ramp(this.y, ty, dt);
      return {
        x: this.x,
        y: this.y,
        // a tap shorter than one frame still counts for a frame (a fast joystick click does the same)
        action: isDown('Space', 'KeyZ', 'KeyX', 'ShiftLeft', 'ShiftRight') ||
                tapped.has('Space') || tapped.has('KeyZ') || tapped.has('KeyX') || tapped.has('ShiftLeft') || tapped.has('ShiftRight')
      };
    }
  };

  // Shown as pills on the game pages. Flip `ready` when an adapter exists.
  const catalog = [
    { id: 'keyboard', label: 'Keyboard',           ready: true  },
    { id: 'joystick', label: 'Sense HAT joystick', ready: true  },
    { id: 'tilt',     label: 'Tilt',               ready: true  },
  ];

  const adapters = [keyboard];
  const LONG_PRESS = 2.0, TAP_MAX = 0.4;
  let prevAction = false, suppress = false, held = 0, fired = false, wasStick = false;

  const Input = {
    adapters: adapters,
    catalog: catalog,

    read: function (dt) {
      let x = 0, y = 0, action = false, stick = false;
      for (let i = 0; i < adapters.length; i++) {
        const r = adapters[i].read(dt);
        if (Math.abs(r.x) > Math.abs(x)) x = r.x;
        if (Math.abs(r.y) > Math.abs(y)) y = r.y;
        action = action || !!r.action;
        stick = stick || !!r.stick;
      }
      // after a menu press, ignore the held button until it is released
      if (suppress) { if (action) { action = false; stick = false; } else suppress = false; }
      const actionPressed = action && !prevAction;
      prevAction = action;
      let menu = false, tap = false;
      if (stick) {
        held += dt;
        if (held >= LONG_PRESS && !fired) { menu = true; fired = true; }       // once per press
      } else {
        tap = wasStick && held < TAP_MAX && !fired;                            // a quick press, let go
        held = 0; fired = false;
      }
      wasStick = stick;
      Input.hold = fired ? 0 : Math.min(1, held / LONG_PRESS);
      return { x: x, y: y, action: action, actionPressed: actionPressed, tap: tap, menu: menu };
    },

    // Menu events since the last call.
    nav: function () { return navQueue.splice(0); },
    pushNav: pushNav,

    hold: 0,
    TAP_MAX: TAP_MAX, LONG_PRESS: LONG_PRESS,
    suppressAction: function () { suppress = true; held = 0; fired = false; wasStick = false; },

    // True if any of these keys went down this frame.
    pressed: function () {
      for (let i = 0; i < arguments.length; i++) if (tapped.has(arguments[i])) return true;
      return false;
    },

    endFrame: function () { tapped.clear(); }
  };

  global.Input = Input;
})(window);
