/*
 * Pad: the controller on Pi B (Sense HAT joystick and tilt), received over MQTT on WebSocket (mosquitto, port 9001).
 *
 * Topics (full format in docs/protocol.md):
 *   arcade/controller/state    {joy:{x,y,press}, tilt:{x,y}}   about 30 per second
 *   arcade/controller/event    {type:'shake'|'click', confidence}   when the gesture classifier on Pi B fires (not used by the game yet)
 *   arcade/controller/status   {state:'online'|'offline', hat}  retained; the broker sends 'offline' if Pi B dies
 *
 * What it does:
 *   - adds two Input adapters; the one chosen in Settings (Joystick or Tilt) steers the games
 *   - the joystick, and only the joystick, drives the menus (up / down / left / right / select)
 *   - Tilt only steers the game; the stick is the only button: a quick press fires, holding it for 2 s pauses (see input.js)
 *   - shake and click events are received by nobody yet (the game does not use them)
 *
 *   Pad.online     true while Pi B is connected and sending
 *   Pad.recentre() tell the page to treat the current tilt as level (used during the countdown)
 *   Pad.url        broker address: ws://<host serving this page>:9001, or set ?broker=ws://host:9001 once
 */
(function (global) {
  'use strict';
  const TOPIC = 'arcade/controller';
  const KEY = 'piarcade.broker';
  const FRESH = 1.5;               // seconds without a state message before the controller counts as gone

  function url() {
    try {
      const q = new URLSearchParams(location.search).get('broker');
      if (q) { localStorage.setItem(KEY, q); return q; }
      const saved = localStorage.getItem(KEY);
      if (saved) return saved;
    } catch (e) {}
    return 'ws://' + (location.hostname || 'localhost') + ':9001';
  }

  let joy = { x: 0, y: 0, press: false }, tilt = { x: 0, y: 0 }, status = null, lastMsg = -1e9, link = 'off';
  let centre = { x: 0, y: 0 };
  const now = function () { return performance.now() / 1000; };
  const clamp = function (v) { return Math.max(-1, Math.min(1, v)); };

  function chosen() { return Settings.controllers[Settings.controller].id; }

  // an Input adapter: { id, read(dt) -> {x, y, action} }
  function adapter(id) {
    return {
      id: id,
      read: function () {
        if (!Pad.online || chosen() !== id) return { x: 0, y: 0, action: false };
        if (id === 'joystick') return { x: joy.x, y: joy.y, action: false, stick: joy.press };
        const f = Settings.sensFactor;
        return { x: clamp((tilt.x - centre.x) * f), y: clamp((tilt.y - centre.y) * f), action: false, stick: joy.press };   // tilt only steers; the stick is a tap (fire) or a long press (pause), see input.js
      }
    };
  }

  const Pad = {
    get online() { return link === 'connected' && !!status && status.state === 'online' && now() - lastMsg < FRESH; },
    get url() { return url(); },
    get link() { return link; },
    get status() { return status; },
    recentre: function () { centre = { x: tilt.x, y: tilt.y }; },
    connect: function () {
      if (client || !global.mqtt || !/^https?:/.test(location.protocol)) return;
      link = 'connecting';
      client = global.mqtt.connect(url(), { reconnectPeriod: 2000, connectTimeout: 4000, clean: true,
        clientId: 'arcade-web-' + Math.random().toString(16).slice(2, 10) });
      client.on('connect', function () { link = 'connected'; client.subscribe([TOPIC + '/state', TOPIC + '/status'], { qos: 0 }); });
      client.on('close', function () { link = 'connecting'; status = null; });
      client.on('error', function () {});
      client.on('message', function (topic, payload) {
        let m; try { m = JSON.parse(payload.toString()); } catch (e) { return; }
        if (topic === TOPIC + '/status') status = m;
        else if (topic === TOPIC + '/state') onState(m);
      });
    }
  };
  let client = null;

  function onState(m) {
    lastMsg = now();
    const j = m.joy || {}, t = m.tilt || {};
    const next = { x: j.x | 0, y: j.y | 0, press: !!j.press };
    if (!status) status = { state: 'online' };            // state messages prove it is there, even before the status message
    // the joystick drives the menus: one event for each new push, one 'select' for each press
    if (next.x !== joy.x && next.x) Input.pushNav(next.x > 0 ? 'right' : 'left');
    if (next.y !== joy.y && next.y) Input.pushNav(next.y > 0 ? 'down' : 'up');
    if (next.press && !joy.press) Input.pushNav('select');
    joy = next;
    tilt = { x: +t.x || 0, y: +t.y || 0 };
  }

  Input.adapters.push(adapter('joystick'), adapter('tilt'));
  global.Pad = Pad;
  Pad.connect();
})(window);
