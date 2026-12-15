# MQTT protocol

Pi B (`controller/`) publishes. The game in the browser (`web/js/pad.js`) subscribes over WebSocket. All topics start with `arcade/controller`.
JSON, UTF-8. Only small readings are sent: raw accelerometer data never leaves Pi B.

| Topic | QoS | Retained | Sent |
|---|---|---|---|
| `arcade/controller/state` | 0 | no | when the stick or tilt changes, and at least every 0.1 s (so the game can tell Pi B is alive) |
| `arcade/controller/event` | 1 | no | when something happens (a shake) |
| `arcade/controller/status` | 1 | yes | `online` when Pi B connects; `offline` by the broker (last will) if Pi B disappears |

## state

```json
{"t": 1797340029608, "seq": 1581,
 "joy":  {"x": -1, "y": 0, "press": 0},
 "tilt": {"x": 0.42, "y": -0.1}}
```

- `joy.x`, `joy.y`: -1, 0 or 1. Right and down are +1 (up on the stick is y = -1). `press`: 1 while the middle is pressed.
- `tilt.x`, `tilt.y`: -1..1, smoothed, with a dead zone of 3 degrees; 30 degrees of tilt is 1.
- `t`: milliseconds since the epoch on Pi B. `seq`: counts up, so gaps show lost messages.

## event

```json
{"t": 1797340031000, "type": "shake", "confidence": 0.95}
```

`type` is `shake` (several quick up-and-down movements) or `click` (one quick up-and-down). The game does not use `shake` yet. A `click` fires in a game when Tilt is the chosen controller. Menus and pause use the joystick only.

## status

```json
{"state": "online", "hat": "sense_hat"}
```

`hat` is `sense_hat` or `simulated`. The game treats Pi B as connected when it is `online` and a `state` message arrived within 1.5 s.

## Test it without the game

```bash
mosquitto_sub -h <broker> -t 'arcade/controller/#' -v
```
