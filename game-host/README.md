# game-host (Pi A)

Runs the games. Two parts:

1. **mosquitto**, the MQTT broker. Port 1883 is for the controller (Pi B), port 9001 (WebSocket) is for the browser.
2. **Flask** (`uv run game-host`), which serves `../web` on port 8000.

Nothing here is specific to a Raspberry Pi, so you can run Pi A on your laptop and use your one Pi as the controller.

## On a laptop

```bash
brew install mosquitto                       # macOS; Linux: apt install mosquitto
mosquitto -c mosquitto/arcade.conf &         # the broker
uv sync
uv run game-host                             # then open http://localhost:8000
```

No mosquitto? A Python broker is included, for laptops only:

```bash
uv run --group broker amqtt -c mosquitto/dev-broker.yaml &
```

Pi B must reach your laptop: use the laptop's address (the log prints it, e.g. `http://192.168.1.20:8000`) as Pi B's `--broker-host`.
Some networks (college Wi-Fi, guest networks) stop devices from talking to each other. A phone hotspot works.

## On the Pi

```bash
./scripts/setup-pi.sh          # mosquitto + Python environment, once
uv run game-host
```

If `conf.d` already has a file that opens port 1883 (the setup script checks), only the WebSocket listener is added.

## Tests

```bash
uv run pytest
```

## Not done yet

Broker security (accounts, ACLs, TLS) is requirement R8: `mosquitto/arcade.conf` allows anonymous connections, so keep it on a trusted network. The dashboard (R7) will live here too.


## Dashboard

`http://<this machine>:8000/dashboard` (started together with the game; `--no-dashboard` turns it off).

- **At a glance:** controller online or not, link steadiness (messages per second, loss), the last gesture with its confidence.
- **Live:** where the controller is tilted, and the stick.
- **Gestures:** every shake and click the controller reported (the audit trail), with a CSV download.
- **Details** (folded away): message gaps (median, 95th percentile, longest), loss from gaps in the message numbering, broker and sensor state.

How it works: `game_host/monitor.py` subscribes to `arcade/controller/#` (`--mqtt-host`, default localhost), keeps counters in memory and
serves them as JSON (`/api/state`, `/api/events`, `/api/events.csv`); the page in `game_host/dashboard/` reads those about six times a second.
It stores only gesture events and connection changes, in `data/audit.jsonl` (not committed); the motion stream is never saved.
If the broker has a login (R8), set `ARCADE_MQTT_USER` and `ARCADE_MQTT_PASSWORD` in the environment, not in a file.
The dashboard itself has no login yet.

### Tests

```bash
uv run pytest        # 10 tests: statistics, whitelisting of what is stored, audit file, API, pages
```

By hand, with the whole chain (a laptop plays both Pis; with a real Pi B skip step 3 and start the controller there):

| # | Do | See |
|---|---|---|
| 1 | start the broker, then `uv run game-host` | the log says "dashboard on http://localhost:8000/dashboard"; the page shows "Broker connected", Controller "Not seen" |
| 2 | stop the broker | within a few seconds: "Broker not reachable" in red with the hint to check mosquitto |
| 3 | `uv run controller --sim` (in `controller/`) | Controller "Online · Simulated sensor", about 25 to 30 msg/s, 0 % lost, the dot moves |
| 4 | publish `{"type":"shake","confidence":0.9}` to `arcade/controller/event` | a row appears in the table, "Last gesture" changes, a line is added to `data/audit.jsonl` |
| 5 | stop the controller (Ctrl+C) | Controller "Offline" at once (last will), the dot greys out |
| 6 | kill the controller with `kill -9` | "Offline" after about 1.5 s (no messages) |
| 7 | open "Details" | gaps near 33 ms, 0 lost; the note explains what is and is not stored |
| 8 | stop `game-host` | the page shows "The dashboard server does not answer" after three failed polls |
