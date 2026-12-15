/*
 * Look: flat colour, white ink, heavy upper-case type, and a hard diagonal "long shadow" that runs
 * from every object to the edge of the window. One style, taken from the Tilt & Shake demo.
 *
 *   Theme.p      canvas palette (games read it every frame)
 *   Theme.font   font stack, Theme.bold   font weight
 *
 * The long shadow in CSS is a stack of 1-step offset shadows. We build it here (it depends on the
 * window size) and expose it as the variables --ls (on the page colour) and --lsv (on the pause veil).
 */
(function (global) {
  'use strict';

  // One colour set (raspberry). Everything else (surfaces, holes, buttons) is derived from it.
  const PALETTES = [
    { name: 'Raspberry', bg: '#C51A4A', long: '#A31440', dark: '#6A0F2B', deep: '#490A1D', accent: '#7BC043' }
  ];
  const KEY = 'piarcade.colour';
  let index = 0;
  try { const v = parseInt(localStorage.getItem(KEY), 10); if (v >= 0 && v < PALETTES.length) index = v; } catch (e) {}

  function hex(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function rgba(h, a) { const c = hex(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function mix(h, k) {                                   // k of the way to white
    const c = hex(h).map(function (v) { return Math.round(v + (255 - v) * k); });
    return 'rgb(' + c.join(',') + ')';
  }
  function shade(h, k) {                                // hex, k of the way to black
    return '#' + hex(h).map(function (v) { return ('0' + Math.round(v * (1 - k)).toString(16)).slice(-2); }).join('');
  }
  function darker(h, k) {
    const c = hex(h).map(function (v) { return Math.round(v * (1 - k)); });
    return 'rgb(' + c.join(',') + ')';
  }

  const p = {};
  function derive(pal) {
    Object.assign(p, {
      bg: pal.bg, ink: '#FFFFFF', dim: 'rgba(255,255,255,0.6)', dark: pal.dark, deep: pal.deep,
      accent: pal.accent, long: pal.long, vlong: darker(pal.deep, 0.5), veil: rgba(pal.dark, 0.62),
      floor: 'rgba(255,255,255,0.09)', lines: 'rgba(255,255,255,0.35)', track: 'rgba(255,255,255,0.28)',
      surface: 'rgba(255,255,255,0.13)', wall: '#FFFFFF', hole: pal.dark, holeRim: pal.deep,
      player: '#FFFFFF', danger: pal.dark, reward: pal.accent, good: pal.accent, hi: '#FFFFFF', hiInk: pal.bg,
      overlay: rgba(pal.dark, 0.62), deco: rgba(pal.dark, 0.28), lite: mix(pal.bg, 0.1),
      tile: mix(pal.bg, 0.16), tshadow: shade(pal.bg, 0.08), thole: shade(pal.bg, 0.5), thole2: shade(pal.bg, 0.68), tlite: mix(pal.bg, 0.3)
    });
  }
  derive(PALETTES[index]);

  const Theme = {
    p: p,
    font: '"Inter", ui-sans-serif, system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    bold: '800',
    radius: 14,
    palettes: PALETTES.map(function (x) { return x.name; }),
    get palette() { return index; },
    setPalette: function (i) {
      index = ((i % PALETTES.length) + PALETTES.length) % PALETTES.length;
      try { localStorage.setItem(KEY, String(index)); } catch (e) {}
      derive(PALETTES[index]); build();
    }
  };

  // ---- long shadow as CSS ----
  function stack(color, len, step) {
    const parts = [];
    for (let d = step; d <= len; d += step) parts.push(d + 'px ' + d + 'px 0 ' + color);
    return parts.join(',');
  }
  function build() {
    const len = Math.min(2200, Math.max(innerWidth, innerHeight) + 40);
    const root = document.documentElement.style;
    root.setProperty('--bg', p.bg); root.setProperty('--long', p.long); root.setProperty('--dark', p.dark);
    root.setProperty('--deep', p.deep); root.setProperty('--accent', p.accent); root.setProperty('--veil', p.veil);
    root.setProperty('--lite', p.lite); root.setProperty('--tile', p.tile);
    root.setProperty('--tshadow', p.tshadow); root.setProperty('--thole', p.thole); root.setProperty('--thole2', p.thole2); root.setProperty('--tlite', p.tlite);
    root.setProperty('--lss', stack(p.long, 66, 3));
    root.setProperty('--ls', stack(p.long, len, 3));
    root.setProperty('--lsv', stack(p.vlong, len, 3));
  }
  let timer = 0;
  addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(build, 120); });
  build();

  global.Theme = Theme;
})(window);
