"""R9, messaging: QoS 0 vs QoS 1, raw motion telemetry vs derived-feature telemetry.  Two roles, on two machines:

    on Pi A (or the machine that stands in for it):   uv run python bench/mqtt_bench.py echo --host localhost
    on Pi B (the sender):                             uv run python bench/mqtt_bench.py run  --host <address of Pi A>

The sender numbers every message, publishes it, and the echo side sends a tiny acknowledgement (the sequence number) back at the same
QoS. All times are taken on the SENDER with one clock, time.monotonic(); no clocks are compared between machines and no method is mixed
between runs. Per condition: 3 independent runs (a new connection each) of 200 messages, run in rounds so that drift (heat, other
traffic) hits every condition alike.

  latency     time from publish to the acknowledgement (round trip), median and 95th percentile over all 200 x 3 messages
  throughput  200 / (time from the first publish to the last acknowledgement), per run; the median and range over runs are reported
  missing     sequence numbers never acknowledged (waited 1 s each, plus 0.5 s at the end for stragglers)
  duplicate   acknowledgements of a sequence number that was already acknowledged

By default one message is in flight at a time (--inflight 1), so the latency is the round trip and not a queue. A larger --inflight
sends faster and shows missing messages sooner; say which you used. Credentials only from ARCADE_MQTT_USER / ARCADE_MQTT_PASSWORD.
The payload is a real recorded window of Sense HAT motion when data/gestures exists, otherwise a generated placeholder (the summary says which).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import platform
import statistics
import sys
import threading
import time
from importlib import metadata
from datetime import datetime, timezone
from pathlib import Path

import paho.mqtt.client as mqtt

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

TX, RX = "arcade/bench/tx/", "arcade/bench/rx"
CONDITIONS = [(0, "raw"), (1, "raw"), (0, "derived"), (1, "derived")]
TIMEOUT, LINGER = 1.0, 0.5


def client(a, cid):
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=cid)
    if os.environ.get("ARCADE_MQTT_USER"):
        c.username_pw_set(os.environ["ARCADE_MQTT_USER"], os.environ.get("ARCADE_MQTT_PASSWORD", ""))
    if a.tls_ca:
        c.tls_set(ca_certs=a.tls_ca, certfile=a.tls_cert or None, keyfile=a.tls_key or None)
    return c


def connect(c, a):
    done = threading.Event()
    c.on_connect = lambda *x, **k: done.set()
    c.connect(a.host, a.port, keepalive=30)
    c.loop_start()
    if not done.wait(10):
        sys.exit(f"could not connect to {a.host}:{a.port}")


# ---- the echo side --------------------------------------------------------------------------------------------------------------
def echo(a):
    c = client(a, "bench-echo")

    def on_message(cl, ud, m):
        try:
            seq = json.loads(m.payload)["seq"]
        except (ValueError, KeyError, TypeError):
            return
        cl.publish(RX, str(seq), qos=m.qos)

    c.on_message = on_message
    connect(c, a)
    c.subscribe(TX + "#", qos=1)
    print(f"echo ready on {a.host}:{a.port}; Ctrl+C to stop")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        c.loop_stop(); c.disconnect()


# ---- the payloads ---------------------------------------------------------------------------------------------------------------
def payload_window(a):
    from controller.dataset import load_trials
    from controller.features import WINDOW
    try:
        t = next(t for t in load_trials(a.data) if len(t.ts) >= 100 * WINDOW)
        return [[round(v, 3) for v in col[:100]] for col in (t.xs, t.ys, t.zs)], f"recorded trial {t.file}"
    except (OSError, StopIteration):
        import math
        w = [[round(0.5 * math.sin(i * 0.3 + k), 3) for i in range(100)] for k in range(3)]
        return w, "generated placeholder (no recordings found)"


def make_payloads(a):
    from controller.features import FEATURES, window_features
    (xs, ys, zs), source = payload_window(a)
    f = dict(zip(FEATURES, (round(v, 4) for v in window_features([i * 0.01 for i in range(100)], xs, ys, zs))))

    def raw(seq):
        return json.dumps({"seq": seq, "t": int(time.time() * 1000), "ax": xs, "ay": ys, "az": zs}, separators=(",", ":"))

    def derived(seq):
        return json.dumps({"seq": seq, "t": int(time.time() * 1000), "f": f}, separators=(",", ":"))

    return {"raw": raw, "derived": derived}, source


# ---- one run --------------------------------------------------------------------------------------------------------------------
def one_run(a, qos, kind, make, run):
    c = client(a, f"bench-send-{os.getpid()}-{run}")
    sent, got, dups = {}, {}, [0]
    lock = threading.Lock()

    def on_message(cl, ud, m):
        now = time.monotonic()
        try:
            seq = int(m.payload)
        except ValueError:
            return
        with lock:
            if seq in got:
                dups[0] += 1
            else:
                got[seq] = now

    c.on_message = on_message
    connect(c, a)
    c.subscribe(RX, qos=qos)
    time.sleep(0.3)
    topic = f"{TX}q{qos}/{kind}"
    nxt, first = 0, None
    while True:
        with lock:
            pending = [s for s in sent if s not in got]
            oldest_expired = [s for s in pending if time.monotonic() - sent[s] > TIMEOUT]
            outstanding = len(pending) - len(oldest_expired)
        if nxt < a.messages and outstanding < a.inflight:
            msg = make(nxt)
            t = time.monotonic()
            sent[nxt] = t
            first = first or t
            c.publish(topic, msg, qos=qos)
            nxt += 1
            continue
        if nxt >= a.messages and not pending:
            break
        if nxt >= a.messages and len(oldest_expired) == len(pending):
            break
        time.sleep(0.0005)
    time.sleep(LINGER)                                         # stragglers and duplicates
    c.loop_stop(); c.disconnect()
    lat = [(got[s] - sent[s]) * 1000 for s in sorted(got)]
    last = max(got.values()) if got else first
    return {"n": a.messages, "received": len(got), "missing": a.messages - len(got), "duplicates": dups[0],
            "elapsed": last - first, "throughput": a.messages / (last - first), "bytes": len(make(0)),
            "latencies": [(s, (got[s] - sent[s]) * 1000) if s in got else (s, None) for s in range(a.messages)], "lat": lat}


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(round(p / 100 * (len(v) - 1))))]


def run(a):
    make, source = make_payloads(a)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = Path(a.out) / f"mqtt_{stamp}"
    out.mkdir(parents=True, exist_ok=True)
    raw_rows, per_run, results = [], [], {}
    for r in range(1, a.runs + 1):
        for qos, kind in CONDITIONS:
            res = one_run(a, qos, kind, make[kind], r)
            cond = f"QoS {qos}, {kind}"
            results.setdefault(cond, []).append(res)
            per_run.append([cond, r, res["n"], res["received"], res["missing"], res["duplicates"], f"{res['elapsed']:.3f}", f"{res['throughput']:.1f}",
                            f"{statistics.median(res['lat']):.3f}" if res["lat"] else "", f"{pct(res['lat'], 95):.3f}" if res["lat"] else "", res["bytes"]])
            for s, l in res["latencies"]:
                raw_rows.append([cond, r, s, "" if l is None else f"{l:.4f}"])
            print(f"run {r} {cond}: {res['received']}/{res['n']} received, {res['duplicates']} duplicates, {res['throughput']:.0f} msg/s")
    with open(out / "mqtt_raw.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["condition", "run", "seq", "rtt_ms"]); w.writerows(raw_rows)
    hdr = ["condition", "run", "sent", "received", "missing", "duplicates", "elapsed_s", "throughput_msg_s", "median_ms", "p95_ms", "payload_bytes"]
    with open(out / "mqtt_runs.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(hdr); w.writerows(per_run)
    md = [f"# Messaging benchmark, {stamp}", "",
          f"Sender: {platform.platform()}, Python {platform.python_version()}, paho-mqtt {metadata.version('paho-mqtt')}. "
          f"Broker/echo: {a.host}:{a.port}{' (TLS)' if a.tls_ca else ''}. {a.runs} independent runs x {a.messages} messages per condition, "
          f"{a.inflight} message(s) in flight, sender-side time.monotonic() only. Payload: {source}.", "",
          "| condition | payload (bytes) | median latency (ms) | p95 latency (ms) | throughput, median (range) msg/s | missing | duplicates | sent |",
          "|---|---|---|---|---|---|---|---|"]
    for cond, rs in results.items():
        lat = [x for r in rs for x in r["lat"]]
        th = [r["throughput"] for r in rs]
        md.append(f"| {cond} | {rs[0]['bytes']} | {statistics.median(lat):.2f} | {pct(lat, 95):.2f} | {statistics.median(th):.0f} ({min(th):.0f} to {max(th):.0f}) | "
                  f"{sum(r['missing'] for r in rs)} | {sum(r['duplicates'] for r in rs)} | {sum(r['n'] for r in rs)} |")
    (out / "mqtt_summary.md").write_text("\n".join(md) + "\n")
    print("\n" + "\n".join(md) + f"\n\nraw and summary in {out}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("role", choices=["echo", "run"])
    ap.add_argument("--host", default="localhost")
    ap.add_argument("--port", type=int, default=1883)
    ap.add_argument("--tls-ca", default="")
    ap.add_argument("--tls-cert", default="")
    ap.add_argument("--tls-key", default="")
    ap.add_argument("--messages", type=int, default=200)
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--inflight", type=int, default=1)
    ap.add_argument("--data", default=str(ROOT / "data" / "gestures"))
    ap.add_argument("--out", default=str(ROOT / "bench" / "results"))
    a = ap.parse_args()
    (echo if a.role == "echo" else run)(a)


if __name__ == "__main__":
    main()
