"""Shake and click detection on Pi B.

The raw motion never leaves the board: a window of accelerometer samples is turned into a few numbers (features.py), a small model
decides none / click / shake, and only the decision is sent (as an MQTT event with a confidence).

Two models, same interface (a JSON file written by ml/train.py):
  kind "tree"  a decision tree trained on recorded samples
  kind "rule"  hand-set thresholds, the baseline the tree is compared against
"""
from __future__ import annotations

import json
import time
from collections import deque
from dataclasses import dataclass
from pathlib import Path

from .features import FEATURES, IDX, WINDOW, window_features

STRIDE = 0.1                                        # seconds between decisions
DEFAULT_MODEL = Path(__file__).resolve().parents[2] / "models" / "gesture.json"
RULE_DEFAULTS = {"shake_min_peaks": 4, "shake_min_mean": 0.5, "click_max_peaks": 3, "click_min_peak": 0.8,
                 "click_min_tail": 0.25, "click_max_drift": 0.4}


class Model:
    def __init__(self, d: dict):
        if d.get("features") != FEATURES:
            raise ValueError("this model was trained with other features; train it again")
        self.kind = d["kind"]
        self.classes = d.get("classes", ["none", "click", "shake"])
        self.nodes = d.get("nodes", [])
        self.rule = {**RULE_DEFAULTS, **d.get("rule", {})}
        self.meta = d.get("meta", {})

    @classmethod
    def load(cls, path):
        return cls(json.loads(Path(path).read_text()))

    def predict(self, f):
        """-> (class name, confidence 0..1)"""
        if self.kind == "tree":
            i = 0
            while "leaf" not in self.nodes[i]:
                n = self.nodes[i]
                i = n["l"] if f[n["f"]] <= n["t"] else n["r"]
            p = self.nodes[i]["leaf"]
            k = max(range(len(p)), key=p.__getitem__)
            return self.classes[k], p[k]
        r = self.rule
        n, pk, mean = f[IDX["n_peaks"]], f[IDX["peak_max"]], f[IDX["peak_mean"]]
        if n >= r["shake_min_peaks"] and mean >= r["shake_min_mean"]:
            return "shake", 1.0
        if 1 <= n <= r["click_max_peaks"] and pk >= r["click_min_peak"] and f[IDX["quiet_tail"]] >= r["click_min_tail"] \
                and f[IDX["drift"]] <= r["click_max_drift"]:
            return "click", 1.0
        return "none", 1.0


@dataclass
class Detector:
    """Feed it every accelerometer sample; it returns ('click' | 'shake', confidence) at the moment one is recognised.

    - confirm: the same answer this many decisions in a row (2 x 0.1 s) before it counts
    - min_conf: a tree leaf less sure than this counts as none
    - cooldown: grace period after an event, during which nothing else fires
    - after an event the detector re-arms only when it has seen 'none' for `rest` decisions in a row (hysteresis), so one long
      shake is one event and not a stream of them
    """
    model: Model
    confirm: int = 2
    min_conf: float = 0.6
    cooldown: float = 1.0
    rest: int = 3

    def __post_init__(self):
        self.buf = deque()
        self.last_eval = -1e9
        self.votes = 0
        self.vote_class = "none"
        self.armed = True
        self.calm = 0
        self.quiet_until = -1e9

    def feed(self, t, ax, ay, az):
        self.buf.append((t, ax, ay, az))
        while self.buf and self.buf[0][0] < t - WINDOW:
            self.buf.popleft()
        if t - self.last_eval < STRIDE or t - self.buf[0][0] < 0.9 * WINDOW:
            return None
        self.last_eval = t
        ts, xs, ys, zs = zip(*self.buf)
        cls, conf = self.model.predict(window_features(ts, xs, ys, zs))
        if conf < self.min_conf:
            cls = "none"
        if cls == "none":
            self.calm += 1
            self.votes, self.vote_class = 0, "none"
            if self.calm >= self.rest and t >= self.quiet_until:
                self.armed = True
            return None
        self.calm = 0
        self.votes = self.votes + 1 if cls == self.vote_class else 1
        self.vote_class = cls
        if self.armed and self.votes >= self.confirm and t >= self.quiet_until:
            self.armed, self.votes, self.quiet_until = False, 0, t + self.cooldown
            return cls, conf
        return None


def load_detector(path=None):
    """The detector for the model file, or None when there is none (the controller then runs without shake and click)."""
    p = Path(path) if path else DEFAULT_MODEL
    return Detector(Model.load(p)) if p.exists() else None


def bench(path, n=2000):
    """Time of one decision (features + model) on this machine: `python -m controller.gesture models/gesture.json`"""
    m = Model.load(path)
    ts = [i * 0.01 for i in range(100)]
    xs = [0.5 * ((i // 12) % 2 * 2 - 1) for i in range(100)]
    t0 = time.perf_counter()
    for _ in range(n):
        m.predict(window_features(ts, xs, [0.0] * 100, [1.0] * 100))
    ms = (time.perf_counter() - t0) / n * 1000
    print(f"{ms:.3f} ms per decision ({1000 / ms:.0f} per second), one decision every {STRIDE * 1000:.0f} ms")


if __name__ == "__main__":
    import sys
    bench(sys.argv[1] if len(sys.argv) > 1 else DEFAULT_MODEL)
