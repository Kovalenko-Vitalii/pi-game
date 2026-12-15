"""Recorded trials -> labelled windows. Pure Python, used by the trainer, the recorder and the tests.

A trial is one CSV (t, ax, ay, az) plus a row in manifest.csv. What the person did in it is `sub`:
  click  one quick up-and-down          -> label click
  shake  keep shaking the whole time    -> label shake
  idle   held still / steer slowly (tilting the way the game does) / bump (put down, pick up, knock the table) /
  steer  press (push and press the stick while holding the board)  -> all of these are label none
"""
from __future__ import annotations

import csv
from bisect import bisect_left
from dataclasses import dataclass, field
from pathlib import Path

from .features import PEAK_THR, WINDOW, busiest_axis, find_peaks, highpass, window_features

STRIDE = 0.1
LABEL_OF = {"click": "click", "shake": "shake", "idle": "none", "steer": "none", "bump": "none", "press": "none"}
EDGE = 0.4          # a shake trial: the first and last 0.4 s (starting and stopping) are not used
CLICK_TAIL = 0.25   # a click is only recognisable once this much calm follows it, so earlier windows are labelled none
MANIFEST = ["file", "sub", "label", "person", "session", "samples", "seconds"]


@dataclass
class Trial:
    file: str
    sub: str
    person: str
    session: str
    ts: list = field(repr=False)
    xs: list = field(repr=False)
    ys: list = field(repr=False)
    zs: list = field(repr=False)

    @property
    def label(self):
        return LABEL_OF[self.sub]


def read_samples(path):
    with open(path, newline="") as f:
        rows = list(csv.DictReader(f))
    return [[float(r[k]) for r in rows] for k in ("t", "ax", "ay", "az")]


def load_trials(data_dir):
    d = Path(data_dir)
    out = []
    with open(d / "manifest.csv", newline="") as f:
        for r in csv.DictReader(f):
            ts, xs, ys, zs = read_samples(d / r["file"])
            out.append(Trial(r["file"], r["sub"], r["person"], r["session"], ts, xs, ys, zs))
    return out


def trial_peaks(ts, xs, ys, zs):
    hp = [highpass(ts, v) for v in (xs, ys, zs)]
    dom, _ = busiest_axis(hp)
    return find_peaks(ts, hp[dom])


def click_time(ts, xs, ys, zs):
    """When the click happened (its biggest swing), or None if the trial has no clear single click."""
    peaks = trial_peaks(ts, xs, ys, zs)
    if not peaks:
        return None
    tp, big = max(peaks, key=lambda p: p[1])
    if any(a >= 0.5 * big and abs(t - tp) > 0.6 for t, a in peaks):      # a second click, or a shake
        return None
    return tp


def check_trial(sub, ts, xs, ys, zs):
    """None if the trial is usable, else what is wrong (the recorder asks for a redo)."""
    if len(ts) < 2 or len(ts) / (ts[-1] - ts[0]) < 50:
        return "the sensor gave fewer than 50 samples per second"
    if sub == "click" and click_time(ts, xs, ys, zs) is None:
        return "no clear single click (too soft, or more than one)"
    if sub == "shake" and len(trial_peaks(ts, xs, ys, zs)) < 6:
        return "not enough shaking"
    return None


def windows(trial: Trial):
    """-> [(start second, label or None, features)]; None means the window is not used (a shake starting or stopping)."""
    ts, dur = trial.ts, trial.ts[-1]
    tp = click_time(trial.ts, trial.xs, trial.ys, trial.zs) if trial.sub == "click" else None
    out, start = [], 0.0
    while start + WINDOW <= dur + 1e-9:
        a, b = bisect_left(ts, start), bisect_left(ts, start + WINDOW)
        label = trial.label
        if trial.sub == "shake" and (start < EDGE or start + WINDOW > dur - EDGE):
            label = None
        elif trial.sub == "click":
            if tp is None:
                label = None
            else:
                label = "click" if 0.1 <= tp - start <= WINDOW - CLICK_TAIL else "none"
        out.append((start, label, window_features(ts[a:b], trial.xs[a:b], trial.ys[a:b], trial.zs[a:b])))
        start += STRIDE
    return out
