(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const set = (id, text) => { const e = $(id); if (e) e.textContent = text; };
  const tile = (id, cls) => { $(id).className = 'tile ' + cls; };
  const fmtMs = (v) => (v == null ? '–' : v.toFixed(0) + ' ms');
  const ago = (s) => (s < 1.5 ? 'just now' : s < 90 ? Math.round(s) + ' s ago' : s < 5400 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago');
  const dur = (s) => (s < 90 ? s + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h');
  let seen = 0, shown = [], failures = 0;

  function paint(s) {
    const c = s.controller, b = s.broker, l = s.link, g = s.gestures;
    set('chip-broker', 'Broker ' + (b.connected ? 'connected' : 'not reachable'));
    set('chip-ctl', 'Controller ' + (c.online ? 'online' : 'offline'));

    // glance: three tiles, each with a state word (never colour alone) and one line of explanation
    if (!b.connected) { tile('t-ctl', 'bad'); set('v-ctl', 'No broker'); set('s-ctl', 'Cannot reach ' + (b.host || 'the broker') + '. Is mosquitto running?'); }
    else if (c.online) { tile('t-ctl', 'ok'); set('v-ctl', 'Online'); set('s-ctl', c.hat === 'simulated' ? 'Simulated sensor (no Sense HAT)' : 'Sense HAT on Pi B'); }
    else { tile('t-ctl', c.reported ? 'warn' : 'idle'); set('v-ctl', c.reported === 'offline' ? 'Offline' : 'Not seen'); set('s-ctl', c.state_age_ms == null ? 'Nothing received yet. Start the controller on Pi B.' : 'Last message ' + ago(c.state_age_ms / 1000)); }

    if (!c.online) { tile('t-link', 'idle'); set('v-link', '–'); set('s-link', 'No controller'); }
    else {
      const bad = l.loss_pct >= 5 || (l.gap_p95_ms != null && l.gap_p95_ms > 250), meh = l.loss_pct >= 1 || (l.gap_p95_ms != null && l.gap_p95_ms > 150);
      tile('t-link', bad ? 'bad' : meh ? 'warn' : 'ok');
      set('v-link', l.rate_hz.toFixed(0) + ' msg/s');
      set('s-link', (bad ? 'Poor' : meh ? 'Uneven' : 'Steady') + ' · ' + l.loss_pct.toFixed(1) + '% lost');
    }

    if (g.last) { tile('t-ges', 'idle'); set('v-ges', g.last.type.toUpperCase()); set('s-ges', 'confidence ' + Math.round(g.last.confidence * 100) + '% · ' + ago(g.last.age_s)); }
    else { tile('t-ges', 'idle'); set('v-ges', 'none yet'); set('s-ges', 'Shake or click the Pi'); }

    // live
    const lv = s.live, on = c.online && lv;
    $('pad').className = 'pad' + (on ? '' : ' off');
    const tx = on ? lv.tilt.x : 0, ty = on ? lv.tilt.y : 0;
    $('tiltdot').style.left = (50 + 44 * tx) + '%'; $('tiltdot').style.top = (50 + 44 * ty) + '%';
    set('r-tilt', on ? 'x ' + tx.toFixed(2) + '   y ' + ty.toFixed(2) : '–');
    const j = on ? lv.joy : { x: 0, y: 0, press: false };
    set('r-joy', on ? (j.press ? 'pressed' : (j.x || j.y) ? 'pushed' : 'centred') : '–');
    $('a-up').className = j.y < 0 ? 'on' : ''; $('a-down').className = j.y > 0 ? 'on' : '';
    $('a-left').className = j.x < 0 ? 'on' : ''; $('a-right').className = j.x > 0 ? 'on' : ''; $('a-press').className = j.press ? 'on' : '';

    // details
    set('d-rate', l.rate_hz.toFixed(1)); set('d-p50', fmtMs(l.gap_p50_ms)); set('d-p95', fmtMs(l.gap_p95_ms)); set('d-max', fmtMs(l.gap_max_ms));
    set('d-recv', l.received); set('d-lost', l.lost); set('d-loss', l.loss_pct.toFixed(2) + ' %'); set('d-bad', l.bad_messages + ' / ' + l.ignored);
    set('d-broker', (b.connected ? 'connected to ' : 'not connected to ') + (b.host || '–'));
    set('d-reported', c.reported || '–'); set('d-hat', c.hat || '–'); set('d-age', c.state_age_ms == null ? '–' : ago(c.state_age_ms / 1000));
    set('d-up', dur(s.uptime_s)); set('d-counts', 'shake ' + g.counts.shake + ', click ' + g.counts.click);
    $('lost').hidden = true; failures = 0;
    return g.counts.shake + g.counts.click;
  }

  function paintEvents(list) {
    const body = $('events');
    body.textContent = '';
    if (!list.length) {
      const tr = document.createElement('tr'), td = document.createElement('td');
      td.colSpan = 4; td.className = 'empty'; td.textContent = 'Nothing yet. Shake or click the Pi.'; tr.appendChild(td); body.appendChild(tr);
      return;
    }
    list.slice(-12).reverse().forEach((e) => {
      const tr = document.createElement('tr');
      const t = document.createElement('td'); t.textContent = e.ts.slice(11, 19) + ' UTC · ' + e.ts.slice(0, 10);
      const k = document.createElement('td'), tag = document.createElement('span'); tag.className = 'tag ' + e.type; tag.textContent = e.type; k.appendChild(tag);
      const c = document.createElement('td'); c.textContent = Math.round(e.confidence * 100) + '%';
      const n = document.createElement('td'); n.className = 'num'; n.textContent = e.id;
      [t, k, c, n].forEach((x) => tr.appendChild(x)); body.appendChild(tr);
    });
    const more = $('more');
    more.hidden = list.length <= 12;
    more.textContent = list.length > 12 ? 'Showing the latest 12 of ' + list.length + '. The CSV has all of them.' : '';
  }

  async function tick() {
    try {
      const r = await fetch('/api/state', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const total = paint(await r.json());
      if (total !== seen) {                                  // the log changed: fetch it
        const e = await (await fetch('/api/events?limit=500', { cache: 'no-store' })).json();
        shown = e.events; seen = total; paintEvents(shown);
      }
    } catch (err) {
      if (++failures >= 3) $('lost').hidden = false;
    }
  }
  paintEvents([]);
  tick(); setInterval(tick, 160);
})();
