# Shake and click: record, train, deploy

Pi B decides **none / click / shake** itself from the accelerometer, so the raw motion never leaves the board; only the decision
(an MQTT `event` with a confidence) is sent. In the game a click fires (with Tilt); shake has no job yet.

```
 Pi B  uv run record --person you   ->  data/gestures/*.csv + manifest.csv        (recorded on the Sense HAT)
 laptop  uv run --group ml python ml/train.py  ->  models/gesture.json (+ report.md)
 Pi B  uv run controller ...        ->  loads models/gesture.json, sends events
```

## 1. Record (on Pi B, about 15 minutes per person)

```bash
cd controller
uv run record --person filip          # 4 rounds; --rounds 6 for more
```

The LEDs go red (get ready) then green (recording, 3 s). The terminal says what to do in each block; start a block with Enter or the stick.

| block | what you do | label |
|---|---|---|
| click | one quick up-and-down flick, once per trial | click |
| shake | shake up and down the whole trial | shake |
| idle | hold still | none |
| steer | tilt around like playing, no flicks | none |
| bump | set it down, pick it up, knock the table, walk a step | none |
| press | push and press the stick while holding it | none |

The "none" blocks matter as much as the gestures: they are what the detector must **not** fire on. Both people in the team should
record (`--person`), with different hands and grips; then `--holdout-person NAME` tests on someone the model never saw.
Trials that do not show what they should (a click too soft or doubled, a shake too short) are not kept and are asked again.
Copy `data/gestures/` to the laptop (`scp -r pi@<pi>:~/pi-arcade/controller/data/gestures .../controller/data/`).

## 2. Train (on the laptop)

```bash
uv run --group ml python ml/train.py                         # random held-out trials
uv run --group ml python ml/train.py --holdout-person sam    # leave-one-person-out
```

It writes `models/gesture.json` (the tree used on Pi B), `models/gesture_rule.json` (the hand-set rule baseline),
`models/report.md` and `models/report.json` (precision and recall per class, confusion matrices, events per minute of
false alarms, delays, feature importance) for the report. The tree is compared with the rule on trials neither saw.
To try the rule on the Pi instead: `uv run controller --gesture-model models/gesture_rule.json`.

## 3. Use it

Copy `models/gesture.json` to Pi B (it is a few KB) and start the controller as usual. Without the file it logs
"shake and click: off" and everything else works. Timing of one decision on the Pi: `uv run python -m controller.gesture models/gesture.json`.

## How it decides

- **Window:** the last 1 s of samples, a decision every 0.1 s (`features.py`).
- **Quick part only:** a 0.3 s moving average (gravity and steering) is taken away, so slow tilting leaves nothing to count.
- **Features:** 11 numbers: how many swings, how big, how far apart, where in the window, how long it has been calm since the last one,
  how far the slow part drifted (a list with explanations is `FEATURES` in `features.py`).
- **A click waits:** a shake starts with a swing too, so a click is only sure once about 0.25 s of calm follows it. The training labels
  teach exactly that, which is the delay you see in the report.
- **Detector:** the same answer twice in a row (confirm), a 1 s grace period after an event (cooldown), and it re-arms only after
  it has seen "none" again (hysteresis), so one long shake is one event and not a stream of them.
- **The game does not depend on it:** menus and pause (hold the stick 2 s) use the joystick only.

`tests/synth.py` makes synthetic signals for the unit tests only. The model is never trained on them.
