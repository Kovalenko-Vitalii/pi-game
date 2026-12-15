# Benchmarks (R9)

Two scripts, both write raw logs plus a summary into `bench/results/<kind>_<timestamp>/`. **Keep those folders** (the brief wants the raw
logs and the scripts in the archive). Numbers come only from real runs; the smoke tests I ran on a laptop broker are not results.

## 1. Inference latency: rule vs trained tree vs reduced-feature tree (run on Pi B)

Needs recordings (`uv run record --person NAME`) and the three models from training (`ml/train.py` writes `gesture.json`, `gesture_rule.json`,
`gesture_small.json`; copy `models/` to the Pi).

```bash
uv run python bench/infer_bench.py          # 200 calls x 3 runs per model, time.monotonic_ns()
```

One call = the features of a 1 s window of real recorded motion + the prediction. Report median and 95th percentile per model; the accuracy
side of the same comparison is in `models/report.md` (made by the trainer, on held-out trials). The reduced tree only changes the model
step, while the 11 features are still all computed, so do not expect a big gain: if there is none, say so (the brief asks for failed
optimisations to be reported honestly).

## 2. Messaging: QoS 0 vs QoS 1, raw vs derived telemetry (Pi B sends, Pi A echoes)

```bash
# Pi A (mosquitto running there):
cd game-host && uv run python ../controller/bench/mqtt_bench.py echo --host localhost
# Pi B:
cd controller && uv run python bench/mqtt_bench.py run --host <address of Pi A>
```

Four conditions (QoS 0/1 x raw/derived), 3 independent runs of 200 messages each, run in rounds. Raw = a 1 s window of accelerometer samples
(about 2 KB), derived = the 11 features (about 0.2 KB). Reported per condition: median and 95th-percentile round-trip latency, throughput
(msg/s, median and range over runs), missing and duplicate counts. One sender-side clock, `time.monotonic()`. `--inflight N` sends faster;
say in the article which you used. With TLS or credentials (R8) use `--tls-ca/--tls-cert/--tls-key` and `ARCADE_MQTT_USER` /
`ARCADE_MQTT_PASSWORD`, never a file in git.

On a healthy local broker both QoS levels will probably lose nothing. That is a result, not a failure: report it, and if you want the
difference to show, add a broker outage during a run (R4 example 3) and say that you did.
