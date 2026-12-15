"""Tilt: from the accelerometer's gravity reading to a steering value in -1..1. Pure functions, no hardware."""
from __future__ import annotations

import math


def angles(ax: float, ay: float, az: float) -> tuple[float, float]:
    """(roll, pitch) in degrees from the accelerometer (in g). Level = (0, 0). Only valid while the board is not accelerating."""
    roll = math.degrees(math.atan2(ay, az))
    pitch = math.degrees(math.atan2(-ax, math.hypot(ay, az)))
    return roll, pitch


class TiltMapper:
    """Smooths the angles, ignores a small dead zone, and scales so that `full` degrees of tilt = 1.

    dead zone  = no movement while the Pi is roughly level (hand tremor)
    smoothing  = an exponential moving average; 0 = frozen, 1 = no smoothing
    """

    def __init__(self, full: float = 30.0, dead: float = 3.0, smoothing: float = 0.35,
                 flip_x: bool = False, flip_y: bool = False, swap: bool = False):
        assert full > dead >= 0 and 0 < smoothing <= 1
        self.full, self.dead, self.k = full, dead, smoothing
        self.flip_x, self.flip_y, self.swap = flip_x, flip_y, swap
        self.roll = self.pitch = None

    def _scale(self, a: float) -> float:
        m = max(0.0, abs(a) - self.dead) / (self.full - self.dead)
        return math.copysign(min(1.0, m), a)

    def update(self, roll: float, pitch: float) -> tuple[float, float]:
        if self.roll is None:
            self.roll, self.pitch = roll, pitch
        else:
            self.roll += self.k * (roll - self.roll)
            self.pitch += self.k * (pitch - self.pitch)
        x, y = self._scale(self.roll), self._scale(self.pitch)
        if self.swap:
            x, y = y, x
        return (-x if self.flip_x else x), (-y if self.flip_y else y)


class Orientation:
    """Which way the board is mounted: which tilt angle (roll or pitch) drives the game's x and y, and with which sign.

    The rule is the one a marble follows: the dot, and the game, move TOWARD the edge that is tipped down. So tipping the top
    edge (the header edge, far from you in the grip of docs/grip.md) down is up, tipping the right edge (the ports edge) down is right. `uv run controller --calibrate` measures this on the real board and saves it
    (orientation.json), because the sensor's axes are not the same as the LED matrix's rows and columns.
    The default (no orientation.json) was set from play-testing on a real board in that grip: up/down was right, left/right was reversed, so x_sign is -1.
    """

    def __init__(self, x_axis="pitch", x_sign=-1, y_axis="roll", y_sign=1):
        assert {x_axis, y_axis} == {"roll", "pitch"} and x_sign in (1, -1) and y_sign in (1, -1)
        self.x_axis, self.x_sign, self.y_axis, self.y_sign = x_axis, x_sign, y_axis, y_sign

    def apply(self, ax: float, ay: float, az: float) -> tuple[float, float]:
        """-> (degrees for x, degrees for y), to go into TiltMapper.update"""
        a = dict(zip(("roll", "pitch"), angles(ax, ay, az)))
        return self.x_sign * a[self.x_axis], self.y_sign * a[self.y_axis]

    def to_dict(self):
        return {"x": {"axis": self.x_axis, "sign": self.x_sign}, "y": {"axis": self.y_axis, "sign": self.y_sign}}

    @classmethod
    def from_dict(cls, d):
        return cls(d["x"]["axis"], d["x"]["sign"], d["y"]["axis"], d["y"]["sign"])

    @classmethod
    def load(cls, path):
        """The saved orientation, or the default when there is no file (or it is unreadable)."""
        import json
        from pathlib import Path
        try:
            return cls.from_dict(json.loads(Path(path).read_text()))
        except (OSError, ValueError, KeyError, AssertionError):
            return cls()

    def save(self, path):
        import json
        from pathlib import Path
        Path(path).write_text(json.dumps(self.to_dict(), indent=1) + "\n")
