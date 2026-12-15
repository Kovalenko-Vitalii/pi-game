import json, math

from controller.hat import SimDevice
from controller.joystick import JoyState
from controller.messages import event_message, state_message, status_message
from controller.tilt import TiltMapper, angles


def test_level_is_zero():
    assert angles(0, 0, 1) == (0.0, 0.0)
    m = TiltMapper()
    assert m.update(*angles(0, 0, 1)) == (0.0, 0.0)


def test_angle_math():
    r, p = angles(0, math.sin(math.radians(20)), math.cos(math.radians(20)))
    assert abs(r - 20) < 1e-9 and abs(p) < 1e-9
    r, p = angles(-math.sin(math.radians(15)), 0, math.cos(math.radians(15)))
    assert abs(p - 15) < 1e-9 and abs(r) < 1e-9


def test_dead_zone_and_full_scale():
    m = TiltMapper(full=30, dead=3, smoothing=1)
    assert m.update(2, 0) == (0.0, 0.0)                      # inside the dead zone
    x, _ = m.update(16.5, 0)                                  # halfway between dead zone and full
    assert abs(x - 0.5) < 1e-9
    assert m.update(90, 0)[0] == 1.0                          # clamped
    assert m.update(-90, 0)[0] == -1.0


def test_flip_and_swap():
    assert TiltMapper(smoothing=1, flip_x=True).update(30, 0)[0] == -1.0
    assert TiltMapper(smoothing=1, swap=True).update(30, 0) == (0.0, 1.0)


def test_smoothing_lags_behind():
    m = TiltMapper(smoothing=0.5)
    m.update(0, 0)
    x1, _ = m.update(30, 0)
    x2, _ = m.update(30, 0)
    assert 0 < x1 < x2 < 1


def test_joystick_held_state():
    j = JoyState()
    j.apply("right", "pressed"); j.apply("up", "pressed")
    assert j.value == (1, -1, False)                           # up on the stick is y = -1
    j.apply("right", "held")
    assert j.value == (1, -1, False)
    j.apply("right", "released"); j.apply("middle", "pressed")
    assert j.value == (0, -1, True)


def test_messages():
    m = json.loads(state_message(3, (1, 0, True), (0.12345, -0.5), t_ms=1))
    assert m == {"t": 1, "seq": 3, "joy": {"x": 1, "y": 0, "press": 1}, "tilt": {"x": 0.123, "y": -0.5}}
    assert json.loads(event_message("shake", 0.9876, t_ms=2)) == {"t": 2, "type": "shake", "confidence": 0.988}
    assert json.loads(status_message("online", "simulated")) == {"state": "online", "hat": "simulated"}


def test_sim_device_makes_valid_readings():
    d = SimDevice()
    ax, ay, az, joy = d.read()
    assert abs(math.sqrt(ax * ax + ay * ay + az * az) - 1.0) < 1e-6
    assert len(joy) == 3


# ---- orientation and calibration -------------------------------------------------------------------------------------------------
import math as _m

from controller.calibrate import CalibrationError, calibrate
from controller.tilt import Orientation


def reading(sensor_axes, tip, deg=20):
    """What the accelerometer reads when the board is level (tip=None) or tipped `deg` degrees with the 'top' or 'right' edge DOWN.
    sensor_axes: the sensor's x and y axes as directions on the board, (right, top) components, e.g. ((1,0),(0,1))."""
    s, c = _m.sin(_m.radians(deg)), _m.cos(_m.radians(deg))
    up = {None: (0, 0, 1), "top": (0, -s, c), "right": (-s, 0, c)}[tip]            # which way is up, in board coordinates (right, top, out)
    (xr, xt), (yr, yt) = sensor_axes
    return (up[0] * xr + up[1] * xt, up[0] * yr + up[1] * yt, up[2])


class FakeBoard:
    def __init__(self, axes):
        self.axes, self.tip, self.marked = axes, None, []
    def read_accel(self):
        _m  # noqa
        import time; time.sleep(0.002)
        return reading(self.axes, self.tip)
    def mark(self, edge):
        self.marked.append(edge)


def run_calibration(axes):
    b = FakeBoard(axes)
    steps = iter([None, "top", None, "right"])                  # what the person does after each prompt
    def ask(text):
        b.tip = next(steps)
    return calibrate(b, ask), b


def test_calibration_works_for_any_mounting():
    for axes in [((1, 0), (0, 1)), ((0, 1), (1, 0)), ((-1, 0), (0, -1)), ((0, -1), (1, 0)), ((0, 1), (-1, 0)), ((1, 0), (0, -1))]:
        o, board = run_calibration(axes)
        ax, ay, az = reading(axes, "top"); x, y = o.apply(ax, ay, az)
        assert y < -15 and abs(x) < 3, (axes, x, y)             # top edge down = up
        ax, ay, az = reading(axes, "right"); x, y = o.apply(ax, ay, az)
        assert x > 15 and abs(y) < 3, (axes, x, y)              # right edge down = right
        assert board.marked[:2] == [None, "top"] and "right" in board.marked


def test_calibration_refuses_a_move_that_was_too_small():
    b = FakeBoard(((1, 0), (0, 1)))
    steps = iter([None, None])
    try:
        calibrate(b, lambda text: setattr(b, "tip", next(steps)))
        assert False
    except CalibrationError as e:
        assert "hardly moved" in str(e)


def test_orientation_file_roundtrip_and_fallback(tmp_path):
    o = Orientation("roll", -1, "pitch", 1)
    o.save(tmp_path / "o.json")
    assert Orientation.load(tmp_path / "o.json").to_dict() == o.to_dict()
    assert Orientation.load(tmp_path / "missing.json").to_dict() == Orientation().to_dict()
    (tmp_path / "bad.json").write_text("{nope")
    assert Orientation.load(tmp_path / "bad.json").to_dict() == Orientation().to_dict()
