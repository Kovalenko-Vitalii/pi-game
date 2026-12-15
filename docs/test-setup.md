# Test setup (facts as recorded; fill the blanks, never guess)

Used for the README "hardware and software versions" section and for the Methods and Results of the article.
Add a line each time something changes (new OS update, different network, different laptop).

## Pi B (sender, Sense HAT)

| Item | Value | Source |
|---|---|---|
| Board | Raspberry Pi 4 Model B | stated by the team, 2026-12-15 |
| OS | Debian GNU/Linux 13 (trixie), 13.8 | `cat /etc/os-release`, 2026-12-15 |
| Python | 3.13.5 | `python3 --version`, 2026-12-15 |
| Idle temperature | 44.8 C | `vcgencmd measure_temp`, 2026-12-15 evening, before any benchmark |
| Hostname / repo path | filip-melka, ~/cloned/pi-game/controller | shell prompt |
| RAM, power supply, cooling | [TO FILL] | |
| paho-mqtt version | 2.2.0 | printed in mqtt_summary.md, run 20261215T231037Z |
| Kernel | Linux 6.18.65+rpt-rpi-v8, aarch64, glibc 2.41 | same summary |

## Broker and echo machine (stands in for Pi A, only one Pi was available)

| Item | Value |
|---|---|
| Machine | [TO FILL: laptop model, OS] |
| mosquitto version | 2.1.4 (Mac, config game-host/mosquitto/arcade.conf, anonymous, no TLS) |
| Network | [TO FILL: phone hotspot or Ethernet cable; not eduroam] |

## Per benchmark run (copy this block into each session record)

- Date and time (UTC):
- Pi temperature before / after (`vcgencmd measure_temp`):
- Anything else running on the Pi:
- Command used (with `--inflight` if changed):
- Results folder in `controller/bench/results/`:

## Run log

### mqtt_20261215T231037Z (Pi B sender, laptop broker + echo at 192.168.30.111)
- Temperature before / after: 44.8 C / 44.8 C
- Payload: GENERATED PLACEHOLDER (no recordings existed yet), sizes 1956 B raw, 228 B derived
- Command: `uv run python bench/mqtt_bench.py run --host 192.168.30.111` (1 message in flight)
- Network type: [TO FILL: Wi-Fi hotspot or cable]
- Results folder on the Pi: controller/bench/results/mqtt_20261215T231037Z (copy it into the repo archive)
