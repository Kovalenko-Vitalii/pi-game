// The trained Sumo network must return a real action. Run: node tests/mlp.test.js
const assert = require('assert');
const { Mlp } = require('../js/mlp.js');
const spec = require('../policies/sumo_dqn.json');     // rl/ exports "actions" as a COUNT (9), not a list
const m = new Mlp(Object.assign({}, spec, { frame_skip: 1 }));
const a = m.act([0, 0, 0, 0, 0, 0, 0, 0, 1]);
assert(Number.isInteger(a) && a >= 0 && a < 9, 'action must be 0..8, got ' + a);
const mapped = new Mlp({ layers: spec.layers, actions: [10, 11, 12, 13, 14, 15, 16, 17, 18] });   // a list still maps
assert(mapped.act([0, 0, 0, 0, 0, 0, 0, 0, 1]) >= 10);
console.log('mlp ok');
