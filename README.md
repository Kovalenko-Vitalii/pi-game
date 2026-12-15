# Pi Arcade

Three small games played with a Sense HAT controller: the joystick (menus, and steering if you like) or tilt (steering). Built for the *AI at the Edge* assessment.
A neural network trained with reinforcement learning (DQN) plays the Sumo opponent, and a small classifier on the controller Pi
recognises shake and click gestures.

```
pi-arcade/
  web/         the games (plain HTML and JavaScript, no build)
  game-host/   Pi A: mosquitto broker + Flask server for the games      (Python, uv)  runs on a laptop too
  controller/  Pi B: Sense HAT joystick and tilt -> MQTT (shake later)  (Python, uv)  runs with --sim on a laptop
  rl/          reinforcement learning: Sumo environment, DQN notebook, exports the policy the game loads  (Python, uv)
  docs/        protocol.md (MQTT messages)
  _archive/    the camera / hand tracking version, kept for reference
```

```
Sense HAT --> controller (Pi B) --MQTT--> mosquitto (Pi A) --WebSocket--> game in the browser <-- Flask (Pi A) serves it
                  shake classifier runs here                                ^
                                                              web/policies/sumo_dqn.json <-- rl/ (trained on a laptop)
```

## Try it with one Pi

Use your laptop as Pi A and the Pi as Pi B.

```bash
# laptop
cd game-host && brew install mosquitto && mosquitto -c mosquitto/arcade.conf &
uv sync && uv run game-host              # open http://localhost:8000

# the Pi (Sense HAT)
cd controller && ./scripts/setup-pi.sh   # once
uv run controller --broker-host <laptop address> -v
```

Then in the game: Settings -> Controller -> Joystick or Tilt. No Pi at all? `uv run controller --sim` on the laptop.

## Status

| | |
|---|---|
| Games, scoring, DQN opponent | done |
| Pi B: joystick and tilt over MQTT, game adapters | done, tested with the simulated controller; not yet run on a real Sense HAT |
| Pi A: Flask + mosquitto | done |
| Dashboard (R7): live state, gesture audit trail, link quality | done, tested with the simulated controller; see `game-host/README.md` |
| Shake and click classifier (recorder, training, inference on Pi B) | code and tests done on synthetic data; waiting for recordings from the Sense HAT; the game has no use for shake yet |
| Broker security (R8), benchmarks (R9), LESI analysis (R10) | not started |
