"""Record labelled samples for the shake / click classifier.   On Pi B:   uv run record --person filip

It walks you through blocks of trials (about 3 seconds each). The LEDs show red while you get ready and green while it records;
the terminal says what to do. Start each block with Enter or by pressing the stick. Every trial is saved to
data/gestures/ as a CSV (t, ax, ay, az in g) and one line in manifest.csv; a trial that does not show what it should
(a click too soft, a shake too short) is not kept and is asked again.
"""
from __future__ import annotations

import argparse
import csv
import random
import select
import sys
import time
from datetime import datetime
from pathlib import Path

from .dataset import LABEL_OF, MANIFEST, check_trial

DATA = Path(__file__).resolve().parents[2] / "data" / "gestures"
# trials per block, per round. A round has one block of each, in random order.
PER_BLOCK = {"click": 10, "shake": 8, "idle": 3, "steer": 8, "bump": 8, "press": 6}
HOW = {
    "click": "ONE quick up-and-down flick of the board, once per trial, somewhere in the middle. Hold it the way you play. Vary hard and soft.",
    "shake": "SHAKE it up and down the whole time (about 3 shakes a second). Some trials gentle, some hard.",
    "idle": "Hold it still, as if waiting for a game to start. (Some trials: put it on the table.)",
    "steer": "PLAY: tilt it left, right, forward and back like steering a game. Slow and fast, big and small. No flicks.",
    "bump": "Things that are NOT gestures: set it down on the table, pick it up, knock the table, walk a step while carrying it.",
    "press": "Hold it as you play and push the stick in all directions and press it in, often. No flicks.",
}
COLORS = {"get ready": (140, 0, 0), "go": (0, 140, 0), "off": (0, 0, 0)}


def record_trial(dev, seconds):
    """-> (ts, xs, ys, zs): samples as fast as the sensor gives them, for `seconds`."""
    t0 = time.monotonic()
    ts, xs, ys, zs = [], [], [], []
    while True:
        ax, ay, az = dev.read_accel()
        t = time.monotonic() - t0
        if t >= seconds:
            return ts, xs, ys, zs
        ts.append(round(t, 4)); xs.append(round(ax, 5)); ys.append(round(ay, 5)); zs.append(round(az, 5))


def save_trial(out: Path, name: str, sub: str, person: str, session: str, data):
    ts, xs, ys, zs = data
    out.mkdir(parents=True, exist_ok=True)
    with open(out / name, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["t", "ax", "ay", "az"])
        w.writerows(zip(ts, xs, ys, zs))
    new = not (out / "manifest.csv").exists()
    with open(out / "manifest.csv", "a", newline="") as f:
        w = csv.writer(f)
        if new:
            w.writerow(MANIFEST)
        w.writerow([name, sub, LABEL_OF[sub], person, session, len(ts), round(ts[-1], 2)])


def make_plan(rounds, seed=None):
    rnd = random.Random(seed)
    plan = []
    for _ in range(rounds):
        subs = list(PER_BLOCK)
        rnd.shuffle(subs)
        plan += [(s, PER_BLOCK[s]) for s in subs]
    return plan


def run_session(dev, out, person, plan, seconds=3.0, wait_start=lambda: None, say=print, ready=1.5, sleep=time.sleep):
    session = datetime.now().strftime("%Y%m%d-%H%M%S")
    count = sum(n for _, n in plan)
    done, kept = 0, 0
    for sub, n in plan:
        say(f"\n=== {sub.upper()} x {n} ===\n{HOW[sub]}\nPress Enter (or the stick) to start the block.")
        wait_start()
        i = 0
        while i < n:
            dev.fill(COLORS["get ready"]); sleep(ready)
            dev.fill(COLORS["go"])
            data = record_trial(dev, seconds)
            dev.fill(COLORS["off"])
            problem = check_trial(sub, *data)
            if problem:
                say(f"  not kept: {problem}. Again.")
                sleep(0.5)
                continue
            kept += 1; i += 1; done += 1
            save_trial(out, f"{person}_{session}_{kept:03d}_{sub}.csv", sub, person, session, data)
            say(f"  {sub} {i}/{n} saved   ({done}/{count} in this session, {len(data[0]) / seconds:.0f} samples/s)")
            sleep(0.4)
    say(f"\nDone: {kept} trials in {out}")


def wait_for_start(dev):
    def wait():
        while True:
            if select.select([sys.stdin], [], [], 0.05)[0]:
                sys.stdin.readline()
                return
            if dev.pressed():
                return
    return wait


def main(argv=None):
    p = argparse.ArgumentParser(prog="record", description="Record labelled shake / click samples on Pi B")
    p.add_argument("--person", required=True, help="who is holding the board (a name; kept so the trainer can test on a person it has not seen)")
    p.add_argument("--out", default=str(DATA))
    p.add_argument("--rounds", type=int, default=4, help="rounds of one block per kind (default 4, about 15 minutes)")
    p.add_argument("--seconds", type=float, default=3.0, help="length of a trial")
    p.add_argument("--sim", action="store_true", help="no Sense HAT (only to try the flow: the data is meaningless)")
    a = p.parse_args(argv)
    from .hat import SenseHatDevice, SimDevice
    dev = SimDevice() if a.sim else SenseHatDevice()
    try:
        run_session(dev, Path(a.out), a.person, make_plan(a.rounds), a.seconds, wait_for_start(dev))
    except KeyboardInterrupt:
        print("\nStopped. Trials already saved are kept.")
    finally:
        dev.close()


if __name__ == "__main__":
    main()
