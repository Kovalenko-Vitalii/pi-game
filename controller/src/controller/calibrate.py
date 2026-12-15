"""Find out how the Sense HAT is mounted:   uv run controller --calibrate

The grip is the one in docs/grip.md: both hands, the 40-pin header edge away from you (that is the TOP, the lit row), the Pi's USB and
Ethernet edge on your right (the RIGHT, the lit column), right thumb on the stick, left thumb under the bottom left corner.
Two moves, each held for a moment: tip the lit TOP row down, then the lit RIGHT column down. From the angle that changes we learn
which one drives the game's up/down and left/right and with which sign, and save it to orientation.json.
"""
from __future__ import annotations

import time

from .tilt import Orientation, angles

MIN_CHANGE = 8.0       # degrees; less than this and the move was not clear
SETTLE = 0.6           # seconds to let the board come to rest after the stick press that says "ready"


class CalibrationError(Exception):
    pass


def measure(dev, seconds=1.0):
    """Average (roll, pitch) over a short time."""
    t0, n, r, p = time.monotonic(), 0, 0.0, 0.0
    while time.monotonic() - t0 < seconds or n < 5:
        roll, pitch = angles(*dev.read_accel())
        r, p, n = r + roll, p + pitch, n + 1
    return {"roll": r / n, "pitch": p / n}


def _change(dev, base, ask, edge, text):
    dev.mark(edge)
    ask(text)
    time.sleep(SETTLE)
    now = measure(dev)
    d = {k: now[k] - base[k] for k in base}
    axis = max(d, key=lambda k: abs(d[k]))
    if abs(d[axis]) < MIN_CHANGE:
        raise CalibrationError(f"the board hardly moved ({abs(d[axis]):.0f} degrees); tip it further and try again")
    return axis, 1 if d[axis] > 0 else -1


def calibrate(dev, ask=lambda text: print(text)):
    """ask(text) shows the text and returns when the person is ready (it must wait for Enter or a stick press)."""
    dev.mark(None)
    ask("Hold the board level in both hands, as you will play (header edge away from you, ports on your right), and keep it still. Then press the stick.")
    base = measure(dev)
    ya, ys = _change(dev, base, ask, "top", "Tip the board so the LIT TOP ROW (the header edge, far from you) goes DOWN, like tipping a marble toward it. Hold it there, then press the stick.")
    dev.mark(None)
    ask("Level it again, then press the stick.")
    base = measure(dev)
    xa, xs = _change(dev, base, ask, "right", "Now tip it so the LIT RIGHT COLUMN (the ports edge, on your right) goes DOWN. Hold it there, then press the stick.")
    if xa == ya:
        raise CalibrationError("both moves changed the same angle; tip the board straight toward the lit edge")
    dev.mark(None)
    # tipping the top down must give a NEGATIVE y (up), tipping the right down a POSITIVE x
    return Orientation(xa, xs, ya, -ys)
