"""The two possible sources of readings: the real Sense HAT, or a simulation for a laptop."""
from __future__ import annotations

import math
import time

from .joystick import JoyState


class SenseHatDevice:
    name = "sense_hat"

    def __init__(self):
        from sense_hat import SenseHat            # apt install python3-sense-hat
        self.s = SenseHat()
        self.s.clear()
        self.joy = JoyState()

    def read(self):
        """-> (ax, ay, az in g, (jx, jy, press))"""
        for e in self.s.stick.get_events():
            self.joy.apply(e.direction, e.action)
        a = self.s.get_accelerometer_raw()
        return a["x"], a["y"], a["z"], self.joy.value

    def read_accel(self):
        """-> (ax, ay, az in g). Waits for a fresh sample from the IMU, so about 100 per second."""
        a = self.s.get_accelerometer_raw()
        return a["x"], a["y"], a["z"]

    def read_joy(self):
        for e in self.s.stick.get_events():
            self.joy.apply(e.direction, e.action)
        return self.joy.value

    def pressed(self):
        """True if the stick was pressed in since the last call (the recorder uses it to start a block)."""
        return any(e.direction == "middle" and e.action == "pressed" for e in self.s.stick.get_events())

    def fill(self, rgb):
        self.s.clear(*rgb)

    def mark(self, edge):
        """Light the top row (the 40-pin header edge) or the right column (the Pi's ports edge), or nothing (None), so the person knows which edge is meant."""
        self.s.clear()
        w = (160, 160, 160)
        if edge == "top":
            for x in range(8):
                self.s.set_pixel(x, 0, w)
        elif edge == "right":
            for y in range(8):
                self.s.set_pixel(7, y, w)

    def show(self, tx: float, ty: float, connected: bool):
        """One dot on the 8x8 LEDs that follows the tilt (green = connected, red = no broker): a glanceable status."""
        x = max(0, min(7, int(round(3.5 + 3.5 * tx))))
        y = max(0, min(7, int(round(3.5 + 3.5 * ty))))
        self.s.clear()
        self.s.set_pixel(x, y, (0, 90, 0) if connected else (120, 0, 0))

    def close(self):
        self.s.clear()


class SimDevice:
    """No hardware: tilts slowly in a circle and presses the stick in turn. Lets the whole chain run on a laptop."""
    name = "simulated"

    def __init__(self):
        self.t0 = time.monotonic()

    def read_accel(self):
        time.sleep(0.01)
        return self.read()[:3]

    def read_joy(self):
        return self.read()[3]

    def pressed(self):
        return False

    def fill(self, rgb):
        pass

    def mark(self, edge):
        pass

    def read(self):
        t = time.monotonic() - self.t0
        roll = 20 * math.sin(t * 0.8)                    # degrees
        pitch = 20 * math.cos(t * 0.8)
        g = 1.0                                           # gravity vector for those angles (see tilt.angles)
        r, p = math.radians(roll), math.radians(pitch)
        ay, az = g * math.sin(r) * math.cos(p), g * math.cos(r) * math.cos(p)
        ax = -g * math.sin(p)
        phase = int(t) % 12
        joy = (0, 0, False)
        if phase == 8:
            joy = (1, 0, False)
        elif phase == 9:
            joy = (0, 0, True)
        return ax, ay, az, joy

    def show(self, tx, ty, connected):
        pass

    def close(self):
        pass
