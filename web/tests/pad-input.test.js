// Pad + Input: the menus follow the joystick only, tilt only steers, the stick held for 2 s pauses. Fake MQTT client, fake clock.
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let clock = 0;
const handlers = {};
const win = {
  location: { protocol: 'http:', hostname: 'localhost', search: '' },
  performance: { now: () => clock * 1000 },
  localStorage: { getItem: () => null, setItem() {} },
  addEventListener() {},
  Settings: { controllers: [{ id: 'keyboard' }, { id: 'joystick' }, { id: 'tilt' }], controller: 2, sensFactor: 1 },
  mqtt: { connect: () => ({ on: (e, f) => { handlers[e] = f; }, subscribe() {} }) },
};
win.window = win;
vm.createContext(win);
for (const f of ['input.js', 'pad.js']) vm.runInContext(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), win);
const Input = win.Input;
const nav = () => JSON.stringify(Input.nav());
handlers.connect();
const send = (x, y, press, joyx) => handlers.message('arcade/controller/state', Buffer.from(JSON.stringify({ joy: { x: joyx || 0, y: 0, press: press ? 1 : 0 }, tilt: { x, y } })));
const event = (type) => handlers.message('arcade/controller/event', Buffer.from(JSON.stringify({ type, confidence: 0.9 })));
const frames = (secs, x, y, press) => { let menus = 0, last; for (let i = 0; i < Math.round(secs * 60); i++) { clock += 1 / 60; send(x, y, press); last = Input.read(1 / 60); if (last.menu) menus++; } return { menus, last }; };

// tilt steers but never moves a menu
frames(0.5, 0, 0, false); nav();
let r = frames(1, 0.9, -0.9, false);
assert.strictEqual(nav(), '[]', 'tilt does not navigate menus');
assert.ok(r.last.x > 0.8 && r.last.y < -0.8, 'tilt steers');

// the joystick drives menus (also while Tilt is the chosen controller)
send(0, 0, false, 1); assert.strictEqual(nav(), '["right"]');
send(0, 0, true, 0);  assert.strictEqual(nav(), '["select"]'); send(0, 0, false, 0);

// shake and click events change nothing in the game
event('shake'); event('click'); assert.strictEqual(nav(), '[]', 'no menu move');
clock += 0.01; r = Input.read(0.01); assert.ok(!r.action && !r.tap && !r.menu, 'and nothing fires');

// the stick is a button that is tapped (press and let go) or held; holding never fires
const tapCount = (secs) => { let taps = 0, menus = 0; const n = Math.round(secs * 60); for (let i = 0; i < n; i++) { clock += 1 / 60; send(0, 0, true); const f = Input.read(1 / 60); taps += f.tap; menus += f.menu; } clock += 1 / 60; send(0, 0, false); const f = Input.read(1 / 60); return { taps: taps + f.tap, menus: menus, ring: Input.hold }; };
let t = tapCount(0.15); assert.strictEqual(t.taps, 1, 'a quick press fires once, when it is let go');
frames(0.3, 0, 0, false);
t = tapCount(0.3); assert.strictEqual(t.taps, 1, 'a 0.3 s press is still a tap');
frames(0.3, 0, 0, false);
t = tapCount(0.7); assert.strictEqual(t.taps, 0, 'pressed for 0.7 s: not a tap');
frames(0.3, 0, 0, false);
r = frames(0.3, 0, 0, true); assert.strictEqual(r.last.tap || 0, 0, 'nothing fires while it is only held');
assert.ok(Input.hold < 0.2, 'no ring during the first 0.4 s: it could still be a tap');
r = frames(0.4, 0, 0, true); assert.ok(Input.hold > 0.2, 'the ring starts after 0.4 s');
frames(0.1, 0, 0, false);
t = tapCount(2.5); assert.strictEqual(t.menus, 1, 'held for 2 s pauses, once'); assert.strictEqual(t.taps, 0, 'and letting go afterwards fires nothing');
frames(0.3, 0, 0, false);
// the same with the joystick as the chosen controller
win.Settings.controller = 1;
assert.strictEqual(tapCount(2.1).menus, 1);
frames(0.2, 0, 0, false);
// the keyboard has no long press, and the stick does nothing when Keyboard is chosen
win.Settings.controller = 0;
t = tapCount(2.5); assert.strictEqual(t.menus + t.taps, 0);
console.log('pad + input tests passed');
