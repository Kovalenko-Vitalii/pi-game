"""SYNTHETIC accelerometer signals, ONLY for testing the code. Never used for the real model: that is trained on data recorded
on the Sense HAT (see ml/README.md)."""
import math
import random


def make(kind, seconds=3.0, hz=100, seed=0, amp=1.0, at=1.2, freq=3.0):
    r = random.Random(seed)
    ts = [i / hz for i in range(int(seconds * hz))]
    xs, ys, zs = [], [], []
    for t in ts:
        x = r.gauss(0, 0.01); y = r.gauss(0, 0.01); z = 1.0 + r.gauss(0, 0.01)
        if kind == "click":                       # one swing down and up on z: the derivative of a gaussian
            u = (t - at) / 0.05
            z += -amp * 1.2 * u * math.exp(0.5 - u * u / 2)
        elif kind == "shake":
            z += amp * 0.9 * math.sin(2 * math.pi * freq * t) * min(1, t / 0.3)
        elif kind == "steer":                      # slow tilting: gravity moves between the axes
            a = math.radians(25 * math.sin(2 * math.pi * 0.4 * t)); x += math.sin(a); z = math.cos(a) + r.gauss(0, 0.01)
        elif kind == "bump":                       # put down: a single sharp knock, then rest
            if t > at:
                z += 1.6 * math.exp(-(t - at) / 0.015) * math.cos(2 * math.pi * 40 * (t - at)) * 0.35
        xs.append(x); ys.append(y); zs.append(z)
    return ts, xs, ys, zs
