/*
 * User settings. For now: reduced motion.
 * Defaults to the OS "reduce motion" preference until the user chooses.
 *
 *   Settings.full      true  -> all animation on
 *   Settings.reduced   true  -> no shake, flashes, particles, pulses, background drift
 *
 * Games check these before any non-essential motion. CSS uses <html data-motion>.
 */
(function (global) {
  'use strict';
  // Scoring changed (Sumo: matches won, Balance Board: squares collected, Space Shooter: asteroids destroyed), so best scores
  // saved on the old scales are cleared once.
  try {
    if (localStorage.getItem('piarcade.scoring') !== '2') {
      ['sumo', 'balance', 'shooter', 'maze'].forEach(function (k) { localStorage.removeItem('piarcade.best.' + k); });
      localStorage.setItem('piarcade.scoring', '2');
    }
  } catch (e) {}
  const KEY = 'piarcade.reduced';
  let reduced = false;
  try {
    const v = localStorage.getItem(KEY);
    reduced = v === null ? matchMedia('(prefers-reduced-motion: reduce)').matches : v === '1';
  } catch (e) {}

  // Which controller the player uses: the keyboard, or the Sense HAT joystick or tilt on Pi B (they arrive over MQTT, see pad.js).
// Changing it fires a 'piarcade:controller' event on window.
  const CKEY = 'piarcade.controller';
  const CONTROLLERS = [
    { id: 'keyboard', name: 'Keyboard' }, { id: 'joystick', name: 'Joystick' }, { id: 'tilt', name: 'Tilt' }
  ];
  let ctl = 0;
  try { const i = CONTROLLERS.findIndex(function (c) { return c.id === localStorage.getItem(CKEY); }); if (i >= 0) ctl = i; } catch (e) {}

  // Tilt sensitivity: scales the tilt range. Higher = a smaller tilt is enough.
  const SKEY = 'piarcade.sensitivity';
  const SENS = [{ name: 'Lowest', f: 0.6 }, { name: 'Low', f: 0.8 }, { name: 'Medium', f: 1 }, { name: 'High', f: 1.3 }, { name: 'Highest', f: 1.7 }];
  let sens = 2;
  try { const v = parseInt(localStorage.getItem(SKEY), 10); if (v >= 0 && v < SENS.length) sens = v; } catch (e) {}

  function apply() { document.documentElement.setAttribute('data-motion', reduced ? 'reduced' : 'full'); }

  const Settings = {
    get reduced() { return reduced; },
    get full() { return !reduced; },
    controllers: CONTROLLERS,
    get controller() { return ctl; },
    setController: function (i) {
      ctl = ((i % CONTROLLERS.length) + CONTROLLERS.length) % CONTROLLERS.length;
      try { localStorage.setItem(CKEY, CONTROLLERS[ctl].id); } catch (e) {}
      dispatchEvent(new Event('piarcade:controller'));
    },
    sensitivities: SENS.map(function (s) { return s.name; }),
    get sensitivity() { return sens; },
    get sensFactor() { return SENS[sens].f; },
    setSensitivity: function (i) {
      sens = Math.max(0, Math.min(SENS.length - 1, i | 0));
      try { localStorage.setItem(SKEY, String(sens)); } catch (e) {}
    },
    setReduced: function (v) {
      reduced = !!v;
      try { localStorage.setItem(KEY, reduced ? '1' : '0'); } catch (e) {}
      apply();
    }
  };
  apply();
  global.Settings = Settings;
})(window);
