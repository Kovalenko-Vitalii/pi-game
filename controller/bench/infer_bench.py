"""R9, inference latency: rule baseline vs trained tree vs reduced-feature tree, on THIS machine (run it on Pi B).

    uv run python bench/infer_bench.py                       # models/gesture_rule.json, gesture.json, gesture_small.json
    uv run python bench/infer_bench.py --runs 3 --calls 200

One call = what Pi B does for one decision: the features of a 1 s window of real recorded motion + the model's prediction.
200 consecutive calls per run, 3 independent runs per model, timed with time.monotonic_ns() (the clock the brief names for inference).
Every call goes to a raw CSV; the summary is median and 95th percentile per model, plus the peak memory of the process.
The windows are real recorded trials from data/gestures, so record first (uv run record). Nothing here is estimated.
"""
from __future__ import annotations

import argparse
import csv
import platform
import resource
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from controller.dataset import load_trials          # noqa: E402
from controller.features import WINDOW, window_features   # noqa: E402
from controller.gesture import Model                # noqa: E402

MODELS = [("rule (baseline)", "gesture_rule.json"), ("tree (trained)", "gesture.json"), ("reduced tree (optimised)", "gesture_small.json")]


def windows_from(trials, n, rate=100):
    """n consecutive 1 s windows (stride 0.1 s) cut from the recorded trials, in order, wrapping round if there are too few."""
    out, size = [], int(WINDOW * rate)
    for t in trials:
        for s in range(0, max(0, len(t.ts) - size), rate // 10):
            out.append((t.ts[s:s + size], t.xs[s:s + size], t.ys[s:s + size], t.zs[s:s + size]))
    if not out:
        sys.exit("no recorded windows: record first (uv run record --person NAME)")
    return [out[i % len(out)] for i in range(n)]


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(round(p / 100 * (len(v) - 1))))]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=str(ROOT / "data" / "gestures"))
    ap.add_argument("--models", default=str(ROOT / "models"))
    ap.add_argument("--out", default=str(ROOT / "bench" / "results"))
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--calls", type=int, default=200)
    a = ap.parse_args()

    trials = load_trials(a.data)
    wins = windows_from(trials, a.calls)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = Path(a.out) / f"infer_{stamp}"
    out.mkdir(parents=True, exist_ok=True)
    rows, summary = [], []
    for name, fn in MODELS:
        path = Path(a.models) / fn
        if not path.exists():
            print(f"skipped {name}: {path} is missing (train first)")
            continue
        m = Model.load(path)
        for w in wins[:20]:                                     # warm-up, not recorded
            m.predict(window_features(*w))
        per_run = []
        for run in range(1, a.runs + 1):
            lat = []
            for i, w in enumerate(wins):
                t0 = time.monotonic_ns()
                m.predict(window_features(*w))
                dt = (time.monotonic_ns() - t0) / 1e6
                lat.append(dt)
                rows.append([name, run, i, f"{dt:.4f}"])
            per_run.append(lat)
            summary.append([name, run, len(lat), f"{statistics.median(lat):.4f}", f"{pct(lat, 95):.4f}", f"{max(lat):.4f}"])
        allv = [x for r in per_run for x in r]
        summary.append([name, "all", len(allv), f"{statistics.median(allv):.4f}", f"{pct(allv, 95):.4f}", f"{max(allv):.4f}"])
    if not rows:
        sys.exit("no models found")
    with open(out / "infer_raw.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["model", "run", "call", "latency_ms"]); w.writerows(rows)
    with open(out / "infer_summary.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["model", "run", "calls", "median_ms", "p95_ms", "max_ms"]); w.writerows(summary)
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1024 if sys.platform != "darwin" else 1024 * 1024)
    md = [f"# Inference latency, {stamp}", "", f"Machine: {platform.platform()} / {platform.machine()}, Python {platform.python_version()}. "
          f"{a.calls} consecutive calls x {a.runs} runs per model, time.monotonic_ns(); one call = features of a 1 s window + prediction. "
          f"Windows: {len(trials)} recorded trials from data/gestures. Peak memory of this process: {rss:.0f} MB (includes Python itself).", "",
          "| model | run | calls | median (ms) | p95 (ms) | max (ms) |", "|---|---|---|---|---|---|"]
    md += ["| " + " | ".join(map(str, r)) + " |" for r in summary]
    (out / "infer_summary.md").write_text("\n".join(md) + "\n")
    print("\n".join(md)); print(f"\nraw and summary in {out}")


if __name__ == "__main__":
    main()
