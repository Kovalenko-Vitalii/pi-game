# controller (Pi B)

Reads the Sense HAT and publishes it over MQTT to the broker on Pi A:

- **joystick**: five-way stick. Moves menus and games; a press is the action button; holding it for 2 s in a game pauses (done by the game, see `web/js/input.js`).
- **tilt**: the Pi's tilt from the accelerometer, smoothed, with a dead zone, scaled to -1..1.
- **shake and click**: a small classifier decides on this Pi whether the last second of motion was a shake or a click
  (a click fires with Tilt; the game does not use shake yet). Only the event leaves the Pi, never the raw readings. It needs a model trained on your own recordings:
  see [ml/README.md](ml/README.md). Without one the controller says so and runs without them.

The 8x8 LEDs show one dot that follows the tilt: green when the broker is reachable, red when it is not.

Message formats: `../docs/protocol.md`.

## On the Pi

```bash
./scripts/setup-pi.sh                                   # once
uv run controller --broker-host <address of Pi A or your laptop> -v
```

Then in the game (on Pi A or your laptop), Settings: Controller = **Joystick** or **Tilt**.

**How to hold it:** in both hands, LED side up, the 40-pin header edge away from you (that is *up*) and the Pi's USB and Ethernet edge on your right (that is *right*). Left thumb under the bottom left corner, right thumb on the stick. See `docs/grip.md`.

**Once, after mounting the Sense HAT:** `uv run controller --calibrate`, in that grip. It lights the top row (the header edge) and asks you to tip it down, then the right column (the ports edge), pressing the stick to say "ready" (about a minute); it saves `orientation.json`. Without it the LED dot and the games may follow the wrong axes, because the sensor's axes are not the LED matrix's rows and columns. The dot and the game move toward the edge you tip down. `--flip-x`, `--flip-y` and `--swap` are still there for fine adjustments. `--full-deg` is the tilt that
counts as full speed (default 30 degrees) and `--dead-deg` the tilt that is ignored (default 3).

## Without a Sense HAT (laptop)

```bash
uv sync
uv run controller --sim -v            # tilts in circles, presses the stick now and then
uv run controller --sim --sim-shake   # also sends a shake event every 20 s
```

## Tests

```bash
uv run pytest
```
