# web: the games

Three games in plain HTML and JavaScript, no build step. The keyboard works by just opening `index.html`; the Sense HAT controller
needs the page served over http (`game-host` does that, or `python3 -m http.server`).

## Games and scores

| Game | Page | Keyboard | Score (best is shown on the home page) |
|---|---|---|---|
| Space Shooter | `shooter.html` | left / right move, hold Space to shoot (10 bullets, recharging); on the stick one shot for each tap | asteroids destroyed (a big one, three hits, counts 3) |
| Sumo Bumpers | `sumo.html` | arrows push | matches won: each duel is a match, a lost match costs one of 3 lives |
| Balance Board | `balance.html` | arrows tilt, Space = shockwave (5 s cooldown) | green squares collected (3 lives) |

Esc (or P / Backspace) pauses.

## Controllers

Chosen in **Settings -> Controller** and shown as a chip on the home page ("not connected" appears when Pi B is missing).

| Controller | Steering | Action | Pause |
|---|---|---|---|
| Keyboard | arrows | Space | Esc |
| Joystick (Sense HAT) | the stick | tap the stick | hold the stick for 2 s |
| Tilt (Sense HAT) | tilt the Pi | tap the stick | hold the stick for 2 s |

The menus are driven by the joystick only, whichever controller is chosen: Tilt only steers the characters in a game. The stick is the only button on Pi B: a quick tap fires one shot (Shooter) or sets off the shockwave (Balance), and nothing happens while it is held. Held for more than about 0.4 s, a ring fills in the bottom right corner; at 2 s the game pauses.
**Settings -> Tilt sensitivity** scales how far you must tilt. At the start of a game the current tilt becomes "level",
so hold the Pi the way you will play during the countdown.

The page talks to the broker with MQTT over WebSocket (`js/pad.js`): `ws://<host serving the page>:9001`, or set
`?broker=ws://host:9001` once. Message formats are in `../docs/protocol.md`. MQTT.js is vendored in `vendor/mqtt/` (MIT).

## Style

One flat style with hard 45° long shadows, upper-case heavy type and pill menus, in one colour set, raspberry red. Menus are DOM
elements and can be driven with arrows + Enter.

## Settings

- **Controller**: Keyboard, Joystick, Tilt (`piarcade.controller`)
- **Tilt sensitivity**: Lowest to Highest (`piarcade.sensitivity`). Only shown while Tilt is the chosen controller.

- **Motion**: Full / Reduced. Reduced turns off screen shake, particles, drifting background squares and thumbnail animations.
  The default follows the OS "reduce motion" preference (`piarcade.reduced`).

## Layout

- `js/theme.js`, `js/shadow.js`, `js/deco.js`: palette, long shadows, drifting background squares
- `js/shell.js`: game loop, start / pause / game-over flow, scoring
- `js/menu.js`, `js/mainmenu.js`, `js/input.js`, `js/settings.js`
- `js/pad.js`: the Sense HAT controller over MQTT (adds the joystick and tilt adapters to `Input`)
- `js/shooter.js`, `js/sumo.js`, `js/balance.js`: the games
- `js/shooter-sim.js`: Space Shooter rules (no drawing, seeded, testable in node)
- `js/sumo-sim.js`, `js/sumo-ai.js`, `js/mlp.js`: Sumo physics and the opponent. The trained DQN is loaded from `policies/sumo_dqn.json`
  and used as the one opponent (the scripted Medium takes over only if the file cannot be loaded). The browser physics matches `../rl/sumo_env.py`.
- `tests/sumo-sim.test.js`, `tests/shooter-sim.test.js`: run with `node tests/<file>`
